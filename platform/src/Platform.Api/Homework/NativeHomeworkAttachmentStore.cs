using System.Security.Claims;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Homework;

internal static class NativeHomeworkAttachmentStore
{
    // Shared allocation remains 100 MiB with existing library. Retained
    // pending/removed bytes consume the bounded homework suballocation; no
    // destructive cleanup or unbounded compensation writer is introduced.
    internal const long MaxHomeworkWorkspaceBytes=50L*1024*1024;
    internal const int MaxWorkspaceReservations=200;
    internal const int MaxAssignmentReservations=10;

    internal sealed record Row(Guid WorkspaceId,Guid AssignmentId,Guid Id,Guid MembershipId,Guid StudentId,Guid ProgramId,
        string FileName,string ContentType,int SizeBytes,string Sha256,string State,Guid? SealedSubmissionId)
    {
        internal HomeworkAttachmentObject Object()=>new(WorkspaceId,AssignmentId,Id,FileName,ContentType,SizeBytes,Sha256);
        internal object View()=>new{Id,FileName,ContentType,SizeBytes,Sha256,State};
        internal bool Belongs(NativeHomeworkAssignment a)=>WorkspaceId==a.WorkspaceId&&AssignmentId==a.Id&&
            MembershipId==a.MembershipId&&StudentId==a.StudentId&&ProgramId==a.ProgramId;
        internal bool SealedFor(NativeHomeworkAssignment a)=>Belongs(a)&&State=="sealed"&&
            SealedSubmissionId.HasValue&&SealedSubmissionId==a.SubmissionId&&Id==a.SubmissionAttachmentId&&
            Sha256==a.SubmissionAttachmentSha256;
    }

    private const string Projection="""
        SELECT workspace_id AS "WorkspaceId",assignment_id AS "AssignmentId",id AS "Id",
            membership_id AS "MembershipId",student_id AS "StudentId",program_id AS "ProgramId",
            file_name AS "FileName",content_type AS "ContentType",size_bytes AS "SizeBytes",
            sha256 AS "Sha256",state AS "State",sealed_submission_id AS "SealedSubmissionId"
        FROM platform."NativeHomeworkSubmissionAttachments"
        """;

    internal static Task<Row?> Active(PlatformDbContext db,Guid w,Guid assignment,CancellationToken ct) =>
        db.Database.SqlQueryRaw<Row>(Projection+" "+"""
            WHERE workspace_id={0} AND assignment_id={1} AND state<>'removed'
            """,w,assignment).SingleOrDefaultAsync(ct);

    internal static Task<Row?> Read(PlatformDbContext db,Guid w,Guid assignment,Guid id,CancellationToken ct) =>
        db.Database.SqlQueryRaw<Row>(Projection+" "+"""
            WHERE workspace_id={0} AND assignment_id={1} AND id={2}
            """,w,assignment,id).SingleOrDefaultAsync(ct);

    internal static Task<long> UsedBytes(PlatformDbContext db,Guid w,CancellationToken ct) =>
        db.Database.SqlQuery<long>($"""
            SELECT coalesce(sum(size_bytes),0)::bigint AS "Value" FROM platform."NativeHomeworkSubmissionAttachments"
            WHERE workspace_id={w}
            """).SingleAsync(ct);

    internal static async Task LockQuota(PlatformDbContext db,Guid w,CancellationToken ct)
    {
        var key="file-workspace:"+w.ToString("N");
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
    }

