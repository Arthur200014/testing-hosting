using System.Security.Claims;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Boards;

// Compatibility facade: existing board and interactive endpoints keep their
// route and response contracts. Authorization now belongs to IdentityAccess.
internal static class ClassBoardAccess
{
    internal static Task<ClassResourceAccess.Row[]> ListAsync(ClaimsPrincipal principal, string role,
        PlatformDbContext db, CancellationToken ct) =>
        db.IsRestrictedPilot(principal) ? ClassResourceAccess.ListAssignedAsync(principal,role,db,ct) :
            ClassResourceAccess.ListAsync(principal, role, db, ct);

    internal static Task<bool> CanAccessAsync(ClaimsPrincipal principal, string role, string kind, Guid id,
        PlatformDbContext db, CancellationToken ct) =>
        db.IsRestrictedPilot(principal) ? ClassResourceAccess.CanAccessAssignedAsync(principal,role,kind,id,db,ct) :
            ClassResourceAccess.CanAccessAsync(principal, role, kind, id, db, ct);
}
