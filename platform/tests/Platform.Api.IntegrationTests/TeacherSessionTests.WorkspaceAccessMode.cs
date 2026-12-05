using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task WorkspaceModeStorageDefaultsIsolatesAndReadsFreshState()
    {
        await ResetAsync(factory);
        var north = await SeedAsync(factory,"mode-north","mode-north@example.invalid","owner");
        var south = await SeedAsync(factory,"mode-south","mode-south@example.invalid","owner");
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var migrator = db.Database.GetService<IMigrator>();
        // Existing binaries remain compatible with the additive schema.
        await migrator.MigrateAsync("20261204200000_TeacherScopedDetachReceipts");
        try
        {
            Assert.False(await db.Database.SqlQueryRaw<bool>(
                """SELECT to_regclass('platform."WorkspaceAccessModes"') IS NOT NULL AS "Value" """).SingleAsync());
            using var oldClient = factory.CreateClient();
            var response = await LoginAsync(oldClient,"mode-north","mode-north@example.invalid",Password);
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);
        }
        finally { await migrator.MigrateAsync(); }

        Assert.Equal(0,await db.Database.SqlQueryRaw<int>(
            """SELECT count(*)::int AS "Value" FROM platform."WorkspaceAccessModes" """).SingleAsync());

        async Task<WorkspaceAccessModeState> Read(Guid workspace) =>
            await WorkspaceAccessModeReader.ReadAsync(db,workspace,default);
        Assert.Equal(new WorkspaceAccessModeState(WorkspaceAccessMode.Legacy,0),await Read(north.WorkspaceId));
        Assert.Equal(new WorkspaceAccessModeState(WorkspaceAccessMode.Legacy,0),await Read(south.WorkspaceId));
        await Assert.ThrowsAsync<InvalidOperationException>(()=>Read(Guid.NewGuid()));

        async Task Insert(Guid workspace,Guid actor,string mode,long revision) =>
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({workspace},{mode},{revision},{actor},now())
                """);

        var wrongTenant = await Assert.ThrowsAsync<PostgresException>(()=>Insert(north.WorkspaceId,south.MembershipId,"restricted",1));
        Assert.Equal(PostgresErrorCodes.ForeignKeyViolation,wrongTenant.SqlState);
        var wrongMode = await Assert.ThrowsAsync<PostgresException>(()=>Insert(north.WorkspaceId,north.MembershipId,"shadow",1));
        Assert.Equal(PostgresErrorCodes.CheckViolation,wrongMode.SqlState);
        var wrongRevision = await Assert.ThrowsAsync<PostgresException>(()=>Insert(north.WorkspaceId,north.MembershipId,"restricted",0));
        Assert.Equal(PostgresErrorCodes.CheckViolation,wrongRevision.SqlState);

        // Only test fixture SQL can write a mode in this storage slice.
        await Insert(north.WorkspaceId,north.MembershipId,"restricted",1);
        Assert.Equal(new WorkspaceAccessModeState(WorkspaceAccessMode.Restricted,1),await Read(north.WorkspaceId));
        Assert.Equal(new WorkspaceAccessModeState(WorkspaceAccessMode.Legacy,0),await Read(south.WorkspaceId));
        var duplicate = await Assert.ThrowsAsync<PostgresException>(()=>Insert(north.WorkspaceId,north.MembershipId,"legacy",2));
        Assert.Equal(PostgresErrorCodes.UniqueViolation,duplicate.SqlState);

        await using (var other = factory.Services.CreateAsyncScope())
        {
            var writer = other.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await writer.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."WorkspaceAccessModes" SET mode='legacy',revision=2
                WHERE workspace_id={north.WorkspaceId}
                """);
        }
        // The same reader context must not retain an old mode.
        Assert.Equal(new WorkspaceAccessModeState(WorkspaceAccessMode.Legacy,2),await Read(north.WorkspaceId));
        Assert.Equal(new WorkspaceAccessModeState(WorkspaceAccessMode.Legacy,0),await Read(south.WorkspaceId));

        try
        {
            // Refuse to discard persisted decisions, including an explicit legacy decision.
            var downgrade = await Assert.ThrowsAsync<PostgresException>(()=>
                migrator.MigrateAsync("20261204200000_TeacherScopedDetachReceipts"));
            Assert.Contains("Cannot discard workspace access mode state",downgrade.MessageText);
            Assert.Equal(new WorkspaceAccessModeState(WorkspaceAccessMode.Legacy,2),await Read(north.WorkspaceId));
        }
        finally { await migrator.MigrateAsync(); }
        await db.Workspaces.Where(x=>x.Id==south.WorkspaceId).ExecuteUpdateAsync(s=>s.SetProperty(x=>x.IsActive,false));
        await Assert.ThrowsAsync<InvalidOperationException>(()=>Read(south.WorkspaceId));
    }
}
