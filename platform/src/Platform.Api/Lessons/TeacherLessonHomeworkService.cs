using System.Data;
using System.Security.Claims;
using TestingHosting.Platform.IdentityAccess;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Lessons;

public sealed record TeacherLessonHomeworkRequest(
    TeacherLessonWriteRequest? Lesson, Guid? CatalogItemId, int? DeadlineHours, Guid? NativeTaskId = null);

public sealed record TeacherLessonHomeworkResponse(
    TeacherLessonWriteResponse Lesson, TeacherAssignHomeworkResponse? Homework, Guid[]? NativeAssignmentIds = null);

public enum TeacherLessonHomeworkStatus { Created, Duplicate, Conflict, NotFound, InvalidRequest }

public sealed record TeacherLessonHomeworkResult(
    TeacherLessonHomeworkStatus Status, TeacherLessonHomeworkResponse? Response = null,
    Dictionary<string, string[]>? Errors = null);

public sealed class TeacherLessonHomeworkService(
    PlatformDbContext db, TeacherLessonService lessons, TeacherHomeworkAssignmentService homework, NativeHomeworkService native)
{
    public async Task<TeacherLessonHomeworkResult> SaveAsync(
        Guid workspaceId, TeacherLessonHomeworkRequest request, CancellationToken cancellationToken)
    {
        if (request.NativeTaskId.HasValue)
            return Invalid("nativeTaskId", "Use an explicitly scoped native assignment.");
        if (request.Lesson is null)
            return Invalid("lesson", "Lesson is required.");
        if (request.CatalogItemId is null && request.DeadlineHours is not null)
            return Invalid("deadlineHours", "DeadlineHours requires a catalog item.");

        var lessonRequest = request.Lesson;
        await using var transaction = await db.Database.BeginTransactionAsync(
            IsolationLevel.ReadCommitted, cancellationToken);
        var workspaceKey = "lesson-workspace:" + workspaceId.ToString("N");
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({workspaceKey}, 0))", cancellationToken);
        var lockKey = workspaceId.ToString("N") + ":" + lessonRequest.RequestId.ToString("N");
        await db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({lockKey}, 0))", cancellationToken);

        var savedLesson = await lessons.SaveAsync(workspaceId, lessonRequest, cancellationToken);
        if (savedLesson.Status == TeacherLessonWriteStatus.InvalidRequest)
            return new(TeacherLessonHomeworkStatus.InvalidRequest, Errors: savedLesson.Errors);
        if (savedLesson.Status == TeacherLessonWriteStatus.MembershipNotFound)
            return new(TeacherLessonHomeworkStatus.NotFound);
        if (savedLesson.Status == TeacherLessonWriteStatus.Conflict)
            return new(TeacherLessonHomeworkStatus.Conflict);

        if (request.CatalogItemId is null)
        {
            var prefix = "api:" + lessonRequest.RequestId.ToString("N") + ":";
            if (await db.HomeworkAssignments.AsNoTracking().AnyAsync(x =>
                x.WorkspaceId == workspaceId && x.AssignmentRecordId.StartsWith(prefix), cancellationToken))
                return new(TeacherLessonHomeworkStatus.Conflict);

            if (savedLesson.Status == TeacherLessonWriteStatus.Created)
                await transaction.CommitAsync(cancellationToken);
            return new(savedLesson.Status == TeacherLessonWriteStatus.Created
                ? TeacherLessonHomeworkStatus.Created : TeacherLessonHomeworkStatus.Duplicate,
                new(savedLesson.Response!, null));
        }

        var assignment = new TeacherAssignHomeworkRequest(
            lessonRequest.RequestId, request.CatalogItemId.Value, lessonRequest.LessonAt,
            request.DeadlineHours ?? 0,
            lessonRequest.Participants?.Select(x => x.MembershipId).ToList());
        var savedHomework = await homework.AssignInTransactionAsync(
            workspaceId, assignment, cancellationToken);
        if (savedHomework.Status == TeacherAssignHomeworkStatus.InvalidRequest)
            return new(TeacherLessonHomeworkStatus.InvalidRequest, Errors: savedHomework.Errors);
        if (savedHomework.Status == TeacherAssignHomeworkStatus.NotFound)
            return new(TeacherLessonHomeworkStatus.NotFound);
        if (savedHomework.Status == TeacherAssignHomeworkStatus.Conflict ||
            (savedLesson.Status == TeacherLessonWriteStatus.Created) !=
            (savedHomework.Status == TeacherAssignHomeworkStatus.Created))
            return new(TeacherLessonHomeworkStatus.Conflict);

        if (savedLesson.Status == TeacherLessonWriteStatus.Created)
            await transaction.CommitAsync(cancellationToken);
        return new(savedLesson.Status == TeacherLessonWriteStatus.Created
            ? TeacherLessonHomeworkStatus.Created : TeacherLessonHomeworkStatus.Duplicate,
            new(savedLesson.Response!, savedHomework.Response));
    }

    // Caller owns the grant/session fence and transaction. The old catalog has
    // no authoritative class share, so it remains owner-only. Native homework
    // stores the exact class, lesson and participants, not an inferred link.
    internal async Task<TeacherLessonHomeworkResult> SaveAssignedAsync(ClaimsPrincipal p,
        TeacherLessonHomeworkRequest request,CancellationToken ct)
    {
        if(request.Lesson is null)return Invalid("lesson","Lesson is required.");
        if(request.CatalogItemId.HasValue)return new(TeacherLessonHomeworkStatus.NotFound);
        if(request.NativeTaskId is null && request.DeadlineHours.HasValue)
            return Invalid("deadlineHours","Deadline requires a native task.");
        var lesson=request.Lesson;
        var workspace=TeacherOperationalMutations.Workspace(p);
        if(!await TeacherOperationalMutations.NewLesson(p,db,lesson,ct))return new(TeacherLessonHomeworkStatus.NotFound);
        var legacyLock=workspace.ToString("N")+":"+lesson.RequestId.ToString("N");
        var nativeLock="native-homework:"+legacyLock;
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({legacyLock},0))",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({nativeLock},0))",ct);
        var prefix="api:"+lesson.RequestId.ToString("N")+":";
        if(await db.HomeworkAssignments.AsNoTracking().AnyAsync(x=>x.WorkspaceId==workspace&&x.AssignmentRecordId.StartsWith(prefix),ct))
            return new(TeacherLessonHomeworkStatus.NotFound);
        var prior=await db.NativeHomeworkAssignments.AsNoTracking()
            .Where(x=>x.WorkspaceId==workspace&&x.RequestId==lesson.RequestId).ToListAsync(ct);
        if(prior.Count>0&&(request.NativeTaskId is null||
            prior.Any(x=>x.TaskId!=request.NativeTaskId)))return new(TeacherLessonHomeworkStatus.NotFound);
        var saved=await lessons.SaveAsync(workspace,lesson,ct);
        if(saved.Status==TeacherLessonWriteStatus.InvalidRequest)return new(TeacherLessonHomeworkStatus.InvalidRequest,Errors:saved.Errors);
        if(saved.Status==TeacherLessonWriteStatus.MembershipNotFound)return new(TeacherLessonHomeworkStatus.NotFound);
        if(saved.Status==TeacherLessonWriteStatus.Conflict)return new(TeacherLessonHomeworkStatus.Conflict);
        var created=saved.Status==TeacherLessonWriteStatus.Created;
        Guid[]? ids=null;
        if(request.NativeTaskId is Guid task)
        {
            var assignment=new AssignNativeTaskRequest(lesson.RequestId,task,
                lesson.Participants?.Select(x=>x.MembershipId).ToArray(),request.DeadlineHours??0,
                lesson.GroupClassId,lesson.IndividualClassId,saved.Response!.LessonId);
            if(!await TeacherOperationalMutations.Assignment(p,db,assignment,ct))
                return new(TeacherLessonHomeworkStatus.NotFound);
            var (status,value)=await native.AssignAsync(workspace,assignment,ct);
            if(status==400)return Invalid("homework","Invalid native assignment.");
            if(status==404)return new(TeacherLessonHomeworkStatus.NotFound);
            if(status is not (200 or 201)||(status==201)!=created)return new(TeacherLessonHomeworkStatus.Conflict);
            ids=(Guid[])value!;
        }
        return new(created?TeacherLessonHomeworkStatus.Created:TeacherLessonHomeworkStatus.Duplicate,
            new(saved.Response!,null,ids));
    }

    private static TeacherLessonHomeworkResult Invalid(string field, string message) =>
        new(TeacherLessonHomeworkStatus.InvalidRequest, Errors: new() { [field] = [message] });
}
