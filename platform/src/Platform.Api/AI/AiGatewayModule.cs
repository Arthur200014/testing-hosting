using Microsoft.AspNetCore.RateLimiting;
using Npgsql;
using TestingHosting.Platform.BackgroundJobs;
using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.AI;

internal static class AiGatewayModule
{
    // Safe free local-only deployment. Synthetic HTTP fixtures opt in and use
    // the pure test provider; Production uses the already packaged child.
    // No new database role, external provider, service or network endpoint.
    internal static bool Enabled(IConfiguration config, IWebHostEnvironment environment)
    {
        var enabled = config["AiGateway:LocalEnabled"];
        if (environment.IsEnvironment("IntegrationTests")) return enabled == "true";
        return environment.IsProduction() && (enabled is null or "true") &&
            File.Exists(ChildAiLocalWorker.ProductionWorker);
    }

    internal static void Register(WebApplicationBuilder builder)
    {
        builder.Services.AddRateLimiter(options => options.AddConcurrencyLimiter("sa11-ai-writes", limiter =>
        {
            limiter.PermitLimit = 4;
            limiter.QueueLimit = 0;
        }));
        // Resolve the final configuration and environment from the built host.
        // Delayed configuration providers (including WebApplicationFactory)
        // must not leave the API enabled without the corresponding worker.
        builder.Services.AddSingleton<IAiLocalWorker>(sp =>
            sp.GetRequiredService<IWebHostEnvironment>().IsEnvironment("IntegrationTests")
                ? new FixtureAiLocalWorker()
                : new ChildAiLocalWorker(ChildAiLocalWorker.ProductionWorker));
        builder.Services.AddSingleton<IAiStudioWorker>(sp =>
            sp.GetRequiredService<IWebHostEnvironment>().IsEnvironment("IntegrationTests")
                ? new FixtureAiStudioWorker()
                : new ChildAiStudioWorker(ChildAiLocalWorker.ProductionWorker));
        builder.Services.AddHostedService<AiQueueCoordinator>();
    }
}

// Trusted DB coordinator; all mathematical evaluation happens in the separate
// child process in Production. One live child per coordinator process (one active lease per workspace in PostgreSQL), bounded DB pool and
// polling. The API request/SignalR path never awaits provider work.
internal sealed class AiQueueCoordinator : BackgroundService
{
    private readonly IConfiguration config;
    private readonly IWebHostEnvironment environment;
    private readonly IAiLocalWorker worker;
    private readonly IAiStudioWorker studioWorker;
    private readonly ILogger<AiQueueCoordinator> logger;
    public AiQueueCoordinator(IConfiguration config, IWebHostEnvironment environment, IAiLocalWorker worker,
        IAiStudioWorker studioWorker, ILogger<AiQueueCoordinator> logger)
    { this.config = config; this.environment = environment; this.worker = worker; this.studioWorker=studioWorker; this.logger = logger; }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Disabled hosts do not inspect the database or start a child. This is
        // the same final runtime admission predicate used by the HTTP routes.
        if (!AiGatewayModule.Enabled(config, environment)) return;
        try
        {
            // The product's normal startup/migrations are not delayed by AI.
            var fixture = environment.IsEnvironment("IntegrationTests");
            await Task.Delay(TimeSpan.FromMilliseconds(fixture ? 100 : 1000), stoppingToken);
            var connection = new NpgsqlConnectionStringBuilder(StartupConfiguration.GetConnectionString(config))
            {
                MinPoolSize = 0, MaxPoolSize = 2, Pooling = true, Timeout = 3,
                CommandTimeout = 5, IncludeErrorDetail = false, ApplicationName = "tas-sa11-ai-coordinator"
            };
            await using var data = NpgsqlDataSource.Create(connection.ConnectionString);
            var queue = new PostgresBackgroundJobQueue(data, BackgroundQueueSchema.Ai);
            var runner = new BackgroundJobRunner(queue, [new AiJobHandler(data, worker),new AiStudioGenerationHandler(data,studioWorker)], TimeProvider.System,
                new(TimeSpan.FromSeconds(12), TimeSpan.FromSeconds(3), TimeSpan.FromMilliseconds(300)));
            var after = Guid.Empty;
            var failures = 0;
            while (!stoppingToken.IsCancellationRequested)
            {
                try
                {
                    var workspace = await AiGradeQueue.NextWorkspaceAsync(data, after, stoppingToken);
                    if (workspace is Guid w)
                    {
                        after = w;
                        var outcome = await runner.RunOneAsync(w, stoppingToken);
                        if (outcome != BackgroundJobRunOutcome.Idle)
                            logger.LogInformation("SA11_AI_JOB_OUTCOME {Outcome}", outcome.ToString());
                    }
                    failures = 0;
                    // No busy loop even under contention or a depleted queue.
                    await Task.Delay(TimeSpan.FromMilliseconds(fixture ? 100 : workspace.HasValue ? 300 : 1000), stoppingToken);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
                catch (Exception)
                {
                    // Fixed event only; no SQL, connection settings, IDs, answers or provider output.
                    if (failures == 0) logger.LogWarning("SA11_AI_QUEUE_UNAVAILABLE");
                    failures = Math.Min(5, failures + 1);
                    await Task.Delay(TimeSpan.FromSeconds(failures), stoppingToken);
                }
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { }
        catch (Exception) { logger.LogError("SA11_AI_COORDINATOR_CONFIG_REJECTED"); }
        // Never fail health/readiness or stop the web host for an AI outage.
    }
}
