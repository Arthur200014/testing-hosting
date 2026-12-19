using Npgsql;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class PostgresBackgroundJobQueueTests
{
    private static readonly TimeSpan ConcurrencyTestLease = TimeSpan.FromMinutes(2);

    [IsolatedPostgresFact]
    public async Task ParallelWorkersClaimEachJobOnceAndCannotMutateAnotherWorkspace()
    {
        var queue = _fixture.Queue;
        var workspace = Guid.NewGuid();
        var foreignWorkspace = Guid.NewGuid();
        var ids = new HashSet<Guid>();
        for (var i = 0; i < 6; i++)
            ids.Add((await queue.EnqueueAsync(workspace, "fixture.concurrency", $"task:{i}", "{}", 3)).JobId);
        var foreignId = (await queue.EnqueueAsync(foreignWorkspace, "fixture.concurrency", "task:0", "{}", 3)).JobId;

        var begin = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var competingWorkers = Enumerable.Range(0, 10).Select(async _ =>
        {
            await begin.Task;
            return await queue.ClaimAsync(workspace, ConcurrencyTestLease);
        }).ToArray();
        begin.SetResult();
        var results = await Task.WhenAll(competingWorkers);
        var claimed = results.OfType<TestingHosting.Platform.BackgroundJobs.BackgroundJobLease>().ToArray();
        Assert.Equal(6, claimed.Length);
        Assert.Equal(4, results.Count(x => x is null));
        Assert.True(ids.SetEquals(claimed.Select(x => x.JobId)));
        Assert.All(claimed, x =>
        {
            Assert.Equal(workspace, x.WorkspaceId);
            Assert.Equal(1, x.Generation);
        });
        var foreignLease = await queue.ClaimAsync(foreignWorkspace, ConcurrencyTestLease);
        Assert.NotNull(foreignLease);
        Assert.Equal(foreignId, foreignLease.JobId);
        var wrongWorkspace = foreignLease with { WorkspaceId = workspace };
        Assert.False(await queue.RenewAsync(wrongWorkspace, ConcurrencyTestLease));
        Assert.False(await queue.CompleteAsync(wrongWorkspace));
        Assert.False(await queue.RetryAsync(wrongWorkspace, TimeSpan.Zero));
        Assert.False(await queue.CancelAsync(workspace, foreignId));
        Assert.True(await queue.CompleteAsync(foreignLease));
    }

    [IsolatedPostgresFact]
    public async Task ExpiredGenerationCannotBeRenewedCompletedOrRequeuedBeforeOrAfterReclaim()
    {
        var queue = _fixture.Queue;
        var workspace = Guid.NewGuid();
        var id = (await queue.EnqueueAsync(workspace, "fixture.reclaim", "first", "{}", 3)).JobId;
        var stale = await queue.ClaimAsync(workspace, ConcurrencyTestLease);
        Assert.NotNull(stale);
        Assert.Equal(id, stale.JobId);
        Assert.Null(await queue.ClaimAsync(workspace, ConcurrencyTestLease));

        await ExpireJobFixtureLeaseAsync(workspace, id);
        Assert.False(await queue.RenewAsync(stale, ConcurrencyTestLease));
        Assert.False(await queue.CompleteAsync(stale));
        Assert.False(await queue.RetryAsync(stale, TimeSpan.Zero));

        var replacement = await queue.ClaimAsync(workspace, ConcurrencyTestLease);
        Assert.NotNull(replacement);
        Assert.Equal(id, replacement.JobId);
        Assert.Equal(stale.Generation + 1, replacement.Generation);
        Assert.False(await queue.RenewAsync(stale, ConcurrencyTestLease));
        Assert.False(await queue.CompleteAsync(stale));
        Assert.False(await queue.RetryAsync(stale, TimeSpan.Zero));
        Assert.True(await queue.CompleteAsync(replacement));
        Assert.False(await queue.CompleteAsync(replacement));
        Assert.Null(await queue.ClaimAsync(workspace, ConcurrencyTestLease));
    }

    [IsolatedPostgresFact]
    public async Task LastExpiredAttemptIsDeadAndReadyJobIsStillClaimed()
    {
        var queue = _fixture.Queue;
        var workspace = Guid.NewGuid();
        var terminal = (await queue.EnqueueAsync(workspace, "fixture.exhaustion", "old", "{}", 1)).JobId;
        var lease = await queue.ClaimAsync(workspace, ConcurrencyTestLease);
        Assert.NotNull(lease);
        Assert.Equal(terminal, lease.JobId);
        await ExpireJobFixtureLeaseAsync(workspace, terminal);
        var next = (await queue.EnqueueAsync(workspace, "fixture.exhaustion", "next", "{}", 3)).JobId;

        var claimed = await queue.ClaimAsync(workspace, ConcurrencyTestLease);
        Assert.NotNull(claimed);
        Assert.Equal(next, claimed.JobId);
        await using var verify = _fixture.Source.CreateCommand("""
            SELECT state, attempts, finished_at IS NOT NULL, lease_expires_at IS NULL
            FROM tas_background_sa09.jobs WHERE workspace_id = @workspace AND job_id = @id
            """);
        verify.Parameters.AddWithValue("workspace", workspace);
        verify.Parameters.AddWithValue("id", terminal);
        await using var row = await verify.ExecuteReaderAsync();
        Assert.True(await row.ReadAsync());
        Assert.Equal("dead", row.GetString(0));
        Assert.Equal(1, row.GetInt32(1));
        Assert.True(row.GetBoolean(2));
        Assert.True(row.GetBoolean(3));
        Assert.False(await queue.CompleteAsync(lease));
        Assert.False(await queue.CancelAsync(workspace, terminal));
    }

    [IsolatedPostgresFact]
    public async Task ClaimSkipsLockedReadyJobAndLeavesItAvailableForAnotherWorker()
    {
        var queue = _fixture.Queue;
        var workspace = Guid.NewGuid();
        var locked = (await queue.EnqueueAsync(workspace, "fixture.lock", "first", "{}", 3)).JobId;
        var next = (await queue.EnqueueAsync(workspace, "fixture.lock", "next", "{}", 3)).JobId;
        await using var serverConnection = await _fixture.Source.OpenConnectionAsync();
        await using var transaction = await serverConnection.BeginTransactionAsync();
        await using (var rowLock = new NpgsqlCommand("""
            SELECT job_id FROM tas_background_sa09.jobs WHERE workspace_id = @workspace AND job_id = @id FOR UPDATE
            """, serverConnection, transaction))
        {
            rowLock.Parameters.AddWithValue("workspace", workspace);
            rowLock.Parameters.AddWithValue("id", locked);
            Assert.Equal(locked, Assert.IsType<Guid>(await rowLock.ExecuteScalarAsync()));
        }
        // A broken blocking claim times out while the fixture deliberately holds the row lock.
        using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        var unlocked = await queue.ClaimAsync(workspace, ConcurrencyTestLease, limit.Token);
        Assert.NotNull(unlocked);
        Assert.Equal(next, unlocked.JobId);
        await transaction.RollbackAsync();

        var formerlyLocked = await queue.ClaimAsync(workspace, ConcurrencyTestLease);
        Assert.NotNull(formerlyLocked);
        Assert.Equal(locked, formerlyLocked.JobId);
    }

    private async Task ExpireJobFixtureLeaseAsync(Guid workspace, Guid id)
    {
        await using var expire = _fixture.Source.CreateCommand("""
            UPDATE tas_background_sa09.jobs SET lease_expires_at = clock_timestamp() - interval '1 second'
            WHERE workspace_id = @workspace AND job_id = @id AND state = 'running'
            """);
        expire.Parameters.AddWithValue("workspace", workspace);
        expire.Parameters.AddWithValue("id", id);
        Assert.Equal(1, await expire.ExecuteNonQueryAsync());
    }
}
