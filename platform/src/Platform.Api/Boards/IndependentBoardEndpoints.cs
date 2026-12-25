using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using TestingHosting.Platform.IdentityAccess;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Boards;

internal static class IndependentBoardEndpoints
{
    public sealed record BoardInput(string? Title, Guid? IndividualClassId, Guid? GroupClassId, Guid? LessonId);
    public sealed record BoardRow(Guid Id, string Title, Guid? IndividualClassId, Guid? GroupClassId, Guid? LessonId, DateTimeOffset UpdatedAt, Guid? FolderId, bool IsFavorite, bool HasPreview);
    public sealed record FolderRow(Guid Id, string Title);
    public sealed record FolderInput(string? Title);
    public sealed record MoveInput(Guid? FolderId);
    public sealed record FavoriteInput(bool IsFavorite);

    public static void Map(RouteGroupBuilder teacherRoutes, Delegate permit, byte[] sceneRoot, string schema)
    {
        var routes = teacherRoutes.MapGroup("/boards");
        IndependentBoardPreview.Map(routes, sceneRoot, schema);

        routes.MapGet("", async (bool? personal, ClaimsPrincipal principal, PlatformDbContext db, HttpContext http, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            if (!TryScope(principal, out var workspace, out var owner)) return Results.Unauthorized();
            var rows = await VisibleAsync(principal, db, workspace, owner, ct);
            if (personal == true)
                rows = rows.Where(x => !x.IndividualClassId.HasValue && !x.GroupClassId.HasValue && !x.LessonId.HasValue);
            return Results.Ok(await rows.OrderByDescending(x => x.UpdatedAt).ThenBy(x => x.Id).ToListAsync(ct));
        }).WithMetadata(RestrictedAccessPilot.Covered);

        routes.MapPut("/{boardId:guid}", async (Guid boardId, BoardInput input, ClaimsPrincipal principal,
            PlatformDbContext db, TimeProvider clock, HttpContext http, IAuthorizationService authorization, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            if (!TryScope(principal, out var workspace, out var owner)) return Results.Unauthorized();
            var title = input.Title?.Trim() ?? "";
            if (boardId == Guid.Empty || title.Length is < 1 or > 120 || title.Any(char.IsControl)
                || (input.IndividualClassId.HasValue && input.GroupClassId.HasValue))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["board"] = ["Укажите название до 120 символов. Можно выбрать не более одного класса."] });

            async Task<IResult> Apply()
            {
            var restricted=await db.IsRestrictedTeacherAsync(principal,ct);
            var individual = input.IndividualClassId;
            var group = input.GroupClassId;
            if (input.LessonId is Guid lessonId)
            {
                if(restricted&&!await TeacherOperationalMutations.ExistingLesson(principal,db,lessonId,ct)) return Results.NotFound();
                var lesson = await db.Lessons.AsNoTracking().Where(x => x.WorkspaceId == workspace && x.Id == lessonId)
                    .Select(x => new { x.IndividualClassId, x.GroupClassId }).SingleOrDefaultAsync(ct);
                if (lesson is null) return Results.NotFound();
                if ((individual.HasValue && individual != lesson.IndividualClassId)
                    || (group.HasValue && group != lesson.GroupClassId))
                    return Results.ValidationProblem(new Dictionary<string, string[]> { ["lesson"] = ["Занятие должно относиться к выбранному классу."] });
                individual = lesson.IndividualClassId;
                group = lesson.GroupClassId;
            }
            if (individual is Guid individualId && !await db.TeacherClasses.AnyAsync(x => x.WorkspaceId == workspace && x.Id == individualId && !x.IsArchived, ct))
                return Results.NotFound();
            if (group is Guid groupId && !await db.TeacherGroupClasses.AnyAsync(x => x.WorkspaceId == workspace && x.Id == groupId && !x.IsArchived, ct))
                return Results.NotFound();

            if(restricted&&!input.LessonId.HasValue)
            {
                if(individual is Guid i)
                {
                    if(!await TeacherOperationalMutations.AssignedClassLocked(principal,db,"individual",i,ct)) return Results.NotFound();
                }
                else if(group is Guid g)
                {
                    if(!await TeacherOperationalMutations.AssignedClassLocked(principal,db,"group",g,ct)) return Results.NotFound();
                }
            }
            var updated = clock.GetUtcNow();
            var affected = await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."IndependentBoards" AS b
                    ("Id","WorkspaceId","OwnerId","Title","IndividualClassId","GroupClassId","LessonId","UpdatedAt")
                VALUES ({boardId},{workspace},{owner},{title},CAST({individual} AS uuid),CAST({group} AS uuid),CAST({input.LessonId} AS uuid),{updated})
                ON CONFLICT ("Id") DO UPDATE SET
                    "Title"=EXCLUDED."Title", "IndividualClassId"=EXCLUDED."IndividualClassId",
                    "GroupClassId"=EXCLUDED."GroupClassId", "LessonId"=EXCLUDED."LessonId",
                    "UpdatedAt"=CASE WHEN b."Title"=EXCLUDED."Title"
                        AND b."IndividualClassId" IS NOT DISTINCT FROM EXCLUDED."IndividualClassId"
                        AND b."GroupClassId" IS NOT DISTINCT FROM EXCLUDED."GroupClassId"
                        AND b."LessonId" IS NOT DISTINCT FROM EXCLUDED."LessonId"
                        THEN b."UpdatedAt" ELSE EXCLUDED."UpdatedAt" END,
                    "PreviewRevision"=CASE WHEN EXCLUDED."IndividualClassId" IS NULL AND EXCLUDED."GroupClassId" IS NULL
                        AND EXCLUDED."LessonId" IS NULL THEN b."PreviewRevision" END,
                    "PreviewImage"=CASE WHEN EXCLUDED."IndividualClassId" IS NULL AND EXCLUDED."GroupClassId" IS NULL
                        AND EXCLUDED."LessonId" IS NULL THEN b."PreviewImage" END
                WHERE b."WorkspaceId"=EXCLUDED."WorkspaceId" AND b."OwnerId"=EXCLUDED."OwnerId"
                    AND (NOT {restricted} OR
                        (b."IndividualClassId" IS NOT DISTINCT FROM EXCLUDED."IndividualClassId"
                        AND b."GroupClassId" IS NOT DISTINCT FROM EXCLUDED."GroupClassId"
                        AND b."LessonId" IS NOT DISTINCT FROM EXCLUDED."LessonId"))
                """, ct);
            var saved = affected == 1 ? await (await VisibleAsync(principal,db,workspace,owner,ct)).SingleOrDefaultAsync(x => x.Id == boardId, ct) : null;
            return saved is null ? Results.NotFound() : Results.Ok(saved);
            }
            return await db.IsRestrictedTeacherAsync(principal,ct)
                ? await TeacherOperationalMutations.Run(principal,db,authorization,Apply,ct) : await Apply();
        }).WithMetadata(RestrictedAccessPilot.Covered);

        routes.MapGet("/folders", async (ClaimsPrincipal principal, PlatformDbContext db, HttpContext http, IAuthorizationService authorization, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            if (!TryScope(principal, out var workspace, out var owner)) return Results.Unauthorized();
            return Results.Ok(await Folders(db, workspace, owner).OrderBy(x => x.Title).ThenBy(x => x.Id).ToListAsync(ct));
        }).WithMetadata(RestrictedAccessPilot.Covered);

        routes.MapPut("/folders/{folderId:guid}", async (Guid folderId, FolderInput input, ClaimsPrincipal principal,
            PlatformDbContext db, HttpContext http, IAuthorizationService authorization, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            if (!TryScope(principal, out var workspace, out var owner)) return Results.Unauthorized();
            var title = input.Title?.Trim() ?? "";
            if (folderId == Guid.Empty || title.Length is < 1 or > 120 || title.Any(char.IsControl))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["folder"] = ["Укажите название папки до 120 символов."] });

            async Task<IResult> Apply()
            {
            var affected = await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."BoardFolders" ("WorkspaceId", "OwnerId", "Id", "Title")
                SELECT {workspace}, {owner}, {folderId}, {title}
                FROM platform."Workspaces" w WHERE w."Id"={workspace} AND w."IsActive"
                ON CONFLICT ("WorkspaceId", "OwnerId", "Id") DO UPDATE SET "Title"=EXCLUDED."Title"
                """, ct);
            return affected == 1 ? Results.Ok(new FolderRow(folderId, title)) : Results.NotFound();
            }
            return await db.IsRestrictedTeacherAsync(principal,ct)
                ? await TeacherOperationalMutations.Run(principal,db,authorization,Apply,ct) : await Apply();
        }).WithMetadata(RestrictedAccessPilot.Covered);

        routes.MapPut("/{boardId:guid}/folder", async (Guid boardId, MoveInput input, ClaimsPrincipal principal,
            PlatformDbContext db, HttpContext http, IAuthorizationService authorization, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            if (!TryScope(principal, out var workspace, out var owner)) return Results.Unauthorized();
            if (input.FolderId is Guid folderId && !await Folders(db, workspace, owner).AnyAsync(x => x.Id == folderId, ct))
                return Results.NotFound();

            async Task<IResult> Apply()
            {
            if(await db.IsRestrictedTeacherAsync(principal,ct)&&!await OwnsAsync(principal,boardId,db,ct))return Results.NotFound();
            var affected = await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."IndependentBoards" b SET "FolderId"=CAST({input.FolderId} AS uuid)
                WHERE b."Id"={boardId} AND b."WorkspaceId"={workspace} AND b."OwnerId"={owner}
                    AND EXISTS (SELECT 1 FROM platform."Workspaces" w WHERE w."Id"=b."WorkspaceId" AND w."IsActive")
                """, ct);
            return affected == 1 ? Results.NoContent() : Results.NotFound();
            }
            return await db.IsRestrictedTeacherAsync(principal,ct)
                ? await TeacherOperationalMutations.Run(principal,db,authorization,Apply,ct) : await Apply();
        }).WithMetadata(RestrictedAccessPilot.Covered);

        routes.MapPut("/{boardId:guid}/favorite", async (Guid boardId, FavoriteInput input, ClaimsPrincipal principal,
            PlatformDbContext db, HttpContext http, IAuthorizationService authorization, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            if (!TryScope(principal, out var workspace, out var owner)) return Results.Unauthorized();
            async Task<IResult> Apply()
            {
            if(await db.IsRestrictedTeacherAsync(principal,ct)&&!await OwnsAsync(principal,boardId,db,ct))return Results.NotFound();
            var affected = await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."IndependentBoards" b SET "IsFavorite"={input.IsFavorite}
                WHERE b."Id"={boardId} AND b."WorkspaceId"={workspace} AND b."OwnerId"={owner}
                    AND EXISTS (SELECT 1 FROM platform."Workspaces" w WHERE w."Id"=b."WorkspaceId" AND w."IsActive")
                """, ct);
            return affected == 1 ? Results.NoContent() : Results.NotFound();
            }
            return await db.IsRestrictedTeacherAsync(principal,ct)
                ? await TeacherOperationalMutations.Run(principal,db,authorization,Apply,ct) : await Apply();
        }).WithMetadata(RestrictedAccessPilot.Covered);

        routes.MapPost("/{boardId:guid}/permit", permit).WithMetadata(RestrictedAccessPilot.Covered);
    }

    public static async Task<bool> OwnsAsync(ClaimsPrincipal principal, Guid boardId, PlatformDbContext db, CancellationToken ct) =>
        TryScope(principal, out var workspace, out var owner)
            && await (await VisibleAsync(principal, db, workspace, owner, ct)).AnyAsync(x => x.Id == boardId, ct);

    internal static async Task<IQueryable<BoardRow>> VisibleAsync(ClaimsPrincipal p,PlatformDbContext db,Guid workspace,Guid owner,CancellationToken ct)
    {
        var rows=Owned(db,workspace,owner);
        if(!await db.IsRestrictedTeacherAsync(p,ct))return rows;
        var (individual,groups)=ClassResourceAccess.AssignedVisible(p,"teacher",db);
        var lessons=new TeacherEducationalScope(p,db).Lessons();
        return rows.Where(b=>(
            (!b.IndividualClassId.HasValue&&!b.GroupClassId.HasValue&&!b.LessonId.HasValue)
            ||(b.IndividualClassId.HasValue&&!b.GroupClassId.HasValue&&individual.Any(c=>c.Id==b.IndividualClassId))
            ||(b.GroupClassId.HasValue&&!b.IndividualClassId.HasValue&&groups.Any(c=>c.Id==b.GroupClassId)))
            &&(!b.LessonId.HasValue||lessons.Any(l=>l.Id==b.LessonId&&l.IndividualClassId==b.IndividualClassId&&l.GroupClassId==b.GroupClassId)));
    }

    private static IQueryable<BoardRow> Owned(PlatformDbContext db, Guid workspace, Guid owner) =>
        db.Database.SqlQuery<BoardRow>($"""
            SELECT b."Id", b."Title", b."IndividualClassId", b."GroupClassId", b."LessonId", GREATEST(b."UpdatedAt",b."SceneUpdatedAt") AS "UpdatedAt", b."FolderId", b."IsFavorite",
                (b."PreviewRevision" IS NOT NULL AND b."PreviewRevision">=b."SceneRevision") AS "HasPreview"
            FROM platform."IndependentBoards" b JOIN platform."Workspaces" w ON w."Id"=b."WorkspaceId" AND w."IsActive"
            WHERE b."WorkspaceId"={workspace} AND b."OwnerId"={owner}
            """);

    private static IQueryable<FolderRow> Folders(PlatformDbContext db, Guid workspace, Guid owner) =>
        db.Database.SqlQuery<FolderRow>($"""
            SELECT f."Id", f."Title"
            FROM platform."BoardFolders" f JOIN platform."Workspaces" w ON w."Id"=f."WorkspaceId" AND w."IsActive"
            WHERE f."WorkspaceId"={workspace} AND f."OwnerId"={owner}
            """);

    internal static bool TryScope(ClaimsPrincipal principal, out Guid workspace, out Guid owner)
    {
        var hasWorkspace = Guid.TryParse(principal.FindFirstValue("workspace_id"), out workspace);
        return Guid.TryParse(principal.FindFirstValue("sub"), out owner) && hasWorkspace;
    }
}
