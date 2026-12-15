using Npgsql;

namespace TestingHosting.Platform.Configuration;

internal static class OwnTeacherIds
{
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
        await using var tx = await connection.BeginTransactionAsync(ct);
        await using (var readOnly = new NpgsqlCommand("SET TRANSACTION READ ONLY", connection, tx))
            await readOnly.ExecuteNonQueryAsync(ct);
        await using var command = new NpgsqlCommand("""
            SELECT w."Id", m."Id"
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
            RequireUnique(await reader.ReadAsync(ct), false);
            workspace = reader.GetGuid(0);
            membership = reader.GetGuid(1);
            RequireUnique(true, await reader.ReadAsync(ct));
        }
        await tx.RollbackAsync(ct);
        await WriteIdsAsync(output, workspace, membership);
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
