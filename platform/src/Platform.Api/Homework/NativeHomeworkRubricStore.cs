using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Homework;

internal static class NativeHomeworkRubricStore
{
    internal const int VersionLimit = 100;
    internal sealed record TaskKey(Guid Id, Guid ProgramId);
    internal sealed record VersionRow(int Version, Guid RequestId, string ExpectedAnswer, string Tolerance,
        string RubricSha256, DateTimeOffset CreatedAt)
    {
        internal NumericHomeworkRubric Rubric => new(1,"numeric",ExpectedAnswer,Tolerance);
        internal bool Valid() => NumericHomeworkEvaluator.TryNormalizeRubric(Rubric,out var normalized) &&
            normalized == Rubric && NumericHomeworkEvaluator.RubricSha256(Rubric)==RubricSha256;
        internal object Detail() => new { Version,CreatedAt,rubric=Rubric };
        internal object Metadata() => new { Version,CreatedAt,kind="numeric" };
    }

    internal static Task<TaskKey?> VisibleTask(PlatformDbContext db, ClaimsPrincipal p, Guid task, CancellationToken ct) =>
        new TeacherEducationalScope(p,db).NativeTasks().Where(t=>t.Id==task)
            .Select(t=>new TaskKey(t.Id,t.ProgramId)).SingleOrDefaultAsync(ct);

    internal static async Task<bool> CanPublish(PlatformDbContext db, ClaimsPrincipal p, TaskKey task,
        bool takeLock, CancellationToken ct)
    {
        if(p.FindFirstValue("workspace_role")=="owner")return true;
        var w=TeacherOperationalMutations.Workspace(p);
        var member=Guid.Parse(p.FindFirstValue("membership_id")!);
        if(takeLock)
        {
            var rows=await db.Database.SqlQuery<Guid>($"""
                SELECT task_id AS "Value" FROM platform."TeacherNativeTaskOwners"
                WHERE workspace_id={w} AND task_id={task.Id} AND program_id={task.ProgramId}
                  AND teacher_membership_id={member} AND revoked_at IS NULL FOR SHARE
                """).ToListAsync(ct);
            return rows.Count==1;
        }
        return await TeacherNativeTaskOwnership.Active(p,db).AnyAsync(o=>o.WorkspaceId==w&&o.TaskId==task.Id&&o.ProgramId==task.ProgramId,ct);
    }

    internal static Task<List<VersionRow>> Versions(PlatformDbContext db, Guid w, TaskKey task,CancellationToken ct) =>
        db.Database.SqlQuery<VersionRow>($"""
            SELECT version AS "Version",request_id AS "RequestId",expected_answer AS "ExpectedAnswer",
              tolerance AS "Tolerance",trim(rubric_sha256) AS "RubricSha256",created_at AS "CreatedAt"
            FROM platform."NativeHomeworkRubricVersions"
            WHERE workspace_id={w} AND task_id={task.Id} AND program_id={task.ProgramId}
            ORDER BY version DESC LIMIT {VersionLimit}
            """).ToListAsync(ct);

    internal static Task<VersionRow?> Version(PlatformDbContext db, Guid w, Guid task,Guid program,int version,CancellationToken ct) =>
        db.Database.SqlQuery<VersionRow>($"""
            SELECT version AS "Version",request_id AS "RequestId",expected_answer AS "ExpectedAnswer",
              tolerance AS "Tolerance",trim(rubric_sha256) AS "RubricSha256",created_at AS "CreatedAt"
            FROM platform."NativeHomeworkRubricVersions"
            WHERE workspace_id={w} AND task_id={task} AND program_id={program} AND version={version}
            """).SingleOrDefaultAsync(ct);

    internal static async Task<bool> LockTask(PlatformDbContext db,Guid w,TaskKey task,CancellationToken ct)
    {
        var rows=await db.Database.SqlQuery<Guid>($"""
            SELECT t."Id" AS "Value" FROM platform."NativeHomeworkTasks" t
            JOIN platform."Programs" p ON p."WorkspaceId"=t."WorkspaceId" AND p."Id"=t."ProgramId"
            WHERE t."WorkspaceId"={w} AND t."Id"={task.Id} AND t."ProgramId"={task.ProgramId} AND p."IsActive"
            FOR UPDATE OF t
            """).ToListAsync(ct);
        return rows.Count==1;
    }

