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
    if (args is not ["--isolated-fixture"] || !FixtureWorker.TryReadSettings(out var settings))
    {
        WorkerEvents.Emit("config_rejected");
        return 64;
    }

    return await FixtureWorker.RunAsync(settings!, stopping.Token);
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
