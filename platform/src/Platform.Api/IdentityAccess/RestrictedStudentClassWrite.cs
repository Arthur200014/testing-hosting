using Microsoft.AspNetCore.SignalR;
using Npgsql;

namespace TestingHosting.Platform.IdentityAccess;

// A pupil's writable stream depends on the exact current class and roster,
// not just the previously validated SignalR binding.
internal static class RestrictedStudentClassWrite
{
    internal sealed record Scope(RealtimeWriteIdentity.Scope Identity, Guid ClassId, string ClassKind, Guid SessionId);
    internal static async Task RequireAsync(NpgsqlConnection c,NpgsqlTransaction tx,Scope scope,TimeProvider clock,CancellationToken ct)
    {
        var s=scope.Identity;
        await RealtimeWriteIdentity.RequireStudentAsync(c,tx,s,clock,ct);
        await RestrictedTeacherClassWrite.LockClassAsync(c,tx,s.Workspace,scope.ClassId,scope.ClassKind,ct);
        await RestrictedTeacherClassWrite.RequireParticipantsAsync(c,tx,s.Workspace,scope.ClassId,scope.ClassKind,[s.Member],ct);
        await using var q=new NpgsqlCommand("""
            SELECT 1 FROM platform."InteractiveSessions" i
            JOIN platform."InteractiveParticipants" p ON p.workspace_id=i.workspace_id AND p.session_id=i.id
            WHERE i.workspace_id=@w AND i.id=@id AND p.membership_id=@member AND p.student_id=@actor
              AND ((@kind='individual' AND i.individual_class_id=@class AND i.group_class_id IS NULL)
                OR (@kind='group' AND i.group_class_id=@class AND i.individual_class_id IS NULL))
            FOR SHARE OF i,p
            """,c,tx);
        q.Parameters.AddWithValue("w",s.Workspace);q.Parameters.AddWithValue("id",scope.SessionId);
        q.Parameters.AddWithValue("member",s.Member);q.Parameters.AddWithValue("actor",s.Actor);
        q.Parameters.AddWithValue("kind",scope.ClassKind);q.Parameters.AddWithValue("class",scope.ClassId);
        if(await q.ExecuteScalarAsync(ct) is null)throw new HubException("ACCESS_DENIED");
    }
}
