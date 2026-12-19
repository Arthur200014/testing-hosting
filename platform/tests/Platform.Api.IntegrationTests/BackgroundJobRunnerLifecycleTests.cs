using TestingHosting.Platform.BackgroundJobs;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class BackgroundJobRunnerLifecycleTests
{
    private static readonly TimeSpan TestTimeout = TimeSpan.FromSeconds(5);
    private static readonly BackgroundJobRunnerOptions Options = new(
        TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(4));

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task RenewalRejectionOrFailureCancelsHandlerAndCannotAcknowledgeAReportedSuccess(bool fault)
    {
        var clock = new ManualClock();
        var queue = new HarnessQueue();
        queue.Renew = _ => fault
            ? Task.FromException<bool>(new InvalidOperationException("fixture failure"))
            : Task.FromResult(false);
        var handler = new PausedHandler();
        var runner = new BackgroundJobRunner(queue, [handler], clock, Options);
        using var stop = new CancellationTokenSource();
        var run = runner.RunOneAsync(queue.Lease.WorkspaceId, stop.Token);
        try
        {
            await handler.Entered.Task.WaitAsync(TestTimeout);
            var timer = await clock.FirstTimer.Task.WaitAsync(TestTimeout);
            timer.Fire();
            await handler.CancellationObserved.Task.WaitAsync(TestTimeout);
            Assert.False(run.IsCompleted);
            Assert.Equal(0, queue.TerminalCalls);

            // Deliberately return success after cancellation so the runner must fence it anyway.
            handler.Release.TrySetResult();
            Assert.Equal(BackgroundJobRunOutcome.LeaseLost, await run.WaitAsync(TestTimeout));
            Assert.Equal(1, queue.Claims);
            Assert.Equal(1, queue.Renewals);
            Assert.Equal(0, queue.TerminalCalls);
        }
        finally
        {
            stop.Cancel();
            handler.Release.TrySetResult();
        }
    }

    [Fact]
    public async Task ShutdownCancelsInFlightHandlerAndLeavesLeaseWithoutTerminalWrite()
    {
        var clock = new ManualClock();
        var queue = new HarnessQueue();
        var handler = new PausedHandler();
        var runner = new BackgroundJobRunner(queue, [handler], clock, Options);
        using var stop = new CancellationTokenSource();
        var run = runner.RunOneAsync(queue.Lease.WorkspaceId, stop.Token);
        try
        {
            var handlerToken = await handler.Entered.Task.WaitAsync(TestTimeout);
            stop.Cancel();
            await handler.CancellationObserved.Task.WaitAsync(TestTimeout);
            Assert.True(handlerToken.IsCancellationRequested);
            Assert.False(run.IsCompleted);
            Assert.Equal(0, queue.TerminalCalls);

            handler.Release.TrySetResult();
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => run.WaitAsync(TestTimeout));
            Assert.Equal(1, queue.Claims);
            Assert.Equal(0, queue.Renewals);
            Assert.Equal(0, queue.TerminalCalls);
        }
        finally
        {
            stop.Cancel();
            handler.Release.TrySetResult();
        }
    }

    [Fact]
    public async Task HandlerSuccessWaitsForOutstandingLeaseCheckAndDoesNotAcknowledgeRejection()
    {
        var clock = new ManualClock();
        var queue = new HarnessQueue();
        var leaseCheck = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        var renewalEntered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        queue.Renew = _ =>
        {
            renewalEntered.TrySetResult();
            return leaseCheck.Task;
        };
        var handler = new PausedHandler();
        var runner = new BackgroundJobRunner(queue, [handler], clock, Options);
        using var stop = new CancellationTokenSource();
        var run = runner.RunOneAsync(queue.Lease.WorkspaceId, stop.Token);
        try
        {
            await handler.Entered.Task.WaitAsync(TestTimeout);
            (await clock.FirstTimer.Task.WaitAsync(TestTimeout)).Fire();
            await renewalEntered.Task.WaitAsync(TestTimeout);
            handler.Release.TrySetResult();
            await handler.ResultReady.Task.WaitAsync(TestTimeout);
            // Keep the renewal outstanding until the handler has reported success.
            Assert.False(run.IsCompleted);
            Assert.Equal(0, queue.TerminalCalls);

            leaseCheck.TrySetResult(false);
            Assert.Equal(BackgroundJobRunOutcome.LeaseLost, await run.WaitAsync(TestTimeout));
            Assert.Equal(0, queue.TerminalCalls);
        }
        finally
        {
            stop.Cancel();
            handler.Release.TrySetResult();
            leaseCheck.TrySetResult(false);
        }
    }

    [Fact]
    public async Task RenewalTimeoutCancelsHandlerAndDoesNotWriteATerminalState()
    {
        var clock = new ManualClock();
        var queue = new HarnessQueue();
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        queue.Renew = async ct =>
        {
            started.TrySetResult();
            await Task.Delay(Timeout.InfiniteTimeSpan, ct);
            return true;
        };
        var handler = new PausedHandler();
        var runner = new BackgroundJobRunner(queue, [handler], clock, Options);
        using var stop = new CancellationTokenSource();
        var run = runner.RunOneAsync(queue.Lease.WorkspaceId, stop.Token);
        try
        {
            await handler.Entered.Task.WaitAsync(TestTimeout);
            (await clock.FirstTimer.Task.WaitAsync(TestTimeout)).Fire();
            await started.Task.WaitAsync(TestTimeout);
            (await clock.SecondTimer.Task.WaitAsync(TestTimeout)).Fire();
            await handler.CancellationObserved.Task.WaitAsync(TestTimeout);
            Assert.Equal(0, queue.TerminalCalls);

            handler.Release.TrySetResult();
            Assert.Equal(BackgroundJobRunOutcome.LeaseLost, await run.WaitAsync(TestTimeout));
            Assert.Equal(1, queue.Renewals);
            Assert.Equal(0, queue.TerminalCalls);
        }
        finally
        {
            stop.Cancel();
            handler.Release.TrySetResult();
        }
    }

    private sealed class ManualClock : TimeProvider
    {
        private int _timerCount;
        public TaskCompletionSource<ManualTimer> FirstTimer { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource<ManualTimer> SecondTimer { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);

        public override ITimer CreateTimer(TimerCallback callback, object? state, TimeSpan dueTime, TimeSpan period)
        {
            var timer = new ManualTimer(callback, state);
            switch (Interlocked.Increment(ref _timerCount))
            {
                case 1: FirstTimer.TrySetResult(timer); break;
                case 2: SecondTimer.TrySetResult(timer); break;
            }
            return timer;
        }
    }

    private sealed class ManualTimer(TimerCallback callback, object? state) : ITimer
    {
        private int _disposed;
        public bool Change(TimeSpan dueTime, TimeSpan period) => Volatile.Read(ref _disposed) == 0;
        public void Fire()
        {
            if (Volatile.Read(ref _disposed) == 0)
                callback(state);
        }
        public void Dispose() => Interlocked.Exchange(ref _disposed, 1);
        public ValueTask DisposeAsync()
        {
            Dispose();
            return ValueTask.CompletedTask;
        }
    }

    private sealed class PausedHandler : IBackgroundJobHandler
    {
        public string Kind => HarnessQueue.JobKind;
        public TaskCompletionSource<CancellationToken> Entered { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource CancellationObserved { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource Release { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
        public TaskCompletionSource ResultReady { get; } =
            new(TaskCreationOptions.RunContinuationsAsynchronously);

        public async Task<BackgroundJobHandlerResult> ExecuteAsync(BackgroundJobLease job, CancellationToken ct)
        {
            using var watch = ct.Register(() => CancellationObserved.TrySetResult());
            Entered.TrySetResult(ct);
            await Release.Task;
            ResultReady.TrySetResult();
            return BackgroundJobHandlerResult.Succeeded;
        }
    }

    private sealed class HarnessQueue : IBackgroundJobQueue
    {
        public const string JobKind = "fixture.worker-life";
        private int _claimCount, _renewCount, _terminalCount;
        public int Claims => Volatile.Read(ref _claimCount);
        public int Renewals => Volatile.Read(ref _renewCount);
        public int TerminalCalls => Volatile.Read(ref _terminalCount);
        public Func<CancellationToken, Task<bool>> Renew { get; set; } = _ => Task.FromResult(true);
        public BackgroundJobLease Lease { get; } =
            new(Guid.NewGuid(), Guid.NewGuid(), JobKind, "{}", 1, DateTime.UtcNow.AddMinutes(2));

        public Task<BackgroundJobLease?> ClaimAsync(
            Guid workspaceId, IReadOnlyCollection<string> supportedKinds, TimeSpan leaseDuration, CancellationToken ct = default)
        {
            ct.ThrowIfCancellationRequested();
            Assert.Equal(Lease.WorkspaceId, workspaceId);
            Assert.Equal(JobKind, Assert.Single(supportedKinds));
            Interlocked.Increment(ref _claimCount);
            return Task.FromResult<BackgroundJobLease?>(Lease);
        }

        public Task<bool> RenewAsync(BackgroundJobLease lease, TimeSpan leaseDuration, CancellationToken ct = default)
        {
            Interlocked.Increment(ref _renewCount);
            return Renew(ct);
        }

        public Task<bool> CompleteAsync(BackgroundJobLease lease, CancellationToken ct = default) => FinalizeCall();
        public Task<bool> RetryAsync(BackgroundJobLease lease, TimeSpan delay, CancellationToken ct = default) => FinalizeCall();
        public Task<bool> FailAsync(BackgroundJobLease lease, CancellationToken ct = default) => FinalizeCall();

        private Task<bool> FinalizeCall()
        {
            Interlocked.Increment(ref _terminalCount);
            return Task.FromResult(true);
        }
    }
}
