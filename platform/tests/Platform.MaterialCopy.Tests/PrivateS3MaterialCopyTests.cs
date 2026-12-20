using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using TestingHosting.Platform.Classes;
using Xunit;

namespace TestingHosting.Platform.MaterialCopy.Tests;

public sealed class PrivateS3MaterialCopyTests
{
    [Fact]
    public async Task TimewebWorkerUsesFixedLengthSignedHttpsPutWithoutStreamingTrailers()
    {
        const string host = "s3.twcstorage.ru";
        const string bucket = "tas-materials-arthur-265727";
        const string key = "candidates/v1/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
        var body = Enumerable.Range(0, 26_409).Select(i => (byte)(i % 251)).ToArray();
        using var lifetime = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        var ct = lifetime.Token;

        var baselineConfig = new AmazonS3Config
        {
            ServiceURL = "https://" + host,
            AuthenticationRegion = "ru-1",
            ForcePathStyle = true,
            MaxErrorRetry = 0
        };
        var baseline = await ObserveTlsPutAsync(baselineConfig, false, host, bucket, key, body, ct);
        Assert.Equal("*", baseline.Headers["If-None-Match"]);
        Assert.StartsWith("STREAMING-", baseline.Headers["x-amz-content-sha256"]);
        Assert.True(baseline.Headers.TryGetValue("Content-Encoding", out var encoding) &&
            encoding.Contains("aws-chunked", StringComparison.OrdinalIgnoreCase));
        Assert.False(body.AsSpan().SequenceEqual(baseline.Body));

        var config = S3PrivateMaterialObjectStore.WorkerClientConfig("https://" + host, bucket, "ru-1", out var fixedPut);
        Assert.True(fixedPut);
        Assert.Equal(RequestChecksumCalculation.WHEN_REQUIRED, config.RequestChecksumCalculation);
        var observed = await ObserveTlsPutAsync(config, fixedPut, host, bucket, key, body, ct);
        // The SDK's operation marker is signed normally and is unchanged by the wire profile.
        Assert.Equal($"PUT /{bucket}/{key}?x-id=PutObject HTTP/1.1", observed.RequestLine);
        Assert.Equal(baseline.RequestLine, observed.RequestLine);
        Assert.Equal("*", observed.Headers["If-None-Match"]);
        Assert.Equal(body.Length, int.Parse(observed.Headers["Content-Length"]));
        Assert.Equal(body, observed.Body);
        Assert.StartsWith("AWS4-HMAC-SHA256 ", observed.Headers["Authorization"]);
        Assert.True(observed.Headers["Authorization"].Contains("/ru-1/s3/aws4_request", StringComparison.Ordinal));
        var digest = Convert.ToHexString(SHA256.HashData(body)).ToLowerInvariant();
        Assert.Equal(digest, observed.Headers["x-amz-content-sha256"]);
        Assert.False(observed.Headers.ContainsKey("Transfer-Encoding"));
        Assert.False(observed.Headers.ContainsKey("x-amz-trailer"));
        Assert.False(observed.Headers.ContainsKey("x-amz-decoded-content-length"));
        Assert.DoesNotContain(observed.Headers.Keys, h => h.StartsWith("x-amz-checksum-", StringComparison.OrdinalIgnoreCase));
        Assert.False(observed.Headers.TryGetValue("Content-Encoding", out var fixedEncoding) &&
            fixedEncoding.Contains("aws-chunked", StringComparison.OrdinalIgnoreCase));
    }

    [Theory]
    [InlineData("https://s3.other.invalid", "tas-materials-arthur-265727", "ru-1")]
    [InlineData("http://s3.twcstorage.ru", "tas-materials-arthur-265727", "ru-1")]
    [InlineData("https://s3.twcstorage.ru", "other-bucket", "ru-1")]
    [InlineData("https://s3.twcstorage.ru", "tas-materials-arthur-265727", "us-east-1")]
    public void WorkerDoesNotUseTheTimewebProfileForOtherDestinations(string endpoint, string bucket, string region)
    {
        _ = S3PrivateMaterialObjectStore.WorkerClientConfig(endpoint, bucket, region, out var fixedPut);
        Assert.False(fixedPut);
    }

    private sealed record WirePut(string RequestLine, Dictionary<string, string> Headers, byte[] Body);

