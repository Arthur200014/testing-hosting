using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Homework;

namespace TestingHosting.Platform.IdentityAccess;

internal static class TeacherNativeTaskOwnership
{
    internal sealed record Key(Guid WorkspaceId,Guid TaskId,Guid ProgramId);
    internal static IQueryable<Key> Active(ClaimsPrincipal p,PlatformDbContext db)
    {
        Guid.TryParse(p.FindFirstValue("workspace_id"),out var workspace);
        Guid.TryParse(p.FindFirstValue("membership_id"),out var member);
        return db.Database.SqlQuery<Key>($"""
            SELECT workspace_id AS "WorkspaceId",task_id AS "TaskId",program_id AS "ProgramId"
            FROM platform."TeacherNativeTaskOwners"
            WHERE workspace_id={workspace} AND teacher_membership_id={member} AND revoked_at IS NULL
            """);
    }
    internal static Task<int> AddAsync(ClaimsPrincipal p,PlatformDbContext db,NativeHomeworkTask task,CancellationToken ct)
    {
        var member=Guid.Parse(p.FindFirstValue("membership_id")!);
        return db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."TeacherNativeTaskOwners"
                (workspace_id,task_id,program_id,teacher_membership_id,created_at)
            VALUES ({task.WorkspaceId},{task.Id},{task.ProgramId},{member},{task.CreatedAt})
            """,ct);
    }
    internal static async Task RevokeForMemberAsync(PlatformDbContext db,Guid workspace,Guid member,Guid actor,
        DateTimeOffset now,CancellationToken ct)
    {
        // Preserve the pre-migration membership-revoke path.
        if(!await db.Database.SqlQueryRaw<bool>(
            "SELECT to_regclass('platform.\"TeacherNativeTaskOwners\"') IS NOT NULL AS \"Value\"").SingleAsync(ct))return;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."TeacherNativeTaskOwners"
            SET revoked_at=greatest({now},created_at),revoked_by={actor}
            WHERE workspace_id={workspace} AND teacher_membership_id={member} AND revoked_at IS NULL
            """,ct);
    }
}
