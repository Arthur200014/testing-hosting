using Npgsql;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.Boards;

// This command never starts the app and never enables a staged writer route.
internal static class StagingBoardStoreOperator
{
    internal const string ProvisionCommand = "--sa08-provision-board-store";
    internal const string VerifyCommand = "--sa08-verify-board-store";
    internal const string CheckCreatorCommand = "--sa08-check-board-creator";
    private const string DdlBoundary = "-- BEGIN BOARD SCHEMA DDL";
    internal const string StageFlag = "BoardPrototype:StagingVideoPilot";

    internal sealed record Plan(NpgsqlConnectionStringBuilder App, Guid Workspace);

    internal static Plan ReadPlan(WebApplicationBuilder builder)
    {
        var config = builder.Configuration;
        if (!builder.Environment.IsStaging() ||
            config["StagingPilotGate:Origin"] != StagingCallStoreOperator.PilotOrigin ||
            config["VideoCallPreview:CabinetOrigin"] != StagingCallStoreOperator.PilotOrigin ||
            StagingPilotGate.Read(builder.Environment, config) is null)
            throw new Rejected("SA08_BOARD_WRONG_STAND");

        if (config.GetValue<bool>(StageFlag) || config.GetValue<bool>("BoardPrototype:Enabled") ||
            config.GetValue<bool>("BoardPrototype:HostedPilot") ||
            config.GetValue<bool>(HostedSignalRBoard.Flag) ||
            config.GetValue<bool>(HostedSignalRBoard.TestFlag) || config.GetValue<bool>(SignalRBoardPilot.Flag))
            throw new Rejected("SA08_BOARD_ROUTES_MUST_BE_OFF");

        var app = new NpgsqlConnectionStringBuilder(StartupConfiguration.GetConnectionString(config));
        if (string.IsNullOrEmpty(app.Database) || app.Database != config["Sa08BoardStore:ExpectedAppDatabase"] ||
            app.Database is "postgres" or "template0" or "template1" or StagingCallStoreOperator.DatabaseName ||
            string.IsNullOrWhiteSpace(app.Username) || app.Username == StagingCallStoreOperator.RuntimeRole ||
            string.IsNullOrWhiteSpace(app.Password) || app.SslMode != SslMode.VerifyFull ||
            app.Host is not string host || !StagingDatabaseTls.IsPrivateIpv4(host) || host != config["StagingDatabaseTls:Host"])
            throw new Rejected("SA08_BOARD_WRONG_APP_DATABASE");

        if (!Guid.TryParseExact(config["VideoCallPreview:WorkspaceAllowlist"], "D", out var workspace) || workspace == Guid.Empty ||
            (config["BoardPrototype:StagingWorkspaceId"] is string bound &&
                (!Guid.TryParseExact(bound, "D", out var existing) || existing != workspace)))
            throw new Rejected("SA08_BOARD_ONE_SYNTHETIC_WORKSPACE_REQUIRED");

        app.Pooling = false;
        app.Timeout = 5;
        app.CommandTimeout = 8;
        app.IncludeErrorDetail = false;
        return new(app, workspace);
    }

    internal static async Task RunAsync(WebApplicationBuilder builder, string command)
    {
        var plan = ReadPlan(builder);
        using var tls = await StagingDatabaseTls.ReadAsync(builder.Environment, builder.Configuration) ??
            throw new Rejected("SA08_BOARD_PIN_REQUIRED");
        await using var runtime = tls.CreateDataSource(plan.App.ConnectionString);
        if (command == VerifyCommand)
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var ready = await VerifyRuntimeAsync(runtime, plan.App.Database!, plan.App.Username!, requireSchema: false, timeout.Token);
            Console.WriteLine(ready ? "SA08_BOARD_STORE_READY" : "SA08_BOARD_RUNTIME_SEPARATE_SCHEMA_MISSING");
            return;
        }
        if (command is not (ProvisionCommand or CheckCreatorCommand))
            throw new Rejected("SA08_BOARD_COMMAND_INVALID");

