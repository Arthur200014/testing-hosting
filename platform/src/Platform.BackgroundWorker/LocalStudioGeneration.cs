using System.Text.Json;
using TestingHosting.Platform.AI;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.BackgroundWorker;

// One validated template request on redirected stdin/stdout only. No queue,
// credentials, classes, files, published lessons or network access in this mode.
internal static class LocalStudioGeneration
{
    internal static async Task<int> RunAsync(Stream input,Stream output,CancellationToken ct)
    {
        try
        {
            var bytes=await AiStudioGenerationContract.ReadBoundedAsync(input,AiStudioGenerationContract.MaximumInputBytes,ct);
            var spec=AiStudioGenerationContract.Normalize(bytes);
            if(spec is null||!StudioGenerationTemplate.TryGenerate(bytes,out var candidate,out _)||candidate is null||
                AiStudioGenerationContract.VerifiedDocument(spec,candidate) is null)return 64;
            ct.ThrowIfCancellationRequested();
            var result=JsonSerializer.SerializeToUtf8Bytes(candidate,AiStudioGenerationContract.Wire);
            if(result.Length>AiStudioGenerationContract.MaximumOutputBytes)return 64;
            await output.WriteAsync(result,ct);await output.FlushAsync(ct);return 0;
        }
        catch(InvalidDataException){return 64;}
        catch(OperationCanceledException) when(ct.IsCancellationRequested){return 70;}
        catch(Exception){return 70;}
    }
}
