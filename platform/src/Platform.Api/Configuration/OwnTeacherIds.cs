using Npgsql;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.Configuration;

internal static class OwnTeacherIds
{
    internal const string StageCommand = "--sa08-own-workspace-id-readonly";

    internal sealed class StageRejected(string code) : Exception
    {
        internal string Code { get; } = code;
    }

    internal static async Task<Guid> FindStagingWorkspaceAsync(WebApplicationBuilder builder,
        TextReader input, bool isInputRedirected)
    {
        var config = builder.Configuration;
        if (!isInputRedirected || !builder.Environment.IsStaging() ||
            config["StagingPilotGate:Origin"] != StagingCallStoreOperator.PilotOrigin ||
            StagingPilotGate.Read(builder.Environment, config) is null)
            throw new StageRejected("SA08_OWN_WORKSPACE_LOOKUP_REJECTED");

        // Require an independently confirmed application database. Never switch
        // the connection to a database supplied by this command's operator.
        var expected = config["Sa08OwnWorkspaceLookup:ExpectedAppDatabase"];
        var parsed = new NpgsqlConnectionStringBuilder(StartupConfiguration.GetConnectionString(config));
        if (expected is not { Length: >= 1 and <= 63 } ||
            !expected.All(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-') ||
            new[] { "postgres", "template0", "template1", StagingCallStoreOperator.DatabaseName }
                .Contains(expected, StringComparer.OrdinalIgnoreCase) ||
            !string.Equals(parsed.Database, expected, StringComparison.Ordinal) ||
            !StagingDatabaseTls.IsPrivateIpv4(parsed.Host ?? string.Empty) ||
            parsed.Host != config["StagingDatabaseTls:Host"] ||
            parsed.SslMode != SslMode.VerifyFull || !string.IsNullOrEmpty(parsed.RootCertificate))
            throw new StageRejected("SA08_OWN_WORKSPACE_LOOKUP_REJECTED");
        parsed.Pooling = false;
        parsed.IncludeErrorDetail = false;
        parsed.PersistSecurityInfo = false;

        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        var ct = timeout.Token;
        var (email, slug) = await ReadSelectionAsync(input, rejectTrailing: true, ct);
        using var stagingTls = await StagingDatabaseTls.ReadAsync(builder.Environment, config) ??
            throw new StageRejected("SA08_OWN_WORKSPACE_LOOKUP_REJECTED");
        await using var source = stagingTls.CreateDataSource(parsed.ConnectionString);
        await using var connection = await source.OpenConnectionAsync(ct);
        var (workspace, _) = await FindAsync(connection, email, slug, ct, expected);
        if (workspace == Guid.Empty)
            throw new StageRejected("SA08_OWN_WORKSPACE_LOOKUP_REJECTED");
        return workspace;
    }

    internal static async Task<(string Email, string Slug)> ReadSelectionAsync(
        TextReader input, bool rejectTrailing, CancellationToken ct)
    {
        var email = (await input.ReadLineAsync(ct))?.Trim() ?? "";
        var slug = (await input.ReadLineAsync(ct))?.Trim();
        if (email.Length is < 3 or > 320 || !email.Contains('@') || slug is null or { Length: > 128 } ||
            (rejectTrailing && await input.ReadLineAsync(ct) is not null))
            throw new InvalidOperationException();
        return (email.ToUpperInvariant(), slug);
    }

    internal static async Task WriteAsync(
        string connectionString, TextReader input, TextWriter output, bool rejectTrailing, CancellationToken ct)
    {
        var (email, slug) = await ReadSelectionAsync(input, rejectTrailing, ct);
        var isolated = new NpgsqlConnectionStringBuilder(connectionString) { Pooling = false };
        await using var connection = new NpgsqlConnection(isolated.ConnectionString);
        await connection.OpenAsync(ct);
        var (workspace, membership) = await FindAsync(connection, email, slug, ct);
        await WriteIdsAsync(output, workspace, membership);
    }

    private static async Task<(Guid Workspace, Guid Membership)> FindAsync(
        NpgsqlConnection connection, string email, string slug, CancellationToken ct,
        string? expectedDatabase = null)
    {
        await using var tx = await connection.BeginTransactionAsync(ct);
        await using (var readOnly = new NpgsqlCommand("SET TRANSACTION READ ONLY", connection, tx))
            await readOnly.ExecuteNonQueryAsync(ct);
        if (expectedDatabase is not null)
        {
            await using var target = new NpgsqlCommand("""
                SELECT CASE WHEN EXISTS (
                    SELECT 1 FROM pg_catalog.pg_stat_ssl WHERE pid = pg_catalog.pg_backend_pid() AND ssl
                ) THEN pg_catalog.current_database() END
                """, connection, tx);
            if (await target.ExecuteScalarAsync(ct) is not string actualDatabase || actualDatabase != expectedDatabase)
                throw new StageRejected("SA08_OWN_WORKSPACE_LOOKUP_REJECTED");
        }
        // The staging lookup does not read or print a membership ID. The
        // original operator mode keeps its two-column result and output.
        var columns = expectedDatabase is null ? "w.\"Id\", m.\"Id\"" : "w.\"Id\"";
        await using var command = new NpgsqlCommand("SELECT " + columns + "\n" + """
            FROM platform."WorkspaceMemberships" m
            JOIN platform."Workspaces" w ON w."Id" = m."WorkspaceId"
            JOIN platform."TeacherUsers" t ON t."Id" = m."TeacherUserId"
            WHERE t."NormalizedEmail" = @email AND t."IsActive"
              AND (@slug = '' OR w."Slug" = @slug) AND w."IsActive"
              AND m."IsActive" AND m."Role" IN ('owner', 'teacher')
            LIMIT 2
            """, connection, tx);
        command.Parameters.AddWithValue("email", email);
        command.Parameters.AddWithValue("slug", slug);
        Guid workspace, membership;
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            var hasFirst = await reader.ReadAsync(ct);
            if (expectedDatabase is not null && !hasFirst)
                throw new StageRejected("SA08_OWN_WORKSPACE_NOT_FOUND");
            RequireUnique(hasFirst, false);
            workspace = reader.GetGuid(0);
            membership = expectedDatabase is null ? reader.GetGuid(1) : Guid.Empty;
            var hasSecond = await reader.ReadAsync(ct);
            if (expectedDatabase is not null && hasSecond)
                throw new StageRejected("SA08_OWN_WORKSPACE_AMBIGUOUS");
            RequireUnique(true, hasSecond);
        }
        await tx.RollbackAsync(ct);
        return (workspace, membership);
    }
    internal static void RequireUnique(bool hasFirst, bool hasAnother)
    {
        if (!hasFirst || hasAnother) throw new InvalidOperationException();
    }

    internal static async Task WriteIdsAsync(TextWriter output, Guid workspace, Guid membership)
    {
        await output.WriteLineAsync($"workspace_id={workspace:D}");
        await output.WriteLineAsync($"membership_id={membership:D}");
    }
}
