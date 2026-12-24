using System.Text.Json;
using Npgsql;
using TestingHosting.Platform.BackgroundJobs;

namespace TestingHosting.Platform.AI;

internal sealed class AiJobHandler(NpgsqlDataSource data, IAiLocalWorker worker) : IBackgroundJobHandler
{
    public string Kind => AiGatewayContract.Kind;

    public async Task<BackgroundJobHandlerResult> ExecuteAsync(BackgroundJobLease job, CancellationToken ct)
    {
        if (job.Kind != Kind || !TryRequest(job.PayloadJson, out var requestId)) return BackgroundJobHandlerResult.Failed;
        try
        {
            var row = await AiGradeQueue.LoadWorkAsync(data, job, requestId, ct);
            if (row is null) return BackgroundJobHandlerResult.Failed;
            // Prior result already committed under an authorized generation. A
            // crash before queue acknowledgement must not perform another call.
            if (row.AlreadyCompleted) return BackgroundJobHandlerResult.Succeeded;
            if (row.Work is null) return BackgroundJobHandlerResult.Failed;
            var result = await worker.EvaluateAsync(row.Work, ct);
            ct.ThrowIfCancellationRequested();
            if (!AiGatewayContract.ValidResult(row.Work, result)) return BackgroundJobHandlerResult.Failed;
            return await AiGradeQueue.CommitResultAsync(data, job, requestId, result, ct)
                ? BackgroundJobHandlerResult.Succeeded : BackgroundJobHandlerResult.Failed;
        }
        catch (AiLocalWorkerUnavailableException) { return BackgroundJobHandlerResult.Retry; }
        catch (AiLocalWorkerProtocolException) { return BackgroundJobHandlerResult.Failed; }
        catch (NpgsqlException error) when (error.IsTransient && !ct.IsCancellationRequested)
        { return BackgroundJobHandlerResult.Retry; }
        // The local provider carries zero monetary cost; no retries of a future
        // paid request are inherited by this handler or activated here.
    }

    internal static bool TryRequest(string payload, out Guid requestId)
    {
        requestId = Guid.Empty;
        try
        {
            using var json = JsonDocument.Parse(payload, new JsonDocumentOptions { MaxDepth = 2 });
            var root = json.RootElement;
            return root.ValueKind == JsonValueKind.Object && root.EnumerateObject().Count() == 1 &&
                root.TryGetProperty("requestId", out var id) && id.ValueKind == JsonValueKind.String &&
                Guid.TryParseExact(id.GetString(), "D", out requestId) && requestId != Guid.Empty;
        }
        catch (JsonException) { return false; }
    }
}
