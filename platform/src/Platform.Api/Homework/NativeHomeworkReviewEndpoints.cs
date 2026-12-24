using System.Security.Claims;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.AI;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Homework;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record HomeworkRubricPublishInput([property:JsonRequired] Guid RequestId,
    [property:JsonRequired] int ExpectedVersion,[property:JsonRequired] NumericHomeworkRubric? Rubric);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
internal sealed record HomeworkEvaluationInput([property:JsonRequired] Guid OperationId);

internal static class NativeHomeworkReviewEndpoints
{
    private static IResult Error(int status,string code)=>Results.Json(new { code },statusCode:status);

    internal static void Map(WebApplication app)
    {
        var root=app.MapGroup("/api/v1/teacher/homework/native").RequireAuthorization("teacher")
            .WithMetadata(RestrictedAccessPilot.Covered)
            .RequireCors("studio-browser")
            .AddEndpointFilter(async(context,next)=>{
                context.HttpContext.Response.Headers.CacheControl="no-store";
                return await next(context);
            });
        root.MapGet("/tasks/{taskId:guid}/rubrics",List);
        root.MapGet("/tasks/{taskId:guid}/rubrics/{version:int:min(1)}",Detail);
        root.MapPost("/tasks/{taskId:guid}/rubrics",Publish).WithMetadata(new RequestSizeLimitAttribute(2048)).RequireRateLimiting("sa11-ai-writes");
        root.MapGet("/assignments/{id:guid}/review",Review);
        root.MapPost("/assignments/{id:guid}/evaluation",Evaluate).WithMetadata(new RequestSizeLimitAttribute(1024)).RequireRateLimiting("sa11-ai-writes");
        root.MapPost("/assignments/{id:guid}/evaluation/{requestId:guid}/cancel",Cancel).RequireRateLimiting("sa11-ai-writes");
    }

    private static async Task<IResult> List(Guid taskId,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        var task=await NativeHomeworkRubricStore.VisibleTask(db,p,taskId,ct);
        if(task is null)return Error(404,"not_found");
        var w=TeacherOperationalMutations.Workspace(p);
        var rows=await NativeHomeworkRubricStore.Versions(db,w,task,ct);
        return Results.Ok(new { canPublish=await NativeHomeworkRubricStore.CanPublish(db,p,task,false,ct),
            items=rows.Select(r=>r.Metadata()),latestVersion=rows.FirstOrDefault()?.Version??0 });
    }

    private static async Task<IResult> Detail(Guid taskId,int version,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        var task=await NativeHomeworkRubricStore.VisibleTask(db,p,taskId,ct);
        if(task is null||!await NativeHomeworkRubricStore.CanPublish(db,p,task,false,ct))return Error(404,"not_found");
        var row=await NativeHomeworkRubricStore.Version(db,TeacherOperationalMutations.Workspace(p),task.Id,task.ProgramId,version,ct);
        return row is null?Error(404,"not_found"):!row.Valid()?Error(503,"evaluation_unavailable"):Results.Ok(row.Detail());
    }

    private static async Task<IResult> Publish(Guid taskId,HomeworkRubricPublishInput input,ClaimsPrincipal p,
        PlatformDbContext db,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(taskId==Guid.Empty||input.RequestId==Guid.Empty||input.ExpectedVersion<0||
            input.ExpectedVersion>NativeHomeworkRubricStore.VersionLimit||
            !NumericHomeworkEvaluator.TryNormalizeRubric(input.Rubric,out var rubric))
            return Error(400,"invalid_request");
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        if(!await NativeHomeworkRubricStore.BeginTeacherWrite(db,p,authorization,clock,ct))return Results.Forbid();
        var w=TeacherOperationalMutations.Workspace(p);
        var task=await NativeHomeworkRubricStore.VisibleTask(db,p,taskId,ct);
        if(task is null||!await NativeHomeworkRubricStore.LockTask(db,w,task,ct)||
            !await NativeHomeworkRubricStore.CanPublish(db,p,task,true,ct))return Error(404,"not_found");
        var rows=await NativeHomeworkRubricStore.Versions(db,w,task,ct);
        var prior=rows.FirstOrDefault(r=>r.RequestId==input.RequestId);
        if(prior is not null)
        {
            if(!prior.Valid()||prior.Version!=input.ExpectedVersion+1||prior.Rubric!=rubric)
                return Error(409,"rubric_request_conflict");
            await tx.CommitAsync(ct);
            return Results.Ok(prior.Detail());
        }
        var latest=rows.FirstOrDefault()?.Version??0;
        if(latest!=input.ExpectedVersion||latest==NativeHomeworkRubricStore.VersionLimit)
            return Error(409,"rubric_version_conflict");
        var member=Guid.Parse(p.FindFirstValue("membership_id")!);
        if(await NativeHomeworkRubricStore.CreateVersion(db,w,task,latest+1,input.RequestId,member,rubric,clock.GetUtcNow(),ct)!=1)
            throw new InvalidOperationException("Homework rubric did not create exactly one version.");
        var created=await NativeHomeworkRubricStore.Version(db,w,task.Id,task.ProgramId,latest+1,ct);
        if(created is null||!created.Valid())throw new InvalidOperationException("Homework rubric receipt missing.");
        await tx.CommitAsync(ct);
        return Results.Json(created.Detail(),statusCode:201);
    }

