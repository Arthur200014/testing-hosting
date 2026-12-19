using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Text;
using Npgsql;
using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.VideoConferencing;

// Exact opt-in Timeweb console commands. No HTTP endpoint or startup DDL.
internal static class StagingCallStoreOperator
{
    internal const string ProvisionCommand = "--sa08-provision-call-store";
    internal const string VerifyCommand = "--sa08-verify-call-store";
    internal const string PilotOrigin = "https://arthur200014-testing-hosting-stand-adfd.twc1.net";
    internal const string DatabaseName = "tas_video_pilot";
    internal const string RuntimeRole = "tas_video_runtime";
    internal const string CheckSetupCommand = "--sa08-check-call-store-setup";
    internal const string CheckConfiguredSetupCommand = "--sa08-check-call-store-setup-configured";
    internal const string ProvisionConfiguredCommand = "--sa08-provision-call-store-configured";
    private const string ManagedSetupRole = "gen_user";

    internal static async Task RunAsync(WebApplicationBuilder builder, string command)
    {
        if (!builder.Environment.IsStaging() || builder.Configuration["StagingPilotGate:Origin"] != PilotOrigin ||
            builder.Configuration["VideoCallPreview:CabinetOrigin"] != PilotOrigin ||
            StagingPilotGate.Read(builder.Environment, builder.Configuration) is null)
            throw new Rejected("SA08_STORE_WRONG_STAND");

        var app = new NpgsqlConnectionStringBuilder(StartupConfiguration.GetConnectionString(builder.Configuration));
        if (app.Database == DatabaseName)
            throw new Rejected("SA08_STORE_SAME_DATABASE");

        if (command == VerifyCommand)
        {
            await VerifyConfiguredAsync(builder, app);
            Console.WriteLine("SA08_STORE_READY");
            return;
        }

        var configured = command is CheckConfiguredSetupCommand or ProvisionConfiguredCommand;
        var checkSetup = command is CheckSetupCommand or CheckConfiguredSetupCommand;
        // Only these explicit opt-in commands may reuse the configured managed login. No runtime fallback.
        var setup = configured ? ConfiguredSetupConnection(app) : null;

        using var tls = await StagingDatabaseTls.ReadAsync(builder.Environment, builder.Configuration)
            ?? throw new Rejected("SA08_STORE_PIN_REQUIRED");

        if (configured || command is ProvisionCommand or CheckSetupCommand)
        {
            setup ??= PromptForSetupConnection(app, checkSetup);
            await using var source = tls.CreateDataSource(setup.ConnectionString);
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(25));
            if (checkSetup)
            {
                await CheckManagedSetupAsync(source, timeout.Token);
                Console.WriteLine("SA08_STORE_SETUP_CREATE_AVAILABLE");
            }
            else
            {
                await ProvisionAsync(source, timeout.Token);
                Console.WriteLine("SA08_STORE_PROVISIONED");
            }
            return;
        }

