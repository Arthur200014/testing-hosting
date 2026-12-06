using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Students;

internal static class ProgramDirectoryEndpoints
{
    internal static void Map(WebApplication app)
    {
        app.MapGet("/api/v1/teacher/programs", async (
            ClaimsPrincipal principal, PlatformDbContext db, WorkspaceLookupCache cache, HttpResponse response,
            CancellationToken cancellationToken) =>
        {
            var workspaceId = Guid.Parse(principal.FindFirstValue("workspace_id")!);
            // Restricted users must not reuse a workspace-wide cached directory.
            if (await db.IsRestrictedTeacherAsync(principal,cancellationToken))
            {
                response.Headers.CacheControl = "no-store";
                var pupils = new TeacherEducationalScope(principal, db).Pupils();
                var scoped = await db.Programs.AsNoTracking()
                    .Where(x => x.WorkspaceId == workspaceId && x.IsActive &&
                        pupils.Any(p => p.ProgramId == x.Id))
                    .OrderBy(x => x.DisplayName).ThenBy(x => x.Id)
                    .Select(x => new ProgramLookup(x.Id, x.Code, x.DisplayName))
                    .ToListAsync(cancellationToken);
                return Results.Ok(scoped);
            }
            var (programs, cacheStatus) = await cache.ReadAsync(workspaceId, "programs", () => db.Programs.AsNoTracking()
                .Where(x => x.WorkspaceId == workspaceId && x.IsActive)
                .OrderBy(x => x.DisplayName).ThenBy(x => x.Id)
                .Select(x => new ProgramLookup(x.Id, x.Code, x.DisplayName))
                .ToListAsync(cancellationToken), cancellationToken);
            response.Headers.CacheControl = "no-store";
            response.Headers["X-TAS-Cache"] = cacheStatus;
            return Results.Ok(programs);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
    }
}
