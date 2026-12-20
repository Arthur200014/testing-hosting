using System.Data;
using System.Diagnostics;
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
    // Only the explicit owner console command calls this. The ordinary startup never
    // creates a schema, migrates existing assets or enables a worker.
    internal static async Task ProvisionMainMaterialsAsync(IHostEnvironment environment, IConfiguration config,
        CancellationToken ct = default)
    {
        const string worker = "tas_material_runtime";
        const string mainOrigin = "https://arthur200014-testing-hosting-8c4e.twc1.net";
        var section = config.GetSection("Sa09MaterialProducer");
        if (!environment.IsProduction() || config["BoardPrototype:HostedOrigin"] != mainOrigin ||
            !string.IsNullOrEmpty(config["StagingPilotGate:Origin"]) ||
            !string.Equals(section["Enabled"], "false", StringComparison.Ordinal) ||
            !string.Equals(config["Sa09MaterialWorker:Enabled"], "false", StringComparison.Ordinal) ||
            !Guid.TryParseExact(section["WorkspaceId"], "D", out var workspace) || workspace == Guid.Empty ||
            !Guid.TryParseExact(section["DeploymentId"], "D", out var deployment) || deployment == Guid.Empty ||
            section["ObjectEndpoint"] != "https://s3.twcstorage.ru" ||
            section["Bucket"] != "tas-materials-arthur-265727" || section["Region"] != "ru-1")
            throw new InvalidOperationException("SA09_PRODUCTION_CONFIG_REJECTED");
        var connection = new NpgsqlConnectionStringBuilder(
            TestingHosting.Platform.Configuration.StartupConfiguration.GetConnectionString(config));
        if (connection.Username == worker || string.IsNullOrWhiteSpace(connection.Database) ||
            config["Sa09Provisioning:ExpectedDatabase"] != connection.Database)
            throw new InvalidOperationException("SA09_PRODUCTION_DATABASE_REJECTED");
        connection.IncludeErrorDetail = false;
        connection.Pooling = false;
        await using var db = new NpgsqlConnection(connection.ConnectionString);
        await db.OpenAsync(ct);
        await using var tx = await db.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await using (var guard = new NpgsqlCommand("""
            SELECT current_database() = @database AND current_user = @owner
                AND current_user = session_user AND current_user <> @worker
                AND EXISTS (SELECT FROM platform."Workspaces" WHERE "Id" = @workspace)
                AND to_regnamespace('tas_background_sa09') IS NULL
                AND EXISTS (SELECT FROM pg_roles WHERE rolname = @worker AND rolcanlogin AND NOT rolsuper
                    AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls)
                AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member = to_regrole(@worker))
            """, db, tx))
        {
            guard.Parameters.AddWithValue("database", connection.Database!);
            guard.Parameters.AddWithValue("owner", connection.Username!);
            guard.Parameters.AddWithValue("workspace", workspace);
            guard.Parameters.AddWithValue("worker", worker);
            if (await guard.ExecuteScalarAsync(ct) is not true)
                throw new InvalidOperationException("SA09_PRODUCTION_ROLE_OR_SCHEMA_REJECTED");
        }
        // Reject a worker which already has access to ordinary tenant data.
        await using (var privilege = new NpgsqlCommand("""
            SELECT NOT EXISTS (
                SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'platform' AND c.relkind IN ('r','p','v','m')
                  AND (has_any_column_privilege(@worker, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
                    OR has_table_privilege(@worker, c.oid, 'DELETE,TRUNCATE,TRIGGER'))
            ) AND NOT has_schema_privilege(@worker, 'platform', 'CREATE')
              AND NOT has_schema_privilege(@worker, 'public', 'CREATE')
              AND NOT has_database_privilege(@worker, current_database(), 'CREATE')
            """, db, tx))
        {
            privilege.Parameters.AddWithValue("worker", worker);
            if (await privilege.ExecuteScalarAsync(ct) is not true)
                throw new InvalidOperationException("SA09_PRODUCTION_WORKER_RIGHTS_REJECTED");
        }
        await using (var ddl = new NpgsqlCommand(MainMaterialSchemaSql(workspace), db, tx))
            await ddl.ExecuteNonQueryAsync(ct);
        await using (var bind = new NpgsqlCommand("""
            INSERT INTO tas_background_sa09.material_worker_bindings
                (deployment_id, workspace_id, object_origin, object_bucket, object_region, enabled)
            VALUES (@deployment, @workspace, 'https://s3.twcstorage.ru', 'tas-materials-arthur-265727', 'ru-1', true)
            """, db, tx))
        {
            bind.Parameters.AddWithValue("deployment", deployment);
            bind.Parameters.AddWithValue("workspace", workspace);
            await bind.ExecuteNonQueryAsync(ct);
        }
        await tx.CommitAsync(ct);
    }

    // Only a parsed, nonempty UUID is interpolated; the predetermined worker role
    // gets a fixed tenant view and RLS-fenced queue instead of direct source-table access.
    internal static string MainMaterialSchemaSql(Guid workspace) => $"""
        CREATE SCHEMA tas_background_sa09;
        
        CREATE TABLE tas_background_sa09.jobs (
            workspace_id uuid NOT NULL CHECK (workspace_id <> '00000000-0000-0000-0000-000000000000'),
            job_id uuid NOT NULL CHECK (job_id <> '00000000-0000-0000-0000-000000000000'),
            kind text NOT NULL CHECK (kind COLLATE "C" ~ '^[a-z][a-z0-9._-]{0,63} = 16 * 1024;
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
),
            idempotency_key text NOT NULL CHECK (idempotency_key COLLATE "C" ~ '^[A-Za-z0-9._:-]{1,128} = 16 * 1024;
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
),
            payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
            state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'running', 'succeeded', 'dead', 'cancelled')),
            attempts integer NOT NULL DEFAULT 0,
            max_attempts integer NOT NULL CHECK (max_attempts BETWEEN 1 AND 10),
            available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            lease_expires_at timestamptz,
            finished_at timestamptz,
            PRIMARY KEY (workspace_id, job_id),
            UNIQUE (workspace_id, idempotency_key),
            CHECK (attempts BETWEEN 0 AND max_attempts),
            CHECK (state <> 'running' OR attempts > 0),
            CHECK (state <> 'queued' OR attempts < max_attempts),
            CHECK ((state = 'running') = (lease_expires_at IS NOT NULL)),
            CHECK ((state IN ('succeeded', 'dead', 'cancelled')) = (finished_at IS NOT NULL))
        );
        CREATE INDEX background_jobs_ready ON tas_background_sa09.jobs (workspace_id, available_at, job_id)
            WHERE state = 'queued';
        CREATE INDEX background_jobs_lease ON tas_background_sa09.jobs (workspace_id, lease_expires_at, job_id)
            WHERE state = 'running';
        CREATE TABLE tas_background_sa09.material_worker_bindings (
            deployment_id uuid NOT NULL CHECK (deployment_id <> '00000000-0000-0000-0000-000000000000'),
            workspace_id uuid NOT NULL CHECK (workspace_id <> '00000000-0000-0000-0000-000000000000'),
            object_origin text NOT NULL CHECK (char_length(object_origin) BETWEEN 9 AND 255),
            object_bucket text NOT NULL CHECK (char_length(object_bucket) BETWEEN 3 AND 63),
            object_region text NOT NULL CHECK (char_length(object_region) BETWEEN 3 AND 32),
            enabled boolean NOT NULL DEFAULT false,
            PRIMARY KEY (deployment_id, workspace_id)
        );
        CREATE VIEW tas_background_sa09.material_copy_source WITH (security_barrier = true) AS
            SELECT f."WorkspaceId", f."Id", f."ContentType", f."SizeBytes", f."Sha256", c."Bytes"
            FROM platform."TeacherFileAssets" f JOIN platform."TeacherFileContents" c
              ON c."WorkspaceId" = f."WorkspaceId" AND c."FileId" = f."Id"
            WHERE f."WorkspaceId" = '{{workspace:D}}'::uuid AND f."DeletedAt" IS NULL;
        ALTER TABLE tas_background_sa09.jobs ENABLE ROW LEVEL SECURITY;
        CREATE POLICY material_worker_job_read ON tas_background_sa09.jobs FOR SELECT TO tas_material_runtime
            USING (workspace_id = '{{workspace:D}}'::uuid AND kind = 'sa09.material.copy.v1');
        CREATE POLICY material_worker_job_update ON tas_background_sa09.jobs FOR UPDATE TO tas_material_runtime
            USING (workspace_id = '{{workspace:D}}'::uuid AND kind = 'sa09.material.copy.v1')
            WITH CHECK (workspace_id = '{{workspace:D}}'::uuid AND kind = 'sa09.material.copy.v1');
        ALTER TABLE tas_background_sa09.material_worker_bindings ENABLE ROW LEVEL SECURITY;
        CREATE POLICY material_worker_binding_read ON tas_background_sa09.material_worker_bindings FOR SELECT TO tas_material_runtime
            USING (workspace_id = '{{workspace:D}}'::uuid);
        GRANT USAGE ON SCHEMA tas_background_sa09 TO tas_material_runtime;
        GRANT SELECT (workspace_id, job_id, kind, payload, state, attempts, max_attempts, available_at, lease_expires_at)
            ON tas_background_sa09.jobs TO tas_material_runtime;
        GRANT UPDATE (state, attempts, available_at, lease_expires_at, finished_at)
            ON tas_background_sa09.jobs TO tas_material_runtime;
        GRANT SELECT ON tas_background_sa09.material_worker_bindings, tas_background_sa09.material_copy_source TO tas_material_runtime;
        """;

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