    // Canonical existing assignment route with an optional explicit rubric.
    // The old unpinned route retains its original behavior. New pinned writes
    // use concrete scope even for staff in a legacy workspace.
    internal static async Task<IResult> AssignPinned(AssignNativeTaskRequest input,ClaimsPrincipal p,
        NativeHomeworkService homework,PlatformDbContext db,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(input.RubricVersion is not (>=1 and <=NativeHomeworkRubricStore.VersionLimit))
            return Error(400,"invalid_request");
        var members=input.MembershipIds?.Distinct().ToArray()??[];
        if(input.RequestId==Guid.Empty||input.TaskId==Guid.Empty||members.Length is <1 or >100||
            members.Any(m=>m==Guid.Empty)||input.DeadlineHours is not (24 or 48 or 72))
            return Error(400,"invalid_request");
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        if(!await NativeHomeworkRubricStore.BeginTeacherWrite(db,p,authorization,clock,ct))return Results.Forbid();
        var w=TeacherOperationalMutations.Workspace(p);
        await NativeHomeworkRubricStore.LockNativeRequest(db,w,input.RequestId,ct);
        if(await NativeHomeworkRubricStore.VisibleTask(db,p,input.TaskId,ct) is not {} task||
            !await NativeHomeworkRubricStore.LockContext(db,p,input.IndividualClassId,input.GroupClassId,input.LessonId,members,clock,ct))
            return Error(404,"not_found");
        var scoped=new TeacherEducationalScope(p,db).NativeHomework();
        if(await db.NativeHomeworkAssignments.AsNoTracking().AnyAsync(a=>a.WorkspaceId==w&&a.RequestId==input.RequestId&&
            !scoped.Any(x=>x.Id==a.Id),ct))return Error(404,"not_found");
        var version=await NativeHomeworkRubricStore.Version(db,w,task.Id,task.ProgramId,input.RubricVersion.Value,ct);
        if(version is null||!version.Valid())return Error(404,"rubric_version_unavailable");
        var result=await homework.AssignRubricAsync(w,input,ct);
        if(result.Status is >=200 and <300)await tx.CommitAsync(ct);
        return result.Value is null?Results.StatusCode(result.Status):Results.Json(result.Value,statusCode:result.Status);
    }

    private static async Task<IResult> Review(Guid id,ClaimsPrincipal p,PlatformDbContext db,IConfiguration config,
        IWebHostEnvironment environment,CancellationToken ct)
    {
        var row=await NativeHomeworkRubricStore.ReadScoped(db,p,id,ct);
        if(row is null)return Error(404,"not_found");
        var w=TeacherOperationalMutations.Workspace(p);
        var pin=await NativeHomeworkRubricStore.Pin(db,w,row.Id,ct);
        if(pin is not null&&!pin.Valid())return Error(503,"evaluation_unavailable");
        var request=await NativeHomeworkReviewStore.ReadRequest(db,w,row,pin,ct);
        var status=row.GradedAt.HasValue?"graded":row.SubmissionId is null?"unsubmitted":pin is null||string.IsNullOrWhiteSpace(row.Answer)?"manual_only":
            request is null?"ready":request.State=="ready"?"evaluated":request.State;
        return Results.Ok(new { assignmentId=row.Id,submissionId=row.SubmissionId,rubricVersion=pin?.Version,
            rubric=pin?.Rubric,status,available=AiGatewayModule.Enabled(config,environment)&&(await WorkspaceAiFeatures.ReadAsync(db,w,ct)).HomeworkEnabled,request,
            decision=await NativeHomeworkReviewStore.Decision(db,w,row.Id,ct) });
    }

