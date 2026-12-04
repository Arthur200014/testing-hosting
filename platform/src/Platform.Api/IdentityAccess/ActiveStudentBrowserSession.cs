using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

public sealed class ActiveStudentBrowserSessionRequirement : IAuthorizationRequirement { }

public sealed class ActiveStudentBrowserSessionHandler(PlatformDbContext db, TimeProvider clock)
    : AuthorizationHandler<ActiveStudentBrowserSessionRequirement>
{
    protected override async Task HandleRequirementAsync(AuthorizationHandlerContext context,
        ActiveStudentBrowserSessionRequirement requirement)
    {
        var session = context.User.FindFirstValue("jti");
        var stamp = context.User.FindFirstValue("credential_stamp");
        // Compatibility: earlier JWTs and direct nonpersistent code clients did
        // not have a persisted session. Old board permits reconstruct an empty
        // jti. Do not silently downgrade a partially populated bound credential.
        if (stamp is null && (session is null ||
            session.Length == 0 && context.User.Identity?.AuthenticationType == "board-permit"))
        {
            context.Succeed(requirement);
            return;
        }

        if (stamp is null || stamp.Length != 64 || !stamp.All(Uri.IsHexDigit) ||
            !Guid.TryParse(session, out var sid) || sid == Guid.Empty ||
            !Guid.TryParse(context.User.FindFirstValue("membership_id"), out var member) || member == Guid.Empty ||
            !Guid.TryParse(context.User.FindFirstValue("workspace_id"), out var workspace) || workspace == Guid.Empty ||
            !Guid.TryParse(context.User.FindFirstValue("sub"), out var student) || student == Guid.Empty)
            return;

        var now = clock.GetUtcNow();
        // One fresh query, no cache. The same policy runs for HTTP and
        // reconstructed board permits / interactive Hub principals.
        var active = await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS (
              SELECT 1 FROM platform."StudentBrowserSessions" s
              JOIN platform."WorkspaceStudentMemberships" m ON m."Id"=s."MembershipId"
              JOIN platform."Workspaces" w ON w."Id"=m."WorkspaceId"
              JOIN platform."Students" u ON u."Id"=m."StudentId"
              JOIN platform."Programs" p ON p."WorkspaceId"=m."WorkspaceId" AND p."Id"=m."ProgramId"
              WHERE s."Id"={sid} AND s."MembershipId"={member}
                AND s."RevokedAt" IS NULL AND s."ExpiresAt">{now}
                AND m."WorkspaceId"={workspace} AND m."StudentId"={student}
                AND m."IsActive" AND w."IsActive" AND u."IsActive" AND p."IsActive"
                AND upper(encode(sha256(m."CodeHash"),'hex'))={stamp}
            ) AS "Value"
            """).SingleAsync();
        if (active) context.Succeed(requirement);
    }
}
