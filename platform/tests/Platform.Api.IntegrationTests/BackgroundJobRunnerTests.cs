using TestingHosting.Platform.BackgroundJobs;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class BackgroundJobRunnerTests
{
    private static readonly BackgroundJobRunnerOptions Options = new(
        TimeSpan.FromSeconds(45), TimeSpan.FromSeconds(10), TimeSpan.FromSeconds(6));

    [Theory]
    [InlineData((int)BackgroundJobHandlerResult.Succeeded, (int)BackgroundJobRunOutcome.Succeeded, "complete")]
    [InlineData((int)BackgroundJobHandlerResult.Retry, (int)BackgroundJobRunOutcome.RetryRequested, "retry")]
    [InlineData((int)BackgroundJobHandlerResult.Failed, (int)BackgroundJobRunOutcome.DeadLettered, "fail")]
    public async Task RegisteredHandlerOnlyCanProduceOneFencedDecision(
        int resultValue, int outcomeValue, string terminal)
    {
        var result = (BackgroundJobHandlerResult)resultValue;
        var outcome = (BackgroundJobRunOutcome)outcomeValue;
        var queue = new QueueStub();
        var job = Assert.IsType<BackgroundJobLease>(queue.Lease);
        var handlerRuns = 0;
        var runner = NewRunner(queue, new Handler(job.Kind, (lease, token) =>
        {
            Assert.Equal(job, lease);
            Assert.False(token.IsCancellationRequested);
            handlerRuns++;
            return Task.FromResult(result);
        }), new Handler("fixture.other_kind", (_, _) => throw new InvalidOperationException()));
        Assert.Equal(outcome, await runner.RunOneAsync(job.WorkspaceId));
        Assert.Equal(1, handlerRuns);
        Assert.Equal(["fixture.kind", "fixture.other_kind"], queue.RequestedKinds);
        Assert.Equal(terminal, queue.TerminalAction);
        Assert.Equal(result == BackgroundJobHandlerResult.Retry ? TimeSpan.FromSeconds(24) : null, queue.RetryDelay);
    }

    [Fact]
    public async Task RetryDelayIsCappedAndARejectedWriteReportsLostLease()
    {
        var queue = new QueueStub { Finalize = false };
        queue.Lease = queue.Lease! with { Generation = 10 };
        var runner = NewRunner(queue, new Handler(queue.Lease.Kind, (_, _) =>
            Task.FromResult(BackgroundJobHandlerResult.Retry)));
        Assert.Equal(BackgroundJobRunOutcome.LeaseLost, await runner.RunOneAsync(queue.Lease.WorkspaceId));
        Assert.Equal("retry", queue.TerminalAction);
        Assert.Equal(TimeSpan.FromMinutes(5), queue.RetryDelay);
    }

    [Fact]
    public async Task UnexpectedHandlerFaultIsTerminalRatherThanAnAutomaticRetry()
    {
        var queue = new QueueStub();
        var job = Assert.IsType<BackgroundJobLease>(queue.Lease);
        var runner = NewRunner(queue, new Handler(job.Kind, (_, _) =>
            Task.FromException<BackgroundJobHandlerResult>(new InvalidOperationException("fixture error"))));
        Assert.Equal(BackgroundJobRunOutcome.DeadLettered, await runner.RunOneAsync(job.WorkspaceId));
        Assert.Equal("fail", queue.TerminalAction);
        Assert.Null(queue.RetryDelay);
    }

    [Fact]
    public async Task NoHandlerOrPreCancelledRunNeverClaims()
    {
        var queue = new QueueStub();
        var job = Assert.IsType<BackgroundJobLease>(queue.Lease);
        Assert.Equal(BackgroundJobRunOutcome.Idle, await NewRunner(queue).RunOneAsync(job.WorkspaceId));
        using var stop = new CancellationTokenSource();
        stop.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => NewRunner(queue,
            new Handler(job.Kind, (_, _) => throw new InvalidOperationException())).RunOneAsync(job.WorkspaceId, stop.Token));
        Assert.Empty(queue.RequestedKinds);
        Assert.Null(queue.TerminalAction);
    }

    [Fact]
    public async Task MismatchedWorkspaceIsNeverDispatchedOrWritten()
    {
        var queue = new QueueStub();
        var job = Assert.IsType<BackgroundJobLease>(queue.Lease);
        var calls = 0;
        var runner = NewRunner(queue, new Handler(job.Kind, (_, _) =>
        {
            calls++;
            return Task.FromResult(BackgroundJobHandlerResult.Succeeded);
        }));
        await Assert.ThrowsAsync<InvalidOperationException>(() => runner.RunOneAsync(Guid.NewGuid()));
        Assert.Equal(0, calls);
        Assert.Null(queue.TerminalAction);
    }

    private static BackgroundJobRunner NewRunner(QueueStub queue, params Handler[] handlers) =>
        new(queue, handlers, TimeProvider.System, Options);

    private sealed record Handler(string Kind, Func<BackgroundJobLease, CancellationToken,
        Task<BackgroundJobHandlerResult>> Run) : IBackgroundJobHandler
    {
        public Task<BackgroundJobHandlerResult> ExecuteAsync(BackgroundJobLease job, CancellationToken ct) => Run(job, ct);
    }

    private sealed class QueueStub : IBackgroundJobQueue
    {
        public BackgroundJobLease? Lease { get; set; } =
            new(Guid.NewGuid(), Guid.NewGuid(), "fixture.kind", "{}", 3, DateTime.UtcNow.AddSeconds(45));
        public string[] RequestedKinds { get; private set; } = [];
        public string? TerminalAction { get; private set; }
        public TimeSpan? RetryDelay { get; private set; }
        public bool Finalize { get; init; } = true;

        public Task<BackgroundJobLease?> ClaimAsync(Guid workspaceId, IReadOnlyCollection<string> supportedKinds,
            TimeSpan leaseDuration, CancellationToken ct = default)
        {
            RequestedKinds = [.. supportedKinds];
            return Task.FromResult(Lease);
        }

        public Task<bool> RenewAsync(BackgroundJobLease lease, TimeSpan leaseDuration, CancellationToken ct = default) =>
            throw new InvalidOperationException("This handle is synchronous and does not need a renewal.");
        public Task<bool> CompleteAsync(BackgroundJobLease lease, CancellationToken ct = default) => Finish(lease, "complete");
        public Task<bool> FailAsync(BackgroundJobLease lease, CancellationToken ct = default) => Finish(lease, "fail");
        public Task<bool> RetryAsync(BackgroundJobLease lease, TimeSpan delay, CancellationToken ct = default)
        {
            RetryDelay = delay;
            return Finish(lease, "retry");
        }

        private Task<bool> Finish(BackgroundJobLease lease, string action)
        {
            Assert.Equal(Lease, lease);
            Assert.Null(TerminalAction);
            TerminalAction = action;
            return Task.FromResult(Finalize);
        }
    }
}
