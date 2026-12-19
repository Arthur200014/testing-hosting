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
