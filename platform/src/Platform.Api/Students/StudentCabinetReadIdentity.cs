using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Students;

/// <summary>
/// Identity for new learner-cabinet reads. Endpoints must first require the
/// ordinary student authorization policy, which verifies the current bound
/// browser session, credential stamp and expiry. This helper refuses the
/// legacy unbound compatibility JWTs rather than extending their scope.
/// </summary>
internal readonly record struct StudentCabinetReadIdentity(Guid WorkspaceId, Guid MembershipId, Guid StudentId)
{
    internal static bool TryCreate(ClaimsPrincipal principal, out StudentCabinetReadIdentity identity)
    {
        identity = default;
        if (principal.Identity?.IsAuthenticated != true || principal.FindFirstValue("role") != "student" ||
            principal.FindFirstValue("credential_stamp") is not { Length: 64 } stamp || !stamp.All(Uri.IsHexDigit) ||
            !Guid.TryParse(principal.FindFirstValue("jti"), out var session) || session == Guid.Empty ||
            !Guid.TryParse(principal.FindFirstValue("workspace_id"), out var workspace) || workspace == Guid.Empty ||
            !Guid.TryParse(principal.FindFirstValue("membership_id"), out var member) || member == Guid.Empty ||
            !Guid.TryParse(principal.FindFirstValue("sub"), out var student) || student == Guid.Empty)
            return false;
        identity = new(workspace, member, student);
        return true;
    }

    // Compose with the learner data in the same SQL query for defense in depth.
    internal IQueryable<WorkspaceStudentMembership> ActiveMemberships(PlatformDbContext db)
    {
        var workspace = WorkspaceId; var member = MembershipId; var student = StudentId;
        return db.WorkspaceStudentMemberships.AsNoTracking().Where(m =>
            m.WorkspaceId == workspace && m.Id == member && m.StudentId == student &&
            m.IsActive && m.Workspace.IsActive && m.Student.IsActive && m.Program.IsActive);
    }
}
