using System.Security.Claims;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Boards;

// Compatibility facade: existing board and interactive endpoints keep their
// route and response contracts. Authorization now belongs to IdentityAccess.
internal static class ClassBoardAccess
{
    internal static async Task<ClassResourceAccess.Row[]> ListAsync(ClaimsPrincipal principal, string role,
        PlatformDbContext db, CancellationToken ct) =>
        await db.IsRestrictedTeacherAsync(principal,ct) ? await ClassResourceAccess.ListAssignedAsync(principal,role,db,ct) :
            await ClassResourceAccess.ListAsync(principal, role, db, ct);

    internal static async Task<bool> CanAccessAsync(ClaimsPrincipal principal, string role, string kind, Guid id,
        PlatformDbContext db, CancellationToken ct) =>
        await db.IsRestrictedTeacherAsync(principal,ct) ? await ClassResourceAccess.CanAccessAssignedAsync(principal,role,kind,id,db,ct) :
            await ClassResourceAccess.CanAccessAsync(principal, role, kind, id, db, ct);
}
