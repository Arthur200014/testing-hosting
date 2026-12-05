using System.Security.Claims;
using Microsoft.AspNetCore.SignalR;
using Npgsql;

namespace TestingHosting.Platform.IdentityAccess;

// Transaction-local locks on the actual identity/session dependencies.
// Call only after a trusted JWT/permit has passed initial authentication.
internal static class RealtimeWriteIdentity
{
    internal sealed record Scope(Guid Workspace, Guid Member, Guid Actor, string Role,
        string WorkspaceRole, string Session, string? CredentialStamp, long ExpiresAt);

    internal static Scope FromClaims(ClaimsPrincipal p,Guid workspace)
    {
        if(!Guid.TryParse(p.FindFirstValue("workspace_id"),out var actual)||actual!=workspace||
            !Guid.TryParse(p.FindFirstValue("membership_id"),out var member)||
            !Guid.TryParse(p.FindFirstValue("sub"),out var actor)||
            !long.TryParse(p.FindFirstValue("exp"),out var expiry))
            throw new HubException("ACCESS_DENIED");
        return new(workspace,member,actor,p.FindFirstValue("role")??"",p.FindFirstValue("workspace_role")??"",
            p.FindFirstValue("jti")??"",p.FindFirstValue("credential_stamp"),expiry);
    }
    private static void Valid(Scope s)
    {
        if(s.Workspace==Guid.Empty||s.Member==Guid.Empty||s.Actor==Guid.Empty)
            throw new HubException("ACCESS_DENIED");
    }
    private static NpgsqlCommand Command(NpgsqlConnection c,NpgsqlTransaction tx,Scope s,string sql)
    {
        var q=new NpgsqlCommand(sql,c,tx);
        q.Parameters.AddWithValue("w",s.Workspace);q.Parameters.AddWithValue("member",s.Member);
        q.Parameters.AddWithValue("actor",s.Actor);q.Parameters.AddWithValue("role",s.WorkspaceRole);
        return q;
    }
    private static async Task Require(NpgsqlConnection c,NpgsqlTransaction tx,Scope s,string sql,CancellationToken ct)
    {
        await using var q=Command(c,tx,s,sql);
        if(await q.ExecuteScalarAsync(ct) is null)throw new HubException("ACCESS_DENIED");
    }
    internal static async Task RequireTeacherRowsAsync(NpgsqlConnection c,NpgsqlTransaction tx,Scope s,CancellationToken ct)
    {
        Valid(s);
        if(s.Role!="teacher"||s.WorkspaceRole is not ("owner" or "teacher"))throw new HubException("ACCESS_DENIED");
        // Account before membership, matching password changes and login.
        await Require(c,tx,s,"""
            SELECT 1 FROM platform."TeacherUsers" WHERE "Id"=@actor AND "IsActive" FOR SHARE
            """,ct);
        await Require(c,tx,s,"""
            SELECT 1 FROM platform."WorkspaceMemberships" m
            JOIN platform."Workspaces" w ON w."Id"=m."WorkspaceId"
            WHERE m."WorkspaceId"=@w AND m."Id"=@member AND m."TeacherUserId"=@actor
              AND m."Role"=@role AND m."IsActive" AND w."IsActive"
            FOR SHARE OF m,w
            """,ct);
    }
    private static bool Active(object? expiry,DateTimeOffset now)=>expiry switch
    {
        DateTime utc=>utc>now.UtcDateTime,
        DateTimeOffset offset=>offset>now,
        _=>false
    };
    internal static async Task RequireTeacherSessionAsync(NpgsqlConnection c,NpgsqlTransaction tx,
        Scope s,TimeProvider clock,CancellationToken ct)
    {
        if(!Guid.TryParse(s.Session,out var session)||session==Guid.Empty)
            throw new HubException("ACCESS_DENIED");
        await using var q=Command(c,tx,s,"""
            SELECT "ExpiresAt" FROM platform."TeacherSessions"
            WHERE "Id"=@session AND "MembershipId"=@member AND "RevokedAt" IS NULL FOR SHARE
            """);
        q.Parameters.AddWithValue("session",session);
        var expiry=await q.ExecuteScalarAsync(ct);var now=clock.GetUtcNow();
        if(!Active(expiry,now)||s.ExpiresAt<=now.ToUnixTimeSeconds())throw new HubException("ACCESS_DENIED");
    }
    internal static async Task RequireStudentAsync(NpgsqlConnection c,NpgsqlTransaction tx,
        Scope s,TimeProvider clock,CancellationToken ct)
    {
        Valid(s);if(s.Role!="student")throw new HubException("ACCESS_DENIED");
        var bound=s.CredentialStamp is not null||!string.IsNullOrEmpty(s.Session);
        Guid session=Guid.Empty;
        if(bound&&(s.CredentialStamp is not {Length:64}||!s.CredentialStamp.All(Uri.IsHexDigit)||
            !Guid.TryParse(s.Session,out session)||session==Guid.Empty))
            throw new HubException("ACCESS_DENIED");
        await using(var q=Command(c,tx,s,"""
            SELECT 1 FROM platform."WorkspaceStudentMemberships" m
            JOIN platform."Workspaces" w ON w."Id"=m."WorkspaceId"
            JOIN platform."Students" u ON u."Id"=m."StudentId"
            JOIN platform."Programs" p ON p."WorkspaceId"=m."WorkspaceId" AND p."Id"=m."ProgramId"
            WHERE m."WorkspaceId"=@w AND m."Id"=@member AND m."StudentId"=@actor
              AND m."IsActive" AND w."IsActive"
              AND (NOT @bound OR (u."IsActive" AND p."IsActive"
                AND upper(encode(sha256(m."CodeHash"),'hex'))=@stamp))
            FOR SHARE OF m,w,u,p
            """))
        {
            q.Parameters.AddWithValue("bound",bound);q.Parameters.AddWithValue("stamp",s.CredentialStamp??"");
            if(await q.ExecuteScalarAsync(ct) is null)throw new HubException("ACCESS_DENIED");
        }
        // Direct legacy code clients have no stored session by design. Do not
        // downgrade a partially populated bound credential to this path.
        if(bound)
        {
            await using var q=Command(c,tx,s,"""
                SELECT "ExpiresAt" FROM platform."StudentBrowserSessions"
                WHERE "Id"=@session AND "MembershipId"=@member AND "RevokedAt" IS NULL FOR SHARE
                """);
            q.Parameters.AddWithValue("session",session);
            if(!Active(await q.ExecuteScalarAsync(ct),clock.GetUtcNow()))throw new HubException("ACCESS_DENIED");
        }
        if(s.ExpiresAt<=clock.GetUtcNow().ToUnixTimeSeconds())throw new HubException("ACCESS_DENIED");
    }
}
