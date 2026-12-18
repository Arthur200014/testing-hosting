using Npgsql;
using System.Net.Security;

namespace TestingHosting.Platform.IdentityAccess;

// All executable API and importer processes hold a shared session lease for
// their lifetime. An offline activation requires the exclusive counterpart.
// This is an additional admission check, NOT a substitute for stopping old
// processes (including versions predating this protocol) before maintenance.
public static class WorkspaceMaintenanceAdmission
{
    internal const long Key = 8175201964313;

    public static async Task<NpgsqlConnection> AcquireAsync(string connectionString,CancellationToken ct=default,
        Action<SslClientAuthenticationOptions>? tlsOptions=null)
    {
        var connection=new NpgsqlConnection(new NpgsqlConnectionStringBuilder(connectionString)
            {Pooling=false,KeepAlive=5}.ConnectionString);
        connection.SslClientAuthenticationOptionsCallback = tlsOptions;
        try
        {
            await connection.OpenAsync(ct);
            await using var q=new NpgsqlCommand("SELECT pg_try_advisory_lock_shared(@key)",connection);
            q.Parameters.AddWithValue("key",Key);
            if(await q.ExecuteScalarAsync(ct) is not true)
                throw new InvalidOperationException("Workspace maintenance admission is closed.");
            return connection;
        }
        catch { await connection.DisposeAsync(); throw; }
    }
}
