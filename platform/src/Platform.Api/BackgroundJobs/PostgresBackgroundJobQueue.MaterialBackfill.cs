using System.Data;
using System.Globalization;
using Npgsql;
using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.BackgroundJobs;

internal sealed partial class PostgresBackgroundJobQueue
{
    internal const string MaterialBackfillPlanCommand = "--sa09-plan-main-material-backfill";
    internal const string MaterialBackfillApplyCommand = "--sa09-enqueue-main-material-backfill";
    internal const string MaterialRetryCommand = "--sa09-retry-main-material-copy";
    internal const int MaterialBackfillMaxRecords = 10;
    internal const int MaterialBackfillMaxFileBytes = 5 * 1024 * 1024;
    internal const int MaterialBackfillMaxBytes = 25 * 1024 * 1024;

    internal sealed record MaterialBackfillBinding(Guid Workspace, Guid Deployment, string Origin, string Bucket, string Region);
    internal sealed record MaterialBackfillReport(long ActiveFiles, long EligibleFiles, long EligibleBytes,
        long CompletedJobs, long PendingJobs, long FailedOrConflictingJobs, long UnscheduledFiles,
        int BatchFiles, long BatchBytes);

    internal static Task<MaterialBackfillReport> RunMainMaterialBackfillAsync(
        IHostEnvironment environment, IConfiguration config, bool apply, CancellationToken ct)
    {
        var backfill = config.GetSection("Sa09MaterialBackfill");
        if (!int.TryParse(backfill["MaxRecords"], NumberStyles.None, CultureInfo.InvariantCulture, out var maxRecords) ||
            !int.TryParse(backfill["MaxBytes"], NumberStyles.None, CultureInfo.InvariantCulture, out var maxBytes) ||
            !IsMaterialBackfillBudgetValid(maxRecords, maxBytes) || (apply && backfill["Enabled"] != "true"))
            throw new InvalidOperationException("SA09_BACKFILL_CONFIG_REJECTED");
        return RunMainMaterialOwnerCommandAsync(environment, config, apply,
            (tx, binding, token) => MaterialBackfillInTransactionAsync(tx, binding, maxRecords, maxBytes, apply, token), ct);
    }

    internal static Task<bool> RunMainMaterialRetryAsync(IHostEnvironment environment, IConfiguration config, CancellationToken ct)
    {
        var retry = config.GetSection("Sa09MaterialRetry");
        if (retry["Enabled"] != "true" || config["Sa09MaterialProducer:Enabled"] != "false" ||
            !Guid.TryParseExact(retry["FileId"], "D", out var file) || file == Guid.Empty ||
            !int.TryParse(retry["ExpectedAttempts"], NumberStyles.None, CultureInfo.InvariantCulture, out var attempts) ||
            attempts is < 1 or > 4)
            throw new InvalidOperationException("SA09_MATERIAL_RETRY_CONFIG_REJECTED");

        return RunMainMaterialOwnerCommandAsync(environment, config, true,
            (tx, binding, token) => MaterialRetryInTransactionAsync(tx, binding, file, attempts, token), ct);
    }