        // No creator prompt or mutation unless the app role already has a separate identity.
        using (var preflight = new CancellationTokenSource(TimeSpan.FromSeconds(20)))
            if (await VerifyRuntimeAsync(runtime, plan.App.Database!, plan.App.Username!, requireSchema: false, preflight.Token))
                throw new Rejected("SA08_BOARD_SCHEMA_ALREADY_EXISTS");
        if (Console.IsInputRedirected) throw new Rejected("SA08_BOARD_TERMINAL_REQUIRED");
        Console.Write("Имя отдельной роли для создания схемы доски: ");
        var creator = RequireDistinctCreator(Console.ReadLine(), plan.App.Username!);
        Console.Write("Пароль роли (скрыт): ");
        var password = StagingCallStoreOperator.ReadHiddenPassword("SA08_BOARD");
        var admin = new NpgsqlConnectionStringBuilder(plan.App.ConnectionString) { Username = creator, Password = password };
        await using var adminSource = tls.CreateDataSource(admin.ConnectionString);
        using var preflightTimeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        await VerifyCreatorAsync(adminSource, plan.App.Database!, plan.App.Username!, plan.Workspace, preflightTimeout.Token);
        if (command == CheckCreatorCommand)
        {
            Console.WriteLine("SA08_BOARD_CREATOR_READY_READ_ONLY");
            return;
        }
        using var provisionTimeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        await ProvisionAsync(adminSource, plan.App.Database!, plan.App.Username!, plan.Workspace, provisionTimeout.Token);
        Console.WriteLine("SA08_BOARD_STORE_PROVISIONED");
    }

    internal static string RequireDistinctCreator(string? creator, string runtime)
    {
        if (string.IsNullOrWhiteSpace(creator) || creator.Length > 63 || creator == runtime ||
            creator == StagingCallStoreOperator.RuntimeRole)
            throw new Rejected("SA08_BOARD_SEPARATE_CREATOR_REQUIRED");
        return creator;
    }

    internal static Task VerifyCreatorAsync(NpgsqlDataSource admin, string database, string runtime, Guid workspace, CancellationToken ct) =>
        RunCreatorAsync(admin, database, runtime, workspace, provision: false, ct);

    internal static Task ProvisionAsync(NpgsqlDataSource admin, string database, string runtime, Guid workspace, CancellationToken ct) =>
        RunCreatorAsync(admin, database, runtime, workspace, provision: true, ct);

    private static async Task RunCreatorAsync(NpgsqlDataSource admin, string database, string runtime, Guid workspace,
        bool provision, CancellationToken ct)
    {
        await using var conn = await admin.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        if (!provision)
        {
            await using var mode = new NpgsqlCommand("SET TRANSACTION READ ONLY", conn, tx);
            await mode.ExecuteNonQueryAsync(ct);
        }
        await using (var bind = new NpgsqlCommand("""
            SELECT pg_catalog.set_config('tas.sa08_board_database', @db, true),
                pg_catalog.set_config('tas.sa08_board_runtime', @runtime, true),
                pg_catalog.set_config('tas.sa08_board_workspace', @workspace, true)
            """, conn, tx))
        {
            bind.Parameters.AddWithValue("db", database);
            bind.Parameters.AddWithValue("runtime", runtime);
            bind.Parameters.AddWithValue("workspace", workspace.ToString("D"));
            await bind.ExecuteNonQueryAsync(ct);
        }

        using var sql = typeof(StagingBoardStoreOperator).Assembly.GetManifestResourceStream("SA08.BoardStore.sql") ??
            throw new InvalidOperationException();
        using var text = new StreamReader(sql);
        var script = await text.ReadToEndAsync(ct);
        var boundary = script.IndexOf(DdlBoundary, StringComparison.Ordinal);
        if (boundary < 0 || script.IndexOf(DdlBoundary, boundary + DdlBoundary.Length, StringComparison.Ordinal) >= 0)
            throw new InvalidOperationException();
        try
        {
            await using var action = new NpgsqlCommand(provision ? script : script[..boundary], conn, tx);
            await action.ExecuteNonQueryAsync(ct);
            if (provision && !await HasRuntimeAclAsync(conn, tx, runtime, ct))
                throw new Rejected("SA08_BOARD_RUNTIME_PRIVILEGES_REJECTED");
            await tx.CommitAsync(ct);
        }
        catch (PostgresException e) when (e.MessageText is "SA08_BOARD_WRONG_DATABASE_OR_OWNER" or
            "SA08_BOARD_FRESH_SYNTHETIC_WORKSPACE_REQUIRED" or "SA08_BOARD_SEPARATE_RUNTIME_REQUIRED" or
            "SA08_BOARD_CREATOR_CANNOT_CREATE_SCHEMA" or "SA08_BOARD_CREATOR_CANNOT_VERIFY_WORKSPACE")
        {
            throw new Rejected(e.MessageText);
        }
    }

    internal static async Task<bool> VerifyRuntimeAsync(NpgsqlDataSource runtime, string database, string runtimeRole,
        bool requireSchema, CancellationToken ct)
    {
        await using var conn = await runtime.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        await using (var mode = new NpgsqlCommand("SET TRANSACTION READ ONLY; SET LOCAL search_path = pg_catalog;", conn, tx))
            await mode.ExecuteNonQueryAsync(ct);

        await using (var role = new NpgsqlCommand("""
            SELECT EXISTS (
                SELECT 1 FROM pg_database d JOIN pg_roles r ON r.rolname=current_user
                WHERE d.datname=current_database() AND d.datname=@db AND r.rolname=@runtime
                    AND current_user=session_user AND r.oid<>d.datdba AND NOT pg_has_role(r.oid,d.datdba,'MEMBER')
                    AND r.rolcanlogin AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls)
                    AND NOT EXISTS (SELECT 1 FROM pg_roles es WHERE es.rolname IN ('pg_read_all_data','pg_write_all_data')
                        AND pg_has_role(r.oid,es.oid,'MEMBER'))
                    AND EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl)
            )
            """, conn, tx))
        {
            role.Parameters.AddWithValue("db", database);
            role.Parameters.AddWithValue("runtime", runtimeRole);
            if (await role.ExecuteScalarAsync(ct) is not true)
                throw new Rejected("SA08_BOARD_RUNTIME_NOT_SEPARATE");
        }

        await using var exists = new NpgsqlCommand("SELECT to_regnamespace('tas_board_video_sa08') IS NOT NULL", conn, tx);
        if (await exists.ExecuteScalarAsync(ct) is not true)
        {
            if (requireSchema) throw new Rejected("SA08_BOARD_SCHEMA_MISSING");
            return false;
        }
        if (!await HasRuntimeAclAsync(conn, tx, runtimeRole, ct))
            throw new Rejected("SA08_BOARD_RUNTIME_PRIVILEGES_REJECTED");

        await using var fence = new NpgsqlCommand("""
            SELECT mode FROM tas_board_video_sa08.writer_fence WHERE singleton=true
            """, conn, tx);
        if (await fence.ExecuteScalarAsync(ct) is not "signalr")
            throw new Rejected("SA08_BOARD_WRITER_NOT_READY");
        await tx.CommitAsync(ct);
        return true;
    }

    private static async Task<bool> HasRuntimeAclAsync(NpgsqlConnection conn, NpgsqlTransaction tx, string runtimeRole, CancellationToken ct)
    {
        await using var check = new NpgsqlCommand("""
            WITH objects AS (
              SELECT ns.nspowner, c.oid, c.relname, c.relowner, r.oid AS runtime
              FROM pg_namespace ns JOIN pg_class c ON c.relnamespace=ns.oid
              CROSS JOIN pg_roles r
              WHERE ns.nspname='tas_board_video_sa08' AND r.rolname=@runtime AND c.relkind='r'
            )
            SELECT count(*)=6 AND coalesce(bool_and(
                nspowner<>runtime AND relowner<>runtime AND NOT pg_has_role(runtime,nspowner,'MEMBER')
                AND NOT pg_has_role(runtime,relowner,'MEMBER')
                AND has_schema_privilege(runtime,'tas_board_video_sa08','USAGE')
                AND NOT has_schema_privilege(runtime,'tas_board_video_sa08','CREATE')
                AND has_table_privilege(runtime,oid,'SELECT')
                AND NOT has_table_privilege(runtime,oid,'TRUNCATE')
                AND NOT has_table_privilege(runtime,oid,'TRIGGER')
                AND NOT has_table_privilege(runtime,oid,'UPDATE')
                AND (has_table_privilege(runtime,oid,'INSERT')=(relname<>'writer_fence'))
                AND (has_table_privilege(runtime,oid,'DELETE')=(relname='board_frames'))
                AND (
                    SELECT coalesce(bool_and(
                        has_column_privilege(objects.runtime,objects.oid,a.attnum,'UPDATE') =
                        CASE relname
                            WHEN 'board_heads' THEN attname IN ('revision','bytes')
                            WHEN 'board_checkpoints' THEN attname IN ('base','actor','message_id','ciphertext','iv','file_ids')
                            WHEN 'writer_fence' THEN attname='singleton'
                            ELSE false
                        END
                    ),false)
                    FROM pg_attribute a WHERE a.attrelid=objects.oid AND a.attnum>0 AND NOT a.attisdropped
                )
                AND (relname<>'writer_fence' OR EXISTS (
                    SELECT 1 FROM pg_trigger t WHERE t.tgrelid=objects.oid AND t.tgname='owner_controls_fence'
                        AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal
                ))
              ),false)
              AND count(DISTINCT relname) FILTER (WHERE relname IN
                ('board_heads','board_frames','board_checkpoints','board_receipts','board_files','writer_fence'))=6
            FROM objects
            """, conn, tx);
        check.Parameters.AddWithValue("runtime", runtimeRole);
        return await check.ExecuteScalarAsync(ct) is true;
    }

    internal sealed class Rejected(string code) : Exception(code) { }
}
