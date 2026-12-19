using System.Net;
using System.Security.Cryptography;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using TestingHosting.Platform.Classes;
using Xunit;

namespace TestingHosting.Platform.MaterialCopy.Tests;

public sealed class PrivateS3MaterialCopyTests
{
    [Fact]
    public async Task PrivateCopyRecoversLostUploadWithoutOverwritingAndRemainsPrivate()
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        var ct = timeout.Token;
        var endpoint = Environment.GetEnvironmentVariable("SA09_S3_FIXTURE_URL");
        var accessKey = Environment.GetEnvironmentVariable("SA09_S3_FIXTURE_ACCESS_KEY");
        var secretKey = Environment.GetEnvironmentVariable("SA09_S3_FIXTURE_SECRET_KEY");
        var bucket = Environment.GetEnvironmentVariable("SA09_S3_FIXTURE_BUCKET");
        if (!Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) ||
            uri.Scheme != "http" || uri.Host != "127.0.0.1" || uri.Port <= 1024 ||
            uri.AbsolutePath != "/" || uri.Query.Length != 0 || uri.Fragment.Length != 0 ||
            uri.UserInfo.Length != 0 || accessKey?.StartsWith("tas-sa09-", StringComparison.Ordinal) != true ||
            string.IsNullOrEmpty(secretKey) || bucket?.StartsWith("tas-sa09-", StringComparison.Ordinal) != true)
            throw new InvalidOperationException("Run the isolated, explicitly configured SA-09 fixture first.");

        AmazonS3Config Config() => new()
        {
            ServiceURL = uri.GetLeftPart(UriPartial.Authority),
            AuthenticationRegion = "us-east-1",
            ForcePathStyle = true,
            MaxErrorRetry = 0
        };

        using var client = new AmazonS3Client(new BasicAWSCredentials(accessKey, secretKey), Config());
        using var anonymous = new AmazonS3Client(new AnonymousAWSCredentials(), Config());
        var store = new S3PrivateMaterialObjectStore(client, bucket);
        var copy = new PrivateMaterialCopy(store);
        var payload = "private synthetic TAS classroom material"u8.ToArray();
        var asset = Asset(payload);
        var expectedKey = Key(asset);

        // Fault after a real accepted conditional write, before the copy can get a response.
        var faulty = new PrivateMaterialCopy(new LoseFirstCreateResponse(store));
        using var lost = new MemoryStream(payload);
        await Assert.ThrowsAsync<IOException>(() => faulty.CopyAndVerifyAsync(asset.WorkspaceId, asset, lost, ct));

        using var recovery = new MemoryStream(payload);
        var recovered = await copy.CopyAndVerifyAsync(asset.WorkspaceId, asset, recovery, ct);
        Assert.Equal(PrivateMaterialCopyStatus.Verified, recovered.Status);
        Assert.False(recovered.Created);
        Assert.Equal(expectedKey, recovered.ObjectKey);

        var denial = await Assert.ThrowsAsync<AmazonS3Exception>(() => anonymous.GetObjectAsync(
            new GetObjectRequest { BucketName = bucket, Key = expectedKey }, ct));
        Assert.Equal(HttpStatusCode.Forbidden, denial.StatusCode);

        // Two authenticated contenders use the same immutable key, exactly one can create it.
        var contestedAsset = Asset(payload);
        using var first = new MemoryStream(payload);
        using var second = new MemoryStream(payload);
        var contenders = await Task.WhenAll(
            copy.CopyAndVerifyAsync(contestedAsset.WorkspaceId, contestedAsset, first, ct),
            copy.CopyAndVerifyAsync(contestedAsset.WorkspaceId, contestedAsset, second, ct));
        Assert.All(contenders, r =>
        {
            Assert.Equal(PrivateMaterialCopyStatus.Verified, r.Status);
            Assert.Equal(Key(contestedAsset), r.ObjectKey);
        });
        Assert.Single(contenders, r => r.Created);

        // Simulate older inconsistent staged data in the disposable fixture, never in TAS.
        var corruptAsset = Asset(payload);
        var corruptKey = Key(corruptAsset);
        var altered = payload.ToArray();
        altered[0] ^= 1;
        using var tampered = new MemoryStream(altered);
        Assert.True(await store.CreateIfAbsentAsync(corruptKey, tampered, altered.Length, ct));
        using var correctSource = new MemoryStream(payload);
        var rejected = await copy.CopyAndVerifyAsync(corruptAsset.WorkspaceId, corruptAsset, correctSource, ct);
        Assert.Equal(PrivateMaterialCopyStatus.DestinationRejected, rejected.Status);
        Assert.Null(rejected.ObjectKey);
        Assert.False(rejected.Created);
        var retained = await store.ReadAsync(corruptKey, async (input, readCt) =>
        {
            using var memory = new MemoryStream();
            await input.CopyToAsync(memory, readCt);
            return memory.ToArray();
        }, ct);
        Assert.Equal(altered, retained);
    }

    private static TeacherFileAsset Asset(byte[] payload) => new()
    {
        WorkspaceId = Guid.NewGuid(), Id = Guid.NewGuid(), FileName = "synthetic.txt",
        ContentType = "text/plain", SizeBytes = payload.Length,
        Sha256 = Convert.ToHexString(SHA256.HashData(payload))
    };

    private static string Key(TeacherFileAsset asset) =>
        $"candidates/v1/{asset.WorkspaceId:N}/{asset.Id:N}/{asset.Sha256.ToLowerInvariant()}";

    private sealed class LoseFirstCreateResponse(IPrivateMaterialObjectStore inner) : IPrivateMaterialObjectStore
    {
        public async Task<bool> CreateIfAbsentAsync(string key, Stream content, long length, CancellationToken ct)
        {
            Assert.True(await inner.CreateIfAbsentAsync(key, content, length, ct));
            throw new IOException("Synthetic lost create response.");
        }

        public Task<TResult> ReadAsync<TResult>(string key,
            Func<Stream, CancellationToken, Task<TResult>> read, CancellationToken ct) =>
            throw new InvalidOperationException("No readback should occur after a failed upload response.");
    }
}
