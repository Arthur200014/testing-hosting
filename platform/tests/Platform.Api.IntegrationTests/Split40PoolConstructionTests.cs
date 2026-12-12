using System.Data;
using System.Reflection;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Npgsql;
using Npgsql.EntityFrameworkCore.PostgreSQL.Storage.Internal;
using TestingHosting.Platform.Persistence;

// Deliberately pinned provider-internal inspection in TESTS ONLY. No Open,
// HTTP host, migration execution, database, external address or real secret.
#pragma warning disable EF1001
namespace TestingHosting.Platform.IntegrationTests;

public sealed class Split40PoolConstructionTests
{
    private static void ExactVersion(Assembly assembly)
    {
        var version=assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>();
        Assert.NotNull(version);
        Assert.Equal("10.0.0",version!.InformationalVersion.Split('+')[0]);
    }

    private static object PoolOf(NpgsqlConnection connection)
    {
        Assert.Equal(ConnectionState.Closed,connection.State);
        var property=typeof(NpgsqlConnection).GetProperty("NpgsqlDataSource",
            BindingFlags.Instance|BindingFlags.NonPublic);
        Assert.NotNull(property);
        var value=property!.GetValue(connection);
        Assert.NotNull(value);
        return value!;
    }

    [Fact]
    public void PlainEfAndDirectConnectionsShareTheSamePoolOnlyInTheAuditedBranch()
    {
        ExactVersion(typeof(NpgsqlConnection).Assembly);
        ExactVersion(typeof(INpgsqlRelationalConnection).Assembly);
        ExactVersion(typeof(DbContext).Assembly);
        ExactVersion(typeof(RelationalDatabaseFacadeExtensions).Assembly);

        // Seven is an arbitrary no-open test parameter, NOT a fixture choice.
        var cs=new NpgsqlConnectionStringBuilder
        {
            Host="127.0.0.1",Port=15439,Database="platform_tests",
            Username="platform_tests",Password="synthetic-unused-proof-password",
            Pooling=true,Multiplexing=false,MinPoolSize=0,MaxPoolSize=7
        }.ConnectionString;
        using var direct=new NpgsqlConnection(cs);
        using var routing=new NpgsqlConnection(cs);
        var options=new DbContextOptionsBuilder<PlatformDbContext>()
            .UseNpgsql(cs,p=>p.MigrationsHistoryTable("__EFMigrationsHistory","public")).Options;
        using var first=new PlatformDbContext(options);
        using var second=new PlatformDbContext(options);
        var relational=first.GetService<INpgsqlRelationalConnection>();
        Assert.Null(relational.DataSource);
        Assert.Null(second.GetService<INpgsqlRelationalConnection>().DataSource);

        var pool=PoolOf(direct);
        Assert.Same(pool,PoolOf(routing));
        Assert.Same(pool,PoolOf(Assert.IsType<NpgsqlConnection>(first.Database.GetDbConnection())));
        Assert.Same(pool,PoolOf(Assert.IsType<NpgsqlConnection>(second.Database.GetDbConnection())));
        var externalOptions=new DbContextOptionsBuilder<PlatformDbContext>().UseNpgsql(direct).Options;
        using var borrowed=new PlatformDbContext(externalOptions);
        Assert.Null(borrowed.GetService<INpgsqlRelationalConnection>().DataSource);
        Assert.Same(direct,borrowed.Database.GetDbConnection());

        // Same string does NOT collapse an explicit independent DataSource.
        using var independent=new NpgsqlDataSourceBuilder(cs).Build();
        using var independentConnection=independent.CreateConnection();
        Assert.NotSame(pool,PoolOf(independentConnection));

        // Provider admin path is a separate unpooled connection, not a second
        // seven-slot pool. Construct the connection only; never execute it.
        using var admin=relational.CreateAdminConnection();
        Assert.Null(admin.DataSource);
        var adminConnection=Assert.IsType<NpgsqlConnection>(admin.DbConnection);
        var settings=new NpgsqlConnectionStringBuilder(adminConnection.ConnectionString);
        Assert.Equal("postgres",settings.Database);
        Assert.Equal("platform_tests",settings.Username);
        Assert.False(settings.Pooling);
        Assert.False(settings.Multiplexing);
        Assert.NotSame(pool,PoolOf(adminConnection));
    }
}
#pragma warning restore EF1001
