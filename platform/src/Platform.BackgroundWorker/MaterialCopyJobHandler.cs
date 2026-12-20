using System.Net;
using System.Text.Json;
using Amazon.Runtime;
using Amazon.S3;
using Npgsql;
using TestingHosting.Platform.BackgroundJobs;
using TestingHosting.Platform.Classes;

namespace TestingHosting.Platform.BackgroundWorker;

// Only this typed reference crosses the queue boundary. It carries no path, object target, or raw file.
internal sealed record MaterialCopyReference(Guid FileId, long SizeBytes, string Sha256)
{
    public static bool TryParse(string json, out MaterialCopyReference? reference)
    {
        reference = null;
        using var doc = JsonDocument.Parse(json, new JsonDocumentOptions { MaxDepth = 2 });
        var root = doc.RootElement;
        if (root.ValueKind != JsonValueKind.Object || root.EnumerateObject().Count() != 3 ||
            !root.TryGetProperty("fileId", out var fileId) || fileId.ValueKind != JsonValueKind.String ||
            !Guid.TryParseExact(fileId.GetString(), "D", out var id) || id == Guid.Empty ||
            !root.TryGetProperty("sizeBytes", out var sizeBytes) || sizeBytes.ValueKind != JsonValueKind.Number ||
            !sizeBytes.TryGetInt64(out var length) || length is < 1 or > TeacherFileService.MaxFileBytes ||
            !root.TryGetProperty("sha256", out var sha256) || sha256.ValueKind != JsonValueKind.String ||
            sha256.GetString() is not { Length: 64 } digest || !digest.All(char.IsAsciiHexDigit))
            return false;
        reference = new(id, length, digest.ToUpperInvariant());
        return true;
    }
}

internal sealed record MaterialCopySource(TeacherFileAsset Asset, byte[] Bytes);

internal sealed class PostgresMaterialCopySource(NpgsqlDataSource dataSource, bool scopedProduction = false)
{
    internal async Task<MaterialCopySource?> ReadAsync(
        Guid workspaceId, MaterialCopyReference expected, CancellationToken ct)
    {
        // Metadata and bytes come from the same authorized workspace/asset version and snapshot.
        // The size condition ensures no overlong blob can be allocated even with inconsistent legacy data.
        // In the primary deployment the runtime role can read only the tenant-bound
        // security-barrier view, not the underlying ordinary material tables.
        await using var command = dataSource.CreateCommand(scopedProduction ? """
            SELECT "ContentType", "Bytes" FROM tas_background_sa09.material_copy_source
            WHERE "WorkspaceId" = @workspace AND "Id" = @file
              AND "SizeBytes" = @length AND octet_length("Bytes") = @length
              AND upper("Sha256") = @digest
            """ : """
            SELECT f."ContentType", c."Bytes"
            FROM platform."TeacherFileAssets" f
            JOIN platform."TeacherFileContents" c
              ON c."WorkspaceId" = f."WorkspaceId" AND c."FileId" = f."Id"
            WHERE f."WorkspaceId" = @workspace AND f."Id" = @file AND f."DeletedAt" IS NULL
              AND f."SizeBytes" = @length AND octet_length(c."Bytes") = @length
              AND upper(f."Sha256") = @digest
            """);
        command.Parameters.AddWithValue("workspace", workspaceId);
        command.Parameters.AddWithValue("file", expected.FileId);
        command.Parameters.AddWithValue("length", expected.SizeBytes);
        command.Parameters.AddWithValue("digest", expected.Sha256);
        await using var reader = await command.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return null;
        return new(new TeacherFileAsset
        {
            Id = expected.FileId,
            WorkspaceId = workspaceId,
            FileName = "",
            ContentType = reader.GetString(0),
            SizeBytes = expected.SizeBytes,
            Sha256 = expected.Sha256
        }, reader.GetFieldValue<byte[]>(1));
    }
}