    private static async Task<TResult> RunMainMaterialOwnerCommandAsync<TResult>(
        IHostEnvironment environment, IConfiguration config, bool write,
        Func<NpgsqlTransaction, MaterialBackfillBinding, CancellationToken, Task<TResult>> run, CancellationToken ct)
    {
        const string mainOrigin = "https://arthur200014-testing-hosting-8c4e.twc1.net";
        const string objectOrigin = "https://s3.twcstorage.ru";
        const string bucket = "tas-materials-arthur-265727";
        const string region = "ru-1";
        var producer = config.GetSection("Sa09MaterialProducer");
        var worker = config.GetSection("Sa09MaterialWorker");
        if (!environment.IsProduction() || config["BoardPrototype:HostedOrigin"] != mainOrigin ||
            !string.IsNullOrEmpty(config["StagingPilotGate:Origin"]) || config.GetSection("StagingDatabaseTls").Exists() ||
            !Guid.TryParseExact(producer["WorkspaceId"], "D", out var workspace) || workspace == Guid.Empty ||
            !Guid.TryParseExact(producer["DeploymentId"], "D", out var deployment) || deployment == Guid.Empty ||
            producer["ObjectEndpoint"] != objectOrigin || producer["Bucket"] != bucket || producer["Region"] != region ||
            (write && (worker["Enabled"] != "true" || worker["Supervised"] != "true" ||
                !Guid.TryParseExact(worker["WorkspaceId"], "D", out var workerWorkspace) || workerWorkspace != workspace ||
                !Guid.TryParseExact(worker["DeploymentId"], "D", out var workerDeployment) || workerDeployment != deployment ||
                worker["ObjectEndpoint"] != objectOrigin || worker["Bucket"] != bucket || worker["Region"] != region)))
            throw new InvalidOperationException("SA09_BACKFILL_CONFIG_REJECTED");

        var connection = new NpgsqlConnectionStringBuilder(StartupConfiguration.GetConnectionString(config));
        if (string.IsNullOrEmpty(connection.Username) || connection.Username == "tas_material_runtime" ||
            string.IsNullOrEmpty(connection.Database) || config["Sa09Provisioning:ExpectedDatabase"] != connection.Database)
            throw new InvalidOperationException("SA09_BACKFILL_OWNER_REJECTED");
        connection.IncludeErrorDetail = false;
        connection.Pooling = false;
        await using var db = new NpgsqlConnection(connection.ConnectionString);
        await db.OpenAsync(ct);
        await using var tx = await db.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        if (!write)
        {
            await using var readOnly = new NpgsqlCommand("SET TRANSACTION READ ONLY", db, tx);
            await readOnly.ExecuteNonQueryAsync(ct);
        }
        await using (var limits = new NpgsqlCommand(
            "SET LOCAL lock_timeout = '2s'; SET LOCAL statement_timeout = '8s';", db, tx))
            await limits.ExecuteNonQueryAsync(ct);
        await using (var owner = new NpgsqlCommand("""
            SELECT current_database() = @database AND current_user = @role AND current_user = session_user
              AND EXISTS (SELECT FROM pg_namespace WHERE nspname = 'tas_background_sa09' AND nspowner = current_user::regrole)
              AND EXISTS (SELECT FROM platform."Workspaces" WHERE "Id" = @workspace)
            """, db, tx))
        {
            owner.Parameters.AddWithValue("database", connection.Database!);
            owner.Parameters.AddWithValue("role", connection.Username!);
            owner.Parameters.AddWithValue("workspace", workspace);
            if (await owner.ExecuteScalarAsync(ct) is not true)
                throw new InvalidOperationException("SA09_BACKFILL_OWNER_REJECTED");
        }
        var result = await run(tx, new(workspace, deployment, objectOrigin, bucket, region), ct);
        await tx.CommitAsync(ct);
        return result;
    }

    private static bool IsMaterialBackfillBudgetValid(int maxRecords, int maxBytes) =>
        maxRecords is >= 1 and <= MaterialBackfillMaxRecords &&
        maxBytes is >= MaterialBackfillMaxFileBytes and <= MaterialBackfillMaxBytes;

    // Persistent progress is the existing immutable job for each file revision, not a local cursor.
    // Material bytes are never returned by this query. Only the worker fetches and verifies one bounded item.
    private const string MaterialBackfillInventory = """
        WITH active AS (
            SELECT f."Id" AS id, f."SizeBytes" AS size, lower(f."Sha256" COLLATE "C") AS sha,
              coalesce(f."Id" <> '00000000-0000-0000-0000-000000000000' AND f."SizeBytes" BETWEEN 1 AND 5242880
                AND f."Sha256" COLLATE "C" ~ '^[0-9A-Fa-f]{64}$'
                AND EXISTS (SELECT FROM platform."TeacherFileContents" c
                    WHERE c."WorkspaceId" = @workspace AND c."FileId" = f."Id" AND octet_length(c."Bytes") = f."SizeBytes"), false) AS eligible
            FROM platform."TeacherFileAssets" f
            WHERE f."WorkspaceId" = @workspace AND f."DeletedAt" IS NULL
        ), inventory AS (
            SELECT a.*, j.job_id, j.state, coalesce(j.kind = 'sa09.material.copy.v1' AND j.max_attempts = 5
              AND j.payload = jsonb_build_object('fileId', a.id, 'sizeBytes', a.size, 'sha256', a.sha), false) AS matches
            FROM active a LEFT JOIN tas_background_sa09.jobs j
              ON a.eligible AND j.workspace_id = @workspace AND j.idempotency_key = 'file:' || a.id::text || ':' || a.sha
        )
        """;

