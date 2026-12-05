using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// Shadow preparation: no restricted-mode switch or changes to existing teacher
// permissions. Only owner-authorized assignment management in isolated environments.
internal static class TeacherClassAssignments
{
    public sealed record Assignment(Guid Id, Guid TeacherMembershipId, Guid? IndividualClassId,
        Guid? GroupClassId, Guid CreatedBy, DateTimeOffset CreatedAt, Guid? RevokedBy,
        DateTimeOffset? RevokedAt, string? RevokedReason);
    public sealed record CreateRequest(Guid RequestId, Guid TeacherMembershipId, string? ClassKind, Guid ClassId);

    public static void Map(RouteGroupBuilder access)
    {
        access.MapGet("/class-assignments", ListAsync);
        access.MapPost("/class-assignments", CreateAsync);
        access.MapPost("/class-assignments/{id:guid}/revoke", RevokeAsync);
    }

    private static Guid Workspace(ClaimsPrincipal p) => Guid.Parse(p.FindFirstValue("workspace_id")!);
    private static Guid Actor(ClaimsPrincipal p) => Guid.Parse(p.FindFirstValue("membership_id")!);

    private static IQueryable<Assignment> Rows(PlatformDbContext db, Guid workspace) =>
        db.Database.SqlQuery<Assignment>($"""
            SELECT id AS "Id", teacher_membership_id AS "TeacherMembershipId",
              individual_class_id AS "IndividualClassId", group_class_id AS "GroupClassId",
              created_by AS "CreatedBy", created_at AS "CreatedAt",
              revoked_by AS "RevokedBy", revoked_at AS "RevokedAt", revoked_reason AS "RevokedReason"
            FROM platform."TeacherClassAssignments" WHERE workspace_id={workspace}
            """);

    private static async Task<IResult> ListAsync(ClaimsPrincipal user, PlatformDbContext db,
        CancellationToken ct) =>
        Results.Ok(await Rows(db, Workspace(user)).Where(x=>x.RevokedAt==null)
            .OrderBy(x=>x.CreatedAt).ThenBy(x=>x.Id).ToArrayAsync(ct));

    private static async Task<IResult> CreateAsync(CreateRequest input, ClaimsPrincipal user,
        PlatformDbContext db, TimeProvider clock, IAuthorizationService authorization, CancellationToken ct)
    {
        if (input.RequestId == Guid.Empty || input.TeacherMembershipId == Guid.Empty ||
            input.ClassId == Guid.Empty || input.ClassKind is not ("individual" or "group"))
            return Results.BadRequest();
        var workspace = Workspace(user);
        var actor = Actor(user);
        Guid? individual = input.ClassKind == "individual" ? input.ClassId : null;
        Guid? group = input.ClassKind == "group" ? input.ClassId : null;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
        // Same lock as team invitation/revocation. Recheck after acquiring it.
        if (!await HttpTeacherSessionFence.AuthorizeAsync(user,db,authorization,"workspace-owner",ct))
            return Results.Forbid();
        var prior = await Rows(db,workspace).SingleOrDefaultAsync(x=>x.Id==input.RequestId,ct);
        if (prior is not null)
        {
            // A retry never reactivates a revoked grant or changes its target.
            if (prior.TeacherMembershipId != input.TeacherMembershipId || prior.IndividualClassId != individual ||
                prior.GroupClassId != group || prior.CreatedBy != actor) return Results.Conflict();
            return prior.RevokedAt is null ? Results.Ok(prior) : Results.StatusCode(410);
        }
        if (!await db.WorkspaceMemberships.AnyAsync(x=>x.WorkspaceId==workspace &&
            x.Id==input.TeacherMembershipId && x.Role=="teacher" && x.IsActive && x.TeacherUser.IsActive,ct))
            return Results.NotFound();
        var classExists = individual.HasValue
            ? await db.TeacherClasses.AnyAsync(x=>x.WorkspaceId==workspace && x.Id==individual && !x.IsArchived,ct)
            : await db.TeacherGroupClasses.AnyAsync(x=>x.WorkspaceId==workspace && x.Id==group && !x.IsArchived,ct);
        if (!classExists) return Results.NotFound();
        if (await Rows(db,workspace).AnyAsync(x=>x.TeacherMembershipId==input.TeacherMembershipId &&
            x.IndividualClassId==individual && x.GroupClassId==group && x.RevokedAt==null,ct))
            return Results.Conflict();
        var now = clock.GetUtcNow();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."TeacherClassAssignments"
              (workspace_id,id,teacher_membership_id,individual_class_id,group_class_id,created_by,created_at)
            VALUES ({workspace},{input.RequestId},{input.TeacherMembershipId},{individual},{group},{actor},{now})
            """,ct);
        var created = await Rows(db,workspace).SingleAsync(x=>x.Id==input.RequestId,ct);
        await tx.CommitAsync(ct);
        return Results.Json(created,statusCode:201);
    }

    private static async Task<IResult> RevokeAsync(Guid id, ClaimsPrincipal user,
        PlatformDbContext db, TimeProvider clock, IAuthorizationService authorization, CancellationToken ct)
    {
        var workspace=Workspace(user);
        var actor=Actor(user);
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
        if (!await HttpTeacherSessionFence.AuthorizeAsync(user,db,authorization,"workspace-owner",ct))
            return Results.Forbid();
        var updated=await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."TeacherClassAssignments"
            SET revoked_at=greatest({clock.GetUtcNow()},created_at),revoked_by={actor},revoked_reason='owner'
            WHERE workspace_id={workspace} AND id={id} AND revoked_at IS NULL
            """,ct);
        if(updated==0 && !await Rows(db,workspace).AnyAsync(x=>x.Id==id,ct)) return Results.NotFound();
        await tx.CommitAsync(ct);
        return Results.NoContent();
    }

    // Called in the same transaction/lock as membership revocation. A later
    // invitation never restores these grants.
    internal static async Task<int> RevokeForMemberAsync(PlatformDbContext db,Guid workspace,Guid member,
        Guid actor,DateTimeOffset now,CancellationToken ct)
    {
        // Expand-compatible binary: before the additive migration exists there
        // cannot be any assignment rows to revoke. Do not break legacy team
        // revocation during a deployment with a pending migration.
        var exists=await db.Database.SqlQueryRaw<bool>(
            "SELECT to_regclass('platform.\"TeacherClassAssignments\"') IS NOT NULL AS \"Value\"").SingleAsync(ct);
        if (!exists) return 0;
        return await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."TeacherClassAssignments"
            SET revoked_at=greatest({now},created_at),revoked_by={actor},revoked_reason='membership'
            WHERE workspace_id={workspace} AND teacher_membership_id={member} AND revoked_at IS NULL
            """,ct);
    }
}