internal sealed class MaterialCopyJobHandler(Guid workspaceId, PostgresMaterialCopySource source, PrivateMaterialCopy copy)
    : IBackgroundJobHandler
{
    internal const string JobKind = "sa09.material.copy.v1";
    private static readonly TimeSpan AttemptLimit = TimeSpan.FromSeconds(25);
    public string Kind => JobKind;

    public async Task<BackgroundJobHandlerResult> ExecuteAsync(BackgroundJobLease job, CancellationToken ct)
    {
        if (job.WorkspaceId != workspaceId)
        {
            WorkerEvents.MaterialFailure("job", "scope_rejected");
            return BackgroundJobHandlerResult.Failed;
        }
        MaterialCopyReference? reference;
        try
        {
            if (!MaterialCopyReference.TryParse(job.PayloadJson, out reference))
            {
                WorkerEvents.MaterialFailure("job", "invalid_payload");
                return BackgroundJobHandlerResult.Failed;
            }
        }
        catch (JsonException)
        {
            WorkerEvents.MaterialFailure("job", "invalid_payload");
            return BackgroundJobHandlerResult.Failed;
        }
        WorkerEvents.Started(job.Generation);

        using var attempt = CancellationTokenSource.CreateLinkedTokenSource(ct);
        attempt.CancelAfter(AttemptLimit);
        var phase = "source";
        try
        {
            var snapshot = await source.ReadAsync(workspaceId, reference!, attempt.Token);
            if (snapshot is null)
            {
                WorkerEvents.MaterialFailure(phase, "source_missing_or_changed");
                return BackgroundJobHandlerResult.Failed;
            }

            // ReadAsync already returned the database connection. No SQL row lock or transaction is
            // retained while contacting the private provider. The candidate never changes a live pointer.
            using var bytes = new MemoryStream(snapshot.Bytes, writable: false);
            var receipt = await copy.CopyAndVerifyAsync(workspaceId, snapshot.Asset, bytes, attempt.Token,
                operation => phase = operation == PrivateMaterialCopyPhase.Create ? "s3_create" : "s3_read_back");
            ct.ThrowIfCancellationRequested();
            if (receipt.Status != PrivateMaterialCopyStatus.Verified)
            {
                WorkerEvents.MaterialFailure(phase, receipt.Status switch
                {
                    PrivateMaterialCopyStatus.DestinationRejected => "read_back_integrity_mismatch",
                    PrivateMaterialCopyStatus.ScopeDenied => "scope_rejected",
                    _ => "source_integrity_or_format_rejected"
                });
                return BackgroundJobHandlerResult.Failed;
            }
            if (attempt.IsCancellationRequested)
            {
                WorkerEvents.MaterialFailure(phase, "attempt_timeout");
                return BackgroundJobHandlerResult.Retry;
            }
            WorkerEvents.Emit(receipt.Created ? "candidate_created" : "candidate_reverified");
            return BackgroundJobHandlerResult.Succeeded;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested && attempt.IsCancellationRequested)
        {
            WorkerEvents.MaterialFailure(phase, "attempt_timeout");
            return BackgroundJobHandlerResult.Retry;
        }
        catch (NpgsqlException error) when (!ct.IsCancellationRequested)
        {
            WorkerEvents.MaterialFailure(phase, error is PostgresException { SqlState: "42501" }
                ? "database_permission_rejected" : error.IsTransient ? "database_transient" : "database_rejected");
            return error.IsTransient ? BackgroundJobHandlerResult.Retry : BackgroundJobHandlerResult.Failed;
        }
        catch (AmazonS3Exception error) when (!ct.IsCancellationRequested)
        {
            var statusCode = (int)error.StatusCode;
            var category = error.ErrorCode switch
            {
                "InvalidAccessKeyId" or "InvalidToken" or "ExpiredToken" => "credentials_rejected",
                "SignatureDoesNotMatch" or "AuthorizationHeaderMalformed" => "signature_rejected",
                "AccessDenied" => "access_denied",
                "NoSuchBucket" => "bucket_missing",
                "NoSuchKey" => "object_missing",
                "NotImplemented" or "UnsupportedOperation" => "operation_unsupported",
                "InvalidRequest" or "InvalidArgument" => "request_rejected",
                "ConditionalRequestConflict" => "conditional_write_conflict",
                _ => "provider_response"
            };
            WorkerEvents.MaterialFailure(phase, category, statusCode is >= 100 and <= 599 ? statusCode : null);
            return error.StatusCode is HttpStatusCode.RequestTimeout or HttpStatusCode.TooManyRequests ||
                   statusCode is >= 500 and <= 599 ||
                   error.StatusCode == HttpStatusCode.Conflict && string.Equals(error.ErrorCode,
                       "ConditionalRequestConflict", StringComparison.Ordinal) ||
                   error.InnerException is HttpRequestException inner && IsTransientTransport(inner)
                ? BackgroundJobHandlerResult.Retry : BackgroundJobHandlerResult.Failed;
        }
        catch (HttpRequestException error) when (!ct.IsCancellationRequested)
        {
            WorkerEvents.MaterialFailure(phase, "provider_transport");
            return IsTransientTransport(error) ? BackgroundJobHandlerResult.Retry : BackgroundJobHandlerResult.Failed;
        }
        catch (Exception error) when (!ct.IsCancellationRequested && error is AmazonClientException or IOException)
        {
            WorkerEvents.MaterialFailure(phase, "provider_io_rejected");
            return BackgroundJobHandlerResult.Failed;
        }
    }
    private static bool IsTransientTransport(HttpRequestException error) =>
        error.HttpRequestError is HttpRequestError.ConnectionError or HttpRequestError.ResponseEnded;
}