    private static async Task<IResult> Evaluate(Guid id,HomeworkEvaluationInput input,ClaimsPrincipal p,
        PlatformDbContext db,IAuthorizationService authorization,IConfiguration config,IWebHostEnvironment environment,
        TimeProvider clock,CancellationToken ct)
    {
        if(id==Guid.Empty||input.OperationId==Guid.Empty)return Error(400,"invalid_request");
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        if(!await NativeHomeworkRubricStore.BeginTeacherWrite(db,p,authorization,clock,ct))return Results.Forbid();
        var w=TeacherOperationalMutations.Workspace(p);
        await NativeHomeworkRubricStore.LockNativeRequest(db,w,id,ct);
        var row=await NativeHomeworkRubricStore.LockScoped(db,p,id,clock,ct);
        if(row is null)return Error(404,"not_found");
        var pin=await NativeHomeworkRubricStore.Pin(db,w,id,ct);
        if(pin is null||!pin.Valid())return Error(409,"rubric_version_unavailable");
        if(row.SubmissionId is not Guid submission||row.SubmittedAt is null)
            return Error(409,"submission_required");
        if(string.IsNullOrWhiteSpace(row.Answer))return Error(409,"manual_review_required");
        if(await NativeHomeworkReviewStore.ReadRequest(db,w,row,pin,ct) is {} prior)
        {
            if(!await AiGradeQueue.OperationMatchesAsync(NativeHomeworkRubricStore.Transaction(db),w,input.OperationId,id,submission,ct))
                return Error(409,"evaluation_conflict");
            // Existing immutable snapshot remains queryable after cancellation,
            // grading, a disabled worker or an uncertain create response.
            await tx.CommitAsync(ct);
            return Results.Ok(new {requestId=prior.Id,code=(string?)null});
        }
        if(row.GradedAt.HasValue)return Error(409,"already_graded");
        if(!AiGatewayModule.Enabled(config,environment))return Error(503,"evaluation_unavailable");
        var result=await AiGradeQueue.EnqueueInTransactionAsync(NativeHomeworkRubricStore.Transaction(db),w,input.OperationId,
            id,submission,pin.Version,pin.Rubric,row.Answer,ct);
        if(result.Status is not (200 or 202)||result.RequestId is not Guid requestId)
            return Error(result.Status,result.Code??"evaluation_conflict");
        var member=Guid.Parse(p.FindFirstValue("membership_id")!);
        if(await NativeHomeworkReviewStore.BindRequest(db,w,id,submission,requestId,pin.Version,member,ct)!=1)
            throw new InvalidOperationException("Homework evaluation could not bind a unique request.");
        await tx.CommitAsync(ct);
        return Results.Json(new {requestId,code=(string?)null},statusCode:result.Status);
    }

    private static async Task<IResult> Cancel(Guid id,Guid requestId,ClaimsPrincipal p,PlatformDbContext db,
        IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(id==Guid.Empty||requestId==Guid.Empty)return Error(400,"invalid_request");
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        if(!await NativeHomeworkRubricStore.BeginTeacherWrite(db,p,authorization,clock,ct))return Results.Forbid();
        var w=TeacherOperationalMutations.Workspace(p);
        await NativeHomeworkRubricStore.LockNativeRequest(db,w,id,ct);
        var row=await NativeHomeworkRubricStore.LockScoped(db,p,id,clock,ct);
        if(row?.SubmissionId is not Guid submission)return Error(404,"not_found");
        if(await NativeHomeworkReviewStore.RequestId(db,w,id,submission,ct)!=requestId)return Error(404,"not_found");
        if(!await AiGradeQueue.CancelInTransactionAsync(NativeHomeworkRubricStore.Transaction(db),w,requestId,id,submission,ct))
            return Error(409,"evaluation_conflict");
        await tx.CommitAsync(ct);
        return Results.Ok(new {id=requestId,state="cancelled"});
    }
}
