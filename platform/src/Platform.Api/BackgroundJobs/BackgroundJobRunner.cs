namespace TestingHosting.Platform.BackgroundJobs;

internal interface IBackgroundJobQueue
{
    Task<BackgroundJobLease?> ClaimAsync(Guid workspaceId, IReadOnlyCollection<string> supportedKinds,
        TimeSpan leaseDuration, CancellationToken ct = default);
    Task<bool> RenewAsync(BackgroundJobLease lease, TimeSpan leaseDuration, CancellationToken ct = default);
    Task<bool> CompleteAsync(BackgroundJobLease lease, CancellationToken ct = default);
    Task<bool> RetryAsync(BackgroundJobLease lease, TimeSpan delay, CancellationToken ct = default);
    Task<bool> FailAsync(BackgroundJobLease lease, CancellationToken ct = default);
}

internal interface IBackgroundJobHandler
{
    string Kind { get; }
    Task<BackgroundJobHandlerResult> ExecuteAsync(BackgroundJobLease job, CancellationToken ct);
}

internal enum BackgroundJobHandlerResult { Failed, Succeeded, Retry }
// RetryRequested is an accepted retry decision; the queue may dead-letter it at the attempt cap.
internal enum BackgroundJobRunOutcome { Idle, Succeeded, RetryRequested, DeadLettered, LeaseLost }

internal sealed record BackgroundJobRunnerOptions(
    TimeSpan LeaseDuration, TimeSpan HeartbeatInterval, TimeSpan RetryBaseDelay);

// One unit of worker dispatch, not a hosted service. Side effects remain at-least-once; handlers
// must honor cancellation and own their fencing/idempotency before any runtime registration.
internal sealed class BackgroundJobRunner
{
    private static readonly TimeSpan MaxRetryDelay = TimeSpan.FromMinutes(5);
    private readonly IBackgroundJobQueue _queue;
    private readonly IReadOnlyDictionary<string, IBackgroundJobHandler> _handlers;
    private readonly IReadOnlyCollection<string> _kinds;
    private readonly TimeProvider _clock;
    private readonly BackgroundJobRunnerOptions _options;

    public BackgroundJobRunner(IBackgroundJobQueue queue, IEnumerable<IBackgroundJobHandler> handlers,
        TimeProvider timeProvider, BackgroundJobRunnerOptions options)
    {
        ArgumentNullException.ThrowIfNull(queue);
        ArgumentNullException.ThrowIfNull(handlers);
        ArgumentNullException.ThrowIfNull(timeProvider);
        ArgumentNullException.ThrowIfNull(options);
        if (options.HeartbeatInterval < TimeSpan.FromMilliseconds(1) ||
            options.LeaseDuration > PostgresBackgroundJobQueue.MaxLease ||
            options.HeartbeatInterval > options.LeaseDuration / 3 ||
            options.RetryBaseDelay < TimeSpan.FromMilliseconds(1) || options.RetryBaseDelay > MaxRetryDelay)
            throw new ArgumentOutOfRangeException(nameof(options));

        var registry = new Dictionary<string, IBackgroundJobHandler>(StringComparer.Ordinal);
        foreach (var handler in handlers)
        {
            ArgumentNullException.ThrowIfNull(handler);
            var kind = handler.Kind;
            if (!PostgresBackgroundJobQueue.IsValidKind(kind) || !registry.TryAdd(kind, handler) ||
                registry.Count > PostgresBackgroundJobQueue.MaxClaimKinds)
                throw new ArgumentException("Invalid or duplicate registered job kind, or too many handlers.", nameof(handlers));
        }

        _queue = queue;
        _handlers = registry;
        _kinds = registry.Keys.ToArray();
        _clock = timeProvider;
        _options = options;
    }