    internal static async Task<int> CreateVersion(PlatformDbContext db,Guid w,TaskKey task,int version,Guid requestId,
        Guid author,NumericHomeworkRubric normalized,DateTimeOffset now,CancellationToken ct) =>
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."NativeHomeworkRubricVersions" (workspace_id,task_id,program_id,version,
                request_id,expected_answer,tolerance,rubric_sha256,author_membership_id,created_at)
            VALUES ({w},{task.Id},{task.ProgramId},{version},{requestId},{normalized.ExpectedAnswer},
                {normalized.Tolerance},{NumericHomeworkEvaluator.RubricSha256(normalized)},{author},{now})
            """,ct);

    internal static Task<int> PinBatch(PlatformDbContext db,Guid w,Guid assignmentRequest,int version,CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."NativeHomeworkAssignmentRubrics" (workspace_id,assignment_id,task_id,program_id,rubric_version)
            SELECT "WorkspaceId","Id","TaskId","ProgramId",{version}
            FROM platform."NativeHomeworkAssignments" WHERE "WorkspaceId"={w} AND "RequestId"={assignmentRequest}
            """,ct);

    internal static async Task<bool> MatchBatch(PlatformDbContext db, Guid w, Guid assignmentRequest,
        int count,int? version,CancellationToken ct)
    {
        var rows=await db.Database.SqlQuery<int?>($"""
            SELECT p.rubric_version AS "Value" FROM platform."NativeHomeworkAssignments" a
            LEFT JOIN platform."NativeHomeworkAssignmentRubrics" p ON p.workspace_id=a."WorkspaceId" AND p.assignment_id=a."Id"
            WHERE a."WorkspaceId"={w} AND a."RequestId"={assignmentRequest}
            """).ToListAsync(ct);
        return rows.Count==count&&rows.All(v=>v==version);
    }

    internal static Task<VersionRow?> Pin(PlatformDbContext db,Guid w,Guid assignment,CancellationToken ct) =>
        db.Database.SqlQuery<VersionRow>($"""
            SELECT v.version AS "Version",v.request_id AS "RequestId",v.expected_answer AS "ExpectedAnswer",
              v.tolerance AS "Tolerance",trim(v.rubric_sha256) AS "RubricSha256",v.created_at AS "CreatedAt"
            FROM platform."NativeHomeworkAssignmentRubrics" p
            JOIN platform."NativeHomeworkRubricVersions" v ON v.workspace_id=p.workspace_id
                 AND v.task_id=p.task_id AND v.program_id=p.program_id AND v.version=p.rubric_version
            WHERE p.workspace_id={w} AND p.assignment_id={assignment}
            """).SingleOrDefaultAsync(ct);

    internal static async Task LockNativeRequest(PlatformDbContext db,Guid w,Guid id,CancellationToken ct)
    {
        var key="native-homework:"+w.ToString("N")+":"+id.ToString("N");
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
    }

    internal static NpgsqlTransaction Transaction(PlatformDbContext db) =>
        (NpgsqlTransaction)(db.Database.CurrentTransaction?.GetDbTransaction()
            ?? throw new InvalidOperationException("Homework review mutation requires a transaction."));

    // New review features always require live assigned-class scope, not the
    // broader compatibility surface of a legacy workspace. A solo owner can
    // still assign/review an ordinary direct-to-pupil unlinked homework.
    internal static async Task<bool> LockContext(PlatformDbContext db,ClaimsPrincipal p,Guid? individual,Guid? group,
        Guid? lesson,Guid[] members,TimeProvider clock,CancellationToken ct)
    {
        var w=TeacherOperationalMutations.Workspace(p);
        var owner=p.FindFirstValue("workspace_role")=="owner";
        if(individual.HasValue&&group.HasValue||members.Length is <1 or >100||members.Any(m=>m==Guid.Empty)||members.Distinct().Count()!=members.Length)
            return false;
        if(!individual.HasValue&&!group.HasValue)
        {
            if(!owner||lesson.HasValue)return false;
            var locked=await db.Database.SqlQuery<Guid>($"""
                SELECT m."Id" AS "Value" FROM platform."WorkspaceStudentMemberships" m
                JOIN platform."Students" s ON s."Id"=m."StudentId"
                JOIN platform."Programs" pg ON pg."WorkspaceId"=m."WorkspaceId" AND pg."Id"=m."ProgramId"
                WHERE m."WorkspaceId"={w} AND m."Id"=ANY({members}) AND m."IsActive" AND s."IsActive" AND pg."IsActive"
                ORDER BY m."Id" FOR SHARE OF m,s,pg
                """).ToListAsync(ct);
            return locked.ToHashSet().SetEquals(members);
        }
        var classId=individual??group!.Value;
        var kind=individual.HasValue?"individual":"group";
        try
        {
            var tx=Transaction(db);
            var scope=RestrictedTeacherClassWrite.FromClaims(p,w,classId,kind);
            await RestrictedTeacherClassWrite.RequireAsync(tx.Connection!,tx,scope,clock,ct);
            await RestrictedTeacherClassWrite.RequireParticipantsAsync(tx.Connection!,tx,scope,members,ct);
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return false;}
        if(!lesson.HasValue)return true;
        // Exact matching lesson + enrolled recipients, under the same locks.
        var lessonRows=await db.Database.SqlQuery<Guid>($"""
            SELECT l."Id" AS "Value" FROM platform."Lessons" l
            WHERE l."WorkspaceId"={w} AND l."Id"={lesson.Value}
              AND l."IndividualClassId" IS NOT DISTINCT FROM {individual}
              AND l."GroupClassId" IS NOT DISTINCT FROM {group} FOR UPDATE
            """).ToListAsync(ct);
        if(lessonRows.Count!=1)return false;
        var roster=await db.Database.SqlQuery<Guid>($"""
            SELECT p."MembershipId" AS "Value" FROM platform."LessonParticipants" p
            JOIN platform."WorkspaceStudentMemberships" m ON m."WorkspaceId"=p."WorkspaceId"
              AND m."Id"=p."MembershipId" AND m."StudentId"=p."StudentId" AND m."ProgramId"=p."ProgramId"
            WHERE p."WorkspaceId"={w} AND p."LessonId"={lesson.Value}
              AND ({!owner} OR p."MembershipId"=ANY({members}))
            ORDER BY p."MembershipId" LIMIT 101 FOR SHARE OF p,m
            """).ToListAsync(ct);
        if(roster.Count is <1 or >100 || !members.All(roster.Contains))return false;
        if(owner)return roster.ToHashSet().SetEquals(members);
        // Current ordinary staff lesson visibility depends on the entire
        // roster. Lock it, not just the selected pupil, and block new FK
        // participant inserts via the lesson row lock above.
        if(roster.Count!=await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."LessonParticipants"
            WHERE "WorkspaceId"={w} AND "LessonId"={lesson.Value}
            """).SingleAsync(ct))return false;
        try
        {
            var tx=Transaction(db);
            await RestrictedTeacherClassWrite.RequireParticipantsAsync(tx.Connection!,tx,w,classId,kind,roster.ToArray(),ct);
            return true;
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return false;}
    }

    internal static async Task<NativeHomeworkAssignment?> ReadScoped(PlatformDbContext db,ClaimsPrincipal p,
        Guid assignment,CancellationToken ct) =>
        await new TeacherEducationalScope(p,db).NativeHomework().SingleOrDefaultAsync(a=>a.Id==assignment,ct);

    internal static async Task<NativeHomeworkAssignment?> LockScoped(PlatformDbContext db,ClaimsPrincipal p,
        Guid assignment,TimeProvider clock,CancellationToken ct)
    {
        var row=await ReadScoped(db,p,assignment,ct);
        if(row is null||!await LockContext(db,p,row.IndividualClassId,row.GroupClassId,row.LessonId,[row.MembershipId],clock,ct))
            return null;
        return await ReadScoped(db,p,assignment,ct);
    }

    internal static async Task<bool> BeginTeacherWrite(PlatformDbContext db,ClaimsPrincipal p,
        IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
        return await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock);
    }
}
