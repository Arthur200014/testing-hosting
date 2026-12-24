using System.Text.Json;
using TestingHosting.Platform.AI;

namespace TestingHosting.Platform.BackgroundWorker;

// Explicit single request process. This entrypoint never starts API, queue,
// material mode, networking or migrations; credentials are not read from env.
internal static class LocalAiEvaluation
{
    internal static async Task<int> RunAsync(Stream input, Stream output, CancellationToken ct)
    {
        try
        {
            var payload = await AiGatewayContract.ReadBoundedAsync(input, AiGatewayContract.MaximumInputBytes, ct);
            if (AiGatewayContract.ReadWork(payload) is not { } work) return 64;
            ct.ThrowIfCancellationRequested();
            var result = AiGatewayContract.Evaluate(work);
            var bytes = JsonSerializer.SerializeToUtf8Bytes(result, AiGatewayContract.Wire);
            if (bytes.Length > AiGatewayContract.MaximumOutputBytes) return 64;
            await output.WriteAsync(bytes, ct);
            await output.FlushAsync(ct);
            return 0;
        }
        catch (InvalidDataException) { return 64; }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { return 70; }
        catch (Exception) { return 70; }
        // No diagnostics on this command's wire; stdout is only typed result.
    }
}
