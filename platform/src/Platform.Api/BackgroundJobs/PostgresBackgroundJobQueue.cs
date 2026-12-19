using System.Data;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;
using NpgsqlTypes;

namespace TestingHosting.Platform.BackgroundJobs;

internal enum BackgroundJobEnqueueDisposition { Created, Existing, Conflict }
internal sealed record BackgroundJobEnqueueResult(Guid JobId, BackgroundJobEnqueueDisposition Disposition);
internal sealed record BackgroundJobLease(
    Guid WorkspaceId, Guid JobId, string Kind, string PayloadJson, int Generation, DateTime ExpiresAtUtc);

// Unregistered foundation: no startup DDL, service registration, HTTP endpoints, or background processing.
// An attempt number is a fencing generation for queue state, not an exactly-once handler guarantee.
// Future handlers must make their side effects idempotent and transactional where appropriate.
internal sealed partial class PostgresBackgroundJobQueue(NpgsqlDataSource dataSource) : IBackgroundJobQueue
{
    internal const int MaxPayloadBytes = 16 * 1024;
    internal const int MaxClaimKinds = 32;
    internal static readonly TimeSpan MaxLease = TimeSpan.FromMinutes(15);
    private static readonly TimeSpan MaxRetry = TimeSpan.FromHours(24);

    public async Task<BackgroundJobEnqueueResult> EnqueueAsync(
        Guid workspaceId,
        string kind,
        string idempotencyKey,
        string payloadJson,
        int maxAttempts,
        CancellationToken ct = default)
    {
        ValidateEnqueue(workspaceId, kind, idempotencyKey, payloadJson, maxAttempts);
        await using var connection = await dataSource.OpenConnectionAsync(ct);
        return await EnqueueCoreAsync(connection, null, workspaceId, kind, idempotencyKey, payloadJson, maxAttempts, ct);
    }

    // The caller owns authorization, domain idempotency, and commit/rollback. Do not commit domain changes on Conflict.
    // The job is only durable once this transaction commits; an Existing result only deduplicates the queue row.
    internal static async Task<BackgroundJobEnqueueResult> EnqueueInTransactionAsync(
        NpgsqlTransaction transaction,
        Guid workspaceId,
        string kind,
        string idempotencyKey,
        string payloadJson,
        int maxAttempts,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(transaction);
        ValidateEnqueue(workspaceId, kind, idempotencyKey, payloadJson, maxAttempts);

        // Npgsql's IsolationLevel getter also rejects completed/disposed transactions. Never fall back to autocommit.
        if (transaction.IsolationLevel != IsolationLevel.ReadCommitted)
            throw new ArgumentException("Queue enqueue requires a READ COMMITTED transaction.", nameof(transaction));
        var connection = transaction.Connection ?? throw new InvalidOperationException("The transaction has no connection.");
        if (connection.State != ConnectionState.Open)
            throw new InvalidOperationException("The transaction connection is not open.");

        return await EnqueueCoreAsync(connection, transaction, workspaceId, kind, idempotencyKey, payloadJson, maxAttempts, ct);
    }

    // The product upload path may enqueue only for an explicitly bound workspace.
    // The producer has no S3 credentials, and never performs provider I/O in this transaction.
    internal static async Task<bool> EnqueueMaterialCopyInTransactionAsync(
        NpgsqlTransaction transaction, Guid workspaceId, Guid deploymentId,
        Guid fileId, long sizeBytes, string sha256, string origin, string bucket, string region,
        CancellationToken ct = default)
    {
        if (deploymentId == Guid.Empty || workspaceId == Guid.Empty || fileId == Guid.Empty ||
            sizeBytes is < 1 or > 5 * 1024 * 1024 ||
            sha256.Length != 64 || !sha256.All(char.IsAsciiHexDigit) ||
            string.IsNullOrWhiteSpace(origin) || string.IsNullOrWhiteSpace(bucket) || string.IsNullOrWhiteSpace(region))
            return false;
        // A queue is workspace scoped, not deployment scoped. Reject ambiguous active bindings.
        await using var check = new NpgsqlCommand("""
            SELECT count(*) = 1 AND coalesce(bool_and(deployment_id = @deployment
                AND object_origin = @origin AND object_bucket = @bucket AND object_region = @region), false)
            FROM tas_background_sa09.material_worker_bindings
            WHERE workspace_id = @workspace AND enabled
            """, transaction.Connection, transaction);
        check.Parameters.AddWithValue("deployment", deploymentId);
        check.Parameters.AddWithValue("workspace", workspaceId);
        check.Parameters.AddWithValue("origin", origin);
        check.Parameters.AddWithValue("bucket", bucket);
        check.Parameters.AddWithValue("region", region);
        if (await check.ExecuteScalarAsync(ct) is not true) return false;
        var digest = sha256.ToLowerInvariant();
        var result = await EnqueueInTransactionAsync(transaction, workspaceId, "sa09.material.copy.v1",
            $"file:{fileId:D}:{digest}", JsonSerializer.Serialize(new { fileId, sizeBytes, sha256 = digest }), 5, ct);
        return result.Disposition != BackgroundJobEnqueueDisposition.Conflict;
    }

