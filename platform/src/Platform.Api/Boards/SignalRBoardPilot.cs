using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR;
using Npgsql;
using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.Boards;

// RT-01 is deliberately not a replacement writer. Only the disposable API
// integration database is supported; production/staging cannot expose this hub.
internal static class SignalRBoardPilot
{
    internal const string Path = "/hubs/board-rt01";
    internal const string Flag = "BoardSignalR:Enabled";

    internal static void Register(WebApplicationBuilder builder)
    {
        // Register inert DI services before WebApplicationFactory applies its final configuration.
        // The only network entry point and database guard remain in Map.
        builder.Services.AddSingleton<SignalRBoardJournal>();
        builder.Services.AddSingleton<SignalRLegacyBoardReader>();
        builder.Services.AddSingleton<SignalRLegacyBoardWriter>();
        builder.Services.AddSignalR(options =>
        {
            // 2 MiB file/checkpoint plus base64 JSON overhead, bounded before deserialization.
            options.MaximumReceiveMessageSize = 3 * 1024 * 1024;
            options.MaximumParallelInvocationsPerClient = 1;
            options.EnableDetailedErrors = false;
        });
    }

    internal static void Map(WebApplication app)
    {
        if (!app.Configuration.GetValue<bool>(Flag)) return;
        if (!app.Environment.IsEnvironment("IntegrationTests") ||
            !app.Configuration.GetValue<bool>("BoardPrototype:Enabled"))
            throw new InvalidOperationException("RT-01 requires isolated integration tests and board permits.");
        var db = new NpgsqlConnectionStringBuilder(StartupConfiguration.GetConnectionString(app.Configuration));
        if (db.Database != "platform_tests" || db.Username != "platform_tests" ||
            db.Host is not ("test-db" or "localhost" or "127.0.0.1" or "::1"))
            throw new InvalidOperationException("RT-01 requires the disposable platform_tests database.");
        // A signed room permit is passed as a Hub argument, not in URL or logs.
        // WebSocket only for this vertical slice. Same-origin/browser CORS
        // adaptation belongs to RT-02; reject unexpected browser origins here.
        var allowed = StartupConfiguration.GetAllowedOrigins(app.Configuration);
        app.Use(async (context, next) =>
        {
            if (context.Request.Path.StartsWithSegments(Path) &&
                context.Request.Headers.TryGetValue("Origin", out var origin) &&
                (origin.Count != 1 || !allowed.Contains(origin.ToString(), StringComparer.OrdinalIgnoreCase)))
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                return;
            }
            await next(context);
        });
        app.MapHub<SignalRBoardHub>(Path, options => options.Transports = HttpTransportType.WebSockets);
    }
}
