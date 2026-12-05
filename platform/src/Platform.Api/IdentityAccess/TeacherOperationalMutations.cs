using System.Security.Claims;
using System.Data;
using System.Text.Json;
using Npgsql;
using TestingHosting.Platform.Classes;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// Isolated pilot only. Grant revocation and protected mutation share a
// transaction fence; existing service idempotency/revision rules stay intact.
internal static class TeacherOperationalMutations
{
    internal static async Task<IResult> Run(ClaimsPrincipal p,PlatformDbContext db,IAuthorizationService authorization,
        Func<Task<IResult>> action,CancellationToken ct)
    {
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
        if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct))return Results.Forbid();
        var result=await action();
        if(result is IStatusCodeHttpResult status&&status.StatusCode is >=200 and <300)await tx.CommitAsync(ct);
        return result;
    }
    // Schedule operations retain Serializable isolation. A transaction waiting on
    // an advisory lock may already have a snapshot: lock the actual session and
    // grant rows too, so a concurrent revoke causes a serialization failure
    // rather than authorizing from a stale snapshot.
    internal static async Task<IResult> RunSerializable(ClaimsPrincipal p,PlatformDbContext db,
        IAuthorizationService authorization,Func<Task<IResult>> action,CancellationToken ct)
    {
        try
        {
            await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,ct);
            await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
            if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct))return Results.Forbid();
            var result=await action();
            if(result is IStatusCodeHttpResult status&&status.StatusCode is >=200 and <300)
                await tx.CommitAsync(ct);
            return result;
        }
        catch(PostgresException e) when(e.SqlState is "40001" or "40P01" or "23505")
        { return Results.Conflict(); }
        catch(DbUpdateException e) when(e.InnerException is PostgresException pex&&pex.SqlState is "40001" or "40P01" or "23505")
        { return Results.Conflict(); }
        // Npgsql EF execution strategy wraps retryable SQL errors on query enumeration.
        catch(InvalidOperationException e) when(e.InnerException is PostgresException pex&&pex.SqlState is "40001" or "40P01" or "23505")
        { return Results.Conflict(); }
    }

    internal static async Task<bool> AssignedClassLocked(ClaimsPrincipal p,PlatformDbContext db,string? kind,Guid id,CancellationToken ct)
    {
        if(id==Guid.Empty||kind is not ("individual" or "group"))return false;
        var workspace=Workspace(p);
        var member=Guid.Parse(p.FindFirstValue("membership_id")!);
        Guid? individual=kind=="individual"?id:null;
        Guid? group=kind=="group"?id:null;
        var grants=await db.Database.SqlQuery<Guid>($"""
            SELECT id AS "Value" FROM platform."TeacherClassAssignments"
            WHERE workspace_id={workspace} AND teacher_membership_id={member} AND revoked_at IS NULL
              AND (individual_class_id={individual} OR group_class_id={group})
            FOR SHARE
            """).ToListAsync(ct);
        return grants.Count==1&&await Class(p,db,individual,group,ct);
    }

    internal static async Task<bool> ScheduleCreate(ClaimsPrincipal p,PlatformDbContext db,
        TeacherScheduleRuleCreateRequest request,CancellationToken ct)
    {
        if(!await AssignedClassLocked(p,db,request.ClassKind,request.ClassId,ct))return false;
        var workspace=Workspace(p);
        // Do not distinguish a private request ID from a missing resource.
        var prior=await db.TeacherScheduleRules.AsNoTracking().Where(r=>r.WorkspaceId==workspace&&r.RequestId==request.RequestId)
            .Select(r=>new{r.IndividualClassId,r.GroupClassId}).SingleOrDefaultAsync(ct);
        return prior is null||(prior.IndividualClassId==(request.ClassKind=="individual"?request.ClassId:(Guid?)null)
            &&prior.GroupClassId==(request.ClassKind=="group"?request.ClassId:(Guid?)null));
    }

    internal static async Task<bool> ScheduleExisting(ClaimsPrincipal p,PlatformDbContext db,Guid ruleId,CancellationToken ct)
    {
        var link=await db.TeacherScheduleRules.AsNoTracking().Where(r=>r.WorkspaceId==Workspace(p)&&r.Id==ruleId)
            .Select(r=>new{r.IndividualClassId,r.GroupClassId}).SingleOrDefaultAsync(ct);
        if(link is null||link.IndividualClassId.HasValue==link.GroupClassId.HasValue)return false;
        return await AssignedClassLocked(p,db,link.IndividualClassId.HasValue?"individual":"group",
            link.IndividualClassId??link.GroupClassId!.Value,ct);
    }

    internal static async Task<bool> SchedulePreviewVisible(ClaimsPrincipal p,PlatformDbContext db,
        TeacherPeriodPreviewResult result,CancellationToken ct)
    {
        if(result.Candidates is null)return true;
        var ids=result.Candidates.SelectMany(x=>x.ExistingLessonIds).Distinct().ToArray();
        return await ScheduleLessonIdsVisible(p,db,ids,ct);
    }

    private static async Task<bool> ScheduleLessonIdsVisible(ClaimsPrincipal p,PlatformDbContext db,
        Guid[] ids,CancellationToken ct) =>
        ids.Length==0||await new TeacherEducationalScope(p,db).Lessons().CountAsync(x=>ids.Contains(x.Id),ct)==ids.Length;

    internal static async Task<bool> SchedulePlan(ClaimsPrincipal p,PlatformDbContext db,
        TeacherPeriodPlanRequest request,TeacherPeriodPreviewService preview,CancellationToken ct)
    {
        if(request.Period is null)return false;
        // Match the lesson service lock order before checking and creating the batch.
        await LockLessonWorkspace(p,db,ct);
        if(!await AssignedClassLocked(p,db,request.Period.ClassKind,request.Period.ClassId,ct))return false;
        var workspace=Workspace(p);
        var prior=await db.Set<TeacherPeriodPlan>().AsNoTracking()
            .SingleOrDefaultAsync(x=>x.WorkspaceId==workspace&&x.Id==request.RequestId,ct);
        if(prior is not null)
        {
            // Validate the persisted receipt before allowing any idempotent replay.
            try
            {
                var old=JsonSerializer.Deserialize<TeacherPeriodPlanRequest>(prior.RequestJson);
                var receipt=JsonSerializer.Deserialize<TeacherPeriodPlanResponse>(prior.ResultJson);
                if(old?.Period is null||receipt?.CreatedLessonIds is null||old.ExpectedCandidates is null||
                    old.Period.ClassId!=request.Period.ClassId||old.Period.ClassKind!=request.Period.ClassKind)return false;
                var ids=receipt.CreatedLessonIds.Concat(old.ExpectedCandidates.SelectMany(x=>x.ExistingLessonIds))
                    .Distinct().ToArray();
                return await ScheduleLessonIdsVisible(p,db,ids,ct);
            }
            catch(JsonException){return false;}
        }
        var current=await preview.PreviewAsync(workspace,request.Period,ct);
        return await SchedulePreviewVisible(p,db,current,ct);
    }

    internal static async Task<bool> TopicCreate(ClaimsPrincipal p,PlatformDbContext db,
        TeacherClassTopicCreateRequest request,CancellationToken ct)
    {
        if(!await AssignedClassLocked(p,db,request.ClassKind,request.ClassId,ct))return false;
        var prior=await db.TeacherClassTopics.AsNoTracking().Where(t=>t.WorkspaceId==Workspace(p)&&t.RequestId==request.RequestId)
            .Select(t=>new{t.IndividualClassId,t.GroupClassId}).SingleOrDefaultAsync(ct);
        return prior is null||(prior.IndividualClassId==(request.ClassKind=="individual"?request.ClassId:(Guid?)null)
            &&prior.GroupClassId==(request.ClassKind=="group"?request.ClassId:(Guid?)null));
    }

    internal static async Task<bool> Topic(ClaimsPrincipal p,PlatformDbContext db,Guid topicId,CancellationToken ct)
    {
        var link=await db.TeacherClassTopics.AsNoTracking().Where(t=>t.WorkspaceId==Workspace(p)&&t.Id==topicId)
            .Select(t=>new{t.IndividualClassId,t.GroupClassId}).SingleOrDefaultAsync(ct);
        if(link is null||link.IndividualClassId.HasValue==link.GroupClassId.HasValue)return false;
        return await AssignedClassLocked(p,db,link.IndividualClassId.HasValue?"individual":"group",
            link.IndividualClassId??link.GroupClassId!.Value,ct);
    }

    internal static async Task<bool> TopicTask(ClaimsPrincipal p,PlatformDbContext db,TeacherTopicTaskRequest request,CancellationToken ct)
    {
        if(!await Topic(p,db,request.TopicId,ct))return false;
        var scope=new TeacherEducationalScope(p,db);
        var task=await scope.NativeTasks().Where(t=>t.Id==request.TaskId)
            .Select(t=>new{t.ProgramId}).SingleOrDefaultAsync(ct);
        if(task is null)return false;
        var workspace=Workspace(p);
        var prior=await db.TeacherTopicTaskLinks.AsNoTracking().Where(l=>l.WorkspaceId==workspace&&l.RequestId==request.RequestId)
            .Select(l=>new{l.TopicId,l.TaskId}).SingleOrDefaultAsync(ct);
        if(prior is not null&&(prior.TopicId!=request.TopicId||prior.TaskId!=request.TaskId))return false;
        // A template for an unrelated program must not become visible merely
        // because the teacher can edit a topic in another class.
        var pupils=scope.Pupils().Where(m=>m.ProgramId==task.ProgramId);
        return await scope.Topics().Where(t=>t.Id==request.TopicId).AnyAsync(t=>
            db.TeacherClasses.Any(c=>c.WorkspaceId==workspace&&c.Id==t.IndividualClassId&&
                pupils.Any(m=>m.Id==c.StudentMembershipId))||
            db.TeacherGroupEnrollments.Any(e=>e.WorkspaceId==workspace&&e.GroupClassId==t.GroupClassId&&
                e.IsApproved&&pupils.Any(m=>m.Id==e.MembershipId)),ct);
    }

    internal static Guid Workspace(ClaimsPrincipal p)=>Guid.Parse(p.FindFirstValue("workspace_id")!);

    private static async Task LockLessonWorkspace(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        var key="lesson-workspace:"+Workspace(p).ToString("N");
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
    }
    private static async Task<bool> Class(ClaimsPrincipal p,PlatformDbContext db,Guid? individual,Guid? group,CancellationToken ct)
    {
        if(individual.HasValue==group.HasValue)return false;
        var workspace=Workspace(p);
        if(individual is Guid i)
            await db.Database.ExecuteSqlInterpolatedAsync($"""SELECT 1 FROM platform."TeacherClasses" WHERE "WorkspaceId"={workspace} AND "Id"={i} FOR SHARE""",ct);
        else if(group is Guid g)
            await db.Database.ExecuteSqlInterpolatedAsync($"""SELECT 1 FROM platform."TeacherGroupClasses" WHERE "WorkspaceId"={workspace} AND "Id"={g} FOR SHARE""",ct);
        return await ClassResourceAccess.CanAccessAssignedAsync(p,"teacher",individual.HasValue?"individual":"group",
            individual??group!.Value,db,ct);
    }
    internal static async Task<bool> NewLesson(ClaimsPrincipal p,PlatformDbContext db,TeacherLessonWriteRequest request,CancellationToken ct)
    {
        await LockLessonWorkspace(p,db,ct);
        if(!await Class(p,db,request.IndividualClassId,request.GroupClassId,ct))return false;
        var workspace=Workspace(p);
        // A valid request must hold the actual eligible pupil rows too.
        // Leave malformed payload validation to the existing service.
        var members=request.Participants?.Select(x=>x.MembershipId).ToArray();
        if(members is {Length:>0 and <=100}&&members.All(x=>x!=Guid.Empty)&&members.Distinct().Count()==members.Length&&
            !await HttpWriteAuthorization.ParticipantsAsync(db,workspace,request.IndividualClassId,request.GroupClassId,members,ct))return false;
        var legacyId="api:"+request.RequestId.ToString("N");
        var prior=await db.Lessons.AsNoTracking().Where(l=>l.WorkspaceId==workspace&&l.LegacyLessonId==legacyId)
            .Select(l=>l.Id).SingleOrDefaultAsync(ct);
        return prior==Guid.Empty||await new TeacherEducationalScope(p,db).Lessons().AnyAsync(l=>l.Id==prior,ct);
    }
    internal static async Task<bool> ExistingLesson(ClaimsPrincipal p,PlatformDbContext db,Guid id,CancellationToken ct)
    {
        await LockLessonWorkspace(p,db,ct);
        var link=await db.Lessons.AsNoTracking().Where(l=>l.WorkspaceId==Workspace(p)&&l.Id==id)
            .Select(l=>new{l.IndividualClassId,l.GroupClassId}).SingleOrDefaultAsync(ct);
        if(link is null||link.IndividualClassId.HasValue==link.GroupClassId.HasValue||
            !await AssignedClassLocked(p,db,link.IndividualClassId.HasValue?"individual":"group",
                link.IndividualClassId??link.GroupClassId!.Value,ct))return false;
        // Hold the lesson key against new participant FK inserts and lock
        // current participant identities until the protected mutation commits.
        var workspace=Workspace(p);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            SELECT 1 FROM platform."Lessons" WHERE "WorkspaceId"={workspace} AND "Id"={id} FOR UPDATE
            """,ct);
        var members=await db.Database.SqlQuery<Guid>($"""
            SELECT "MembershipId" AS "Value" FROM platform."LessonParticipants"
            WHERE "WorkspaceId"={workspace} AND "LessonId"={id} ORDER BY "MembershipId" FOR SHARE
            """).ToArrayAsync(ct);
        return await HttpWriteAuthorization.ParticipantsAsync(db,workspace,link.IndividualClassId,link.GroupClassId,members,ct)&&
            await new TeacherEducationalScope(p,db).Lessons().AnyAsync(l=>l.Id==id,ct);
    }
    internal static async Task<bool> LessonTopics(ClaimsPrincipal p,PlatformDbContext db,TeacherLessonTopicRequest request,CancellationToken ct)
    {
        if(!await ExistingLesson(p,db,request.LessonId,ct))return false;
        var scope=new TeacherEducationalScope(p,db);
        var lesson=await scope.Lessons().Where(l=>l.Id==request.LessonId)
            .Select(l=>new{l.WorkspaceId,l.IndividualClassId,l.GroupClassId}).SingleAsync(ct);
        var topics=scope.Topics().Where(t=>t.IndividualClassId==lesson.IndividualClassId&&t.GroupClassId==lesson.GroupClassId);
        if(await db.TeacherLessonTopicLinks.AsNoTracking().AnyAsync(l=>l.WorkspaceId==lesson.WorkspaceId&&
            l.LessonId==request.LessonId&&!topics.Any(t=>t.Id==l.TopicId),ct))return false;
        return request.TopicIds is null||await topics.CountAsync(t=>request.TopicIds.Contains(t.Id),ct)==request.TopicIds.Distinct().Count();
    }

    internal static async Task<bool> Recording(ClaimsPrincipal p,PlatformDbContext db,Guid? id,RecordingWriteRequest request,CancellationToken ct)
    {
        if(!await ExistingLesson(p,db,request.LessonId,ct))return false;
        var workspace=Workspace(p);
        await TeacherMaterialManagement.LockAsync(db,workspace,ct);
        // Restricted editors cannot transfer recording access to a different
        // lesson's roster. Owner may still do so through the legacy route.
        var recordings=new TeacherEducationalScope(p,db).Recordings().Where(r=>r.LessonId==request.LessonId);
        if(id is Guid target&&!await recordings.AnyAsync(r=>r.Id==target,ct))return false;
        var kind=id.HasValue?"edit":"create";
        var prior=await db.LessonRecordingOperations.AsNoTracking().Where(o=>o.WorkspaceId==workspace&&
            o.RequestId==request.RequestId&&o.Kind==kind).Select(o=>(Guid?)o.RecordingId).SingleOrDefaultAsync(ct);
        return prior is null||((id is null||id==prior)&&await recordings.AnyAsync(r=>r.Id==prior,ct));
    }

    internal static async Task<bool> Assignment(ClaimsPrincipal p,PlatformDbContext db,AssignNativeTaskRequest request,CancellationToken ct)
    {
        // Match native service lock order: request first, then class/lesson.
        var workspace=Workspace(p);var key="native-homework:"+workspace.ToString("N")+":"+request.RequestId.ToString("N");
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
        if(!await Class(p,db,request.IndividualClassId,request.GroupClassId,ct))return false;
        var scope=new TeacherEducationalScope(p,db);
        if(request.LessonId is Guid lesson&&(!await ExistingLesson(p,db,lesson,ct)||
            !await scope.Lessons().AnyAsync(l=>l.Id==lesson&&
            l.IndividualClassId==request.IndividualClassId&&l.GroupClassId==request.GroupClassId,ct)))return false;
        var ids=request.MembershipIds?.Distinct().ToArray();
        if(ids is {Length:>0 and <=100}&&ids.All(x=>x!=Guid.Empty)&&
            !await HttpWriteAuthorization.ParticipantsAsync(db,workspace,request.IndividualClassId,request.GroupClassId,ids,ct))return false;
        if(!await scope.NativeTasks().AnyAsync(t=>t.Id==request.TaskId,ct))return false;
        return !await db.NativeHomeworkAssignments.AsNoTracking().AnyAsync(a=>a.WorkspaceId==workspace&&
            a.RequestId==request.RequestId&&!scope.NativeHomework().Any(x=>x.Id==a.Id),ct);
    }
}
