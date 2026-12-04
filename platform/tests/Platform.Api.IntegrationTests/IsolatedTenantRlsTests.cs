using Npgsql;

namespace TestingHosting.Platform.IntegrationTests;

// Proof of a database defense-in-depth mechanism, NOT a production RLS
// migration. The probe never references application tables or live data.
public sealed class IsolatedTenantRlsTests
{
    [Fact]
    public async Task TransactionLocalTenantScopeCannotLeakAcrossPooledConnections()
    {
        var connectionString=Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")
            ?? throw new InvalidOperationException("Disposable test database required.");
        var adminOptions=new NpgsqlConnectionStringBuilder(connectionString);
        Assert.Equal("test-db",adminOptions.Host);
        Assert.Equal("platform_tests",adminOptions.Database);
        Assert.Equal("platform_tests",adminOptions.Username);
        var suffix=Guid.NewGuid().ToString("N");
        var schema="tas_rls_probe_"+suffix;
        var role="tas_rls_app_"+suffix;
        var password=Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32));
        var table=schema+".rows";
        var a=Guid.NewGuid();var b=Guid.NewGuid();
        await using var admin=new NpgsqlConnection(adminOptions.ConnectionString);
        await admin.OpenAsync();
        async Task Exec(NpgsqlConnection c,string sql,NpgsqlTransaction? tx=null)
        {
            await using var cmd=new NpgsqlCommand(sql,c,tx);
            await cmd.ExecuteNonQueryAsync();
        }
        async Task<int> Scalar(NpgsqlConnection c,string sql,NpgsqlTransaction? tx=null)
        {
            await using var cmd=new NpgsqlCommand(sql,c,tx);
            return Convert.ToInt32(await cmd.ExecuteScalarAsync());
        }
        async Task Scope(NpgsqlConnection c,NpgsqlTransaction tx,Guid tenant)
        {
            await using var cmd=new NpgsqlCommand("SELECT set_config('tas.workspace_id',@tenant,true)",c,tx);
            cmd.Parameters.AddWithValue("tenant",tenant.ToString());
            await cmd.ExecuteNonQueryAsync();
        }
        async Task<int> Count(NpgsqlConnection c,NpgsqlTransaction? tx=null)=>await Scalar(c,"SELECT count(*) FROM "+table,tx);
        try
        {
            // Generated identifiers and hex-only password; no external inputs.
            await Exec(admin,$"CREATE ROLE {role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD '{password}'");
            await Exec(admin,$"""
                CREATE SCHEMA {schema};
                CREATE TABLE {table} (workspace_id uuid NOT NULL,id int NOT NULL,PRIMARY KEY(workspace_id,id));
                INSERT INTO {table} VALUES ('{a}',1),('{b}',2);
                ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;
                ALTER TABLE {table} FORCE ROW LEVEL SECURITY;
                CREATE POLICY tenant_only ON {table} FOR ALL TO {role}
                    USING (workspace_id=NULLIF(current_setting('tas.workspace_id',true),'')::uuid)
                    WITH CHECK (workspace_id=NULLIF(current_setting('tas.workspace_id',true),'')::uuid);
                GRANT USAGE ON SCHEMA {schema} TO {role};
                GRANT SELECT,INSERT,UPDATE,DELETE ON {table} TO {role};
                """);
            var runtimeOptions=new NpgsqlConnectionStringBuilder(adminOptions.ConnectionString){
                Username=role,Password=password,Pooling=true,MaxPoolSize=1,MinPoolSize=0,
                NoResetOnClose=false,Multiplexing=false,IncludeErrorDetail=false};
            await using(var pool=NpgsqlDataSource.Create(runtimeOptions.ConnectionString))
            {
                int backend;
                await using(var c=await pool.OpenConnectionAsync())
                {
                    Assert.Equal(0,await Scalar(c,"SELECT count(*) FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)"));
                    Assert.Equal(0,await Scalar(c,$"SELECT count(*) FROM pg_class WHERE oid='{table}'::regclass AND relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)"));
                    backend=await Scalar(c,"SELECT pg_backend_pid()");
                    Assert.Equal(0,await Count(c));
                    await using(var tx=await c.BeginTransactionAsync())
                    {
                        await Scope(c,tx,a);
                        Assert.Equal(1,await Count(c,tx));
                        Assert.Equal(1,await Scalar(c,"SELECT id FROM "+table,tx));
                        await using(var update=new NpgsqlCommand($"UPDATE {table} SET id=9 WHERE workspace_id=@other",c,tx))
                        {
                            update.Parameters.AddWithValue("other",b);
                            Assert.Equal(0,await update.ExecuteNonQueryAsync());
                        }
                        await using(var delete=new NpgsqlCommand($"DELETE FROM {table} WHERE workspace_id=@other",c,tx))
                        {
                            delete.Parameters.AddWithValue("other",b);
                            Assert.Equal(0,await delete.ExecuteNonQueryAsync());
                        }
                        await tx.CommitAsync();
                    }
                    Assert.Equal(0,await Count(c));
                }
                await using(var c=await pool.OpenConnectionAsync())
                {
                    Assert.Equal(backend,await Scalar(c,"SELECT pg_backend_pid()"));
                    Assert.Equal(0,await Count(c));
                    await using(var tx=await c.BeginTransactionAsync())
                    {
                        await Scope(c,tx,b);
                        Assert.Equal(2,await Scalar(c,"SELECT id FROM "+table,tx));
                        await using var wrong=new NpgsqlCommand($"INSERT INTO {table} VALUES (@other,3)",c,tx);
                        wrong.Parameters.AddWithValue("other",a);
                        var denied=await Assert.ThrowsAsync<PostgresException>(()=>wrong.ExecuteNonQueryAsync());
                        Assert.Equal(PostgresErrorCodes.InsufficientPrivilege,denied.SqlState);
                        await tx.RollbackAsync();
                    }
                    Assert.Equal(0,await Count(c));
                    await using(var tx=await c.BeginTransactionAsync())
                    {
                        await Scope(c,tx,b);
                        await using var insert=new NpgsqlCommand($"INSERT INTO {table} VALUES (@tenant,4)",c,tx);
                        insert.Parameters.AddWithValue("tenant",b);
                        Assert.Equal(1,await insert.ExecuteNonQueryAsync());
                        Assert.Equal(2,await Count(c,tx));
                        await tx.RollbackAsync();
                    }
                }
                await using(var c=await pool.OpenConnectionAsync())
                {
                    Assert.Equal(backend,await Scalar(c,"SELECT pg_backend_pid()"));
                    Assert.Equal(0,await Count(c));
                    await using var tx=await c.BeginTransactionAsync();
                    await Scope(c,tx,a);
                    Assert.Equal(1,await Count(c,tx));
                    await tx.CommitAsync();
                }
            }
            Assert.Equal(2,await Count(admin));
        }
        finally
        {
            await Exec(admin,$"DROP SCHEMA IF EXISTS {schema} CASCADE");
            await Exec(admin,$"DROP ROLE IF EXISTS {role}");
        }
    }
}
