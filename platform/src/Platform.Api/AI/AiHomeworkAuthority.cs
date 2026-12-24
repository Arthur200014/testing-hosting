using Microsoft.AspNetCore.SignalR;
using Npgsql;
using NpgsqlTypes;
using TestingHosting.Platform.BackgroundJobs;
using TestingHosting.Platform.IdentityAccess;

namespace TestingHosting.Platform.AI;

// A durable queue capability is not perpetual authorization. Derive the
// requester from the domain binding, never from untrusted queue payload or a
// reconstructed browser token. Recheck before local evaluation and again
// under the same dependency locks before writing a new evidence receipt.
internal static class AiHomeworkAuthority
{
    private sealed record Scope(Guid AuthorMember, Guid AuthorUser, string Role, Guid PupilMember,
        Guid Pupil, Guid Program, Guid? Individual, Guid? Group, Guid? Lesson);

    private static NpgsqlCommand Command(NpgsqlConnection c, NpgsqlTransaction tx, Guid workspace, string sql)
    {
        var q = new NpgsqlCommand(sql, c, tx);
        q.Parameters.AddWithValue("w", workspace);
        return q;
    }

    internal static async Task<bool> RequireAsync(NpgsqlConnection c, NpgsqlTransaction tx, BackgroundJobLease lease,
        Guid requestId, CancellationToken ct)
    {
        // Read a non-sensitive immutable ID first, then acquire locks in the
        // same direction as teacher review/cancel/grade: workspace edit gate,
        // native assignment fence, current resource/identity, finally queue.
        Guid assignmentId;
        await using (var id = Command(c, tx, lease.WorkspaceId, """
            SELECT assignment_id FROM tas_background_sa11.requests WHERE workspace_id=@w AND id=@request AND job_id=@job
            """))
        {
            id.Parameters.AddWithValue("request", requestId);
            id.Parameters.AddWithValue("job", lease.JobId);
            if (await id.ExecuteScalarAsync(ct) is not Guid assignment) return false;
            assignmentId = assignment;
        }
        await using (var edit = new NpgsqlCommand("SELECT pg_advisory_xact_lock(8175201964312)", c, tx))
            await edit.ExecuteNonQueryAsync(ct);
        if(!await WorkspaceAiFeatures.AllowedAsync(tx,lease.WorkspaceId,WorkspaceAiFeatures.Feature.Homework,ct))return false;
        await using (var native = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended(@key,0))", c, tx))
        {
            native.Parameters.AddWithValue("key", "native-homework:"+lease.WorkspaceId.ToString("N")+":"+assignmentId.ToString("N"));
            await native.ExecuteNonQueryAsync(ct);
        }
        Scope scope;
        await using (var q = Command(c, tx, lease.WorkspaceId, """
            SELECT binding.requested_by_membership_id,m."TeacherUserId",m."Role",a."MembershipId",a."StudentId",a."ProgramId",
              a."IndividualClassId",a."GroupClassId",a."LessonId"
            FROM tas_background_sa11.requests r
            JOIN platform."NativeHomeworkAiChecks" binding ON binding.workspace_id=r.workspace_id AND binding.request_id=r.id
              AND binding.assignment_id=r.assignment_id AND binding.submission_id=r.submission_id AND binding.rubric_version=r.rubric_version
            JOIN platform."NativeHomeworkAssignments" a ON a."WorkspaceId"=r.workspace_id AND a."Id"=r.assignment_id
              AND a."SubmissionId"=r.submission_id
            JOIN platform."NativeHomeworkAssignmentRubrics" pin ON pin.workspace_id=r.workspace_id AND pin.assignment_id=r.assignment_id
              AND pin.rubric_version=r.rubric_version AND pin.task_id=a."TaskId" AND pin.program_id=a."ProgramId"
            JOIN platform."NativeHomeworkRubricVersions" rubric ON rubric.workspace_id=pin.workspace_id AND rubric.task_id=pin.task_id
              AND rubric.program_id=pin.program_id AND rubric.version=pin.rubric_version
            JOIN platform."WorkspaceMemberships" m ON m."WorkspaceId"=binding.workspace_id AND m."Id"=binding.requested_by_membership_id
            WHERE r.workspace_id=@w AND r.id=@request AND r.job_id=@job AND r.assignment_id=@assignment
              AND a."SubmittedAt" IS NOT NULL AND a."Answer" IS NOT NULL AND a."GradedAt" IS NULL
              AND encode(sha256(convert_to(a."Answer",'UTF8')),'hex')=r.input_sha256
              AND rubric.rubric_sha256=r.rubric_sha256
            FOR SHARE OF binding,a,pin,rubric
            """))
        {
            q.Parameters.AddWithValue("request", requestId);
            q.Parameters.AddWithValue("job", lease.JobId);
            q.Parameters.AddWithValue("assignment", assignmentId);
            await using var reader = await q.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct)) return false;
            scope = new(reader.GetGuid(0),reader.GetGuid(1),reader.GetString(2),reader.GetGuid(3),reader.GetGuid(4),reader.GetGuid(5),
                reader.IsDBNull(6)?null:reader.GetGuid(6),reader.IsDBNull(7)?null:reader.GetGuid(7),reader.IsDBNull(8)?null:reader.GetGuid(8));
        }
        try
        {
            // Durable execution requires the requesting member still hold the
            // role/account/workspace. Browser JWT expiration is not a job TTL.
            var actor = new RealtimeWriteIdentity.Scope(lease.WorkspaceId,scope.AuthorMember,scope.AuthorUser,
                "teacher",scope.Role,"",null,long.MaxValue);
            await RealtimeWriteIdentity.RequireTeacherRowsAsync(c,tx,actor,ct);
            if (scope.Individual.HasValue && scope.Group.HasValue) return false;
            if (!scope.Individual.HasValue && !scope.Group.HasValue)
            {
                if (scope.Role != "owner" || scope.Lesson.HasValue) return false;
                await using var recipient = Command(c,tx,lease.WorkspaceId,"""
                    SELECT 1 FROM platform."WorkspaceStudentMemberships" m
                    JOIN platform."Students" s ON s."Id"=m."StudentId"
                    JOIN platform."Programs" p ON p."WorkspaceId"=m."WorkspaceId" AND p."Id"=m."ProgramId"
                    WHERE m."WorkspaceId"=@w AND m."Id"=@member AND m."StudentId"=@student AND m."ProgramId"=@program
                      AND m."IsActive" AND s."IsActive" AND p."IsActive" FOR SHARE OF m,s,p
                    """);
                recipient.Parameters.AddWithValue("member",scope.PupilMember);
                recipient.Parameters.AddWithValue("student",scope.Pupil);
                recipient.Parameters.AddWithValue("program",scope.Program);
                return await recipient.ExecuteScalarAsync(ct) is not null;
            }
            var classId=scope.Individual??scope.Group!.Value;
            var kind=scope.Individual.HasValue?"individual":"group";
            await RestrictedTeacherClassWrite.LockClassAsync(c,tx,lease.WorkspaceId,classId,kind,ct);
            if (scope.Role=="teacher")
            {
                await using var grant=Command(c,tx,lease.WorkspaceId,scope.Individual.HasValue?"""
                    SELECT 1 FROM platform."TeacherClassAssignments"
                    WHERE workspace_id=@w AND teacher_membership_id=@member AND individual_class_id=@class AND revoked_at IS NULL FOR SHARE
                    """:"""
                    SELECT 1 FROM platform."TeacherClassAssignments"
                    WHERE workspace_id=@w AND teacher_membership_id=@member AND group_class_id=@class AND revoked_at IS NULL FOR SHARE
                    """);
                grant.Parameters.AddWithValue("member",scope.AuthorMember);
                grant.Parameters.AddWithValue("class",classId);
                if (await grant.ExecuteScalarAsync(ct) is null) return false;
            }
            // This is the existing class membership and active pupil/program
            // dependency check, not a new inference from an assignment ID.
            await RestrictedTeacherClassWrite.RequireParticipantsAsync(c,tx,lease.WorkspaceId,classId,kind,[scope.PupilMember],ct);
            if (scope.Lesson is not Guid lesson) return true;
            await using (var lessonRow=Command(c,tx,lease.WorkspaceId,"""
                SELECT 1 FROM platform."Lessons" WHERE "WorkspaceId"=@w AND "Id"=@lesson
                  AND "IndividualClassId" IS NOT DISTINCT FROM @individual AND "GroupClassId" IS NOT DISTINCT FROM @group FOR UPDATE
                """))
            {
                lessonRow.Parameters.AddWithValue("lesson",lesson);
                lessonRow.Parameters.AddWithValue("individual",NpgsqlDbType.Uuid,(object?)scope.Individual??DBNull.Value);
                lessonRow.Parameters.AddWithValue("group",NpgsqlDbType.Uuid,(object?)scope.Group??DBNull.Value);
                if(await lessonRow.ExecuteScalarAsync(ct) is null)return false;
            }
            // Ordinary staff lesson visibility requires the complete roster
            // still be in the active assigned class. Owners only need the
            // exact selected recipient. Bound the materialized roster.
            var roster=new List<(Guid Member,Guid Student,Guid Program)>();
            await using (var participants=Command(c,tx,lease.WorkspaceId,"""
                SELECT p."MembershipId",p."StudentId",p."ProgramId" FROM platform."LessonParticipants" p
                JOIN platform."WorkspaceStudentMemberships" m ON m."WorkspaceId"=p."WorkspaceId" AND m."Id"=p."MembershipId"
                  AND m."StudentId"=p."StudentId" AND m."ProgramId"=p."ProgramId"
                WHERE p."WorkspaceId"=@w AND p."LessonId"=@lesson AND (@staff OR p."MembershipId"=@member)
                ORDER BY p."MembershipId" LIMIT 101 FOR SHARE OF p,m
                """))
            {
                participants.Parameters.AddWithValue("lesson",lesson);
                participants.Parameters.AddWithValue("staff",scope.Role=="teacher");
                participants.Parameters.AddWithValue("member",scope.PupilMember);
                await using var reader=await participants.ExecuteReaderAsync(ct);
                while(await reader.ReadAsync(ct))roster.Add((reader.GetGuid(0),reader.GetGuid(1),reader.GetGuid(2)));
            }
            if(roster.Count is <1 or >100 || !roster.Contains((scope.PupilMember,scope.Pupil,scope.Program)))return false;
            if(scope.Role=="teacher")
            {
                await using var count=Command(c,tx,lease.WorkspaceId,"""
                    SELECT count(*)::int FROM platform."LessonParticipants" WHERE "WorkspaceId"=@w AND "LessonId"=@lesson
                    """);
                count.Parameters.AddWithValue("lesson",lesson);
                if((int)(await count.ExecuteScalarAsync(ct))! != roster.Count)return false;
                await RestrictedTeacherClassWrite.RequireParticipantsAsync(c,tx,lease.WorkspaceId,classId,kind,roster.Select(x=>x.Member).ToArray(),ct);
            }
            return true;
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED") { return false; }
    }
}
