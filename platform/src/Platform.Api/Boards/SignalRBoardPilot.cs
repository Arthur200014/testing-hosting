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
    internal const string PreviewDiagnosticsFlag = "BoardSignalR:PreviewDiagnostics";

    internal static void Register(WebApplicationBuilder builder, bool hasPinnedAppDataSource = false)
    {
        // Register inert DI services before WebApplicationFactory applies its final configuration.
        // The only network entry point and database guard remain in Map.
        builder.Services.AddSingleton(sp=>StaticBoardRoomRouting.FromHost(sp.GetRequiredService<IConfiguration>(),sp.GetRequiredService<IWebHostEnvironment>()));
        // Staging borrows the exact same pinned application pool as EF. The ScopedBoardWriteFence
        // reads lesson permissions in the board write transaction, so the call-store pool is not valid here.
        builder.Services.AddSingleton(sp =>
        {
            var environment = sp.GetRequiredService<IWebHostEnvironment>();
            return new SignalRBoardStorage(sp.GetRequiredService<IConfiguration>(), environment,
                environment.IsStaging() && hasPinnedAppDataSource ? sp.GetRequiredService<NpgsqlDataSource>() : null);
        });
        builder.Services.AddSingleton<SignalRBoardJournal>();
        builder.Services.AddSingleton<SignalRLegacyBoardReader>();
        builder.Services.AddSingleton<SignalRLegacyBoardWriter>();
        builder.Services.AddSingleton<SignalRBoardPreviewStore>(sp=>SignalRBoardPreviewStore.ForHost(sp.GetRequiredService<TimeProvider>(),sp.GetRequiredService<IConfiguration>(),sp.GetRequiredService<IWebHostEnvironment>()));
        builder.Services.AddSingleton<SignalRScaleDbMetrics>();
        builder.Services.AddSingleton<SignalRBoardAdmission>();
        builder.Services.AddSignalR(options =>
        {
            // 2 MiB file/checkpoint plus base64 JSON overhead, bounded before deserialization.
            options.MaximumReceiveMessageSize = 3 * 1024 * 1024;
            options.MaximumParallelInvocationsPerClient = 1;
            options.EnableDetailedErrors = false;
        });
    }

    internal static void ValidateTestDatabase(IConfiguration config, IWebHostEnvironment env)
    {
        if (!env.IsEnvironment("IntegrationTests") ||
            !config.GetValue<bool>("BoardPrototype:Enabled"))
            throw new InvalidOperationException("RT-01 requires isolated integration tests and board permits.");
        var db = new NpgsqlConnectionStringBuilder(StartupConfiguration.GetConnectionString(config));
        if (db.Database != "platform_tests" || db.Username != "platform_tests" ||
            db.Host is not ("test-db" or "localhost" or "127.0.0.1" or "::1"))
            throw new InvalidOperationException("RT-01 requires the disposable platform_tests database.");
    }

    internal static void Map(WebApplication app)
    {
        // Reject partial or non-isolated static configuration before mapping any hub.
        _=app.Services.GetRequiredService<StaticBoardRoomRouting>();
        if(app.Configuration.GetValue<bool>(SignalRBoardPreviewStore.Scale1000FixtureFlag))
            _=app.Services.GetRequiredService<SignalRBoardPreviewStore>();
        if(app.Configuration.GetValue<bool>(SignalRBoardAdmission.TestFlag))
            _=app.Services.GetRequiredService<SignalRBoardAdmission>();
        if(app.Configuration.GetValue<bool>(PreviewDiagnosticsFlag))
        {
            ValidateTestDatabase(app.Configuration,app.Environment);
            if(!app.Configuration.GetValue<bool>(Flag))throw new InvalidOperationException("Preview diagnostics require isolated SignalR mode.");
            app.Services.GetRequiredService<SignalRScaleDbMetrics>().Start();
        }
        if (app.Configuration.GetValue<bool>(HostedSignalRBoard.TestFlag) && !app.Environment.IsEnvironment("IntegrationTests"))
            throw new InvalidOperationException("Hosted contract test cannot run outside IntegrationTests.");
        if (HostedSignalRBoard.Enabled(app.Configuration, app.Environment))
        {
            if (app.Configuration.GetValue<bool>(Flag) && !HostedSignalRBoard.IsContractTest(app.Configuration, app.Environment))
                throw new InvalidOperationException("Test and hosted SignalR modes cannot be combined.");
            HostedSignalRBoard.MapHub(app);
            return;
        }
        if (!app.Configuration.GetValue<bool>(Flag)) return;
        ValidateTestDatabase(app.Configuration, app.Environment);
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
