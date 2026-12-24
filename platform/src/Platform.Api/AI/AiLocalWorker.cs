using System.Diagnostics;
using System.Text.Json;

namespace TestingHosting.Platform.AI;

// Closed provider abstraction: the current implementation can only invoke the
// compiled local evaluator, never resolve a provider URL or execute user code.
// A future provider requires its own approved model/usage/privacy boundary.
internal interface IAiLocalWorker
{
    Task<AiNumericResult> EvaluateAsync(AiNumericWork work, CancellationToken ct);
}
internal sealed class AiLocalWorkerUnavailableException : Exception;
internal sealed class AiLocalWorkerProtocolException : Exception;

// Actual one-shot evaluator process. No DB credentials or API tokens are
// inherited; stdin/stdout contain only the bounded local numeric snapshot and
// typed result. This is process isolation, not a general OS/network sandbox.
internal sealed class ChildAiLocalWorker(string workerDll, string dotnet = "dotnet") : IAiLocalWorker
{
    internal const string ProductionWorker = "/app/workers/material/Platform.BackgroundWorker.dll";
    private static readonly string[] EnvironmentNames =
        ["PATH", "LANG", "LC_ALL", "DOTNET_ROOT", "DOTNET_ROOT_X64"];

    public async Task<AiNumericResult> EvaluateAsync(AiNumericWork work, CancellationToken ct)
    {
        if (!AiGatewayContract.Valid(work)) throw new AiLocalWorkerProtocolException();
        var payload = JsonSerializer.SerializeToUtf8Bytes(work, AiGatewayContract.Wire);
        if (payload.Length > AiGatewayContract.MaximumInputBytes) throw new AiLocalWorkerProtocolException();
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(5));
        var stop = timeout.Token;
        var info = new ProcessStartInfo(dotnet)
        {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            WorkingDirectory = Path.GetDirectoryName(Path.GetFullPath(workerDll))!
        };
        info.ArgumentList.Add(workerDll);
        info.ArgumentList.Add("--ai-evaluate-local");
        info.Environment.Clear();
        foreach (var name in EnvironmentNames)
            if (Environment.GetEnvironmentVariable(name) is { } value) info.Environment[name] = value;
        // No app settings, database/S3/provider keys or user's home are passed.
        info.Environment["HOME"] = Path.GetTempPath();
        info.Environment["TMPDIR"] = Path.GetTempPath();
        info.Environment["DOTNET_NOLOGO"] = "1";
        info.Environment["DOTNET_CLI_TELEMETRY_OPTOUT"] = "1";
        Process? process = null;
        Task<byte[]>? stdout = null, stderr = null;
        try
        {
            process = Process.Start(info) ?? throw new AiLocalWorkerUnavailableException();
            stdout = AiGatewayContract.ReadBoundedAsync(process.StandardOutput.BaseStream, AiGatewayContract.MaximumOutputBytes, stop);
            stderr = AiGatewayContract.ReadBoundedAsync(process.StandardError.BaseStream, 1024, stop);
            await process.StandardInput.BaseStream.WriteAsync(payload, stop);
            await process.StandardInput.BaseStream.FlushAsync(stop);
            process.StandardInput.Close(); // child receives one complete command and EOF
            await Task.WhenAll(stdout, stderr, process.WaitForExitAsync(stop));
            if (process.ExitCode == 64) throw new AiLocalWorkerProtocolException();
            if (process.ExitCode != 0) throw new AiLocalWorkerUnavailableException();
            var answer = AiGatewayContract.ReadResult(await stdout);
            if (!AiGatewayContract.ValidResult(work, answer) || answer is null) throw new AiLocalWorkerProtocolException();
            return answer;
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (OperationCanceledException) { throw new AiLocalWorkerUnavailableException(); }
        catch (InvalidDataException) { throw new AiLocalWorkerProtocolException(); }
        catch (Exception e) when (e is System.ComponentModel.Win32Exception or IOException or InvalidOperationException)
        { throw new AiLocalWorkerUnavailableException(); }
        finally
        {
            if (process is not null)
            {
                try
                {
                    if (!process.HasExited) { process.Kill(entireProcessTree: true); await process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(2)); }
                }
                catch (Exception) { /* A child failure never stops the API or emits payload. */ }
                process.Dispose();
            }
            // Observe failed/cancelled pipe readers without leaking their content.
            if (stdout is not null) try { await stdout.WaitAsync(TimeSpan.FromSeconds(1)); } catch (Exception) { }
            if (stderr is not null) try { await stderr.WaitAsync(TimeSpan.FromSeconds(1)); } catch (Exception) { }
        }
    }
}

// Synthetic IntegrationTests only. Same exact pure evaluator, no fake score
// from browser or network. A separate process fixture exercises the actual CLI.
internal sealed class FixtureAiLocalWorker : IAiLocalWorker
{
    public Task<AiNumericResult> EvaluateAsync(AiNumericWork work, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        return Task.FromResult(AiGatewayContract.Evaluate(work));
    }
}