// The existing primary web deployment owns exactly one optional child process.
// Secrets are provided only as scoped child environment variables, never arguments.
internal sealed class Sa09MaterialWorkerSupervisor : BackgroundService
{
    public Sa09MaterialWorkerSupervisor() { }

    private const string WorkerDll = "/app/workers/material/Platform.BackgroundWorker.dll";
    private static readonly string[] OperationalEnvironment =
        ["PATH", "HOME", "LANG", "LC_ALL", "DOTNET_ROOT", "DOTNET_ROOT_X64", "TMPDIR", "SSL_CERT_FILE", "SSL_CERT_DIR"];
    private static readonly string[] WorkerFields =
        ["Enabled", "WorkspaceId", "DeploymentId", "ConnectionString", "ObjectEndpoint", "Bucket", "Region",
         "AccessKey", "SecretKey", "LeaseMilliseconds", "StoreTls__Host", "StoreTls__ServerName", "StoreTls__CertificateSha256"];

    internal static void Register(WebApplicationBuilder builder)
    {
        if (builder.Environment.IsProduction() &&
            builder.Configuration["BoardPrototype:HostedOrigin"] == "https://arthur200014-testing-hosting-8c4e.twc1.net" &&
            string.IsNullOrEmpty(builder.Configuration["StagingPilotGate:Origin"]) &&
            builder.Configuration["Sa09MaterialWorker:Enabled"] == "true" &&
            builder.Configuration["Sa09MaterialWorker:Supervised"] == "true")
            builder.Services.AddHostedService<Sa09MaterialWorkerSupervisor>();
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!File.Exists(WorkerDll))
        {
            Console.Error.WriteLine("SA09_MATERIAL_WORKER_IMAGE_MISSING");
            return;
        }