    internal static async Task<MaterialBackfillReport> MaterialBackfillInTransactionAsync(
        NpgsqlTransaction tx, MaterialBackfillBinding binding, int maxRecords, int maxBytes, bool apply,
        CancellationToken ct = default)
    {
        if (!IsMaterialBackfillBudgetValid(maxRecords, maxBytes) || tx.IsolationLevel != IsolationLevel.ReadCommitted ||
            binding.Workspace == Guid.Empty || binding.Deployment == Guid.Empty)
            throw new InvalidOperationException("SA09_BACKFILL_CONFIG_REJECTED");
        await VerifyMaterialOperatorBindingAsync(tx, binding, apply, ct);

        var batch = new List<(Guid Id, long Bytes, string Sha)>();
        long active, eligible, bytes, succeeded, pendingJobs, failed, unscheduled;
        await using (var query = new NpgsqlCommand(MaterialBackfillInventory + """
            , totals AS (
                SELECT count(*) AS active, count(*) FILTER (WHERE eligible) AS eligible,
                  coalesce(sum(size) FILTER (WHERE eligible), 0)::bigint AS bytes,
                  count(*) FILTER (WHERE matches AND state = 'succeeded') AS succeeded,
                  count(*) FILTER (WHERE matches AND state IN ('queued','running')) AS pending,
                  count(*) FILTER (WHERE job_id IS NOT NULL AND (NOT matches OR state IN ('dead','cancelled'))) AS failed,
                  count(*) FILTER (WHERE eligible AND job_id IS NULL) AS unscheduled
                FROM inventory
            ), next AS (
                SELECT id, size, sha, sum(size) OVER (ORDER BY id ROWS UNBOUNDED PRECEDING) AS total_bytes
                FROM (SELECT id, size, sha FROM inventory WHERE eligible AND job_id IS NULL ORDER BY id LIMIT @maxRecords) AS bounded
            )
            SELECT totals.*, next.id, next.size, next.sha
            FROM totals LEFT JOIN next ON total_bytes <= @maxBytes ORDER BY next.id
            """, tx.Connection, tx))
        {
            query.Parameters.AddWithValue("workspace", binding.Workspace);
            query.Parameters.AddWithValue("maxRecords", maxRecords);
            query.Parameters.AddWithValue("maxBytes", maxBytes);
            await using var reader = await query.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct)) throw new InvalidOperationException("SA09_BACKFILL_FAILED");
            active = reader.GetInt64(0);
            eligible = reader.GetInt64(1);
            bytes = reader.GetInt64(2);
            succeeded = reader.GetInt64(3);
            pendingJobs = reader.GetInt64(4);
            failed = reader.GetInt64(5);
            unscheduled = reader.GetInt64(6);
            do
            {
                if (!reader.IsDBNull(7)) batch.Add((reader.GetGuid(7), reader.GetInt64(8), reader.GetString(9)));
            } while (await reader.ReadAsync(ct));
        }
        var batchBytes = batch.Sum(row => row.Bytes);
        if (batch.Count > maxRecords || batchBytes > maxBytes)
            throw new InvalidOperationException("SA09_BACKFILL_FAILED");
        if (apply)
        {
            // Report anomalous legacy versions; do not silently classify an incomplete migration as successful.
            if (active != eligible || failed != 0)
                throw new InvalidOperationException("SA09_BACKFILL_REVIEW_REQUIRED");
            foreach (var row in batch)
                if (!await EnqueueMaterialCopyInTransactionAsync(tx, binding.Workspace, binding.Deployment,
                    row.Id, row.Bytes, row.Sha, binding.Origin, binding.Bucket, binding.Region, ct))
                    throw new InvalidOperationException("SA09_BACKFILL_BINDING_REJECTED");
        }
        return new(active, eligible, bytes, succeeded, pendingJobs, failed, unscheduled, batch.Count, batchBytes);
    }
    private static async Task VerifyMaterialOperatorBindingAsync(NpgsqlTransaction tx,
        MaterialBackfillBinding binding, bool apply, CancellationToken ct)
    {
        if (apply)
        {
            // One operator batch per workspace. Keep scope unchanged until enqueue commits.
            await using var lockScope = new NpgsqlCommand("""
                SELECT pg_try_advisory_xact_lock(hashtext('testing-hosting.sa09.material-backfill'), hashtext(@workspace::text))
                """, tx.Connection, tx);
            lockScope.Parameters.AddWithValue("workspace", binding.Workspace);
            if (await lockScope.ExecuteScalarAsync(ct) is not true)
                throw new InvalidOperationException("SA09_BACKFILL_BUSY");
            await using var stableBinding = new NpgsqlCommand(
                "LOCK TABLE tas_background_sa09.material_worker_bindings IN SHARE MODE", tx.Connection, tx);
            await stableBinding.ExecuteNonQueryAsync(ct);
        }
        await using (var verify = new NpgsqlCommand("""
            SELECT count(*) = 1 AND coalesce(bool_and(deployment_id = @deployment
                AND object_origin = @origin AND object_bucket = @bucket AND object_region = @region), false)
            FROM tas_background_sa09.material_worker_bindings WHERE workspace_id = @workspace AND enabled
            """, tx.Connection, tx))
        {
            verify.Parameters.AddWithValue("workspace", binding.Workspace);
            verify.Parameters.AddWithValue("deployment", binding.Deployment);
            verify.Parameters.AddWithValue("origin", binding.Origin);
            verify.Parameters.AddWithValue("bucket", binding.Bucket);
            verify.Parameters.AddWithValue("region", binding.Region);
            if (await verify.ExecuteScalarAsync(ct) is not true)
                throw new InvalidOperationException("SA09_BACKFILL_BINDING_REJECTED");
        }

        // Do not fill the worker queue with operator batches faster than it drains. Uploads remain independent.
        if (apply)
        {
            await using var pending = new NpgsqlCommand("""
                SELECT EXISTS (SELECT FROM tas_background_sa09.jobs
                  WHERE workspace_id = @workspace AND kind = 'sa09.material.copy.v1' AND state IN ('queued','running'))
                """, tx.Connection, tx);
            pending.Parameters.AddWithValue("workspace", binding.Workspace);
            if (await pending.ExecuteScalarAsync(ct) is true)
                throw new InvalidOperationException("SA09_BACKFILL_BATCH_PENDING");
        }
    }

    internal static async Task<bool> MaterialRetryInTransactionAsync(NpgsqlTransaction tx, MaterialBackfillBinding binding,
        Guid file, int expectedAttempts, CancellationToken ct = default)
    {
        if (tx.IsolationLevel != IsolationLevel.ReadCommitted || binding.Workspace == Guid.Empty ||
            binding.Deployment == Guid.Empty || file == Guid.Empty || expectedAttempts is < 1 or > 4)
            throw new InvalidOperationException("SA09_MATERIAL_RETRY_CONFIG_REJECTED");
        await VerifyMaterialOperatorBindingAsync(tx, binding, apply: true, ct);

        // Only the owner can re-arm this exact active immutable asset's dead job. No
        // new job, delete, resetting attempts or increasing the attempt cap. The
        // next lease must have a strictly greater fencing generation.
        await using var retry = new NpgsqlCommand("""
            WITH source AS MATERIALIZED (
                SELECT f."Id" AS id, f."SizeBytes" AS size, lower(f."Sha256" COLLATE "C") AS sha
                FROM platform."TeacherFileAssets" f
                WHERE f."WorkspaceId" = @workspace AND f."Id" = @file AND f."DeletedAt" IS NULL
                  AND f."SizeBytes" BETWEEN 1 AND 5242880 AND f."Sha256" COLLATE "C" ~ '^[0-9A-Fa-f]{64}$'
                  AND EXISTS (SELECT FROM platform."TeacherFileContents" c
                    WHERE c."WorkspaceId" = @workspace AND c."FileId" = @file AND octet_length(c."Bytes") = f."SizeBytes")
                FOR SHARE OF f
            )
            UPDATE tas_background_sa09.jobs j
            SET state = 'queued', available_at = clock_timestamp(), finished_at = NULL
            FROM source
            WHERE j.workspace_id = @workspace AND j.kind = 'sa09.material.copy.v1'
              AND j.state = 'dead' AND j.lease_expires_at IS NULL AND j.finished_at IS NOT NULL
              AND j.attempts = @expected AND j.attempts < j.max_attempts AND j.max_attempts = 5
              AND j.idempotency_key = 'file:' || source.id::text || ':' || source.sha
              AND j.payload = jsonb_build_object('fileId', source.id, 'sizeBytes', source.size, 'sha256', source.sha)
            """, tx.Connection, tx);
        retry.Parameters.AddWithValue("workspace", binding.Workspace);
        retry.Parameters.AddWithValue("file", file);
        retry.Parameters.AddWithValue("expected", expectedAttempts);
        return await retry.ExecuteNonQueryAsync(ct) == 1;
    }

}
