using System.Diagnostics;
using System.Text;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.AI;

// Closed, distinct local command; user input never selects an executable,
// command-line argument, provider URL or model. The same coordinator serializes
// this with numeric jobs; no second background service or child concurrency.
internal interface IAiStudioWorker
{
    Task<StudioGeneratedCandidate> GenerateAsync(string canonicalSpec,CancellationToken ct);
}
internal sealed class ChildAiStudioWorker(string workerDll,string dotnet="dotnet"):IAiStudioWorker
{
    private static readonly string[] EnvironmentNames=["PATH","LANG","LC_ALL","DOTNET_ROOT","DOTNET_ROOT_X64"];
    public async Task<StudioGeneratedCandidate> GenerateAsync(string canonicalSpec,CancellationToken ct)
    {
        var payload=Encoding.UTF8.GetBytes(canonicalSpec);
        var work=AiStudioGenerationContract.Normalize(payload);
        if(work is null||work.Canonical!=canonicalSpec)throw new AiLocalWorkerProtocolException();
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(5));var stop=timeout.Token;
        var info=new ProcessStartInfo(dotnet)
        {
            UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,
            RedirectStandardError=true,WorkingDirectory=Path.GetDirectoryName(Path.GetFullPath(workerDll))!
        };
        info.ArgumentList.Add(workerDll);info.ArgumentList.Add("--studio-generate-local");
        info.Environment.Clear();
        foreach(var name in EnvironmentNames)
            if(Environment.GetEnvironmentVariable(name) is {} value)info.Environment[name]=value;
        info.Environment["HOME"]=Path.GetTempPath();info.Environment["TMPDIR"]=Path.GetTempPath();
        info.Environment["DOTNET_NOLOGO"]="1";info.Environment["DOTNET_CLI_TELEMETRY_OPTOUT"]="1";
        Process? process=null;Task<byte[]>? stdout=null,stderr=null;
        try
        {
            process=Process.Start(info)??throw new AiLocalWorkerUnavailableException();
            stdout=AiStudioGenerationContract.ReadBoundedAsync(process.StandardOutput.BaseStream,AiStudioGenerationContract.MaximumOutputBytes,stop);
            stderr=AiStudioGenerationContract.ReadBoundedAsync(process.StandardError.BaseStream,1024,stop);
            await process.StandardInput.BaseStream.WriteAsync(payload,stop);
            await process.StandardInput.BaseStream.FlushAsync(stop);process.StandardInput.Close();
            await Task.WhenAll(stdout,stderr,process.WaitForExitAsync(stop));
            if(process.ExitCode==64)throw new AiLocalWorkerProtocolException();
            if(process.ExitCode!=0)throw new AiLocalWorkerUnavailableException();
            var result=AiStudioGenerationContract.ReadResult(await stdout);
            if(result is null||AiStudioGenerationContract.VerifiedDocument(work,result) is null)throw new AiLocalWorkerProtocolException();
            return result;
        }
        catch(OperationCanceledException) when(ct.IsCancellationRequested){throw;}
        catch(OperationCanceledException){throw new AiLocalWorkerUnavailableException();}
        catch(InvalidDataException){throw new AiLocalWorkerProtocolException();}
        catch(Exception e) when(e is System.ComponentModel.Win32Exception or IOException or InvalidOperationException)
        {throw new AiLocalWorkerUnavailableException();}
        finally
        {
            if(process is not null)
            {
                try {if(!process.HasExited){process.Kill(entireProcessTree:true);await process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(2));}}
                catch(Exception){}process.Dispose();
            }
            if(stdout is not null)try{await stdout.WaitAsync(TimeSpan.FromSeconds(1));}catch(Exception){}
            if(stderr is not null)try{await stderr.WaitAsync(TimeSpan.FromSeconds(1));}catch(Exception){}
        }
    }
}
internal sealed class FixtureAiStudioWorker:IAiStudioWorker
{
    public Task<StudioGeneratedCandidate> GenerateAsync(string canonicalSpec,CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        return StudioGenerationTemplate.TryGenerate(Encoding.UTF8.GetBytes(canonicalSpec),out var result,out _)&&result is not null
            ?Task.FromResult(result):throw new AiLocalWorkerProtocolException();
    }
}