        // Initial pause leaves the primary startup/migrations and health check undisturbed.
        await Task.Delay(TimeSpan.FromSeconds(10), stoppingToken);
        for (var attempt = 0; attempt < 4 && !stoppingToken.IsCancellationRequested; attempt++)
        {
            Process? child = null;
            try
            {
                var info = new ProcessStartInfo("dotnet") { UseShellExecute = false, WorkingDirectory = "/app" };
                info.ArgumentList.Add(WorkerDll);
                info.ArgumentList.Add("--copy-materials");
                info.Environment.Clear();
                foreach (var name in OperationalEnvironment)
                    if (Environment.GetEnvironmentVariable(name) is { } value) info.Environment[name] = value;
                foreach (var field in WorkerFields)
                {
                    var name = "Sa09MaterialWorker__" + field;
                    if (Environment.GetEnvironmentVariable(name) is { } value) info.Environment[name] = value;
                }
                child = Process.Start(info) ?? throw new InvalidOperationException();
                await child.WaitForExitAsync(stoppingToken);
                if (child.ExitCode is 0 or 64) return;
                Console.Error.WriteLine("SA09_MATERIAL_WORKER_RETRY");
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
            catch (Exception)
            {
                Console.Error.WriteLine("SA09_MATERIAL_WORKER_START_FAILED");
            }
            finally
            {
                if (child is not null)
                {
                    // Lease expiry and immutable conditional copy allow recovery after a forced
                    // container shutdown. Never stop or restart the web host for the worker.
                    try
                    {
                        if (!child.HasExited)
                        {
                            child.Kill(entireProcessTree: true);
                            await child.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(5));
                        }
                    }
                    catch (Exception) { Console.Error.WriteLine("SA09_MATERIAL_WORKER_STOP_INCOMPLETE"); }
                    finally { child.Dispose(); }
                }
            }

            try { await Task.Delay(TimeSpan.FromSeconds(30), stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
        }
        Console.Error.WriteLine("SA09_MATERIAL_WORKER_RESTART_LIMIT");
    }
}
