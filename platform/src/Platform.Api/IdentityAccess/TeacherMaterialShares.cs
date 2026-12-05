using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// Shadow preparation: no restricted-mode switch or changes to existing teacher
// permissions. Only owner-authorized assignment management in isolated environments.
internal static class TeacherMaterialShares
{
    public sealed record Grant(Guid Id, Guid MaterialId, Guid CreatedBy, DateTimeOffset CreatedAt, Guid? RevokedBy,
        DateTimeOffset? RevokedAt, string? RevokedReason);
    public sealed record CreateRequest(Guid RequestId, Guid MaterialId);

    public static void Map(RouteGroupBuilder access)
    {
        access.MapGet("/material-shares", ListAsync);
        access.MapPost("/material-shares", CreateAsync);
        access.MapPost("/material-shares/{id:guid}/revoke", RevokeAsync);
    }

    private static Guid Workspace(ClaimsPrincipal p) => Guid.Parse(p.FindFirstValue("workspace_id")!);
    private static Guid Actor(ClaimsPrincipal p) => Guid.Parse(p.FindFirstValue("membership_id")!);

    private static IQueryable<Grant> Rows(PlatformDbContext db, Guid workspace) =>
        db.Database.SqlQuery<Grant>($"""
            SELECT id AS "Id", material_id AS "MaterialId",
              created_by AS "CreatedBy", created_at AS "CreatedAt",
              revoked_by AS "RevokedBy", revoked_at AS "RevokedAt", revoked_reason AS "RevokedReason"
            FROM platform."TeacherMaterialShares" WHERE workspace_id={workspace}
            """);

    private static async Task<IResult> ListAsync(ClaimsPrincipal user, PlatformDbContext db,
        CancellationToken ct) =>
        Results.Ok(await Rows(db, Workspace(user)).Where(x=>x.RevokedAt==null)
            .OrderBy(x=>x.CreatedAt).ThenBy(x=>x.Id).ToArrayAsync(ct));

    private static async Task<IResult> CreateAsync(CreateRequest input, ClaimsPrincipal user,
        PlatformDbContext db, TimeProvider clock, IAuthorizationService authorization, CancellationToken ct)
    {
        if (input.RequestId == Guid.Empty || input.MaterialId == Guid.Empty)
            return Results.BadRequest();
        var workspace = Workspace(user);
        var actor = Actor(user);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
        // Same lock as team invitation/revocation. Recheck after acquiring it.
        if (!await HttpTeacherSessionFence.AuthorizeAsync(user,db,authorization,"workspace-owner",ct))
            return Results.Forbid();
        var prior = await Rows(db,workspace).SingleOrDefaultAsync(x=>x.Id==input.RequestId,ct);
        if (prior is not null)
        {
            // A retry never reactivates a revoked grant or changes its target.
            if (prior.MaterialId != input.MaterialId || prior.CreatedBy != actor) return Results.Conflict();
            return prior.RevokedAt is null ? Results.Ok(prior) : Results.StatusCode(410);
        }
        if (!await db.TeacherMaterials.AnyAsync(x=>x.WorkspaceId==workspace &&
            x.Id==input.MaterialId && x.DeletedAt==null && (x.FileAssetId==null || x.FileAsset!.DeletedAt==null),ct))
            return Results.NotFound();
        if (await Rows(db,workspace).AnyAsync(x=>x.MaterialId==input.MaterialId &&
            x.RevokedAt==null,ct))
            return Results.Conflict();
        var now = clock.GetUtcNow();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."TeacherMaterialShares"
              (workspace_id,id,material_id,created_by,created_at)
            VALUES ({workspace},{input.RequestId},{input.MaterialId},{actor},{now})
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
            UPDATE platform."TeacherMaterialShares"
            SET revoked_at=greatest({clock.GetUtcNow()},created_at),revoked_by={actor},revoked_reason='owner'
            WHERE workspace_id={workspace} AND id={id} AND revoked_at IS NULL
            """,ct);
        if(updated==0 && !await Rows(db,workspace).AnyAsync(x=>x.Id==id,ct)) return Results.NotFound();
        await tx.CommitAsync(ct);
        return Results.NoContent();
    }

}
