using System.Diagnostics;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task DatabaseRoleReportCliReturnsOnlyReadOnlyMetadata()
    {
        await ResetAsync(factory);
        var cs=Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")!;
        var parsed=new NpgsqlConnectionStringBuilder(cs);
        Assert.Equal("platform_tests",parsed.Database);
        Assert.Contains(parsed.Host,new[]{"test-db","localhost","127.0.0.1","::1"});
        await SeedAsync(factory,"role-report-private","role-report-private@example.invalid","owner");
        await using var scope=factory.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var before=await db.Database.GetAppliedMigrationsAsync();
        async Task<(int Exit,string Output,string Error)> Run(string connection)
        {
            var info=new ProcessStartInfo("dotnet"){RedirectStandardOutput=true,RedirectStandardError=true,
                UseShellExecute=false,WorkingDirectory=AppContext.BaseDirectory};
            foreach(var arg in new[]{"exec","--runtimeconfig","Platform.Api.IntegrationTests.runtimeconfig.json",
                "--depsfile","Platform.Api.IntegrationTests.deps.json","Platform.Api.dll","--db-role-readonly"})
                info.ArgumentList.Add(arg);
            info.Environment["Database__ConnectionString"]=connection;
            using var process=Process.Start(info)!;
            var stdout=process.StandardOutput.ReadToEndAsync();
            var stderr=process.StandardError.ReadToEndAsync();
            using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(30));
            try {await process.WaitForExitAsync(timeout.Token);}
            finally {if(!process.HasExited)process.Kill(entireProcessTree:true);}
            return(process.ExitCode,await stdout,await stderr);
        }
        var result=await Run(cs);
        Assert.Equal(0,result.Exit);
        Assert.Equal("",result.Error);
        using var report=JsonDocument.Parse(result.Output);
        var root=report.RootElement;
        Assert.True(root.GetProperty("readOnly").GetBoolean());
        Assert.True(root.GetProperty("role").GetProperty("superuser").GetBoolean());
        var migration=root.GetProperty("migrations");
        Assert.True(migration.GetProperty("historyPresent").GetBoolean());
        Assert.True(migration.GetProperty("historyReadable").GetBoolean());
        Assert.True(migration.GetProperty("accessModesPresent").GetBoolean());
        Assert.True(migration.GetProperty("activationReceiptsPresent").GetBoolean());
        Assert.Equal(0,migration.GetProperty("pending").GetArrayLength());
        Assert.Equal(0,migration.GetProperty("unknownCount").GetInt32());
        Assert.Contains(root.GetProperty("tables").EnumerateArray(),v=>v.GetProperty("schema").GetString()=="platform");
        Assert.DoesNotContain("role-report-private",result.Output);
        Assert.DoesNotContain(parsed.Password!,result.Output);
        Assert.Equal(before,await db.Database.GetAppliedMigrationsAsync());
        Assert.Equal(1,await db.Workspaces.CountAsync(x=>x.Slug=="role-report-private"));

        // Confirm the report still runs under an ordinary role without catalog-table grants.
        // Expose an owner group only through an inherited grant; direct ownership stays zero.
        var suffix=Guid.NewGuid().ToString("N");
        var ownerGroup="report_owner_"+suffix;
        var runtimeLogin="report_runtime_"+suffix;
        var probeTable="report_table_"+suffix;
        var fixturePassword=Guid.NewGuid().ToString("N");
        await using var catalogFixture=new NpgsqlConnection(cs);
        await catalogFixture.OpenAsync();
        async Task ConfigureFixture(string sql)
        {
            await using var cmd=new NpgsqlCommand(sql,catalogFixture);
            await cmd.ExecuteNonQueryAsync();
        }
        try
        {
            // Generated identifiers and password contain only ASCII alphanumerics/underscore.
            await ConfigureFixture($"""
                CREATE ROLE {ownerGroup} NOLOGIN;
                CREATE ROLE {runtimeLogin} LOGIN INHERIT PASSWORD '{fixturePassword}';
                GRANT {ownerGroup} TO {runtimeLogin};
                CREATE TABLE platform.{probeTable} (unused integer);
                ALTER TABLE platform.{probeTable} OWNER TO {ownerGroup};
                """);
            var restrictedConnection=new NpgsqlConnectionStringBuilder(cs)
                {Username=runtimeLogin,Password=fixturePassword};
            var restricted=await Run(restrictedConnection.ConnectionString);
            Assert.Equal(0,restricted.Exit);
            Assert.Equal("",restricted.Error);
            using var restrictedReport=JsonDocument.Parse(restricted.Output);
            var restrictedRoot=restrictedReport.RootElement;
            var restrictedMigrations=restrictedRoot.GetProperty("migrations");
            Assert.True(restrictedRoot.GetProperty("readOnly").GetBoolean());
            Assert.False(restrictedRoot.GetProperty("role").GetProperty("superuser").GetBoolean());
            Assert.True(restrictedMigrations.GetProperty("historyPresent").GetBoolean());
            Assert.False(restrictedMigrations.GetProperty("historyReadable").GetBoolean());
            foreach(var field in new[]{"appliedKnownCount","unknownCount","pending","latestApplied"})
                Assert.Equal(JsonValueKind.Null,restrictedMigrations.GetProperty(field).ValueKind);
            var platformTables=restrictedRoot.GetProperty("tables").EnumerateArray()
                .Single(x=>x.GetProperty("schema").GetString()=="platform");
            Assert.Equal(0,platformTables.GetProperty("ownedTables").GetInt64());
            Assert.Equal(1,platformTables.GetProperty("effectiveOwnerTables").GetInt64());
            Assert.DoesNotContain(runtimeLogin,restricted.Output);
            Assert.DoesNotContain(ownerGroup,restricted.Output);
            Assert.DoesNotContain(probeTable,restricted.Output);
            Assert.DoesNotContain(fixturePassword,restricted.Output);
        }
        finally
        {
            await ConfigureFixture($"""
                DROP TABLE IF EXISTS platform.{probeTable};
                DROP ROLE IF EXISTS {runtimeLogin};
                DROP ROLE IF EXISTS {ownerGroup};
                """);
        }

        parsed.Password="synthetic-incorrect-password-2026";
        var denied=await Run(parsed.ConnectionString);
        Assert.Equal(1,denied.Exit);
        Assert.Equal("",denied.Output);
        Assert.Contains("Database role report failed",denied.Error);
        Assert.DoesNotContain(parsed.Password,denied.Error);
    }
}