    public async Task<BackgroundJobRunOutcome> RunOneAsync(Guid workspaceId, CancellationToken ct = default)
    {
        if (workspaceId == Guid.Empty) throw new ArgumentException("Workspace is required.", nameof(workspaceId));
        ct.ThrowIfCancellationRequested();
        if (_kinds.Count == 0) return BackgroundJobRunOutcome.Idle;
        var lease = await _queue.ClaimAsync(workspaceId, _kinds, _options.LeaseDuration, ct);
        ct.ThrowIfCancellationRequested();
        if (lease is null) return BackgroundJobRunOutcome.Idle;
        if (lease.WorkspaceId != workspaceId || !_handlers.TryGetValue(lease.Kind, out var handler))
            throw new InvalidOperationException("The queue returned a job outside the requested dispatch scope.");

        using var handlerLifetime = CancellationTokenSource.CreateLinkedTokenSource(ct);
        using var stopHeartbeat = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var heartbeat = MaintainLeaseAsync(lease, handlerLifetime, stopHeartbeat.Token, ct);
        var result = BackgroundJobHandlerResult.Failed;
        try
        {
            handlerLifetime.Token.ThrowIfCancellationRequested();
            result = await handler.ExecuteAsync(lease, handlerLifetime.Token);
        }
        catch (OperationCanceledException) when (handlerLifetime.IsCancellationRequested)
        {
            // The final decision below distinguishes caller shutdown from a lost DB lease.
        }
        catch (Exception)
        {
            // Only a handler's explicit Retry result is retryable. Never store or log exception/payload here.
        }
        finally
        {
            // Observe an already outstanding renewal before deciding whether to perform a terminal write.
            await stopHeartbeat.CancelAsync();
        }

        var leaseHealthy = await heartbeat;
        ct.ThrowIfCancellationRequested();
        if (!leaseHealthy) return BackgroundJobRunOutcome.LeaseLost;

        return result switch
        {
            BackgroundJobHandlerResult.Succeeded =>
                await _queue.CompleteAsync(lease, ct) ? BackgroundJobRunOutcome.Succeeded : BackgroundJobRunOutcome.LeaseLost,
            BackgroundJobHandlerResult.Retry =>
                await _queue.RetryAsync(lease, RetryDelay(lease.Generation), ct)
                    ? BackgroundJobRunOutcome.RetryRequested : BackgroundJobRunOutcome.LeaseLost,
            _ => await _queue.FailAsync(lease, ct)
                ? BackgroundJobRunOutcome.DeadLettered : BackgroundJobRunOutcome.LeaseLost
        };
    }

    private async Task<bool> MaintainLeaseAsync(
        BackgroundJobLease lease, CancellationTokenSource handlerLifetime,
        CancellationToken stopScheduling, CancellationToken shutdown)
    {
        while (!stopScheduling.IsCancellationRequested)
        {
            try { await Task.Delay(_options.HeartbeatInterval, _clock, stopScheduling); }
            catch (OperationCanceledException) when (stopScheduling.IsCancellationRequested) { return true; }
            if (stopScheduling.IsCancellationRequested) return true;

            // The clock is instrumental for scheduling only. The DB owns the actual expiry decision.
            using var timeout = new CancellationTokenSource(_options.HeartbeatInterval, _clock);
            // Normal handler completion stops scheduling, not a renewal already in flight.
            using var request = CancellationTokenSource.CreateLinkedTokenSource(shutdown, timeout.Token);
            bool renewed;
            try
            {
                renewed = await _queue.RenewAsync(lease, _options.LeaseDuration, request.Token) &&
                    !timeout.IsCancellationRequested;
            }
            catch (OperationCanceledException) when (shutdown.IsCancellationRequested && !timeout.IsCancellationRequested)
            {
                // Caller shutdown is checked again before the final queue write.
                return true;
            }
            catch (Exception)
            {
                renewed = false;
            }

            if (renewed) continue;
            try { await handlerLifetime.CancelAsync(); }
            catch (AggregateException) { /* A faulty callback must not make a lost lease writable. */ }
            return false;
        }
        return true;
    }

    private TimeSpan RetryDelay(int generation)
    {
        var factor = 1 << Math.Clamp(generation - 1, 0, 9);
        return TimeSpan.FromTicks(Math.Min(MaxRetryDelay.Ticks, _options.RetryBaseDelay.Ticks * factor));
    }
}
