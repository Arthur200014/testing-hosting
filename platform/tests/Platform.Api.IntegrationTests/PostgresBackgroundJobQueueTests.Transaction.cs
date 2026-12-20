using System.Data;
using Npgsql;
using TestingHosting.Platform.BackgroundJobs;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class PostgresBackgroundJobQueueTests
{
    [IsolatedPostgresFact]
    public async Task TransactionCommitPublishesDomainRowAndJobTogetherAndDeduplicatesWithinTheTransaction()
    {
        var workspace = Guid.NewGuid();
        await PrepareOutboxFixtureDomainAsync();
        await using var writer = await _fixture.Source.OpenConnectionAsync();
        await using var transaction = await writer.BeginTransactionAsync(IsolationLevel.ReadCommitted);

        await InsertOutboxFixtureDomainAsync(writer, transaction, workspace);
        var created = await PostgresBackgroundJobQueue.EnqueueInTransactionAsync(
            transaction, workspace, "fixture.transcode", "intent", """{"v":1,"id":"reference"}""", 3);
        Assert.Equal(BackgroundJobEnqueueDisposition.Created, created.Disposition);
        var duplicate = await PostgresBackgroundJobQueue.EnqueueInTransactionAsync(
            transaction, workspace, "fixture.transcode", "intent", """{"id":"reference","v":1}""", 3);
        Assert.Equal(BackgroundJobEnqueueDisposition.Existing, duplicate.Disposition);
        Assert.Equal(created.JobId, duplicate.JobId);

        await using var observer = await _fixture.Source.OpenConnectionAsync();
        Assert.Null(await ReadOutboxFixtureDomainAsync(observer, workspace));
        Assert.Null(await _fixture.Queue.ClaimAsync(workspace, LeaseDuration));

        await transaction.CommitAsync();
        Assert.Equal(1, await ReadOutboxFixtureDomainAsync(observer, workspace));
        var lease = Assert.IsType<BackgroundJobLease>(await _fixture.Queue.ClaimAsync(workspace, LeaseDuration));
        Assert.Equal(created.JobId, lease.JobId);
        Assert.Null(await _fixture.Queue.ClaimAsync(workspace, LeaseDuration));
    }

    [IsolatedPostgresFact]
    public async Task TransactionRollbackLeavesNeitherDomainRowNorJobAndCanBeRetried()
    {
        var workspace = Guid.NewGuid();
        await PrepareOutboxFixtureDomainAsync();
        await using var writer = await _fixture.Source.OpenConnectionAsync();
        await using var transaction = await writer.BeginTransactionAsync(IsolationLevel.ReadCommitted);

        await InsertOutboxFixtureDomainAsync(writer, transaction, workspace);
        var rolledBack = await PostgresBackgroundJobQueue.EnqueueInTransactionAsync(
            transaction, workspace, "fixture.transcode", "intent", "{}", 3);
        Assert.Equal(BackgroundJobEnqueueDisposition.Created, rolledBack.Disposition);
        await transaction.RollbackAsync();

        await using var observer = await _fixture.Source.OpenConnectionAsync();
        Assert.Null(await ReadOutboxFixtureDomainAsync(observer, workspace));
        Assert.Null(await _fixture.Queue.ClaimAsync(workspace, LeaseDuration));
        var retry = await _fixture.Queue.EnqueueAsync(workspace, "fixture.transcode", "intent", "{}", 3);
        Assert.Equal(BackgroundJobEnqueueDisposition.Created, retry.Disposition);
        Assert.NotEqual(rolledBack.JobId, retry.JobId);
    }

    [IsolatedPostgresFact]
    public async Task TransactionConflictDoesNotRewriteCommittedJobAndCallerCanAbortDomainMutation()
    {
        var workspace = Guid.NewGuid();
        var original = await _fixture.Queue.EnqueueAsync(
            workspace, "fixture.transcode", "intent", """{"v":1}""", 3);

        await PrepareOutboxFixtureDomainAsync();
        await using var writer = await _fixture.Source.OpenConnectionAsync();
        await using var transaction = await writer.BeginTransactionAsync(IsolationLevel.ReadCommitted);
        await InsertOutboxFixtureDomainAsync(writer, transaction, workspace);

        var conflict = await PostgresBackgroundJobQueue.EnqueueInTransactionAsync(
            transaction, workspace, "fixture.transcode", "intent", """{"v":2}""", 3);
        Assert.Equal(BackgroundJobEnqueueDisposition.Conflict, conflict.Disposition);
        Assert.Equal(Guid.Empty, conflict.JobId);
        await transaction.RollbackAsync();

        await using var observer = await _fixture.Source.OpenConnectionAsync();
        Assert.Null(await ReadOutboxFixtureDomainAsync(observer, workspace));
        var unchanged = await _fixture.Queue.EnqueueAsync(
            workspace, "fixture.transcode", "intent", """{"v":1}""", 3);
        Assert.Equal(BackgroundJobEnqueueDisposition.Existing, unchanged.Disposition);
        Assert.Equal(original.JobId, unchanged.JobId);
        var lease = Assert.IsType<BackgroundJobLease>(await _fixture.Queue.ClaimAsync(workspace, LeaseDuration));
        Assert.Equal(original.JobId, lease.JobId);
        Assert.Null(await _fixture.Queue.ClaimAsync(workspace, LeaseDuration));
    }

    [IsolatedPostgresFact]
    public async Task TransactionEnqueueRejectsUnsupportedIsolationAndCompletedTransactionWithoutQueueWrites()
    {
        var workspace = Guid.NewGuid();
        await using var writer = await _fixture.Source.OpenConnectionAsync();

        await using (var snapshot = await writer.BeginTransactionAsync(IsolationLevel.RepeatableRead))
        {
            await Assert.ThrowsAsync<ArgumentException>(() => PostgresBackgroundJobQueue.EnqueueInTransactionAsync(
                snapshot, workspace, "fixture.transcode", "wrong-isolation", "{}", 3));
            await snapshot.CommitAsync();
        }

        await using var completed = await writer.BeginTransactionAsync(IsolationLevel.ReadCommitted);
        await completed.CommitAsync();
        await Assert.ThrowsAsync<InvalidOperationException>(() => PostgresBackgroundJobQueue.EnqueueInTransactionAsync(
            completed, workspace, "fixture.transcode", "already-committed", "{}", 3));

        Assert.Null(await _fixture.Queue.ClaimAsync(workspace, LeaseDuration));
    }

    [IsolatedPostgresFact]
    public async Task MaterialCopyProducerRequiresOneExactBindingAndCommitsOnlyWithOriginal()
    {
        var workspace = Guid.NewGuid();
        var deployment = Guid.NewGuid();
        var file = Guid.NewGuid();
        const string origin = "https://s3.example.invalid", bucket = "test-materials", region = "ru-1";
        var digest = new string('A', 64);
        await PrepareOutboxFixtureDomainAsync();
        await using var writer = await _fixture.Source.OpenConnectionAsync();
        await using (var setup = new NpgsqlCommand("""
            CREATE TABLE IF NOT EXISTS tas_background_sa09.material_worker_bindings (
                deployment_id uuid NOT NULL, workspace_id uuid NOT NULL, object_origin text NOT NULL,
                object_bucket text NOT NULL, object_region text NOT NULL, enabled boolean NOT NULL,
                PRIMARY KEY (deployment_id, workspace_id)
            );
            INSERT INTO tas_background_sa09.material_worker_bindings VALUES
                (@deployment, @workspace, @origin, @bucket, @region, true)
            """, writer))
        {
            setup.Parameters.AddWithValue("deployment", deployment);
            setup.Parameters.AddWithValue("workspace", workspace);
            setup.Parameters.AddWithValue("origin", origin);
            setup.Parameters.AddWithValue("bucket", bucket);
            setup.Parameters.AddWithValue("region", region);
            await setup.ExecuteNonQueryAsync();
        }

        await using (var transaction = await writer.BeginTransactionAsync(IsolationLevel.ReadCommitted))
        {
            Assert.False(await PostgresBackgroundJobQueue.EnqueueMaterialCopyInTransactionAsync(
                transaction, workspace, deployment, file, 10, digest, origin, "wrong-bucket", region));
            Assert.False(await PostgresBackgroundJobQueue.EnqueueMaterialCopyInTransactionAsync(
                transaction, Guid.NewGuid(), deployment, file, 10, digest, origin, bucket, region));
            await InsertOutboxFixtureDomainAsync(writer, transaction, workspace);
            Assert.True(await PostgresBackgroundJobQueue.EnqueueMaterialCopyInTransactionAsync(
                transaction, workspace, deployment, file, 10, digest, origin, bucket, region));
            Assert.Null(await _fixture.Queue.ClaimAsync(workspace, LeaseDuration));
            await transaction.RollbackAsync();
        }
        Assert.Null(await _fixture.Queue.ClaimAsync(workspace, LeaseDuration));

        await using (var transaction = await writer.BeginTransactionAsync(IsolationLevel.ReadCommitted))
        {
            await InsertOutboxFixtureDomainAsync(writer, transaction, workspace);
            Assert.True(await PostgresBackgroundJobQueue.EnqueueMaterialCopyInTransactionAsync(
                transaction, workspace, deployment, file, 10, digest, origin, bucket, region));
            Assert.True(await PostgresBackgroundJobQueue.EnqueueMaterialCopyInTransactionAsync(
                transaction, workspace, deployment, file, 10, digest, origin, bucket, region));
            await transaction.CommitAsync();
        }
        var lease = Assert.IsType<BackgroundJobLease>(await _fixture.Queue.ClaimAsync(workspace, LeaseDuration));
        Assert.Equal("sa09.material.copy.v1", lease.Kind);
        using var payload = System.Text.Json.JsonDocument.Parse(lease.PayloadJson);
        Assert.Equal(file, payload.RootElement.GetProperty("fileId").GetGuid());
        Assert.Equal(10, payload.RootElement.GetProperty("sizeBytes").GetInt64());
        Assert.Equal(digest.ToLowerInvariant(), payload.RootElement.GetProperty("sha256").GetString());
        Assert.Null(await _fixture.Queue.ClaimAsync(workspace, LeaseDuration));
    }

    [IsolatedPostgresFact]
    public async Task MaterialBackfillPlansWithoutWritesAndResumesBoundedCommittedBatches()
    {
        var binding = await PrepareBackfillAsync();
        const int fileBytes = PostgresBackgroundJobQueue.MaterialBackfillMaxFileBytes;
        await InsertBackfillAssetAsync(binding.Workspace, Guid.NewGuid(), fileBytes);
        await InsertBackfillAssetAsync(binding.Workspace, Guid.NewGuid(), fileBytes);
        await InsertBackfillAssetAsync(binding.Workspace, Guid.NewGuid(), fileBytes, lowerHash: true);
        var foreign = Guid.NewGuid();
        await InsertBackfillAssetAsync(foreign, Guid.NewGuid(), fileBytes);
        await InsertBackfillAssetAsync(binding.Workspace, Guid.NewGuid(), fileBytes, deleted: true);

        var plan = await BackfillAsync(binding, apply: false, maxRecords: 3, maxBytes: fileBytes);
        Assert.Equal(3L, plan.ActiveFiles);
        Assert.Equal(3L, plan.EligibleFiles);
        Assert.Equal(3L * fileBytes, plan.EligibleBytes);
        Assert.Equal(3L, plan.UnscheduledFiles);
        Assert.Equal(1, plan.BatchFiles);
        Assert.Equal((long)fileBytes, plan.BatchBytes);
        Assert.Null(await _fixture.Queue.ClaimAsync(binding.Workspace, LeaseDuration));

        Assert.Equal(1, (await BackfillAsync(binding, apply: true, maxRecords: 3, maxBytes: fileBytes)).BatchFiles);
        var duplicate = await Assert.ThrowsAsync<InvalidOperationException>(
            () => BackfillAsync(binding, apply: true, maxRecords: 3, maxBytes: fileBytes));
        Assert.Equal("SA09_BACKFILL_BATCH_PENDING", duplicate.Message);
        var lease = Assert.IsType<BackgroundJobLease>(await _fixture.Queue.ClaimAsync(binding.Workspace, LeaseDuration));
        Assert.True(await _fixture.Queue.CompleteAsync(lease));
        Assert.Equal(1, (await BackfillAsync(binding, apply: true, maxRecords: 1, maxBytes: fileBytes * 3)).BatchFiles);
        var next = Assert.IsType<BackgroundJobLease>(await _fixture.Queue.ClaimAsync(binding.Workspace, LeaseDuration));
        Assert.NotEqual(lease.PayloadJson, next.PayloadJson);
        Assert.True(await _fixture.Queue.CompleteAsync(next));
        Assert.Equal(1, (await BackfillAsync(binding, apply: true, maxRecords: 3, maxBytes: fileBytes * 3)).BatchFiles);
        var last = Assert.IsType<BackgroundJobLease>(await _fixture.Queue.ClaimAsync(binding.Workspace, LeaseDuration));
        Assert.NotEqual(lease.PayloadJson, last.PayloadJson);
        Assert.NotEqual(next.PayloadJson, last.PayloadJson);
        Assert.True(await _fixture.Queue.CompleteAsync(last));
        var done = await BackfillAsync(binding, apply: true, maxRecords: 3, maxBytes: fileBytes * 3);
        Assert.Equal(3L, done.CompletedJobs);
        Assert.Equal(0L, done.UnscheduledFiles);
        Assert.Equal(0, done.BatchFiles);
        Assert.Null(await _fixture.Queue.ClaimAsync(foreign, LeaseDuration));
        Assert.Equal(3L, done.ActiveFiles); // Copy scheduling never removes a source.
    }

    [IsolatedPostgresFact]
    public async Task MaterialBackfillRejectsWrongBindingInvalidMetadataAndConflictingJobsAtomically()
    {
        var binding = await PrepareBackfillAsync();
        const int fileBytes = PostgresBackgroundJobQueue.MaterialBackfillMaxFileBytes;
        var wrongBucket = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            BackfillAsync(binding with { Bucket = "other-bucket" }, apply: false, maxRecords: 1, maxBytes: fileBytes));
        Assert.Equal("SA09_BACKFILL_BINDING_REJECTED", wrongBucket.Message);
        var badBudget = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            BackfillAsync(binding, apply: true, maxRecords: 11, maxBytes: fileBytes));
        Assert.Equal("SA09_BACKFILL_CONFIG_REJECTED", badBudget.Message);

        var invalid = await PrepareBackfillAsync();
        await InsertBackfillAssetAsync(invalid.Workspace, Guid.NewGuid(), 6 * 1024 * 1024);
        await InsertBackfillAssetAsync(invalid.Workspace, Guid.NewGuid(), 100, hasContent: false);
        await InsertBackfillAssetAsync(invalid.Workspace, Guid.NewGuid(), 100, wrongLength: true);
        var invalidPlan = await BackfillAsync(invalid, apply: false, maxRecords: 1, maxBytes: fileBytes);
        Assert.Equal(3L, invalidPlan.ActiveFiles);
        Assert.Equal(0L, invalidPlan.EligibleFiles);
        Assert.Equal("SA09_BACKFILL_REVIEW_REQUIRED", (await Assert.ThrowsAsync<InvalidOperationException>(() =>
            BackfillAsync(invalid, apply: true, maxRecords: 1, maxBytes: fileBytes))).Message);
        Assert.Null(await _fixture.Queue.ClaimAsync(invalid.Workspace, LeaseDuration));

        var conflict = Guid.NewGuid();
        await InsertBackfillAssetAsync(binding.Workspace, conflict, 100);
        await InsertBackfillAssetAsync(binding.Workspace, Guid.NewGuid(), 100);
        await _fixture.Queue.EnqueueAsync(binding.Workspace, "fixture.transcode", $"file:{conflict:D}:{new string('a', 64)}", "{}", 5);
        var conflictPlan = await BackfillAsync(binding, apply: false, maxRecords: 1, maxBytes: fileBytes);
        Assert.Equal(1L, conflictPlan.FailedOrConflictingJobs);
        Assert.Equal("SA09_BACKFILL_REVIEW_REQUIRED", (await Assert.ThrowsAsync<InvalidOperationException>(() =>
            BackfillAsync(binding, apply: true, maxRecords: 1, maxBytes: fileBytes))).Message);
        Assert.Null(await _fixture.Queue.ClaimAsync(binding.Workspace, new[] { "sa09.material.copy.v1" }, LeaseDuration));
    }

    [IsolatedPostgresFact]
    public async Task MaterialRetryRearmsOnlyTheSameDeadJobWithoutReusingAGeneration()
    {
        var binding = await PrepareBackfillAsync();
        var file = Guid.NewGuid();
        await InsertBackfillAssetAsync(binding.Workspace, file, 100);
        await InsertBackfillAssetAsync(Guid.NewGuid(), file, 100);
        Assert.Equal(1, (await BackfillAsync(binding, apply: true, maxRecords: 1,
            maxBytes: PostgresBackgroundJobQueue.MaterialBackfillMaxFileBytes)).BatchFiles);
        var first = Assert.IsType<BackgroundJobLease>(await _fixture.Queue.ClaimAsync(binding.Workspace, LeaseDuration));
        Assert.Equal(1, first.Generation);
        Assert.True(await _fixture.Queue.FailAsync(first));
        Assert.False(await RetryAsync(binding, file, 2));
        Assert.False(await RetryAsync(binding, Guid.NewGuid(), 1));
        Assert.Equal("SA09_BACKFILL_BINDING_REJECTED", (await Assert.ThrowsAsync<InvalidOperationException>(
            () => RetryAsync(binding with { Bucket = "other-bucket" }, file, 1))).Message);
        Assert.Equal(1L, (await BackfillAsync(binding, apply: false, maxRecords: 1,
            maxBytes: PostgresBackgroundJobQueue.MaterialBackfillMaxFileBytes)).FailedOrConflictingJobs);
        Assert.True(await RetryAsync(binding, file, 1));
        Assert.Equal("SA09_BACKFILL_BATCH_PENDING", (await Assert.ThrowsAsync<InvalidOperationException>(
            () => RetryAsync(binding, file, 1))).Message);
        Assert.False(await _fixture.Queue.CompleteAsync(first));

        for (var generation = 2; generation <= 5; generation++)
        {
            var next = Assert.IsType<BackgroundJobLease>(await _fixture.Queue.ClaimAsync(binding.Workspace, LeaseDuration));
            Assert.Equal(generation, next.Generation);
            Assert.Equal(first.JobId, next.JobId);
            Assert.Equal(first.PayloadJson, next.PayloadJson);
            Assert.False(await _fixture.Queue.CompleteAsync(first));
            Assert.True(await _fixture.Queue.FailAsync(next));
            Assert.False(await RetryAsync(binding, file, generation - 1)); // A lost-ack caller cannot rearm a later failure.
            if (generation < 5) Assert.True(await RetryAsync(binding, file, generation));
        }

        Assert.Equal("SA09_MATERIAL_RETRY_CONFIG_REJECTED", (await Assert.ThrowsAsync<InvalidOperationException>(
            () => RetryAsync(binding, file, 5))).Message);
        Assert.Null(await _fixture.Queue.ClaimAsync(binding.Workspace, LeaseDuration));
        var exhausted = await BackfillAsync(binding, apply: false, maxRecords: 1,
            maxBytes: PostgresBackgroundJobQueue.MaterialBackfillMaxFileBytes);
        Assert.Equal(1L, exhausted.ActiveFiles);
        Assert.Equal(1L, exhausted.FailedOrConflictingJobs);
        Assert.Equal(0L, exhausted.UnscheduledFiles);
    }

    private async Task<bool> RetryAsync(PostgresBackgroundJobQueue.MaterialBackfillBinding binding, Guid file, int attempts)
    {
        await using var connection = await _fixture.Source.OpenConnectionAsync();
        await using var tx = await connection.BeginTransactionAsync(IsolationLevel.ReadCommitted);
        var result = await PostgresBackgroundJobQueue.MaterialRetryInTransactionAsync(tx, binding, file, attempts);
        await tx.CommitAsync();
        return result;
    }

    private async Task<PostgresBackgroundJobQueue.MaterialBackfillBinding> PrepareBackfillAsync()
    {
        PostgresBackgroundJobQueue.MaterialBackfillBinding binding = new(Guid.NewGuid(), Guid.NewGuid(),
            "https://s3.example.invalid", "test-materials", "ru-1");
        await using var command = _fixture.Source.CreateCommand("""
            CREATE SCHEMA IF NOT EXISTS platform;
            CREATE TABLE IF NOT EXISTS platform."TeacherFileAssets" (
                "WorkspaceId" uuid NOT NULL, "Id" uuid NOT NULL, "SizeBytes" bigint NOT NULL, "Sha256" text NOT NULL,
                "DeletedAt" timestamptz, PRIMARY KEY ("WorkspaceId", "Id")
            );
            CREATE TABLE IF NOT EXISTS platform."TeacherFileContents" (
                "WorkspaceId" uuid NOT NULL, "FileId" uuid NOT NULL, "Bytes" bytea NOT NULL, PRIMARY KEY ("WorkspaceId", "FileId")
            );
            CREATE TABLE IF NOT EXISTS tas_background_sa09.material_worker_bindings (
                deployment_id uuid NOT NULL, workspace_id uuid NOT NULL, object_origin text NOT NULL,
                object_bucket text NOT NULL, object_region text NOT NULL, enabled boolean NOT NULL,
                PRIMARY KEY (deployment_id, workspace_id)
            );
            INSERT INTO tas_background_sa09.material_worker_bindings
                VALUES (@deployment, @workspace, @origin, @bucket, @region, true)
            """);
        command.Parameters.AddWithValue("workspace", binding.Workspace);
        command.Parameters.AddWithValue("deployment", binding.Deployment);
        command.Parameters.AddWithValue("origin", binding.Origin);
        command.Parameters.AddWithValue("bucket", binding.Bucket);
        command.Parameters.AddWithValue("region", binding.Region);
        await command.ExecuteNonQueryAsync();
        return binding;
    }

    private async Task InsertBackfillAssetAsync(Guid workspace, Guid id, long size, bool deleted = false, bool hasContent = true,
        bool wrongLength = false, bool lowerHash = false)
    {
        await using var command = _fixture.Source.CreateCommand("""
            INSERT INTO platform."TeacherFileAssets"
                VALUES (@workspace, @id, @size, repeat(CASE WHEN @lowerHash THEN 'a' ELSE 'A' END, 64), CASE WHEN @deleted THEN now() END);
            INSERT INTO platform."TeacherFileContents"
                SELECT @workspace, @id, decode(repeat('00', CASE WHEN @wrongLength THEN 1 ELSE @size::int END), 'hex')
                WHERE @hasContent
            """);
        command.Parameters.AddWithValue("workspace", workspace);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("size", size);
        command.Parameters.AddWithValue("deleted", deleted);
        command.Parameters.AddWithValue("hasContent", hasContent);
        command.Parameters.AddWithValue("wrongLength", wrongLength);
        command.Parameters.AddWithValue("lowerHash", lowerHash);
        await command.ExecuteNonQueryAsync();
    }

    private async Task<PostgresBackgroundJobQueue.MaterialBackfillReport> BackfillAsync(
        PostgresBackgroundJobQueue.MaterialBackfillBinding binding, bool apply, int maxRecords, int maxBytes)
    {
        await using var connection = await _fixture.Source.OpenConnectionAsync();
        await using var tx = await connection.BeginTransactionAsync(IsolationLevel.ReadCommitted);
        if (!apply)
        {
            await using var readOnly = new NpgsqlCommand("SET TRANSACTION READ ONLY", connection, tx);
            await readOnly.ExecuteNonQueryAsync();
        }
        var result = await PostgresBackgroundJobQueue.MaterialBackfillInTransactionAsync(tx, binding, maxRecords, maxBytes, apply);
        await tx.CommitAsync();
        return result;
    }

    private async Task PrepareOutboxFixtureDomainAsync()
    {
        await using var command = _fixture.Source.CreateCommand("""
            CREATE TABLE IF NOT EXISTS tas_background_sa09.outbox_test_domain (
                workspace_id uuid PRIMARY KEY,
                revision integer NOT NULL
            )
            """);
        await command.ExecuteNonQueryAsync();
    }

    private static async Task InsertOutboxFixtureDomainAsync(
        NpgsqlConnection connection, NpgsqlTransaction transaction, Guid workspaceId)
    {
        await using var command = new NpgsqlCommand("""
            INSERT INTO tas_background_sa09.outbox_test_domain (workspace_id, revision) VALUES (@workspace, 1)
            """, connection, transaction);
        command.Parameters.AddWithValue("workspace", workspaceId);
        Assert.Equal(1, await command.ExecuteNonQueryAsync());
    }

    private static async Task<int?> ReadOutboxFixtureDomainAsync(NpgsqlConnection connection, Guid workspaceId)
    {
        await using var command = new NpgsqlCommand("""
            SELECT revision FROM tas_background_sa09.outbox_test_domain WHERE workspace_id = @workspace
            """, connection);
        command.Parameters.AddWithValue("workspace", workspaceId);
        return (int?)await command.ExecuteScalarAsync();
    }
}
