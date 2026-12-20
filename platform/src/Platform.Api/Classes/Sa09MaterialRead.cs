using System.Net;
using System.Text.Json;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Classes;

// Only the existing authorized material endpoints can opt into this implementation.
public interface IVerifiedTeacherMaterialRead
{
    bool AppliesTo(Guid workspaceId, Guid fileId);
    void RecordServed(Guid workspaceId, Guid fileId, bool fromCopy);
    Task<byte[]?> TryReadAsync(PlatformDbContext db, TeacherFileAsset asset, CancellationToken ct);
}

internal sealed class Sa09MaterialRead(
    IAmazonS3 s3, Guid workspaceId, Guid deploymentId, string origin, string bucket, string region,
    Guid? canaryFileId = null) : IVerifiedTeacherMaterialRead, IDisposable
{
    private const string PrimarySite = "https://arthur200014-testing-hosting-8c4e.twc1.net";
    private const string ObjectOrigin = "https://s3.twcstorage.ru";
    private const string Bucket = "tas-materials-arthur-265727";
    private const string Region = "ru-1";
    private readonly SemaphoreSlim capacity = new(4, 4);
    private int reportedCopy;
    private int reportedLegacy;

    internal static void Register(WebApplicationBuilder builder)
    {
        if (!builder.Environment.IsProduction() ||
            builder.Configuration["BoardPrototype:HostedOrigin"] != PrimarySite ||
            !string.IsNullOrEmpty(builder.Configuration["StagingPilotGate:Origin"]) ||
            builder.Configuration["Sa09MaterialReader:Enabled"] != "true")
            return;

        var binding = builder.Configuration.GetSection("Sa09MaterialProducer");
        var settings = builder.Configuration.GetSection("Sa09MaterialReader");
        if (!Guid.TryParseExact(binding["WorkspaceId"], "D", out var workspace) || workspace == Guid.Empty ||
            !Guid.TryParseExact(binding["DeploymentId"], "D", out var deployment) || deployment == Guid.Empty ||
            binding["ObjectEndpoint"] != ObjectOrigin || binding["Bucket"] != Bucket || binding["Region"] != Region ||
            settings["AccessKey"] is not { Length: >= 3 and <= 128 } access || !access.All(VisibleAscii) ||
            settings["SecretKey"] is not { Length: >= 8 and <= 128 } secret || !secret.All(VisibleAscii))
            return;

        Guid? canary = null;
        if (settings["CanaryFileId"] is { Length: > 0 } raw)
        {
            if (!Guid.TryParseExact(raw, "D", out var file) || file == Guid.Empty) return;
            canary = file;
        }

        // The authorized SDK client is never created at all on a disabled or invalid deployment.
        // Operator supplies separate read-only credentials, not the worker's write credentials.
        builder.Services.AddSingleton<IVerifiedTeacherMaterialRead>(_ => new Sa09MaterialRead(
            new AmazonS3Client(new BasicAWSCredentials(access, secret), new AmazonS3Config
            {
                ServiceURL = ObjectOrigin,
                AuthenticationRegion = Region,
                ForcePathStyle = true,
                Timeout = TimeSpan.FromSeconds(2),
                MaxErrorRetry = 0
            }), workspace, deployment, ObjectOrigin, Bucket, Region, canary));
    }

    private static bool VisibleAscii(char value) => value is >= '!' and <= '~';

    public bool AppliesTo(Guid workspace, Guid file) =>
        workspace != Guid.Empty && workspace == workspaceId && file != Guid.Empty &&
        (canaryFileId is null || file == canaryFileId);

    // Host-only canary proof. Fixed, once-per-process markers; never send object
    // names, URLs, credentials, IDs, or a backend distinction to the download client.
    public void RecordServed(Guid workspace, Guid file, bool fromCopy)
    {
        if (canaryFileId is null || !AppliesTo(workspace, file)) return;
        if (fromCopy && Interlocked.Exchange(ref reportedCopy, 1) == 0)
            Console.WriteLine("SA09_MATERIAL_CANARY_S3_SERVED");
        if (!fromCopy && Interlocked.Exchange(ref reportedLegacy, 1) == 0)
            Console.WriteLine("SA09_MATERIAL_CANARY_LEGACY_SERVED");
    }

    public async Task<byte[]?> TryReadAsync(PlatformDbContext db, TeacherFileAsset asset, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if (!AppliesTo(asset.WorkspaceId, asset.Id) || asset.DeletedAt is not null ||
            asset.SizeBytes is < 1 or > TeacherFileService.MaxFileBytes ||
            asset.Sha256 is not { Length: 64 } digest || !digest.All(char.IsAsciiHexDigit) ||
            !capacity.Wait(0))
            return null;

        using var attempt = CancellationTokenSource.CreateLinkedTokenSource(ct);
        attempt.CancelAfter(TimeSpan.FromSeconds(2));
        try
        {
            var lowerDigest = digest.ToLowerInvariant();
            if (!await HasReceiptAsync(db, asset, lowerDigest, attempt.Token))
                return null;

            // The SQL connection (and all EF readers) has been returned before provider I/O.
            var key = PrivateMaterialCopy.CandidateKey(asset.WorkspaceId, asset.Id, lowerDigest);
            using var response = await s3.GetObjectAsync(new GetObjectRequest
            {
                BucketName = bucket, Key = key
            }, attempt.Token);
            if (response.HttpStatusCode != HttpStatusCode.OK || response.ResponseStream is null)
                return null;

            // A prior worker receipt and a matching key aren't enough: verify every byte
            // against currently authorized metadata before any data is returned to the caller.
            using var bytes = new MemoryStream((int)asset.SizeBytes);
            var verified = await TeacherFileCopyVerifier.VerifyAndCaptureAsync(
                asset, response.ResponseStream, bytes, attempt.Token);
            attempt.Token.ThrowIfCancellationRequested();
            return verified == TeacherFileCopyVerification.Verified ? bytes.ToArray() : null;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return null;
        }
        catch (Exception error) when (!ct.IsCancellationRequested && error is
            NpgsqlException or AmazonServiceException or AmazonClientException or IOException or HttpRequestException)
        {
            // An absent schema, missing object, denied/read outage, or transport problem leaves
            // the authoritative PostgreSQL content path available. Never log request credentials or data.
            return null;
        }
        finally
        {
            capacity.Release();
        }
    }

    private Task<bool> HasReceiptAsync(PlatformDbContext db, TeacherFileAsset asset,
        string digest, CancellationToken ct)
    {
        var idempotencyKey = $"file:{asset.Id:D}:{digest}";
        var payload = JsonSerializer.Serialize(new { fileId = asset.Id, sizeBytes = asset.SizeBytes, sha256 = digest });
        // Only completed exact-version candidate jobs and one current, exact active binding
        // are accepted; the asset, request, and candidate cannot choose another storage target.
        return db.Database.SqlQuery<bool>($"""
            SELECT ((SELECT count(*) = 1 AND coalesce(bool_and(deployment_id = {deploymentId}
                       AND object_origin = {origin} AND object_bucket = {bucket} AND object_region = {region}), false)
                     FROM tas_background_sa09.material_worker_bindings
                     WHERE workspace_id = {workspaceId} AND enabled)
                AND EXISTS (SELECT 1 FROM tas_background_sa09.jobs
                    WHERE workspace_id = {workspaceId} AND kind = 'sa09.material.copy.v1'
                      AND idempotency_key = {idempotencyKey}
                      AND state = 'succeeded' AND payload = CAST({payload} AS jsonb))) AS "Value"
            """).SingleAsync(ct);
    }

    public void Dispose()
    {
        capacity.Dispose();
        s3.Dispose();
    }
}