        throw new Rejected("SA08_STORE_COMMAND_INVALID");
    }

    private static async Task VerifyConfiguredAsync(WebApplicationBuilder builder, NpgsqlConnectionStringBuilder app)
    {
        var runtime = RuntimeConnection(builder.Configuration["VideoCallPreview:StoreConnectionString"], app);
        StagingDatabaseTls? pinned;
        try { pinned = await StagingDatabaseTls.ReadAsync(builder.Environment, builder.Configuration); }
        catch (Exception e) when (RuntimeTransportStatus(e) is { } status) { throw new Rejected(status); }
        catch (Exception e) when (e is InvalidOperationException or CryptographicException)
        { throw new Rejected("SA08_STORE_RUNTIME_TLS_PIN_FAILED"); }

        using var tls = pinned ?? throw new Rejected("SA08_STORE_PIN_REQUIRED");
        NpgsqlDataSource source;
        try { source = tls.CreateDataSource(runtime.ConnectionString); }
        catch (ArgumentException) { throw new Rejected("SA08_STORE_RUNTIME_CONFIG_INVALID"); }
        await using (source)
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(25));
            await VerifyAsync(source, timeout.Token);
        }
    }

    internal static NpgsqlConnectionStringBuilder RuntimeConnection(string? value, NpgsqlConnectionStringBuilder app)
    {
        if (string.IsNullOrWhiteSpace(value)) throw new Rejected("SA08_STORE_RUNTIME_CONFIG_MISSING");

        NpgsqlConnectionStringBuilder runtime;
        try { runtime = new NpgsqlConnectionStringBuilder(value); }
        catch (Exception e) when (e is ArgumentException or FormatException or OverflowException)
        { throw new Rejected("SA08_STORE_RUNTIME_CONFIG_MALFORMED"); }

        if (runtime.Database != DatabaseName || runtime.Username != RuntimeRole || runtime.Host != app.Host ||
            runtime.Port != app.Port || string.IsNullOrWhiteSpace(runtime.Password) ||
            runtime.SslMode != SslMode.VerifyFull || !string.IsNullOrEmpty(runtime.RootCertificate))
            throw new Rejected("SA08_STORE_RUNTIME_CONFIG_INVALID");

        runtime.Pooling = false;
        runtime.Timeout = 5;
        runtime.CommandTimeout = 8;
        runtime.IncludeErrorDetail = false;
        return runtime;
    }

    internal static NpgsqlConnectionStringBuilder ConfiguredSetupConnection(NpgsqlConnectionStringBuilder app)
    {
        if (app.Username != ManagedSetupRole || string.IsNullOrWhiteSpace(app.Password))
            throw new Rejected("SA08_STORE_CONFIGURED_LOGIN_NOT_GEN_USER");
        return SetupConnection(app, ManagedSetupRole, app.Password);
    }

    private static NpgsqlConnectionStringBuilder PromptForSetupConnection(NpgsqlConnectionStringBuilder app, bool checkSetup)
    {
        if (Console.IsInputRedirected) throw new Rejected("SA08_STORE_TERMINAL_REQUIRED");
        var login = ManagedSetupRole;
        if (!checkSetup)
        {
            Console.Write("Логин gen_user или владельца базы звонков: ");
            var entered = Console.ReadLine();
            if (string.IsNullOrWhiteSpace(entered) || entered.Length > 63 || entered == RuntimeRole)
                throw new Rejected("SA08_STORE_SETUP_LOGIN_REQUIRED");
            login = entered;
        }

        Console.Write(checkSetup ? "Пароль gen_user (скрыт): " : "Пароль (скрыт): ");
        return SetupConnection(app, login, ReadHiddenPassword());
    }

    // No application DB name, optional connection options, or alternate trust settings carry over.
    private static NpgsqlConnectionStringBuilder SetupConnection(NpgsqlConnectionStringBuilder app, string login, string password) =>
        new()
        {
            Host = app.Host, Port = app.Port, Database = DatabaseName, Username = login, Password = password,
            SslMode = SslMode.VerifyFull, Pooling = false, Timeout = 5, CommandTimeout = 8, IncludeErrorDetail = false
        };

    internal static async Task CheckManagedSetupAsync(NpgsqlDataSource source, CancellationToken ct)
    {
        await using var connection = await OpenSetupConnectionAsync(source, ct);
        await using var tx = await connection.BeginTransactionAsync(ct);
        await ExecuteAsync(connection, tx, "SET TRANSACTION READ ONLY; SET LOCAL search_path = pg_catalog;", ct);
        await AssertSetupAccessAsync(connection, tx, allowOwner: false, ct);
        await tx.CommitAsync(ct);
    }

    private static async Task<NpgsqlConnection> OpenSetupConnectionAsync(NpgsqlDataSource source, CancellationToken ct)
    {
        try { return await source.OpenConnectionAsync(ct); }
        catch (PostgresException e) when (e.SqlState is PostgresErrorCodes.InvalidPassword or PostgresErrorCodes.InvalidAuthorizationSpecification)
        { throw new Rejected("SA08_STORE_SETUP_LOGIN_REJECTED"); }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.InsufficientPrivilege)
        { throw new Rejected("SA08_STORE_SETUP_CONNECT_DENIED"); }
    }

    private static async Task AssertSetupAccessAsync(NpgsqlConnection connection, NpgsqlTransaction tx, bool allowOwner,
        CancellationToken ct)
    {
        // Timeweb's managed gen_user may have CREATE without owning the database.
        // The scoped fixture owns only the schema/tables it creates, regardless of database ownership.
        await using var identity = new NpgsqlCommand("""
            SELECT current_database() = 'tas_video_pilot'
                AND current_user = session_user AND current_user <> 'tas_video_runtime'
                AND EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl)
                AND (current_user = @managed_user OR (@allow_owner AND EXISTS (
                    SELECT 1 FROM pg_database WHERE datname = current_database()
                    AND pg_get_userbyid(datdba) = current_user)))
            """, connection, tx);
        identity.Parameters.AddWithValue("managed_user", ManagedSetupRole);
        identity.Parameters.AddWithValue("allow_owner", allowOwner);
        if (await identity.ExecuteScalarAsync(ct) is not true)
            throw new Rejected("SA08_STORE_SETUP_IDENTITY_REJECTED");

        if (!await CheckAsync(connection, tx,
            "SELECT has_database_privilege(current_user, current_database(), 'CREATE')", ct))
            throw new Rejected("SA08_STORE_SETUP_CREATE_MISSING");
    }

    internal static async Task ProvisionAsync(NpgsqlDataSource source, CancellationToken ct)
    {
        await using var connection = await OpenSetupConnectionAsync(source, ct);
        await using var tx = await connection.BeginTransactionAsync(ct);
        await ExecuteAsync(connection, tx, "SET LOCAL search_path = pg_catalog; SET LOCAL lock_timeout = '2s';", ct);
        await AssertSetupAccessAsync(connection, tx, allowOwner: true, ct);
        if (!await CheckAsync(connection, tx, """
            SELECT NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname IN ('platform','tas_video_sa08'))
                AND NOT EXISTS (
                    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE c.relkind IN ('r','p','f','m') AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
                )
            """, ct))
            throw new Rejected("SA08_STORE_DATABASE_NOT_EMPTY");

        if (!await CheckAsync(connection, tx, RuntimeRoleIsRestricted, ct))
            throw new Rejected("SA08_STORE_RUNTIME_ROLE_INVALID");

        // The isolated test and Timeweb paths use the same schema; the caller owns this transaction.
        using var fixture = typeof(StagingCallStoreOperator).Assembly
            .GetManifestResourceStream("SA08.CallStore.sql") ?? throw new InvalidOperationException();
        using var reader = new StreamReader(fixture);
        var ddl = (await reader.ReadToEndAsync(ct)).Replace("\r\n", "\n").TrimEnd();
        const string begin = "\nBEGIN;\n";
        const string end = "\nCOMMIT;";
        var start = ddl.IndexOf(begin, StringComparison.Ordinal);
        if (start < 0 || !ddl.EndsWith(end, StringComparison.Ordinal))
            throw new InvalidOperationException();
        await ExecuteAsync(connection, tx, ddl[(start + begin.Length)..^end.Length], ct);

        await ExecuteAsync(connection, tx, """
            REVOKE ALL ON SCHEMA tas_video_sa08 FROM PUBLIC, tas_video_runtime;
            REVOKE ALL ON ALL TABLES IN SCHEMA tas_video_sa08 FROM PUBLIC, tas_video_runtime;
            GRANT USAGE ON SCHEMA tas_video_sa08 TO tas_video_runtime;
            GRANT SELECT, INSERT, UPDATE ON tas_video_sa08.call_sessions, tas_video_sa08.call_participants
                TO tas_video_runtime;
            GRANT SELECT, INSERT ON tas_video_sa08.call_revocations TO tas_video_runtime;
            """, ct);

        if (!await CheckAsync(connection, tx, RuntimeGrantsMatch, ct))
            throw new Rejected("SA08_STORE_PRIVILEGES_REJECTED");
        await tx.CommitAsync(ct);
    }

    internal static async Task VerifyAsync(NpgsqlDataSource source, CancellationToken ct)
    {
        try
        {
            await using var connection = await OpenRuntimeConnectionAsync(source, ct);
            await using var tx = await connection.BeginTransactionAsync(ct);
            await ExecuteAsync(connection, tx, "SET TRANSACTION READ ONLY; SET LOCAL search_path = pg_catalog;", ct);
            if (!await CheckAsync(connection, tx, """
                SELECT current_database() = 'tas_video_pilot'
                    AND current_user = 'tas_video_runtime' AND session_user = current_user
                    AND EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl)
                """, ct))
                throw new Rejected("SA08_STORE_RUNTIME_IDENTITY_REJECTED");

            // Check catalog names independently of schema USAGE, so missing objects and denied ACLs differ.
            if (!await CheckAsync(connection, tx, """
                SELECT count(*) = 3 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'tas_video_sa08' AND c.relkind = 'r'
                    AND c.relname IN ('call_sessions','call_participants','call_revocations')
                """, ct))
                throw new Rejected("SA08_STORE_RUNTIME_SCHEMA_MISSING");

            if (!await CheckAsync(connection, tx, RuntimeRoleIsRestricted, ct) ||
                !await CheckAsync(connection, tx, RuntimeGrantsMatch, ct))
                throw new Rejected("SA08_STORE_RUNTIME_ACL_INVALID");

            if (!await CheckAsync(connection, tx, PostgresCallSessionStore.PreviewReadinessSql, ct))
                throw new Rejected("SA08_STORE_RUNTIME_SCHEMA_INVALID");
            await tx.CommitAsync(ct);
        }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.InsufficientPrivilege)
        { throw new Rejected("SA08_STORE_RUNTIME_ACL_INVALID"); }
        catch (Exception e) when (RuntimeTransportStatus(e) is { } status) { throw new Rejected(status); }
    }

    private static async Task<NpgsqlConnection> OpenRuntimeConnectionAsync(NpgsqlDataSource source, CancellationToken ct)
    {
        try { return await source.OpenConnectionAsync(ct); }
        catch (PostgresException e) when (e.SqlState is PostgresErrorCodes.InvalidPassword or PostgresErrorCodes.InvalidAuthorizationSpecification)
        { throw new Rejected("SA08_STORE_RUNTIME_LOGIN_REJECTED"); }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.InsufficientPrivilege)
        { throw new Rejected("SA08_STORE_RUNTIME_CONNECT_DENIED"); }
        catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.InvalidCatalogName)
        { throw new Rejected("SA08_STORE_RUNTIME_DATABASE_MISSING"); }
    }

    // Only fixed codes leave the console process; exception text and all connection fields stay private.
    internal static string? RuntimeTransportStatus(Exception error)
    {
        for (Exception? cause = error; cause is not null; cause = cause.InnerException)
        {
            if (cause is AuthenticationException) return "SA08_STORE_RUNTIME_TLS_REJECTED";
            if (cause is TimeoutException or OperationCanceledException or SocketException { SocketErrorCode: SocketError.TimedOut })
                return "SA08_STORE_RUNTIME_TIMEOUT";
        }

        return error is (IOException or SocketException) || error is NpgsqlException and not PostgresException
            ? "SA08_STORE_RUNTIME_TRANSPORT_FAILED" : null;
    }

    private const string RuntimeRoleIsRestricted = """
        SELECT EXISTS (
            SELECT 1 FROM pg_roles r
            WHERE r.rolname = 'tas_video_runtime' AND r.rolcanlogin AND NOT (
                r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls
            )
            AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid)
            AND EXISTS (
                SELECT 1 FROM pg_database d WHERE d.datname = current_database() AND d.datdba <> r.oid
                    AND has_database_privilege(r.oid, d.oid, 'CONNECT')
                    AND NOT has_database_privilege(r.oid, d.oid, 'CREATE')
            )
        )
        """;

    // Match the exact effective table grants. Check catalog ACLs rather than a list of forbidden
    // rights so newer privileges (e.g. MAINTAIN on PostgreSQL 17) cannot slip through.
    private const string RuntimeGrantsMatch = """
        WITH schema_acl AS (
            SELECT n.oid, n.nspowner, n.nspacl FROM pg_namespace n WHERE n.nspname = 'tas_video_sa08'
        ), target_tables AS (
            SELECT c.oid, c.relname, c.relowner, c.relacl FROM pg_class c
            JOIN schema_acl n ON n.oid = c.relnamespace WHERE c.relkind = 'r'
        ), runtime AS (SELECT oid FROM pg_roles WHERE rolname = 'tas_video_runtime')
        SELECT COALESCE((
            SELECT n.nspowner <> r.oid AND has_schema_privilege(r.oid, n.oid, 'USAGE')
                AND NOT has_schema_privilege(r.oid, n.oid, 'CREATE')
                AND NOT EXISTS (
                    SELECT 1 FROM aclexplode(n.nspacl) a
                    WHERE a.grantee <> n.nspowner AND (a.grantee <> r.oid OR a.is_grantable)
                )
                AND (SELECT count(*) FROM target_tables) = 3
                AND NOT EXISTS (
                    SELECT 1 FROM target_tables t JOIN pg_attribute col ON col.attrelid = t.oid
                    CROSS JOIN LATERAL aclexplode(col.attacl) a WHERE a.grantee <> t.relowner
                )
                AND NOT EXISTS (
                    SELECT 1 FROM target_tables t
                    WHERE t.relname NOT IN ('call_sessions','call_participants','call_revocations')
                    OR t.relowner = r.oid
                    OR NOT has_table_privilege(r.oid, t.oid, 'SELECT')
                    OR NOT has_table_privilege(r.oid, t.oid, 'INSERT')
                    OR has_table_privilege(r.oid, t.oid, 'UPDATE') <> (t.relname <> 'call_revocations')
                    OR EXISTS (
                        SELECT 1 FROM aclexplode(t.relacl) a
                        WHERE a.grantee <> t.relowner AND (
                            a.grantee <> r.oid OR a.is_grantable
                            OR a.privilege_type NOT IN ('SELECT','INSERT','UPDATE')
                        )
                    )
                )
            FROM schema_acl n CROSS JOIN runtime r
        ), false)
        """;

    private static async Task ExecuteAsync(NpgsqlConnection connection, NpgsqlTransaction tx, string sql, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand(sql, connection, tx);
        await command.ExecuteNonQueryAsync(ct);
    }

    private static async Task<bool> CheckAsync(NpgsqlConnection connection, NpgsqlTransaction tx, string sql, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand(sql, connection, tx);
        return await command.ExecuteScalarAsync(ct) is true;
    }

    internal static string ReadHiddenPassword(string statusPrefix = "SA08_STORE")
    {
        var chars = new StringBuilder();
        try
        {
            while (true)
            {
                var key = Console.ReadKey(intercept: true);
                if (key.Key == ConsoleKey.Enter) break;
                if (key.Key == ConsoleKey.Backspace && chars.Length > 0) chars.Length--;
                else if (key.Key == ConsoleKey.Escape) throw new Rejected(statusPrefix + "_CANCELLED");
                else if (!char.IsControl(key.KeyChar))
                {
                    if (chars.Length >= 256) throw new Rejected(statusPrefix + "_PASSWORD_INVALID");
                    chars.Append(key.KeyChar);
                }
            }
            return chars.Length > 0 ? chars.ToString() : throw new Rejected(statusPrefix + "_PASSWORD_INVALID");
        }
        finally { Console.WriteLine(); }
    }

    internal sealed class Rejected(string code) : Exception(code) { }
}