    internal static async Task<bool> WithinQuota(PlatformDbContext db,Guid w,Guid assignment,int size,CancellationToken ct)
    {
        var used=await UsedBytes(db,w,ct);
        var library=await db.TeacherFileAssets.Where(x=>x.WorkspaceId==w&&x.DeletedAt==null).SumAsync(x=>(long?)x.SizeBytes,ct)??0;
        var count=await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."NativeHomeworkSubmissionAttachments" WHERE workspace_id={w}
            """).SingleAsync(ct);
        var assignmentCount=await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."NativeHomeworkSubmissionAttachments"
            WHERE workspace_id={w} AND assignment_id={assignment}
            """).SingleAsync(ct);
        return size>0&&used+size<=MaxHomeworkWorkspaceBytes&&used+library+size<=TeacherFileService.MaxWorkspaceBytes&&
            count<MaxWorkspaceReservations&&assignmentCount<MaxAssignmentReservations;
    }

    internal static Task<bool> OtherAssignmentHasId(PlatformDbContext db,Guid w,Guid assignment,Guid id,CancellationToken ct) =>
        db.Database.SqlQuery<bool>($"""
            SELECT EXISTS(SELECT 1 FROM platform."NativeHomeworkSubmissionAttachments"
                WHERE workspace_id={w} AND id={id} AND assignment_id<>{assignment}) AS "Value"
            """).SingleAsync(ct);

    internal static Task<int> Reserve(PlatformDbContext db,NativeHomeworkAssignment a,HomeworkAttachmentObject reference,
        DateTimeOffset now,CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."NativeHomeworkSubmissionAttachments" (workspace_id,assignment_id,id,membership_id,student_id,
                program_id,file_name,content_type,size_bytes,sha256,state,created_at)
            VALUES ({a.WorkspaceId},{a.Id},{reference.Id},{a.MembershipId},{a.StudentId},{a.ProgramId},{reference.FileName},
                {reference.ContentType},{reference.SizeBytes},{reference.Sha256},'uploading',{now})
            """,ct);

    internal static Task<int> MarkStaged(PlatformDbContext db,Row row,DateTimeOffset now,CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."NativeHomeworkSubmissionAttachments" SET state='staged',verified_at={now}
            WHERE workspace_id={row.WorkspaceId} AND assignment_id={row.AssignmentId} AND id={row.Id} AND sha256={row.Sha256}
              AND state='uploading'
            """,ct);

    internal static Task<int> Remove(PlatformDbContext db,Row row,DateTimeOffset now,CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."NativeHomeworkSubmissionAttachments" SET state='removed',removed_at={now}
            WHERE workspace_id={row.WorkspaceId} AND assignment_id={row.AssignmentId} AND id={row.Id}
              AND state IN ('uploading','staged')
            """,ct);

    internal static Task<int> Seal(PlatformDbContext db,Row row,Guid submission,DateTimeOffset now,CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."NativeHomeworkSubmissionAttachments" SET state='sealed',sealed_submission_id={submission},sealed_at={now}
            WHERE workspace_id={row.WorkspaceId} AND assignment_id={row.AssignmentId} AND id={row.Id}
              AND sha256={row.Sha256} AND state='staged' AND verified_at IS NOT NULL
            """,ct);

    internal static bool Identity(ClaimsPrincipal p,out Guid w,out Guid member,out Guid student)
    {
        w=member=student=Guid.Empty;
        return p.FindFirstValue("role")=="student"&&Guid.TryParse(p.FindFirstValue("workspace_id"),out w)&&w!=Guid.Empty&&
            Guid.TryParse(p.FindFirstValue("membership_id"),out member)&&member!=Guid.Empty&&
            Guid.TryParse(p.FindFirstValue("sub"),out student)&&student!=Guid.Empty;
    }

    // Caller holds the exact native assignment advisory. Recheck even in a
    // legacy workspace; the older text submit fast path cannot bypass this
    // attachment-specific authorization.
    internal static async Task<(int Status,NativeHomeworkAssignment? Assignment)> LockStudent(
        PlatformDbContext db,ClaimsPrincipal p,Guid assignment,TimeProvider clock,CancellationToken ct)
    {
        if(!Identity(p,out var w,out var member,out var student)||
            !await HttpWriteAuthorization.LockStudentAsync(p,db,w,clock,ct))return (401,null);
        var active=await db.WorkspaceStudentMemberships.AsNoTracking().Where(m=>m.WorkspaceId==w&&m.Id==member&&m.StudentId==student&&
            m.IsActive&&m.Student.IsActive&&m.Program.IsActive).Select(m=>(Guid?)m.ProgramId).SingleOrDefaultAsync(ct);
        if(active is null)return (404,null);
        var row=await db.NativeHomeworkAssignments.AsNoTracking().SingleOrDefaultAsync(a=>a.WorkspaceId==w&&a.Id==assignment&&
            a.MembershipId==member&&a.StudentId==student&&a.ProgramId==active.Value,ct);
        if(row is null||row.IndividualClassId.HasValue&&row.GroupClassId.HasValue)return (404,null);
        if(!row.IndividualClassId.HasValue&&!row.GroupClassId.HasValue)
            return row.LessonId.HasValue?(404,null):(200,row);
        var kind=row.IndividualClassId.HasValue?"individual":"group";
        var classId=row.IndividualClassId??row.GroupClassId!.Value;
        try
        {
            var tx=NativeHomeworkRubricStore.Transaction(db);
            await RestrictedTeacherClassWrite.LockClassAsync(tx.Connection!,tx,w,classId,kind,ct);
            await RestrictedTeacherClassWrite.RequireParticipantsAsync(tx.Connection!,tx,w,classId,kind,[member],ct);
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return (404,null);}
        if(row.LessonId is Guid lesson)
        {
            var linked=await db.Database.SqlQuery<Guid>($"""
                SELECT l."Id" AS "Value" FROM platform."Lessons" l JOIN platform."LessonParticipants" p
                  ON p."WorkspaceId"=l."WorkspaceId" AND p."LessonId"=l."Id"
                WHERE l."WorkspaceId"={w} AND l."Id"={lesson}
                  AND l."IndividualClassId" IS NOT DISTINCT FROM {row.IndividualClassId}
                  AND l."GroupClassId" IS NOT DISTINCT FROM {row.GroupClassId}
                  AND p."MembershipId"={member} AND p."StudentId"={student} AND p."ProgramId"={row.ProgramId}
                FOR SHARE OF l,p
                """).ToListAsync(ct);
            if(linked.Count!=1)return (404,null);
        }
        return (200,row);
    }
}
