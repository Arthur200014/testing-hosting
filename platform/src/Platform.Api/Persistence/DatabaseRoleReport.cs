using System.Data;
using System.Reflection;
using System.Text.Json;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;

namespace TestingHosting.Platform.Persistence;

// Fixed metadata queries in a single read-only transaction. No user-supplied
// SQL, credentials, role names, customer rows or HTTP endpoint.
public static class DatabaseRoleReport
{
    public static async Task WriteAsync(string connectionString, TextWriter output, CancellationToken ct)
    {
        var settings = new NpgsqlConnectionStringBuilder(connectionString)
            { Pooling = false, Timeout = 5, CommandTimeout = 5, IncludeErrorDetail = false };
        await using var connection = new NpgsqlConnection(settings.ConnectionString);
        await connection.OpenAsync(ct);
        await using var tx = await connection.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        async Task Execute(string sql)
        {
            await using var command = new NpgsqlCommand(sql, connection, tx);
            await command.ExecuteNonQueryAsync(ct);
        }
        async Task<List<object?[]>> Query(string sql)
        {
            await using var command = new NpgsqlCommand(sql, connection, tx);
            await using var reader = await command.ExecuteReaderAsync(ct);
            var rows = new List<object?[]>();
            while (await reader.ReadAsync(ct))
            {
                var values = new object[reader.FieldCount];
                reader.GetValues(values);
                rows.Add(values.Select(v => v is DBNull ? null : v).ToArray());
            }
            return rows;
        }
        await Execute("SET TRANSACTION READ ONLY");
        await Execute("SET LOCAL statement_timeout = '5s'");
        await Execute("SET LOCAL lock_timeout = '2s'");
        var flags = (await Query("""
            SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole,
                   current_setting('transaction_read_only')='on'
            FROM pg_roles WHERE rolname=current_user
            """)).Single();
        if (flags[4] is not true) throw new InvalidOperationException();
        var tables = (await Query("""
            SELECT n.nspname, count(*),
                count(*) FILTER (WHERE c.relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)),
                count(*) FILTER (WHERE c.relrowsecurity),
                count(*) FILTER (WHERE c.relforcerowsecurity),
                count(*) FILTER (WHERE has_table_privilege(c.oid,'SELECT')),
                count(*) FILTER (WHERE has_table_privilege(c.oid,'INSERT')),
                count(*) FILTER (WHERE has_table_privilege(c.oid,'UPDATE')),
                count(*) FILTER (WHERE has_table_privilege(c.oid,'DELETE'))
            FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
            WHERE n.nspname IN ('platform','tas_board_pilot') AND c.relkind IN ('r','p')
            GROUP BY n.nspname ORDER BY n.nspname
            """)).Select(v => new {schema=v[0],tables=v[1],ownedTables=v[2],rlsEnabled=v[3],
                rlsForced=v[4],readable=v[5],insertable=v[6],updatable=v[7],deletable=v[8]}).ToArray();
        var schemas = (await Query("""
            SELECT nspname, has_schema_privilege(oid,'USAGE'),has_schema_privilege(oid,'CREATE')
            FROM pg_namespace WHERE nspname IN ('platform','tas_board_pilot') ORDER BY nspname
            """)).Select(v => new {schema=v[0],usage=v[1],canCreate=v[2]}).ToArray();
        var presence = (await Query("""
            SELECT to_regclass('public."__EFMigrationsHistory"') IS NOT NULL,
                   to_regclass('platform."WorkspaceAccessModes"') IS NOT NULL,
                   to_regclass('platform."WorkspaceAccessActivationReceipts"') IS NOT NULL
            """)).Single();
        var known = typeof(PlatformDbContext).Assembly.GetTypes()
            .Where(t=>typeof(Migration).IsAssignableFrom(t)&&!t.IsAbstract)
            .Select(t=>t.GetCustomAttribute<MigrationAttribute>()?.Id)
            .OfType<string>().Order(StringComparer.Ordinal).ToArray();
        if(known.Length==0)throw new InvalidOperationException();
        var applied = presence[0] is true
            ? (await Query("""SELECT "MigrationId" FROM public."__EFMigrationsHistory" """))
                .Select(v=>(string)v[0]!).ToHashSet(StringComparer.Ordinal)
            : new HashSet<string>(StringComparer.Ordinal);
        var report = new {readOnly=true, role=new {superuser=flags[0],bypassRls=flags[1],
            createDatabase=flags[2],createRole=flags[3]}, tables, schemas,
            migrations=new {historyPresent=presence[0], accessModesPresent=presence[1],
                activationReceiptsPresent=presence[2], knownCount=known.Length,
                appliedKnownCount=known.Count(applied.Contains), unknownCount=applied.Except(known).Count(),
                pending=known.Where(x=>!applied.Contains(x)).ToArray(),
                latestApplied=known.Where(applied.Contains).TakeLast(5).ToArray()}};
        await tx.RollbackAsync(ct);
        await output.WriteLineAsync(JsonSerializer.Serialize(report,new JsonSerializerOptions{WriteIndented=true}));
    }
}
