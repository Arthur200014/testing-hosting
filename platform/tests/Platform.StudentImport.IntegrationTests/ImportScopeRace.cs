using TestingHosting.Platform.IdentityAccess;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.StudentImport.IntegrationTests;

internal static class ImportScopeRace
{
    internal static void RequireDisposable(string connection)
    {
        var settings = new NpgsqlConnectionStringBuilder(connection);
        if (settings.Database != "platform_tests" || settings.Username != "platform_tests" ||
            settings.Host is not ("test-db" or "localhost" or "127.0.0.1" or "::1"))
            throw new InvalidOperationException("Import security regressions require the disposable integration database.");
    }

    internal static async Task RejectDeactivatedWorkspaceAsync<T>(
        Func<PlatformDbContext> connect, string slug, Func<Task<T>> apply,
        Func<T, bool> canApply, Func<PlatformDbContext, Task> assertEmpty)
    {
        await using var blocker = connect();
        await using var observer = connect();
        await using var tx = await blocker.Database.BeginTransactionAsync();
        var pid = await blocker.Database.SqlQueryRaw<int>("SELECT pg_backend_pid() AS \"Value\"").SingleAsync();
        Assert.Equal(1, await blocker.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."Workspaces" SET "IsActive"=false WHERE "Slug"={slug}
            """));
        var pending = apply();
        bool observed = false;
        for (var i = 0; i < 200 && !pending.IsCompleted; i++)
        {
            observed = await observer.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM pg_stat_activity a
                    WHERE {pid}=ANY(pg_blocking_pids(a.pid)) AND a.query LIKE '%Workspaces%') AS "Value"
                """).SingleAsync();
            if (observed) break;
            await Task.Delay(50);
        }
        await tx.CommitAsync();
        T? result = default;
        var error = await Record.ExceptionAsync(async () => { result = await pending; });
        try
        {
            Assert.True(observed, "Importer must wait on the real target workspace lock");
            if (error is null) Assert.False(canApply(result!));
            else Assert.Equal(PostgresErrorCodes.SerializationFailure, FindPostgres(error)?.SqlState);
            await assertEmpty(observer);
        }
        finally
        {
            await observer.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."Workspaces" SET "IsActive"=true WHERE "Slug"={slug}
                """);
        }
    }

    internal static async Task RestrictFixtureAsync(Func<PlatformDbContext> connect,string slug)
    {
        await using var db=connect();
        var workspace=await db.Workspaces.SingleAsync(w=>w.Slug==slug);
        var actor=new TeacherUser{Id=Guid.NewGuid(),Email=Guid.NewGuid().ToString("N")+"@example.invalid",NormalizedEmail=Guid.NewGuid().ToString("N")+"@EXAMPLE.INVALID"};
        var member=new WorkspaceMembership{Id=Guid.NewGuid(),WorkspaceId=workspace.Id,TeacherUser=actor,Role="owner"};
        db.WorkspaceMemberships.Add(member);
        await db.SaveChangesAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
            VALUES ({workspace.Id},'restricted',1,{member.Id},now())
            """);
    }

    private static PostgresException? FindPostgres(Exception error) =>
        error as PostgresException ?? (error.InnerException is {} inner ? FindPostgres(inner) : null);
}
