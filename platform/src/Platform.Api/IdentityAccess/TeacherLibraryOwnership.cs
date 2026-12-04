using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Classes;

namespace TestingHosting.Platform.IdentityAccess;

internal static class TeacherLibraryOwnership
{
    internal sealed record Key(Guid WorkspaceId,Guid ResourceId);
    private static Guid Workspace(ClaimsPrincipal p)=>Guid.TryParse(p.FindFirstValue("workspace_id"),out var w)?w:Guid.Empty;
    private static Guid Member(ClaimsPrincipal p)=>Guid.TryParse(p.FindFirstValue("membership_id"),out var m)?m:Guid.Empty;
    internal static IQueryable<Key> Materials(ClaimsPrincipal p,PlatformDbContext db)=>db.Database.SqlQuery<Key>($"""
        SELECT o.workspace_id AS "WorkspaceId",o.material_id AS "ResourceId" FROM platform."TeacherMaterialOwners" o
        JOIN platform."WorkspaceMemberships" m ON m."WorkspaceId"=o.workspace_id AND m."Id"=o.teacher_membership_id
        JOIN platform."TeacherUsers" t ON t."Id"=m."TeacherUserId"
        JOIN platform."Workspaces" w ON w."Id"=m."WorkspaceId"
        WHERE o.workspace_id={Workspace(p)} AND o.teacher_membership_id={Member(p)} AND o.revoked_at IS NULL
          AND m."IsActive" AND t."IsActive" AND w."IsActive" AND m."Role"='teacher'
        """);
    internal static IQueryable<Key> Folders(ClaimsPrincipal p,PlatformDbContext db)=>db.Database.SqlQuery<Key>($"""
        SELECT o.workspace_id AS "WorkspaceId",o.folder_id AS "ResourceId" FROM platform."TeacherLibraryFolderOwners" o
        JOIN platform."WorkspaceMemberships" m ON m."WorkspaceId"=o.workspace_id AND m."Id"=o.teacher_membership_id
        JOIN platform."TeacherUsers" t ON t."Id"=m."TeacherUserId"
        JOIN platform."Workspaces" w ON w."Id"=m."WorkspaceId"
        WHERE o.workspace_id={Workspace(p)} AND o.teacher_membership_id={Member(p)} AND o.revoked_at IS NULL
          AND m."IsActive" AND t."IsActive" AND w."IsActive" AND m."Role"='teacher'
        """);
    internal static Task<int> AddMaterial(ClaimsPrincipal p,PlatformDbContext db,Guid id,DateTimeOffset now,CancellationToken ct)=>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."TeacherMaterialOwners" (workspace_id,material_id,teacher_membership_id,created_at)
            VALUES ({Workspace(p)},{id},{Member(p)},{now})
            """,ct);
    internal static Task<int> AddFolder(ClaimsPrincipal p,PlatformDbContext db,Guid id,DateTimeOffset now,CancellationToken ct)=>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."TeacherLibraryFolderOwners" (workspace_id,folder_id,teacher_membership_id,created_at)
            VALUES ({Workspace(p)},{id},{Member(p)},{now})
            """,ct);
    internal static async Task RevokeForMemberAsync(PlatformDbContext db,Guid workspace,Guid member,Guid actor,
        DateTimeOffset now,CancellationToken ct)
    {
        if(await db.Database.SqlQueryRaw<bool>(
            "SELECT to_regclass('platform.\"TeacherMaterialOwners\"') IS NOT NULL AS \"Value\"").SingleAsync(ct))
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TeacherMaterialOwners" SET revoked_at=greatest({now},created_at),revoked_by={actor}
                WHERE workspace_id={workspace} AND teacher_membership_id={member} AND revoked_at IS NULL
                """,ct);
        if(await db.Database.SqlQueryRaw<bool>(
            "SELECT to_regclass('platform.\"TeacherLibraryFolderOwners\"') IS NOT NULL AS \"Value\"").SingleAsync(ct))
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TeacherLibraryFolderOwners" SET revoked_at=greatest({now},created_at),revoked_by={actor}
                WHERE workspace_id={workspace} AND teacher_membership_id={member} AND revoked_at IS NULL
                """,ct);
    }
    // Called inside the team and file workspace locks before any receipt or write.
    internal static async Task<bool> ManageMaterial(ClaimsPrincipal p,PlatformDbContext db,Guid id,Guid requestId,
        string kind,Guid? folder,CancellationToken ct)
    {
        var workspace=Workspace(p);
        await TeacherMaterialManagement.LockAsync(db,workspace,ct);
        if(!await Materials(p,db).AnyAsync(o=>o.ResourceId==id,ct))return false;
        if(folder is Guid target&&!await Folders(p,db).AnyAsync(o=>o.ResourceId==target,ct))return false;
        return !await db.TeacherMaterialOperations.AsNoTracking().AnyAsync(o=>o.WorkspaceId==workspace&&
            o.RequestId==requestId&&o.Kind==kind&&o.MaterialId!=id,ct);
    }
}
