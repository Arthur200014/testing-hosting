using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Sa09SharedMaterialFixtureFact]
    public async Task Sa09SharedMaterialCopyLeavesOrdinaryFileAndSignalRBoardUsable()
    {
        var control = Environment.GetEnvironmentVariable("SA09_MATERIAL_API_CONTROL") ??
            throw new InvalidOperationException("The private SA-09 fixture control directory is required.");
        var path = Path.GetFullPath(control);
        var connection = new NpgsqlConnectionStringBuilder(
            Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING") ??
            throw new InvalidOperationException("The disposable SA-09 database is required."));
        if (!Directory.Exists(path) || !Path.GetFileName(path).StartsWith("sa09-api-", StringComparison.Ordinal) ||
            connection.Host != "127.0.0.1" || connection.Database != "platform_tests" ||
            connection.Username != "platform_tests" || connection.Port < 1024)
            throw new InvalidOperationException("Refusing to run outside the isolated SA-09 fixture.");

        using var lifetime = new CancellationTokenSource(TimeSpan.FromSeconds(70));
        var ct = lifetime.Token;
        await using (var seed = factory.Services.CreateAsyncScope())
        {
            var db = seed.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.Database.MigrateAsync(ct);
            Assert.Empty(await db.Database.GetPendingMigrationsAsync(ct));
            Assert.False(await db.Workspaces.AnyAsync(ct));
        }

        const string slug = "sa09-shared-probe";
        const string email = "sa09-shared-probe@example.invalid";
        const string pupilCode = "SA09-TEST-PUPIL";
        var owner = await SeedAsync(factory, slug, email, "owner");
        var pupil = await SeedStudentAsync(factory, owner.WorkspaceId, "Synthetic SA-09 pupil", true);
        await SeedHistoryAsync(factory, owner.WorkspaceId, [pupil]);
        Guid lesson;
        await using (var seed = factory.Services.CreateAsyncScope())
        {
            var db = seed.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var hasher = seed.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(slug, out var ownerSlug));
            Assert.True(hasher.TryNormalizeCode(pupilCode, out var code));
            (await db.WorkspaceStudentMemberships.SingleAsync(x => x.Id == pupil, ct)).CodeHash =
                hasher.Hash(ownerSlug, code);
            await db.SaveChangesAsync(ct);
            lesson = await db.Lessons.Where(x => x.WorkspaceId == owner.WorkspaceId)
                .Select(x => x.Id).FirstAsync(ct);
        }

        using var host = SignalRHost();
        using var client = host.CreateClient();
        using var teacherLogin = await LoginAsync(client, slug, email, Password);
        teacherLogin.EnsureSuccessStatusCode();
        var teacher = Assert.IsType<TeacherLoginResponse>(
            await teacherLogin.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct));
        using var pupilLogin = await client.PostAsJsonAsync("/api/v1/student-sessions",
            new { workspace = slug, code = pupilCode }, ct);
        pupilLogin.EnsureSuccessStatusCode();
        var student = Assert.IsType<StudentSessionResponse>(
            await pupilLogin.Content.ReadFromJsonAsync<StudentSessionResponse>(ct));

        async Task<string> PermitAsync(string role, string accessToken)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post,
                $"/api/v1/{role}/board-prototype/lessons/{lesson}/permit");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
            using var response = await client.SendAsync(request, ct);
            response.EnsureSuccessStatusCode();
            return (await response.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("token").GetString()!;
        }

        using var writer = await RtConnect(host);
        using var reader = await RtConnect(host);
        Assert.False((await RtCall(writer, "Join", await PermitAsync("teacher", teacher.AccessToken)))
            .TryGetProperty("error", out _));
        Assert.False((await RtCall(reader, "Join", await PermitAsync("student", student.AccessToken)))
            .TryGetProperty("error", out _));

        var bytes = "Ordinary TAS private material, synthetic SA-09 fixture.\n"u8.ToArray();
        using var upload = new HttpRequestMessage(HttpMethod.Post,
            $"/api/v1/teacher/files/{Guid.NewGuid()}?fileName=shared-copy.txt");
        upload.Headers.Authorization = new AuthenticationHeaderValue("Bearer", teacher.AccessToken);
        upload.Content = new ByteArrayContent(bytes);
        using var uploaded = await client.SendAsync(upload, ct);
        Assert.Equal(HttpStatusCode.Created, uploaded.StatusCode);
        var material = Assert.IsType<TeacherMaterialView>(
            await uploaded.Content.ReadFromJsonAsync<TeacherMaterialView>(ct));
        var file = Assert.IsType<Guid>(material.FileId);
        // Execute the actual production DDL in a disposable transaction under a distinct
        // schema; this is never run by the real web host or changes its fixture queue.
        await VerifyMainMaterialIsolationAsync(connection.ConnectionString, owner.WorkspaceId, file, ct);
        await WriteMarkerAsync("ready.json", JsonSerializer.Serialize(new
        {
            workspace = owner.WorkspaceId,
            fileId = file,
            sizeBytes = bytes.Length,
            sha256 = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant()
        }));

        while (!File.Exists(Path.Combine(path, "s3-held")))
            await Task.Delay(TimeSpan.FromMilliseconds(50), ct);
        using var probeDeadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        probeDeadline.CancelAfter(TimeSpan.FromSeconds(5));

        Task fileProbe = ReadOrdinaryFileAsync();
        Task boardProbe = WriteAndReplayAsync();
        await Task.WhenAll(fileProbe, boardProbe).WaitAsync(probeDeadline.Token);
        await WriteMarkerAsync("probe-passed", "PASS");

        async Task ReadOrdinaryFileAsync()
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, $"/api/v1/teacher/files/{file}/content");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", teacher.AccessToken);
            using var response = await client.SendAsync(request, probeDeadline.Token);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("text/plain", response.Content.Headers.ContentType?.MediaType);
            Assert.Equal(bytes, await response.Content.ReadAsByteArrayAsync(probeDeadline.Token));
        }

        async Task WriteAndReplayAsync()
        {
            var delta = new { protocolVersion = 1, operationId = Guid.NewGuid(), ciphertext = new byte[32], iv = new byte[12] };
            var accepted = (await RtCall(writer, "Submit", delta)).GetProperty("result");
            Assert.Equal(1, accepted.GetProperty("revision").GetInt32());
            var replay = (await RtCall(reader, "Replay", 0)).GetProperty("result");
            Assert.Equal(1, replay.GetProperty("head").GetInt32());
            var frame = Assert.Single(replay.GetProperty("frames").EnumerateArray());
            Assert.Equal(delta.operationId, frame.GetProperty("operationId").GetGuid());
            Assert.Equal(delta.ciphertext, frame.GetProperty("ciphertext").GetBytesFromBase64());
        }

        async Task WriteMarkerAsync(string fileName, string contents)
        {
            var target = Path.Combine(path, fileName);
            await File.WriteAllTextAsync(target + ".tmp", contents, ct);
            File.Move(target + ".tmp", target, overwrite: false);
        }
    }

    private static async Task VerifyMainMaterialIsolationAsync(string connectionString, Guid workspace, Guid file, CancellationToken ct)
    {
        await using var connection = new NpgsqlConnection(connectionString);
        await connection.OpenAsync(ct);
        await using var tx = await connection.BeginTransactionAsync(ct);
        await using (var role = new NpgsqlCommand("CREATE ROLE tas_material_runtime NOLOGIN NOINHERIT", connection, tx))
            await role.ExecuteNonQueryAsync(ct);
        var ddl = TestingHosting.Platform.BackgroundJobs.PostgresBackgroundJobQueue.MainMaterialSchemaSql(workspace)
            .Replace("tas_background_sa09", "tas_background_sa09_probe", StringComparison.Ordinal);
        await using (var setup = new NpgsqlCommand(ddl, connection, tx))
            await setup.ExecuteNonQueryAsync(ct);
        await using (var seed = new NpgsqlCommand("""
            INSERT INTO tas_background_sa09_probe.jobs (workspace_id,job_id,kind,idempotency_key,payload,max_attempts)
            VALUES (@workspace,@job,'sa09.material.copy.v1','own','{}',3),
                   (@other,@otherJob,'sa09.material.copy.v1','other','{}',3),
                   (@workspace,@differentKind,'another.job','another','{}',3)
            """, connection, tx))
        {
            seed.Parameters.AddWithValue("workspace", workspace);
            seed.Parameters.AddWithValue("job", Guid.NewGuid());
            seed.Parameters.AddWithValue("other", Guid.NewGuid());
            seed.Parameters.AddWithValue("otherJob", Guid.NewGuid());
            seed.Parameters.AddWithValue("differentKind", Guid.NewGuid());
            await seed.ExecuteNonQueryAsync(ct);
        }
        await using (var role = new NpgsqlCommand("SET LOCAL ROLE tas_material_runtime", connection, tx))
            await role.ExecuteNonQueryAsync(ct);
        await using (var count = new NpgsqlCommand("SELECT count(job_id) FROM tas_background_sa09_probe.jobs", connection, tx))
            Assert.Equal(1L, (long)(await count.ExecuteScalarAsync(ct))!);
        await using (var source = new NpgsqlCommand("""
            SELECT count("Id") FROM tas_background_sa09_probe.material_copy_source
            WHERE "WorkspaceId" = @workspace AND "Id" = @file
            """, connection, tx))
        {
            source.Parameters.AddWithValue("workspace", workspace);
            source.Parameters.AddWithValue("file", file);
            Assert.Equal(1L, (long)(await source.ExecuteScalarAsync(ct))!);
        }
        await using (var rights = new NpgsqlCommand("""
            SELECT NOT EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                WHERE n.nspname='platform' AND c.relname IN ('TeacherFileContents','TeacherFileAssets')
                  AND has_any_column_privilege(current_user, c.oid, 'SELECT,INSERT,UPDATE'))
            """, connection, tx))
            Assert.Equal(true, await rights.ExecuteScalarAsync(ct));
        await tx.RollbackAsync(ct);
    }

    private sealed class Sa09SharedMaterialFixtureFactAttribute : FactAttribute
    {
        public Sa09SharedMaterialFixtureFactAttribute()
        {
            if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable("SA09_MATERIAL_API_CONTROL")))
                Skip = "The isolated SA-09 PostgreSQL/S3 pipeline is not running.";
        }
    }
}