    private static async Task<WirePut> ObserveTlsPutAsync(AmazonS3Config config, bool fixedPut, string host,
        string bucket, string key, byte[] body, CancellationToken ct)
    {
        // Dummy TLS listener only. Even though the SDK signs for the exact configured host,
        // ConnectCallback below has no DNS or provider network path and sends only to loopback.
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        using var rsa = RSA.Create(2048);
        var certificateRequest = new CertificateRequest($"CN={host}", rsa, HashAlgorithmName.SHA256,
            RSASignaturePadding.Pkcs1);
        var san = new SubjectAlternativeNameBuilder();
        san.AddDnsName(host);
        certificateRequest.CertificateExtensions.Add(san.Build());
        using var certificate = certificateRequest.CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-1),
            DateTimeOffset.UtcNow.AddMinutes(10));
        config.HttpClientFactory = new LoopbackTlsClientFactory((IPEndPoint)listener.LocalEndpoint, host, certificate.RawData);
        using var client = new AmazonS3Client(new BasicAWSCredentials("sa09-test-only-key", "sa09-loopback-credential-only"), config);
        using var data = new MemoryStream(body, writable: false);
        var wire = AcceptTlsPutAsync(listener, certificate, ct);
        var sent = new S3PrivateMaterialObjectStore(client, bucket, fixedPut).CreateIfAbsentAsync(key, data, body.Length, ct);
        await Task.WhenAll(sent, wire);
        Assert.True(await sent);
        return await wire;
    }

    private sealed class LoopbackTlsClientFactory(IPEndPoint target, string host, byte[] pinnedCertificate) : HttpClientFactory
    {
        public override bool UseSDKHttpClientCaching(IClientConfig clientConfig) => false;

        public override HttpClient CreateHttpClient(IClientConfig clientConfig) => new(new SocketsHttpHandler
        {
            UseProxy = false,
            AllowAutoRedirect = false,
            SslOptions = new SslClientAuthenticationOptions
            {
                RemoteCertificateValidationCallback = (_, peer, _, errors) =>
                    (errors & ~SslPolicyErrors.RemoteCertificateChainErrors) == SslPolicyErrors.None &&
                    peer is not null && peer.GetRawCertData().AsSpan().SequenceEqual(pinnedCertificate)
            },
            ConnectCallback = async (context, token) =>
            {
                if (context.DnsEndPoint.Port != 443 || context.DnsEndPoint.Host != host || !IPAddress.IsLoopback(target.Address))
                    throw new InvalidOperationException("The private S3 wire fixture may only connect to its own loopback listener.");
                var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
                try
                {
                    await socket.ConnectAsync(target, token);
                    return new NetworkStream(socket, ownsSocket: true);
                }
                catch
                {
                    socket.Dispose();
                    throw;
                }
            }
        });
    }

    private static async Task<WirePut> AcceptTlsPutAsync(TcpListener listener, X509Certificate2 certificate, CancellationToken ct)
    {
        using var socket = await listener.AcceptTcpClientAsync(ct);
        using var tls = new SslStream(socket.GetStream(), leaveInnerStreamOpen: false);
        await tls.AuthenticateAsServerAsync(new SslServerAuthenticationOptions { ServerCertificate = certificate }, ct);
        var rawHead = new byte[16 * 1024];
        var length = 0;
        while (length < rawHead.Length)
        {
            await tls.ReadExactlyAsync(rawHead.AsMemory(length, 1), ct);
            if (++length >= 4 && rawHead.AsSpan(length - 4, 4).SequenceEqual("\r\n\r\n"u8)) break;
        }
        var lines = Encoding.ASCII.GetString(rawHead, 0, length).Split("\r\n");
        var headers = lines.Skip(1).Where(line => line.Length != 0).Select(line => line.Split(':', 2))
            .ToDictionary(header => header[0], header => header[1].Trim(), StringComparer.OrdinalIgnoreCase);
        if (!headers.TryGetValue("Content-Length", out var lengthText) ||
            !int.TryParse(lengthText, out var encodedLength) || encodedLength is < 1 or > 100_000)
            throw new InvalidOperationException("The SDK did not declare a bounded wire body length.");
        if (headers.TryGetValue("Expect", out var expect) && expect.Equals("100-continue", StringComparison.OrdinalIgnoreCase))
            await tls.WriteAsync("HTTP/1.1 100 Continue\r\n\r\n"u8.ToArray(), ct);
        var body = new byte[encodedLength];
        await tls.ReadExactlyAsync(body, ct);
        await tls.WriteAsync("HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"u8.ToArray(), ct);
        await tls.FlushAsync(ct);
        return new(lines[0], headers, body);
    }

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
