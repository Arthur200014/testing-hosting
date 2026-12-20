using System.Text.Json;
using Npgsql;
using TestingHosting.Platform.BackgroundJobs;

namespace TestingHosting.Platform.BackgroundWorker;

// Composition supplies approved handlers and a bounded scope; the process never discovers a
// workspace or a handler from job payloads. Queue state is protected by the existing DB fence.
internal static class BackgroundWorkerProcess
{
    internal static async Task<int> RunAsync(BackgroundJobRunner runner, Guid workspaceId,
        TimeSpan idleDelay, CancellationToken stopping, Func<CancellationToken, Task<bool>>? canClaim = null)
    {
        WorkerEvents.Emit("worker_started");
        try
        {
            var failures = 0;
            while (true)
            {
                stopping.ThrowIfCancellationRequested();
                BackgroundJobRunOutcome outcome;
                try
                {
                    if (canClaim is not null && !await canClaim(stopping))
                    {
                        WorkerEvents.Emit("material_binding_revoked");
                        return 64;
                    }
                    outcome = await runner.RunOneAsync(workspaceId, stopping);
                    failures = 0;
                }
                catch (NpgsqlException error) when (error.IsTransient && !stopping.IsCancellationRequested)
                {
                    // A connection fault may leave a lease behind; normal expiry allows recovery.
                    WorkerEvents.Emit("queue_unavailable");
                    if (++failures == 3) return 70;
                    await Task.Delay(TimeSpan.FromMilliseconds(250 * failures), stopping);
                    continue;
                }

                if (outcome != BackgroundJobRunOutcome.Idle)
                    WorkerEvents.Finished(outcome);
                // Bound polling also when the queue is busy, rather than monopolizing the pool.
                await Task.Delay(idleDelay, stopping);
            }
        }
        catch (OperationCanceledException) when (stopping.IsCancellationRequested)
        {
            return 0;
        }
        catch (Exception)
        {
            // Fixed events only: no payload, job ID, connection settings or exception text.
            WorkerEvents.Emit("worker_failed");
            return 70;
        }
        finally
        {
            WorkerEvents.Emit("worker_stopped");
        }
    }
}

internal static class WorkerEvents
{
    public static void Emit(string name) => Console.WriteLine(JsonSerializer.Serialize(new { @event = name }));
    public static void MaterialFailure(string phase, string reason, int? httpStatus = null) =>
        Console.WriteLine(JsonSerializer.Serialize(new { @event = "material_copy_failure", phase, reason, http_status = httpStatus }));
    public static void Started(int generation) =>
        Console.WriteLine(JsonSerializer.Serialize(new { @event = "job_started", generation }));
    public static void Finished(BackgroundJobRunOutcome outcome) =>
        Console.WriteLine(JsonSerializer.Serialize(new { @event = "job_finished", outcome = outcome.ToString() }));
}
