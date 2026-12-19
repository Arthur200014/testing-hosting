using System.Net;
using System.Text.RegularExpressions;
using Amazon.S3;
using Amazon.S3.Model;
using TestingHosting.Platform.Classes;

namespace TestingHosting.Platform.MaterialCopy;

// The caller supplies one authenticated client and one pre-provisioned private bucket.
// No endpoint, credentials, policy, URL or ACL can come from the job or asset.
internal sealed partial class S3PrivateMaterialObjectStore : IPrivateMaterialObjectStore
{
    private readonly IAmazonS3 client;
    private readonly string bucket;

    internal S3PrivateMaterialObjectStore(IAmazonS3 client, string bucket)
    {
        this.client = client ?? throw new ArgumentNullException(nameof(client));
        if (bucket is null || !BucketPattern().IsMatch(bucket) || bucket.Contains("..") ||
            IPAddress.TryParse(bucket, out _))
            throw new ArgumentException("Expected a plain private bucket name.", nameof(bucket));
        this.bucket = bucket;
    }

    public async Task<bool> CreateIfAbsentAsync(string key, Stream content, long length, CancellationToken ct)
    {
        ValidateKey(key);
        ArgumentNullException.ThrowIfNull(content);
        if (length is < 1 or > TeacherFileService.MaxFileBytes || !content.CanSeek ||
            content.Position != 0 || content.Length != length)
            throw new ArgumentException("Candidate stream length is invalid.", nameof(length));
        ct.ThrowIfCancellationRequested();

        try
        {
            // No ACL means no public grants. Provider-side block-public and immutability
            // policies are still mandatory deployment gates; this adapter cannot change them.
            var result = await client.PutObjectAsync(new PutObjectRequest
            {
                BucketName = bucket,
                Key = key,
                InputStream = content,
                AutoCloseStream = false,
                ContentType = "application/octet-stream",
                IfNoneMatch = "*"
            }, ct);
            if (result.HttpStatusCode != HttpStatusCode.OK)
                throw new IOException("Private object creation returned an unexpected status.");
            return true;
        }
        catch (AmazonS3Exception ex) when (ex.StatusCode == HttpStatusCode.PreconditionFailed &&
            string.Equals(ex.ErrorCode, "PreconditionFailed", StringComparison.Ordinal))
        {
            // The one expected immutable-write conflict only. 403, 409, network errors and
            // unknown preconditions never become a successful upload or fetch.
            return false;
        }
    }

    public async Task<TResult> ReadAsync<TResult>(string key,
        Func<Stream, CancellationToken, Task<TResult>> read, CancellationToken ct)
    {
        ValidateKey(key);
        ArgumentNullException.ThrowIfNull(read);
        using var result = await client.GetObjectAsync(new GetObjectRequest
        {
            BucketName = bucket, Key = key
        }, ct);
        if (result.HttpStatusCode != HttpStatusCode.OK || result.ResponseStream is null)
            throw new IOException("Private object read returned an unexpected status.");
        return await read(result.ResponseStream, ct);
    }

    private static void ValidateKey(string key)
    {
        if (key is null || !KeyPattern().IsMatch(key))
            throw new ArgumentException("Expected a scoped candidate object key.", nameof(key));
    }

    [GeneratedRegex(@"\A[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]\z", RegexOptions.CultureInvariant)]
    private static partial Regex BucketPattern();

    [GeneratedRegex(@"\Acandidates/v1/[a-f0-9]{32}/[a-f0-9]{32}/[a-f0-9]{64}\z", RegexOptions.CultureInvariant)]
    private static partial Regex KeyPattern();
}
