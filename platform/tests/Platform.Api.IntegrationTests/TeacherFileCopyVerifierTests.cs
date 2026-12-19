using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class TeacherFileCopyVerifierTests
{
    [Theory]
    [InlineData(0L, null)]
    [InlineData(-1L, null)]
    [InlineData(5_242_881L, null)]
    [InlineData(3L, "xyz")]
    [InlineData(3L, "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx")]
    public async Task InvalidMetadataNeverReadsTheCandidate(long size, string? digest)
    {
        var metadata = Metadata(size, digest);
        await using var candidate = new MemoryStream("tas"u8.ToArray());
        Assert.Equal(TeacherFileCopyVerification.InvalidSourceMetadata,
            await TeacherFileCopyVerifier.VerifyAsync(metadata, candidate));
        Assert.Equal(0, candidate.Position);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task MissingSourceIdentityNeverReadsTheCandidate(bool workspace)
    {
        var metadata = Metadata(3);
        if (workspace) metadata.WorkspaceId = Guid.Empty;
        else metadata.Id = Guid.Empty;
        await using var candidate = new MemoryStream("tas"u8.ToArray());
        Assert.Equal(TeacherFileCopyVerification.InvalidSourceMetadata,
            await TeacherFileCopyVerifier.VerifyAsync(metadata, candidate));
        Assert.Equal(0, candidate.Position);
    }

    [Fact]
    public async Task SoftDeletedSourceCannotAuthorizeAnIdenticalCopy()
    {
        var metadata = Metadata(3);
        metadata.DeletedAt = DateTimeOffset.UtcNow;
        await using var candidate = new MemoryStream("tas"u8.ToArray());
        Assert.Equal(TeacherFileCopyVerification.SourceDeleted,
            await TeacherFileCopyVerifier.VerifyAsync(metadata, candidate));
        Assert.Equal(0, candidate.Position);
    }

    private static TeacherFileAsset Metadata(long size, string? digest = null) => new()
    {
        Id = Guid.NewGuid(), WorkspaceId = Guid.NewGuid(), FileName = "copy.txt", ContentType = "text/plain",
        SizeBytes = size, Sha256 = digest ?? Convert.ToHexString(SHA256.HashData("tas"u8)).ToLowerInvariant()
    };
}

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task TeacherFileCopyVerifierAcceptsBytesFromUnchangedAuthenticatedDownloadAndPostgresMetadata()
    {
        // This integration test uses the standard disposable TAS testing database only.
        var fixture = new NpgsqlConnectionStringBuilder(
            Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING") ??
            throw new InvalidOperationException("The disposable TAS test database is required."));
        if (fixture.Host is not ("127.0.0.1" or "test-db") ||
            fixture.Database != "platform_tests" || fixture.Username != "platform_tests")
            throw new InvalidOperationException("Refusing to use a non-disposable TAS test database.");

        await ResetAsync(factory);
        const string slug = "sa09-file-copy-fixture";
        const string email = "sa09-file-copy-fixture@example.invalid";
        var owner = await SeedAsync(factory, slug, email, "owner");
        using var teacher = factory.CreateClient();
        using var loginResponse = await LoginAsync(teacher, slug, email, Password);
        loginResponse.EnsureSuccessStatusCode();
        var login = Assert.IsType<TestingHosting.Platform.IdentityAccess.TeacherLoginResponse>(
            await loginResponse.Content.ReadFromJsonAsync<TestingHosting.Platform.IdentityAccess.TeacherLoginResponse>());
        teacher.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", login.AccessToken);

        var bytes = Encoding.UTF8.GetBytes("TAS synthetic material\n" + new string('я', 25_001));
        using var uploadBody = new ByteArrayContent(bytes);
        using var upload = await teacher.PostAsync($"/api/v1/teacher/files/{Guid.NewGuid()}?fileName=copy.txt", uploadBody);
        Assert.Equal(HttpStatusCode.Created, upload.StatusCode);
        var material = Assert.IsType<TeacherMaterialView>(await upload.Content.ReadFromJsonAsync<TeacherMaterialView>());
        var fileId = Assert.IsType<Guid>(material.FileId);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var source = await db.TeacherFileAssets.AsNoTracking().SingleAsync(
            f => f.WorkspaceId == owner.WorkspaceId && f.Id == fileId);
        Assert.Equal(bytes.LongLength, source.SizeBytes);
        Assert.Equal(Convert.ToHexString(SHA256.HashData(bytes)), source.Sha256);

        using var download = await teacher.GetAsync(
            $"/api/v1/teacher/files/{fileId}/content", HttpCompletionOption.ResponseHeadersRead);
        download.EnsureSuccessStatusCode();
        Assert.Equal("text/plain", download.Content.Headers.ContentType?.MediaType);
        await using var stream = await download.Content.ReadAsStreamAsync();
        Assert.Equal(TeacherFileCopyVerification.Verified,
            await TeacherFileCopyVerifier.VerifyAsync(source, stream));
    }
}
