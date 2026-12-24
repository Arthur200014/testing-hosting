using Npgsql;
using TestingHosting.Platform.BackgroundJobs;

namespace TestingHosting.Platform.AI;

internal sealed class AiStudioGenerationHandler(NpgsqlDataSource data,IAiStudioWorker worker):IBackgroundJobHandler
{
    public string Kind=>AiStudioGenerationContract.Kind;
    public async Task<BackgroundJobHandlerResult> ExecuteAsync(BackgroundJobLease job,CancellationToken ct)
    {
        if(job.Kind!=Kind||!AiJobHandler.TryRequest(job.PayloadJson,out var id))return BackgroundJobHandlerResult.Failed;
        try
        {
            var row=await AiStudioGenerationQueue.LoadWorkAsync(data,job,id,ct);
            if(row is null)return BackgroundJobHandlerResult.Failed;
            if(row.AlreadyCompleted)return BackgroundJobHandlerResult.Succeeded;
            if(row.Input is not {} input)return BackgroundJobHandlerResult.Failed;
            var candidate=await worker.GenerateAsync(input.Canonical,ct);
            ct.ThrowIfCancellationRequested();
            if(AiStudioGenerationContract.VerifiedDocument(input,candidate) is null)return BackgroundJobHandlerResult.Failed;
            return await AiStudioGenerationQueue.CommitResultAsync(data,job,id,candidate,ct)
                ?BackgroundJobHandlerResult.Succeeded:BackgroundJobHandlerResult.Failed;
        }
        catch(AiLocalWorkerUnavailableException){return BackgroundJobHandlerResult.Retry;}
        catch(AiLocalWorkerProtocolException){return BackgroundJobHandlerResult.Failed;}
        catch(NpgsqlException e) when(e.IsTransient&&!ct.IsCancellationRequested){return BackgroundJobHandlerResult.Retry;}
    }
}
