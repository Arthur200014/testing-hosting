using System.Security.Claims;
using Microsoft.AspNetCore.SignalR;
using Npgsql;

namespace TestingHosting.Platform.IdentityAccess;

// Trusted restricted teacher class scope; hold concrete dependency rows
// in the journal transaction, after room/stream lock, before mutation.
// Shared locks never serialize unrelated rooms through a global mutex.
internal static class RestrictedTeacherClassWrite
{
    internal sealed record Scope(Guid Workspace, Guid Member, Guid Actor, Guid Session,
        Guid ClassId, string ClassKind, long ExpiresAt);

    internal static Scope FromClaims(ClaimsPrincipal p, Guid workspace, Guid classId, string classKind)
    {
        if (p.FindFirstValue("role") != "teacher" || p.FindFirstValue("workspace_role") != "teacher" ||
            !Guid.TryParse(p.FindFirstValue("workspace_id"), out var actual) || actual != workspace ||
            !Guid.TryParse(p.FindFirstValue("membership_id"), out var member) ||
            !Guid.TryParse(p.FindFirstValue("sub"), out var actor) ||
            !Guid.TryParse(p.FindFirstValue("jti"), out var session) ||
            !long.TryParse(p.FindFirstValue("exp"), out var expiry))
            throw new HubException("ACCESS_DENIED");
        return new(workspace, member, actor, session, classId, classKind, expiry);
    }

    internal static async Task RequireAsync(NpgsqlConnection c, NpgsqlTransaction tx,
        Scope scope, TimeProvider clock, CancellationToken ct)
    {
        var (workspace, member, actor, session, classId, _, _) = scope;
        if (workspace == Guid.Empty || member == Guid.Empty || actor == Guid.Empty ||
            session == Guid.Empty || classId == Guid.Empty || scope.ClassKind is not ("individual" or "group"))
            throw new HubException("ACCESS_DENIED");

        NpgsqlCommand Scoped(string sql)
        {
            var cmd = new NpgsqlCommand(sql, c, tx);
            cmd.Parameters.AddWithValue("workspace", workspace);
            cmd.Parameters.AddWithValue("member", member);
            cmd.Parameters.AddWithValue("actor", actor);
            cmd.Parameters.AddWithValue("class", classId);
            cmd.Parameters.AddWithValue("session", session);
            return cmd;
        }
        async Task Require(string sql)
        {
            await using var cmd = Scoped(sql);
            if (await cmd.ExecuteScalarAsync(ct) is null) throw new HubException("ACCESS_DENIED");
        }

        // Match membership revoke order: membership before assignment/session.
        await Require("""
            SELECT 1 FROM platform."WorkspaceMemberships" m
            JOIN platform."TeacherUsers" t ON t."Id"=m."TeacherUserId"
            JOIN platform."Workspaces" w ON w."Id"=m."WorkspaceId"
            WHERE m."WorkspaceId"=@workspace AND m."Id"=@member AND t."Id"=@actor
              AND m."Role"='teacher' AND m."IsActive" AND t."IsActive" AND w."IsActive"
            FOR SHARE OF m,t,w
            """);
        await Require(scope.ClassKind == "individual" ? """
            SELECT 1 FROM platform."TeacherClasses"
            WHERE "WorkspaceId"=@workspace AND "Id"=@class AND NOT "IsArchived" FOR SHARE
            """ : """
            SELECT 1 FROM platform."TeacherGroupClasses"
            WHERE "WorkspaceId"=@workspace AND "Id"=@class AND NOT "IsArchived" FOR SHARE
            """);
        await Require(scope.ClassKind == "individual" ? """
            SELECT 1 FROM platform."TeacherClassAssignments"
            WHERE workspace_id=@workspace AND teacher_membership_id=@member
              AND individual_class_id=@class AND revoked_at IS NULL FOR SHARE
            """ : """
            SELECT 1 FROM platform."TeacherClassAssignments"
            WHERE workspace_id=@workspace AND teacher_membership_id=@member
              AND group_class_id=@class AND revoked_at IS NULL FOR SHARE
            """);
        await using var sessionLock = Scoped("""
            SELECT s."ExpiresAt" FROM platform."TeacherSessions" s
            WHERE s."Id"=@session AND s."MembershipId"=@member AND s."RevokedAt" IS NULL
            FOR SHARE OF s
            """);
        var expiry = await sessionLock.ExecuteScalarAsync(ct);
        var now = clock.GetUtcNow();
        var active = expiry switch
        {
            DateTime utc => utc > now.UtcDateTime,
            DateTimeOffset offset => offset > now,
            _ => false
        };
        if (!active || scope.ExpiresAt <= now.ToUnixTimeSeconds())
            throw new HubException("ACCESS_DENIED");
    }

    // Create also depends on the selected pupils still being eligible.
    internal static async Task RequireParticipantsAsync(NpgsqlConnection c, NpgsqlTransaction tx,
        Scope scope, Guid[] members, CancellationToken ct)
    {
        if (members.Length == 0 || members.Distinct().Count() != members.Length)
            throw new HubException("ACCESS_DENIED");
        var query = scope.ClassKind == "individual" ? """
            SELECT m."Id" FROM platform."WorkspaceStudentMemberships" m
            JOIN platform."Students" u ON u."Id"=m."StudentId"
            JOIN platform."Programs" p ON p."WorkspaceId"=m."WorkspaceId" AND p."Id"=m."ProgramId"
            JOIN platform."TeacherClasses" k ON k."WorkspaceId"=m."WorkspaceId"
                AND k."StudentMembershipId"=m."Id" AND k."StudentId"=m."StudentId"
            WHERE m."WorkspaceId"=@w AND k."Id"=@class AND m."Id"=ANY(@members)
              AND NOT k."IsArchived" AND m."IsActive" AND u."IsActive" AND p."IsActive"
            ORDER BY m."Id" FOR SHARE OF m,u,p
            """ : """
            SELECT m."Id" FROM platform."WorkspaceStudentMemberships" m
            JOIN platform."Students" u ON u."Id"=m."StudentId"
            JOIN platform."Programs" p ON p."WorkspaceId"=m."WorkspaceId" AND p."Id"=m."ProgramId"
            JOIN platform."TeacherGroupEnrollments" e ON e."WorkspaceId"=m."WorkspaceId"
                AND e."MembershipId"=m."Id" AND e."StudentId"=m."StudentId"
            WHERE m."WorkspaceId"=@w AND e."GroupClassId"=@class AND m."Id"=ANY(@members)
              AND e."IsApproved" AND m."IsActive" AND u."IsActive" AND p."IsActive"
            ORDER BY m."Id" FOR SHARE OF m,u,p,e
            """;
        await using var q = new NpgsqlCommand(query,c,tx);
        q.Parameters.AddWithValue("w",scope.Workspace);
        q.Parameters.AddWithValue("class",scope.ClassId);
        q.Parameters.AddWithValue("members",members);
        await using var reader = await q.ExecuteReaderAsync(ct);
        var actual = new HashSet<Guid>();
        while(await reader.ReadAsync(ct)) actual.Add(reader.GetGuid(0));
        if(!actual.SetEquals(members)) throw new HubException("ACCESS_DENIED");
    }
}