    private static void ValidateEnqueue(Guid workspaceId, string kind, string idempotencyKey, string payloadJson, int maxAttempts)
    {
        RequireId(workspaceId, nameof(workspaceId));
        ArgumentNullException.ThrowIfNull(kind);
        ArgumentNullException.ThrowIfNull(idempotencyKey);
        ArgumentNullException.ThrowIfNull(payloadJson);
        if (!IsValidKind(kind)) throw new ArgumentException("Invalid job kind.", nameof(kind));
        if (!IdempotencyPattern().IsMatch(idempotencyKey))
            throw new ArgumentException("Invalid idempotency key.", nameof(idempotencyKey));
        if (maxAttempts is < 1 or > 10) throw new ArgumentOutOfRangeException(nameof(maxAttempts));
        if (payloadJson.Length > MaxPayloadBytes || Encoding.UTF8.GetByteCount(payloadJson) > MaxPayloadBytes)
            throw new ArgumentException("Job payload exceeds its byte limit.", nameof(payloadJson));
        using (var doc = JsonDocument.Parse(payloadJson, new JsonDocumentOptions { MaxDepth = 32 }))
            if (doc.RootElement.ValueKind != JsonValueKind.Object)
                throw new ArgumentException("Job payload must be a JSON object.", nameof(payloadJson));
    }

