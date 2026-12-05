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
        Guid ClassId, string ClassKind, long ExpiresAt, string WorkspaceRole="teacher");

    internal static Scope FromClaims(ClaimsPrincipal p, Guid workspace, Guid classId, string classKind)
    {
        var identity=RealtimeWriteIdentity.FromClaims(p,workspace);
        if(identity.Role!="teacher"||identity.WorkspaceRole is not ("teacher" or "owner")||
            !Guid.TryParse(identity.Session,out var session)||session==Guid.Empty)
            throw new HubException("ACCESS_DENIED");
        return new(workspace,identity.Member,identity.Actor,session,classId,classKind,identity.ExpiresAt,identity.WorkspaceRole);
    }

    internal static async Task LockClassAsync(NpgsqlConnection c,NpgsqlTransaction tx,
        Guid workspace,Guid classId,string kind,CancellationToken ct)
    {
        if(classId==Guid.Empty||kind is not ("individual" or "group"))throw new HubException("ACCESS_DENIED");
        await using var q=new NpgsqlCommand(kind=="individual"?"""
            SELECT 1 FROM platform."TeacherClasses"
            WHERE "WorkspaceId"=@w AND "Id"=@class AND NOT "IsArchived" FOR SHARE
            """:"""
            SELECT 1 FROM platform."TeacherGroupClasses"
            WHERE "WorkspaceId"=@w AND "Id"=@class AND NOT "IsArchived" FOR SHARE
            """,c,tx);
        q.Parameters.AddWithValue("w",workspace);q.Parameters.AddWithValue("class",classId);
        if(await q.ExecuteScalarAsync(ct) is null)throw new HubException("ACCESS_DENIED");
    }

    internal static async Task RequireAsync(NpgsqlConnection c,NpgsqlTransaction tx,
        Scope scope,TimeProvider clock,CancellationToken ct)
    {
        var identity=new RealtimeWriteIdentity.Scope(scope.Workspace,scope.Member,scope.Actor,"teacher",
            scope.WorkspaceRole,scope.Session.ToString("D"),null,scope.ExpiresAt);
        await RealtimeWriteIdentity.RequireTeacherRowsAsync(c,tx,identity,ct);
        await LockClassAsync(c,tx,scope.Workspace,scope.ClassId,scope.ClassKind,ct);
        if(scope.WorkspaceRole=="teacher")
        {
            await using var q=new NpgsqlCommand(scope.ClassKind=="individual"?"""
                SELECT 1 FROM platform."TeacherClassAssignments"
                WHERE workspace_id=@w AND teacher_membership_id=@member
                  AND individual_class_id=@class AND revoked_at IS NULL FOR SHARE
                """:"""
                SELECT 1 FROM platform."TeacherClassAssignments"
                WHERE workspace_id=@w AND teacher_membership_id=@member
                  AND group_class_id=@class AND revoked_at IS NULL FOR SHARE
                """,c,tx);
            q.Parameters.AddWithValue("w",scope.Workspace);q.Parameters.AddWithValue("member",scope.Member);
            q.Parameters.AddWithValue("class",scope.ClassId);
            if(await q.ExecuteScalarAsync(ct) is null)throw new HubException("ACCESS_DENIED");
        }
        await RealtimeWriteIdentity.RequireTeacherSessionAsync(c,tx,identity,clock,ct);
    }

    // Create also depends on the selected pupils still being eligible.
    internal static async Task RequireParticipantsAsync(NpgsqlConnection c, NpgsqlTransaction tx,
        Scope scope, Guid[] members, CancellationToken ct) =>
        await RequireParticipantsAsync(c,tx,scope.Workspace,scope.ClassId,scope.ClassKind,members,ct);

    internal static async Task RequireParticipantsAsync(NpgsqlConnection c,NpgsqlTransaction tx,
        Guid workspace,Guid classId,string kind,Guid[] members,CancellationToken ct)
    {
        if (kind is not ("individual" or "group") || members.Length == 0 || members.Distinct().Count() != members.Length)
            throw new HubException("ACCESS_DENIED");
        var query = kind == "individual" ? """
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
        q.Parameters.AddWithValue("w",workspace);
        q.Parameters.AddWithValue("class",classId);
        q.Parameters.AddWithValue("members",members);
        await using var reader = await q.ExecuteReaderAsync(ct);
        var actual = new HashSet<Guid>();
        while(await reader.ReadAsync(ct)) actual.Add(reader.GetGuid(0));
        if(!actual.SetEquals(members)) throw new HubException("ACCESS_DENIED");
    }
}
