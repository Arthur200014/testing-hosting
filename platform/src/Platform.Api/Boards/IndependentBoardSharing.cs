using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using TestingHosting.Platform.IdentityAccess;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Boards;

internal static class IndependentBoardSharing
{
    public sealed record SharedBoard(Guid BoardId, string Title, Guid GrantId, string Role);
    public sealed record GrantRow(Guid MembershipId, string Role);
    public sealed record GrantInput(string? Role);

    public static void Map(RouteGroupBuilder teacherRoutes, RouteGroupBuilder studentRoutes, Delegate permit)
    {
        var roster = teacherRoutes.MapGroup("/boards/{boardId:guid}/members");
        roster.MapGet("", async (Guid boardId, ClaimsPrincipal principal, PlatformDbContext db, IAuthorizationService authorization, CancellationToken ct) =>
        {
            if (!await IndependentBoardEndpoints.OwnsAsync(principal, boardId, db, ct)) return Results.NotFound();
            if(await db.IsRestrictedTeacherAsync(principal,ct))
                return Results.Ok(await IndependentBoardScopedSharing.Active(db,TeacherOperationalMutations.Workspace(principal))
                    .Where(x=>x.BoardId==boardId).Select(x=>new GrantRow(x.MembershipId,x.Role)).ToListAsync(ct));
            return Results.Ok(await db.Database.SqlQuery<GrantRow>($"""
                SELECT g."MembershipId", g."Role" FROM platform."IndependentBoardGrants" g
                WHERE g."BoardId"={boardId}
                """).ToListAsync(ct));
        }).WithMetadata(RestrictedAccessPilot.Covered);

        roster.MapPut("/{membershipId:guid}", async (Guid boardId, Guid membershipId, GrantInput? input, ClaimsPrincipal principal,
            PlatformDbContext db, IAuthorizationService authorization, CancellationToken ct) =>
        {
            async Task<IResult> Apply()
            {
            if (!await IndependentBoardEndpoints.OwnsAsync(principal, boardId, db, ct)) return Results.NotFound();
            var role = input?.Role ?? "editor";
            if (role is not ("editor" or "viewer")) return Results.BadRequest();
            var workspace = Guid.Parse(principal.FindFirstValue("workspace_id")!);
            if (!await db.WorkspaceStudentMemberships.AnyAsync(x => x.Id == membershipId && x.WorkspaceId == workspace && x.IsActive, ct))
                return Results.NotFound();
            if(await db.IsRestrictedTeacherAsync(principal,ct))
            {
                var source=await IndependentBoardScopedSharing.FindSource(principal,db,boardId,membershipId,ct);
                if(source is null)return Results.NotFound();
                if(await IndependentBoardScopedSharing.Active(db,workspace).AnyAsync(x=>
                    x.BoardId==boardId&&x.MembershipId==membershipId&&x.Role==role,ct))return Results.NoContent();
                var grant=Guid.NewGuid();
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."IndependentBoardGrants" ("BoardId","MembershipId","GrantId","Role")
                    VALUES ({boardId},{membershipId},{grant},{role})
                    ON CONFLICT ("BoardId","MembershipId") DO UPDATE SET "GrantId"=EXCLUDED."GrantId","Role"=EXCLUDED."Role"
                    """,ct);
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."IndependentBoardScopedShares" (workspace_id,board_id,membership_id,board_grant_id,assignment_id)
                    VALUES ({workspace},{boardId},{membershipId},{grant},{source.Value})
                    ON CONFLICT (board_id,membership_id) DO UPDATE SET workspace_id=EXCLUDED.workspace_id,
                        board_grant_id=EXCLUDED.board_grant_id,assignment_id=EXCLUDED.assignment_id
                    """,ct);
                return Results.NoContent();
            }
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."IndependentBoardGrants" AS g ("BoardId","MembershipId","GrantId","Role")
                VALUES ({boardId},{membershipId},{Guid.NewGuid()},{role})
                ON CONFLICT ("BoardId","MembershipId") DO UPDATE
                    SET "Role"=EXCLUDED."Role", "GrantId"=EXCLUDED."GrantId"
                    WHERE g."Role" <> EXCLUDED."Role"
                """, ct);
            return Results.NoContent();
            }
            return await db.IsRestrictedTeacherAsync(principal,ct)
                ?await TeacherOperationalMutations.Run(principal,db,authorization,Apply,ct):await Apply();
        }).WithMetadata(RestrictedAccessPilot.Covered);

        roster.MapDelete("/{membershipId:guid}", async (Guid boardId, Guid membershipId, ClaimsPrincipal principal,
            PlatformDbContext db, IAuthorizationService authorization, CancellationToken ct) =>
        {
            async Task<IResult> Apply()
            {
            if (!await IndependentBoardEndpoints.OwnsAsync(principal, boardId, db, ct)) return Results.NotFound();
            if(await db.IsRestrictedTeacherAsync(principal,ct)&&!await IndependentBoardScopedSharing.Active(db,TeacherOperationalMutations.Workspace(principal))
                .AnyAsync(x=>x.BoardId==boardId&&x.MembershipId==membershipId,ct))return Results.NotFound();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                DELETE FROM platform."IndependentBoardGrants" WHERE "BoardId"={boardId} AND "MembershipId"={membershipId}
                """, ct);
            return Results.NoContent();
            }
            return await db.IsRestrictedTeacherAsync(principal,ct)
                ?await TeacherOperationalMutations.Run(principal,db,authorization,Apply,ct):await Apply();
        }).WithMetadata(RestrictedAccessPilot.Covered);

        var student = studentRoutes.MapGroup("/boards");
        student.MapGet("", async (ClaimsPrincipal principal, PlatformDbContext db, HttpContext http, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            var boards = await (await GrantedAsync(db, principal, ct)).OrderBy(x => x.Title).ThenBy(x => x.BoardId)
                .Select(x => new { id = x.BoardId, x.Title, x.Role }).ToListAsync(ct);
            return Results.Ok(boards);
        });
        student.MapPost("/{boardId:guid}/permit", permit);
    }

    public static async Task<IQueryable<SharedBoard>> GrantedAsync(PlatformDbContext db, ClaimsPrincipal principal, CancellationToken ct)
    {
        Guid.TryParse(principal.FindFirstValue("workspace_id"), out var workspace);
        Guid.TryParse(principal.FindFirstValue("membership_id"), out var membership);
        Guid.TryParse(principal.FindFirstValue("sub"), out var student);
        var legacy=db.Database.SqlQuery<SharedBoard>($"""
            SELECT b."Id" AS "BoardId", b."Title", g."GrantId", g."Role"
            FROM platform."IndependentBoards" b
            JOIN platform."IndependentBoardGrants" g ON g."BoardId"=b."Id"
            JOIN platform."WorkspaceStudentMemberships" m ON m."Id"=g."MembershipId" AND m."WorkspaceId"=b."WorkspaceId"
            JOIN platform."Workspaces" w ON w."Id"=b."WorkspaceId" AND w."IsActive"
            WHERE b."WorkspaceId"={workspace} AND m."Id"={membership} AND m."StudentId"={student} AND m."IsActive"
            """);
        if(!await db.IsRestrictedWorkspaceAsync(workspace,ct))return legacy;
        // Only active owner grants retain the legacy path inside the pilot.
        // Restricted teacher grants require their exact source assignment.
        var ownerGrants=db.Database.SqlQuery<SharedBoard>($"""
            SELECT b."Id" AS "BoardId",b."Title",g."GrantId",g."Role"
            FROM platform."IndependentBoards" b
            JOIN platform."IndependentBoardGrants" g ON g."BoardId"=b."Id"
            JOIN platform."WorkspaceStudentMemberships" m ON m."Id"=g."MembershipId" AND m."WorkspaceId"=b."WorkspaceId"
            JOIN platform."WorkspaceMemberships" tm ON tm."WorkspaceId"=b."WorkspaceId" AND tm."TeacherUserId"=b."OwnerId"
                AND tm."Role"='owner' AND tm."IsActive"
            JOIN platform."TeacherUsers" t ON t."Id"=tm."TeacherUserId" AND t."IsActive"
            JOIN platform."Workspaces" w ON w."Id"=b."WorkspaceId" AND w."IsActive"
            WHERE b."WorkspaceId"={workspace} AND m."Id"={membership} AND m."StudentId"={student} AND m."IsActive"
            """);
        var scoped=IndependentBoardScopedSharing.Active(db,workspace).Where(x=>x.MembershipId==membership&&
            db.WorkspaceStudentMemberships.Any(m=>m.WorkspaceId==workspace&&m.Id==membership&&m.StudentId==student))
            ;
        return legacy.Where(g=>ownerGrants.Any(o=>o.BoardId==g.BoardId&&o.GrantId==g.GrantId&&o.Role==g.Role)
            ||scoped.Any(s=>s.BoardId==g.BoardId&&s.GrantId==g.GrantId&&s.Role==g.Role));
    }
}
