using System.Runtime.InteropServices;
using TestingHosting.Platform.BackgroundWorker;

using var stopping = new CancellationTokenSource();
using var sigterm = OperatingSystem.IsWindows()
    ? null
    : PosixSignalRegistration.Create(PosixSignal.SIGTERM, ctx =>
    {
        ctx.Cancel = true;
        stopping.Cancel();
    });
Console.CancelKeyPress += Stop;
try
{
    // There is intentionally no implicit startup mode, network listener, or API host here.
    if (args is ["--ai-evaluate-local"])
        return Console.IsInputRedirected && Console.IsOutputRedirected
            ? await LocalAiEvaluation.RunAsync(Console.OpenStandardInput(), Console.OpenStandardOutput(), stopping.Token)
            : 64;
    if (args is ["--studio-generate-local"])
        return Console.IsInputRedirected && Console.IsOutputRedirected
            ? await LocalStudioGeneration.RunAsync(Console.OpenStandardInput(), Console.OpenStandardOutput(), stopping.Token)
            : 64;
    if (args is ["--isolated-fixture"] && FixtureWorker.TryReadSettings(out var fixture))
        return await FixtureWorker.RunAsync(fixture!, stopping.Token);
    if (args is ["--isolated-material-copy"] && MaterialWorker.TryReadSettings(true, out var isolated))
        return await MaterialWorker.RunAsync(isolated!, stopping.Token);
    if (args is ["--copy-materials"] && MaterialWorker.TryReadSettings(false, out var material))
        return await MaterialWorker.RunAsync(material!, stopping.Token);

    WorkerEvents.Emit("config_rejected");
    return 64;
}
finally
{
    Console.CancelKeyPress -= Stop;
}

void Stop(object? sender, ConsoleCancelEventArgs e)
{
    e.Cancel = true;
    stopping.Cancel();
}
