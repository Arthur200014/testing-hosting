using System.Data.Common;
using System.Diagnostics;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

// Only invoked on the disposable integration-test database. No DDL, no index
// changes, no credentials/parameter values/plan filters printed.
internal static class Sa05PostgresProfile
{
    internal static async Task ExplainAsync(PlatformDbContext db,string name,string select,params (string Name,object Value)[] parameters)
    {
        await db.Database.OpenConnectionAsync();
        try
        {
            await using var command=db.Database.GetDbConnection().CreateCommand();
            command.CommandTimeout=10;
            command.CommandText="EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) "+select;
            foreach(var (key,value) in parameters)
            {
                var parameter=command.CreateParameter();parameter.ParameterName=key;parameter.Value=value;command.Parameters.Add(parameter);
            }
            var json=(string)(await command.ExecuteScalarAsync())!;
            using var doc=JsonDocument.Parse(json);
            var result=doc.RootElement[0];var nodes=new List<object>();
            static long Number(JsonElement e,string key)=>e.TryGetProperty(key,out var v)?v.GetInt64():0;
            void Visit(JsonElement plan)
            {
                nodes.Add(new{type=plan.GetProperty("Node Type").GetString(),
                    index=plan.TryGetProperty("Index Name",out var index)?index.GetString():null,
                    rows=Number(plan,"Actual Rows"),loops=Number(plan,"Actual Loops"),
                    hit=Number(plan,"Shared Hit Blocks"),read=Number(plan,"Shared Read Blocks"),
                    removed=Number(plan,"Rows Removed by Filter")});
                if(plan.TryGetProperty("Plans",out var children))foreach(var child in children.EnumerateArray())Visit(child);
            }
            Visit(result.GetProperty("Plan"));
            Console.WriteLine("SA05_EXPLAIN "+JsonSerializer.Serialize(new{name,
                planningMs=result.GetProperty("Planning Time").GetDouble(),
                executionMs=result.GetProperty("Execution Time").GetDouble(),nodes}));
        }
        finally{await db.Database.CloseConnectionAsync();}
    }

    internal static async Task PoolAndLocksAsync()
    {
        var connectionString=Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")
            ??throw new InvalidOperationException("Integration-test database is required.");
        var cs=new NpgsqlConnectionStringBuilder(connectionString)
        {
            ApplicationName="sa05-isolated-pool-profile",MaxPoolSize=2,MinPoolSize=0,Timeout=5,CommandTimeout=5
        };
        // Isolated pool; do not alter the application's default pool or global PostgreSQL config.
        await using var source=NpgsqlDataSource.Create(cs.ConnectionString);
        var cold=Stopwatch.StartNew();
        await using var first=await source.OpenConnectionAsync();
        cold.Stop();
        await using var second=await source.OpenConnectionAsync();
        var wait=Stopwatch.StartNew();
        var thirdTask=source.OpenConnectionAsync().AsTask();
        // Intentional pressure on this test-only two-slot pool.
        await Task.Delay(100);
        Assert.False(thirdTask.IsCompleted,"A third connection must wait for one of the two occupied slots.");
        long active,waiting,granted,ungranted;
        await using(var cmd=first.CreateCommand())
        {
            cmd.CommandText="""
                SELECT
                    count(DISTINCT a.pid),
                    count(DISTINCT a.pid) FILTER (WHERE a.wait_event_type = 'Lock'),
                    count(l.pid) FILTER (WHERE l.granted),
                    count(l.pid) FILTER (WHERE NOT l.granted)
                FROM pg_stat_activity a LEFT JOIN pg_locks l ON a.pid=l.pid
                WHERE a.application_name='sa05-isolated-pool-profile'
                """;
            await using var reader=await cmd.ExecuteReaderAsync();
            Assert.True(await reader.ReadAsync());
            active=reader.GetInt64(0);waiting=reader.GetInt64(1);granted=reader.GetInt64(2);ungranted=reader.GetInt64(3);
        }
        Assert.Equal(2,active);
        await second.CloseAsync();
        await using var third=await thirdTask.WaitAsync(TimeSpan.FromSeconds(5));
        wait.Stop();
        Console.WriteLine("SA05_POOL "+JsonSerializer.Serialize(new{fixture="disposable two-slot pool, intentional 100ms hold",
            firstOpenMs=cold.Elapsed.TotalMilliseconds,thirdAcquisitionMs=wait.Elapsed.TotalMilliseconds,
            serverConnections=active,lockWaitingConnections=waiting,grantedLocks=granted,ungrantedLocks=ungranted}));
    }
}
