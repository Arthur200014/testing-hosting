using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace TestingHosting.Platform.Persistence;

/// <summary>Read-only checks for a process whose database was migrated separately.</summary>
internal static class MigrationStartupGate
{
    internal static async Task<bool> IsReadyAsync(IServiceProvider services, CancellationToken ct = default)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(8));

        try
        {
            var checks = services.GetRequiredService<HealthCheckService>();
            var report = await checks.CheckHealthAsync(
                check => check.Tags.Contains("ready") || check.Tags.Contains("migrations"), timeout.Token);
            return !timeout.IsCancellationRequested
                   && report.Status == HealthStatus.Healthy
                   && report.Entries.ContainsKey("database")
                   && report.Entries.ContainsKey("migrations");
        }
        catch (OperationCanceledException) when (timeout.IsCancellationRequested)
        {
            return false;
        }
    }
}
