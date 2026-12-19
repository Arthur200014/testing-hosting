using Npgsql;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.Boards;

// Additive, private test route only. Media and scene state stay separate;
// the lesson DB still owns the atomic write-time identity and roster checks.
internal sealed record StagingHostedLessonBoard(Uri Origin, Guid Workspace, string LessonDatabase)
{
    internal const string Flag = "BoardPrototype:StagingVideoPilot";
    internal const string Schema = "tas_board_video_sa08";

    internal static bool IsRequested(IConfiguration config, IWebHostEnvironment env) =>
        env.IsStaging() && string.Equals(config[Flag], "true", StringComparison.OrdinalIgnoreCase);

    internal static StagingHostedLessonBoard? Read(IConfiguration config, IWebHostEnvironment env)
    {
        if (!IsRequested(config, env) || !config.GetValue<bool>("BoardPrototype:Enabled") ||
            config.GetValue<bool>("BoardPrototype:HostedPilot") ||
            config.GetValue<bool>(SignalRBoardPilot.Flag) ||
            config.GetValue<bool>(HostedSignalRBoard.TestFlag) ||
            config.GetValue<bool>(HostedSignalRBoard.Flag) ||
            config["StagingPilotGate:Origin"] != StagingCallStoreOperator.PilotOrigin ||
            config["VideoCallPreview:CabinetOrigin"] != StagingCallStoreOperator.PilotOrigin ||
            !Guid.TryParseExact(config["BoardPrototype:StagingWorkspaceId"], "D", out var workspace) || workspace == Guid.Empty)
            return null;

        var origin = LessonVideoPreviewCabinet.ReadOrigin(env, config);
        var video = VideoPreviewOptions.TryRead(env, config);
        if (origin is null || video is null || video.Workspaces.Count != 1 || !video.Workspaces.Contains(workspace))
            return null;

        try
        {
            var app = new NpgsqlConnectionStringBuilder(StartupConfiguration.GetConnectionString(config));
            var calls = new NpgsqlConnectionStringBuilder(video.StoreConnectionString);
            var appName = app.Database;
            if (string.IsNullOrWhiteSpace(appName) || appName == StagingCallStoreOperator.DatabaseName ||
                app.SslMode != SslMode.VerifyFull || app.Host != config["StagingDatabaseTls:Host"] ||
                app.Host is not string host || !StagingDatabaseTls.IsPrivateIpv4(host) ||
                string.IsNullOrEmpty(config["StagingDatabaseTls:CertificateSha256"]) ||
                calls.Database != StagingCallStoreOperator.DatabaseName || calls.Username != StagingCallStoreOperator.RuntimeRole ||
                calls.Host != app.Host || calls.Port != app.Port)
                return null;
            return new(origin, workspace, appName);
        }
        catch (ArgumentException) { return null; }
    }

    internal bool Admitted(HttpContext http) =>
        http.Items.ContainsKey(StagingPilotGate.Admitted) && http.Request.IsHttps &&
        string.Equals(http.Request.Host.Value, Origin.Authority, StringComparison.OrdinalIgnoreCase);

    // Every durable or transient hub use goes through the normal live
    // authorization as well. A valid permit for other room types isn't enough.
    internal bool Allows(BoardPrototypeEndpoints.Permit permit) =>
        Guid.TryParse(permit.workspace, out var workspace) && workspace == Workspace &&
        permit.lesson != Guid.Empty && permit.classId is null && permit.independentBoard is null &&
        permit.grant is null && permit.role == "editor";

    internal static string EditorRoot(string cabinetRoot) =>
        Path.Combine(cabinetRoot, "board-prototype", "editor", "dist");

    internal static bool HasEditorBuild(string cabinetRoot)
    {
        var index = new FileInfo(Path.Combine(EditorRoot(cabinetRoot), "index.html"));
        return index.Exists && index.LinkTarget is null && index.Length is > 0 and < 4_194_304;
    }

    // An on-demand, bounded read through the admitted application TLS pool.
    // No schema creation/repair at startup, and no fall back to another DB.
    internal async Task<bool> IsReadyAsync(HttpContext http)
    {
        if (!Admitted(http) || http.RequestServices.GetService<SignalRBoardStorage>() is not { } storage)
            return false;
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(http.RequestAborted);
        limit.CancelAfter(TimeSpan.FromSeconds(3));
        var ct = limit.Token;
        try
        {
            await using var connection = storage.CreateConnection();
            await connection.OpenAsync(ct);
            if (!string.Equals(connection.Database, LessonDatabase, StringComparison.Ordinal))
                return false;

            await using var shapes = new NpgsqlCommand("""
                SELECT
                    to_regclass('tas_board_video_sa08.board_heads') IS NOT NULL AND
                    to_regclass('tas_board_video_sa08.board_frames') IS NOT NULL AND
                    to_regclass('tas_board_video_sa08.board_checkpoints') IS NOT NULL AND
                    to_regclass('tas_board_video_sa08.board_receipts') IS NOT NULL AND
                    to_regclass('tas_board_video_sa08.board_files') IS NOT NULL AND
                    to_regclass('tas_board_video_sa08.writer_fence') IS NOT NULL AND
                    EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl)
                """, connection) { CommandTimeout = 2 };
            if (await shapes.ExecuteScalarAsync(ct) is not true)
                return false;
            await using var writer = new NpgsqlCommand("""
                SELECT mode FROM tas_board_video_sa08.writer_fence WHERE singleton = true
                """, connection) { CommandTimeout = 2 };
            return (string?)await writer.ExecuteScalarAsync(ct) == "signalr";
        }
        catch (NpgsqlException) { return false; }
        catch (OperationCanceledException) when (!http.RequestAborted.IsCancellationRequested) { return false; }
        catch (InvalidOperationException) { return false; }
    }
}
