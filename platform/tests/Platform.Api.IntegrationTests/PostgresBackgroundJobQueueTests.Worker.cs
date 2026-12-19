using TestingHosting.Platform.BackgroundJobs;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class PostgresBackgroundJobQueueTests
{
    [IsolatedPostgresFact]
    public async Task WorkerTakesOverAbandonedKnownKindWithoutTouchingOtherKinds()
    {
        var workspace = Guid.NewGuid();
        var queue = _fixture.Queue;
        var inactiveForeign = await queue.EnqueueAsync(workspace, "fixture.foreign", "external-worker", "{}", 1);
        var foreignLease = Assert.IsType<BackgroundJobLease>(
            await queue.ClaimAsync(workspace, ["fixture.foreign"], LeaseDuration));
        Assert.Equal(inactiveForeign.JobId, foreignLease.JobId);
        var pendingForeign = await queue.EnqueueAsync(workspace, "fixture.foreign", "queued-elsewhere", "{}", 2);
        var abandoned = await queue.EnqueueAsync(workspace, "fixture.known", "recover", "{}", 2);
        var old = Assert.IsType<BackgroundJobLease>(await queue.ClaimAsync(workspace, ["fixture.known"], LeaseDuration));
        Assert.Equal(abandoned.JobId, old.JobId);

        await using var expire = _fixture.Source.CreateCommand("""
            UPDATE tas_background_sa09.jobs SET lease_expires_at = clock_timestamp() - interval '1 second'
            WHERE workspace_id = @workspace AND state = 'running'
            """);
        expire.Parameters.AddWithValue("workspace", workspace);
        Assert.Equal(2, await expire.ExecuteNonQueryAsync());

        var handler = new CaptureHandler();
        var runner = new BackgroundJobRunner(queue, [handler], TimeProvider.System,
            new(TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(4)));
        Assert.Equal(BackgroundJobRunOutcome.Succeeded, await runner.RunOneAsync(workspace));
        var recovered = Assert.IsType<BackgroundJobLease>(handler.Lease);
        Assert.Equal(old.JobId, recovered.JobId);
        Assert.Equal(old.Generation + 1, recovered.Generation);
        Assert.False(await queue.CompleteAsync(old));
        Assert.Equal(BackgroundJobRunOutcome.Idle, await runner.RunOneAsync(workspace));

        await using var foreignState = _fixture.Source.CreateCommand("""
            SELECT state FROM tas_background_sa09.jobs WHERE workspace_id = @workspace AND job_id = @id
            """);
        foreignState.Parameters.AddWithValue("workspace", workspace);
        foreignState.Parameters.AddWithValue("id", inactiveForeign.JobId);
        Assert.Equal("running", await foreignState.ExecuteScalarAsync());
        foreignState.Parameters["id"].Value = pendingForeign.JobId;
        Assert.Equal("queued", await foreignState.ExecuteScalarAsync());
    }

    [IsolatedPostgresFact]
    public async Task PermanentHandlerFailureWritesDeadWithoutConsumingRemainingAttempts()
    {
        var workspace = Guid.NewGuid();
        var queue = _fixture.Queue;
        var job = await queue.EnqueueAsync(workspace, "fixture.known", "permanent", "{}", 3);
        var handler = new CaptureHandler(BackgroundJobHandlerResult.Failed);
        var runner = new BackgroundJobRunner(queue, [handler], TimeProvider.System,
            new(TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(4)));

        Assert.Equal(BackgroundJobRunOutcome.DeadLettered, await runner.RunOneAsync(workspace));
        Assert.Equal(BackgroundJobRunOutcome.Idle, await runner.RunOneAsync(workspace));
        await using var terminal = _fixture.Source.CreateCommand("""
            SELECT state, attempts FROM tas_background_sa09.jobs WHERE workspace_id = @workspace AND job_id = @id
            """);
        terminal.Parameters.AddWithValue("workspace", workspace);
        terminal.Parameters.AddWithValue("id", job.JobId);
        await using var reader = await terminal.ExecuteReaderAsync();
        Assert.True(await reader.ReadAsync());
        Assert.Equal("dead", reader.GetString(0));
        Assert.Equal(1, reader.GetInt32(1));
    }

    private sealed class CaptureHandler(BackgroundJobHandlerResult result = BackgroundJobHandlerResult.Succeeded) : IBackgroundJobHandler
    {
        public string Kind => "fixture.known";
        public BackgroundJobLease? Lease { get; private set; }

        public Task<BackgroundJobHandlerResult> ExecuteAsync(BackgroundJobLease job, CancellationToken ct)
        {
            ct.ThrowIfCancellationRequested();
            Assert.Null(Lease);
            Lease = job;
            return Task.FromResult(result);
        }
    }
}