    private static async Task<BackgroundJobEnqueueResult> EnqueueCoreAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction? transaction,
        Guid workspaceId,
        string kind,
        string idempotencyKey,
        string payloadJson,
        int maxAttempts,
        CancellationToken ct)
    {
        var newId = Guid.NewGuid();
        await using (var insert = new NpgsqlCommand("""
            INSERT INTO tas_background_sa09.jobs (workspace_id, job_id, kind, idempotency_key, payload, max_attempts)
            VALUES (@workspace, @id, @kind, @key, CAST(@payload AS jsonb), @attempts)
            ON CONFLICT (workspace_id, idempotency_key) DO NOTHING
            RETURNING job_id
            """, connection, transaction))
        {
            SetEnqueueParameters(insert, workspaceId, kind, idempotencyKey, payloadJson, maxAttempts);
            insert.Parameters.AddWithValue("id", newId);
            if (await insert.ExecuteScalarAsync(ct) is Guid insertedId)
                return new(insertedId, BackgroundJobEnqueueDisposition.Created);
        }

        // A separate READ COMMITTED statement can see the concurrent row that an INSERT waited for.
        // Payload, kind and max-attempts are immutable; the queue never deletes rows or rewrites their definition.
        await using var lookup = new NpgsqlCommand("""
            SELECT job_id, kind = @kind AND payload = CAST(@payload AS jsonb) AND max_attempts = @attempts
            FROM tas_background_sa09.jobs WHERE workspace_id = @workspace AND idempotency_key = @key
            """, connection, transaction);
        SetEnqueueParameters(lookup, workspaceId, kind, idempotencyKey, payloadJson, maxAttempts);
        await using var reader = await lookup.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) throw new InvalidOperationException("The existing job was not found.");
        return reader.GetBoolean(1)
            ? new(reader.GetGuid(0), BackgroundJobEnqueueDisposition.Existing)
            : new(Guid.Empty, BackgroundJobEnqueueDisposition.Conflict);
    }

    public Task<BackgroundJobLease?> ClaimAsync(Guid workspaceId, TimeSpan leaseDuration, CancellationToken ct = default) =>
        ClaimCoreAsync(workspaceId, null, leaseDuration, ct);

    public Task<BackgroundJobLease?> ClaimAsync(Guid workspaceId, IReadOnlyCollection<string> supportedKinds,
        TimeSpan leaseDuration, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(supportedKinds);
        var kinds = supportedKinds.Take(MaxClaimKinds + 1).ToArray();
        if (kinds.Length is < 1 or > MaxClaimKinds || kinds.Any(kind => !IsValidKind(kind)))
            throw new ArgumentException("Expected a bounded, nonempty set of valid job kinds.", nameof(supportedKinds));
        return ClaimCoreAsync(workspaceId, kinds, leaseDuration, ct);
    }

    private async Task<BackgroundJobLease?> ClaimCoreAsync(
        Guid workspaceId, string[]? kinds, TimeSpan leaseDuration, CancellationToken ct)
    {
        RequireId(workspaceId, nameof(workspaceId));
        RequireDelay(leaseDuration, MaxLease, allowZero: false, nameof(leaseDuration));
        await using var command = dataSource.CreateCommand("""
            WITH expired AS MATERIALIZED (
                SELECT job_id FROM tas_background_sa09.jobs
                WHERE workspace_id = @workspace AND state = 'running'
                  AND (@kinds IS NULL OR kind = ANY(@kinds))
                  AND attempts = max_attempts AND lease_expires_at <= statement_timestamp()
                ORDER BY lease_expires_at, job_id
                LIMIT 32
                FOR UPDATE SKIP LOCKED
            ), sweep AS (
                UPDATE tas_background_sa09.jobs j
                SET state = 'dead', lease_expires_at = NULL, finished_at = clock_timestamp()
                FROM expired WHERE j.workspace_id = @workspace AND j.job_id = expired.job_id
            ), next_job AS MATERIALIZED (
                SELECT job_id FROM tas_background_sa09.jobs
                WHERE workspace_id = @workspace AND (@kinds IS NULL OR kind = ANY(@kinds))
                  AND ((state = 'queued' AND available_at <= statement_timestamp())
                    OR (state = 'running' AND attempts < max_attempts AND lease_expires_at <= statement_timestamp()))
                ORDER BY CASE WHEN state = 'running' THEN lease_expires_at ELSE available_at END, job_id
                LIMIT 1
                FOR UPDATE SKIP LOCKED
            )
            UPDATE tas_background_sa09.jobs j
            SET state = 'running', attempts = j.attempts + 1, lease_expires_at = clock_timestamp() + @duration
            FROM next_job WHERE j.workspace_id = @workspace AND j.job_id = next_job.job_id
            RETURNING j.job_id, j.kind, j.payload::text, j.attempts, j.lease_expires_at
            """);
        command.Parameters.AddWithValue("workspace", workspaceId);
        command.Parameters.AddWithValue("duration", leaseDuration);
        command.Parameters.AddWithValue("kinds", NpgsqlDbType.Array | NpgsqlDbType.Text, (object?)kinds ?? DBNull.Value);
        await using var reader = await command.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return null;
        return new(workspaceId, reader.GetGuid(0), reader.GetString(1), reader.GetString(2),
            reader.GetInt32(3), reader.GetDateTime(4));
    }

    public Task<bool> RenewAsync(BackgroundJobLease lease, TimeSpan leaseDuration, CancellationToken ct = default)
    {
        RequireDelay(leaseDuration, MaxLease, allowZero: false, nameof(leaseDuration));
        return TransitionAsync(lease, "renew", leaseDuration, ct);
    }

    public Task<bool> CompleteAsync(BackgroundJobLease lease, CancellationToken ct = default) =>
        TransitionAsync(lease, "complete", TimeSpan.Zero, ct);

    public Task<bool> RetryAsync(BackgroundJobLease lease, TimeSpan delay, CancellationToken ct = default)
    {
        RequireDelay(delay, MaxRetry, allowZero: true, nameof(delay));
        return TransitionAsync(lease, "retry", delay, ct);
    }

    public Task<bool> FailAsync(BackgroundJobLease lease, CancellationToken ct = default) =>
        TransitionAsync(lease, "fail", TimeSpan.Zero, ct);

    public async Task<bool> CancelAsync(Guid workspaceId, Guid jobId, CancellationToken ct = default)
    {
        RequireId(workspaceId, nameof(workspaceId));
        RequireId(jobId, nameof(jobId));
        await using var command = dataSource.CreateCommand("""
            UPDATE tas_background_sa09.jobs SET state = 'cancelled', lease_expires_at = NULL, finished_at = clock_timestamp()
            WHERE workspace_id = @workspace AND job_id = @id AND state IN ('queued', 'running')
            """);
        command.Parameters.AddWithValue("workspace", workspaceId);
        command.Parameters.AddWithValue("id", jobId);
        return await command.ExecuteNonQueryAsync(ct) == 1;
    }

    private async Task<bool> TransitionAsync(
        BackgroundJobLease lease, string action, TimeSpan duration, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(lease);
        RequireId(lease.WorkspaceId, nameof(lease.WorkspaceId));
        RequireId(lease.JobId, nameof(lease.JobId));
        if (lease.Generation is < 1 or > 10) throw new ArgumentOutOfRangeException(nameof(lease));
        await using var command = dataSource.CreateCommand("""
            WITH locked AS MATERIALIZED (
                SELECT job_id, lease_expires_at FROM tas_background_sa09.jobs
                WHERE workspace_id = @workspace AND job_id = @id AND state = 'running' AND attempts = @generation
                FOR UPDATE
            ), active AS MATERIALIZED (
                -- Test wall-clock expiry after acquiring the lock, not when a waiting command started.
                SELECT job_id FROM locked WHERE lease_expires_at > clock_timestamp()
            )
            UPDATE tas_background_sa09.jobs j
            SET state = CASE
                    WHEN @action = 'renew' THEN 'running'
                    WHEN @action = 'complete' THEN 'succeeded'
                    WHEN @action = 'fail' OR j.attempts = j.max_attempts THEN 'dead'
                    ELSE 'queued' END,
                available_at = CASE WHEN @action = 'retry' AND j.attempts < j.max_attempts
                    THEN clock_timestamp() + @duration ELSE j.available_at END,
                lease_expires_at = CASE WHEN @action = 'renew'
                    THEN GREATEST(j.lease_expires_at, clock_timestamp() + @duration) ELSE NULL END,
                finished_at = CASE WHEN @action IN ('complete', 'fail') OR (@action = 'retry' AND j.attempts = j.max_attempts)
                    THEN clock_timestamp() ELSE NULL END
            FROM active WHERE j.workspace_id = @workspace AND j.job_id = active.job_id
            """);
        command.Parameters.AddWithValue("workspace", lease.WorkspaceId);
        command.Parameters.AddWithValue("id", lease.JobId);
        command.Parameters.AddWithValue("generation", lease.Generation);
        command.Parameters.AddWithValue("action", action);
        command.Parameters.AddWithValue("duration", duration);
        return await command.ExecuteNonQueryAsync(ct) == 1;
    }

    private static void SetEnqueueParameters(
        NpgsqlCommand command, Guid workspaceId, string kind, string key, string payload, int maxAttempts)
    {
        command.Parameters.AddWithValue("workspace", workspaceId);
        command.Parameters.AddWithValue("kind", kind);
        command.Parameters.AddWithValue("key", key);
        command.Parameters.AddWithValue("payload", payload);
        command.Parameters.AddWithValue("attempts", maxAttempts);
    }

    private static void RequireId(Guid value, string name)
    {
        if (value == Guid.Empty) throw new ArgumentException("A nonempty ID is required.", name);
    }

    private static void RequireDelay(TimeSpan value, TimeSpan max, bool allowZero, string name)
    {
        if (value < (allowZero ? TimeSpan.Zero : TimeSpan.FromMilliseconds(1)) || value > max)
            throw new ArgumentOutOfRangeException(name);
    }

    internal static bool IsValidKind(string? value) => value is not null && KindPattern().IsMatch(value);

    [GeneratedRegex(@"\A[a-z][a-z0-9._-]{0,63}\z", RegexOptions.CultureInvariant)]
    private static partial Regex KindPattern();

    [GeneratedRegex(@"\A[A-Za-z0-9._:-]{1,128}\z", RegexOptions.CultureInvariant)]
    private static partial Regex IdempotencyPattern();
}
