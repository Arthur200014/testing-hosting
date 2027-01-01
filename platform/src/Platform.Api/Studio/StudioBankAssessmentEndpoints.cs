using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Studio;

internal static class StudioBankAssessmentEndpoints
{
    private const int BodyLimit=64*1024, CancelBodyLimit=2048;
    private static readonly JsonSerializerOptions Wire=new(JsonSerializerDefaults.Web){UnmappedMemberHandling=JsonUnmappedMemberHandling.Disallow,
        PropertyNameCaseInsensitive=false,AllowDuplicateProperties=false,MaxDepth=8,NumberHandling=JsonNumberHandling.Strict};
    internal sealed record RequestedPin([property:JsonRequired]Guid TaskId,[property:JsonRequired]int Revision,[property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)]Guid? PlacementId=null);
    internal sealed record CreateInput([property:JsonRequired]bool Reviewed,[property:JsonRequired]RequestedPin?[]? Pins);
    internal sealed record SubmittedAnswer([property:JsonRequired]Guid ItemId,string? Answer);
    internal sealed record SubmitInput([property:JsonRequired]Guid OperationId,[property:JsonRequired]SubmittedAnswer?[]? Answers);
    internal sealed record CancelInput([property:JsonRequired]Guid OperationId,[property:JsonRequired]string? Reason);
    private static IResult Error(int status,string code)=>Results.Json(new{code},statusCode:status);
    private static IResult Absent()=>Results.NotFound();
    private static IResult Broken()=>Error(409,"pinned_bank_unavailable");
    internal static bool GateEnabled(string environment,bool explicitlyEnabled)=>explicitlyEnabled&&
        !string.Equals(environment,Environments.Production,StringComparison.OrdinalIgnoreCase);
    // Candidate/isolated lane only until explicit separate production review.
    // Study guards remain active for existing rows even when the endpoint is off.
    internal static void Map(RouteGroupBuilder teachers,RouteGroupBuilder students)
    {
        async ValueTask<object?> Enabled(EndpointFilterInvocationContext context,EndpointFilterDelegate next,bool cleanupOnly=false)
        {
            var services=context.HttpContext.RequestServices;var configuration=services.GetRequiredService<IConfiguration>();
            var enabled=configuration.GetValue<bool>("Studio:BankAssessmentEnabled")||
                cleanupOnly&&configuration.GetValue<bool>("Studio:BankAssessmentCancellationEnabled");
            if(!GateEnabled(services.GetRequiredService<IHostEnvironment>().EnvironmentName,enabled))
                return Error(404,"bank_assessment_unavailable");
            if(await PracticeRevealGuard.Schema(services.GetRequiredService<PlatformDbContext>(),context.HttpContext.RequestAborted)!=PracticeRevealGuard.BankSchema.Ready)
                return Error(503,"bank_assessment_schema_unavailable");
            return await next(context);
        }
        var teacher=teachers.MapGroup("/{id:guid}/bank-assessment").AddEndpointFilter((context,next)=>Enabled(context,next));
        teacher.MapPut("",Create).WithMetadata(new RequestSizeLimitAttribute(BodyLimit)).RequireRateLimiting("sa10-studio-writes");
        teacher.MapGet("",TeacherRead);
        // The separate cleanup flag enables this exact mutation only; it does
        // not permit an activation, read, student submission or production use.
        teachers.MapPost("/{id:guid}/bank-assessment/cancel",Cancel)
            .AddEndpointFilter((context,next)=>Enabled(context,next,true))
            .WithMetadata(new RequestSizeLimitAttribute(CancelBodyLimit)).RequireRateLimiting("sa10-studio-writes");
        var student=students.MapGroup("/{id:guid}/bank-assessment").AddEndpointFilter((context,next)=>Enabled(context,next));
        student.MapGet("",StudentRead);
        student.MapPost("/submit",Submit).WithMetadata(new RequestSizeLimitAttribute(BodyLimit)).RequireRateLimiting("sa10-studio-writes");
    }

    private static bool Valid(CreateInput? input)=>input is {Reviewed:true,Pins:{Length:>0 and <=StudioBankAssessmentStore.MaximumItems}}&&
        input.Pins.All(p=>p is {TaskId:var id,Revision:>0,PlacementId:null}&&id!=Guid.Empty)&&input.Pins.Select(p=>p!.TaskId).Distinct().Count()==input.Pins.Length;
    private static bool Valid(SubmitInput? input)=>input is {OperationId:var op,Answers:{Length:<=StudioBankAssessmentStore.MaximumItems}}&&op!=Guid.Empty&&
        input.Answers.All(a=>a is {ItemId:var id}&&id!=Guid.Empty&&(a.Answer is null||a.Answer.Length<=StructuredHomeworkScoring.ManualAnswerLimit))&&
        input.Answers.Select(a=>a!.ItemId).Distinct().Count()==input.Answers.Length;
    internal static bool ValidCancellation(CancelInput? input)=>input is {OperationId:var op,Reason:var reason}&&op!=Guid.Empty&&
        CancellationReason(reason);
    private static bool CancellationReason(string? reason)=>reason is "assignment_withdrawn" or "class_changed" or "duplicate" or "other";
    private static string Digest(object value)=>StudioLessonDefinition.Hash(StudioDocument.CanonicalPracticeBankJson(JsonSerializer.SerializeToElement(value,Wire)));

    private static bool Student(ClaimsPrincipal p,out Guid w,out Guid member,out Guid student)
    {
        w=member=student=Guid.Empty;
        return p.FindFirstValue("role")=="student"&&Guid.TryParse(p.FindFirstValue("workspace_id"),out w)&&w!=Guid.Empty&&
            Guid.TryParse(p.FindFirstValue("membership_id"),out member)&&member!=Guid.Empty&&Guid.TryParse(p.FindFirstValue("sub"),out student)&&student!=Guid.Empty;
    }
    private static async Task<bool> LockTeacher(ClaimsPrincipal p,StudioTeacher teacher,StudioPersonalStore.AssignmentRow a,
        PlatformDbContext db,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        var connection=(NpgsqlConnection)db.Database.GetDbConnection();var pg=(NpgsqlTransaction)db.Database.CurrentTransaction!.GetDbTransaction();
        try
        {
            if(!teacher.Owner)await RestrictedTeacherClassWrite.RequireAsync(connection,pg,
                RestrictedTeacherClassWrite.FromClaims(p,teacher.Workspace,a.ClassId,a.ClassKind),clock,ct);
            else
            {
                if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock))return false;
                await RestrictedTeacherClassWrite.LockClassAsync(connection,pg,teacher.Workspace,a.ClassId,a.ClassKind,ct);
            }
            await RestrictedTeacherClassWrite.RequireParticipantsAsync(connection,pg,teacher.Workspace,a.ClassId,a.ClassKind,[a.RecipientMembershipId],ct);
            return await StudioPersonalStore.LockAssignment(db,teacher.Workspace,a,ct);
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return false;}
    }
    private static async Task<bool> LockTeacherCancellation(ClaimsPrincipal p,StudioTeacher teacher,StudioPersonalStore.AssignmentRow a,
        PlatformDbContext db,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        var connection=(NpgsqlConnection)db.Database.GetDbConnection();var pg=(NpgsqlTransaction)db.Database.CurrentTransaction!.GetDbTransaction();
        try
        {
            if(!teacher.Owner)
                // Current restricted class grant and teacher session still
                // required. A revoked recipient is NOT a reason to strand.
                await RestrictedTeacherClassWrite.RequireAsync(connection,pg,
                    RestrictedTeacherClassWrite.FromClaims(p,teacher.Workspace,a.ClassId,a.ClassKind),clock,ct);
            else
            {
                if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock,"workspace-owner"))return false;
                // Owner can release an exact historical pending assignment even
                // after the class is archived. Lock the row, no roster/content read.
                var rows=a.ClassKind=="individual"?await db.Database.SqlQuery<int>($"""
                    SELECT 1 AS "Value" FROM platform."TeacherClasses" WHERE "WorkspaceId"={teacher.Workspace} AND "Id"={a.ClassId} FOR SHARE
                    """).ToListAsync(ct):await db.Database.SqlQuery<int>($"""
                    SELECT 1 AS "Value" FROM platform."TeacherGroupClasses" WHERE "WorkspaceId"={teacher.Workspace} AND "Id"={a.ClassId} FOR SHARE
                    """).ToListAsync(ct);
                if(rows.Count!=1)return false;
            }
            return await StudioPersonalStore.LockAssignment(db,teacher.Workspace,a,ct);
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return false;}
    }

    private static async Task<bool> LockStudent(PlatformDbContext db,Guid w,StudioPersonalStore.AssignmentRow a,CancellationToken ct)
    {
        var connection=(NpgsqlConnection)db.Database.GetDbConnection();var pg=(NpgsqlTransaction)db.Database.CurrentTransaction!.GetDbTransaction();
        try
        {
            await RestrictedTeacherClassWrite.LockClassAsync(connection,pg,w,a.ClassId,a.ClassKind,ct);
            await RestrictedTeacherClassWrite.RequireParticipantsAsync(connection,pg,w,a.ClassId,a.ClassKind,[a.RecipientMembershipId],ct);
            return await StudioPersonalStore.LockAssignment(db,w,a,ct);
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return false;}
    }

    private static async Task<IResult> Create(Guid id,HttpRequest http,ClaimsPrincipal p,PlatformDbContext db,
        IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(StudioTeacher.FromClaims(p) is not {} teacher)return Results.Forbid();
        var read=await Body<CreateInput>(http,ct);if(read.Error is {} error)return error;
        if(id==Guid.Empty||!Valid(read.Value))return Error(400,"invalid_request");
        var request=read.Value!;var digest=Digest(request);var actor=new PracticeActor(teacher.Workspace,teacher.Membership,"teacher");
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var assignment=await StudioPersonalStore.ReadTeacher(db,teacher,id,ct);
        if(assignment is null||!await LockTeacher(p,teacher,assignment,db,authorization,clock,ct))return Absent();
        await PracticeRevealGuard.LockAssessment(db,teacher.Workspace,assignment.RecipientMembershipId,ct);
        var existing=await StudioBankAssessmentStore.Read(db,teacher.Workspace,assignment,ct);
        if(existing is not null)
            return existing.CancelledAt.HasValue?Error(409,"bank_assessment_cancelled"):
                existing.RequestDigest==digest?await View(db,actor,assignment,existing,true,clock,ct):Error(409,"bank_assessment_conflict");
        if(await StudioPersonalStore.ReadAttempt(db,teacher.Workspace,assignment,ct) is {SubmittedAt:not null})return Error(409,"lesson_already_submitted");
        var version=await StudioLessonStore.ReadVersion(db,teacher,assignment.StudioLessonId,assignment.Version,ct);
        if(version is null)return Absent();
        if(await StudioSchemaReadiness.Provenance(db,ct)!=StudioSchemaReadiness.State.Ready)
            return Error(503,"composition_schema_unavailable");
        var receipt=await StudioCompositionProvenanceStore.Read(db,teacher,assignment.StudioLessonId,version.SourceDraftRevision,ct);
        if(receipt is null||!receipt.MatchesDocument(version.Json))return Error(409,"reviewed_bank_pins_required");
        var sourcePins=receipt.Pins();var now=clock.GetUtcNow();var learner=new PracticeActor(teacher.Workspace,assignment.RecipientMembershipId,"student");
        if(!await PracticeCatalogSuppression.IsSelectable(db,teacher.Workspace,request.Pins!.Select(x=>x!.TaskId),ct,fenceWrite:true))return Error(409,"reviewed_bank_pins_required");
        List<StudioBankAssessmentStore.Resolved> resolved=[];
        foreach(var requested in request.Pins!)
        {
            var pin=requested!;
            // No hidden promotion of display-only tasks; explicit reviewed activation
            // is required and restricted to the exact published source receipt.
            var item=await StudioBankAssessmentStore.Resolve(db,actor,pin.TaskId,pin.Revision,Guid.NewGuid(),resolved.Count+1,ct);
            if(item is null||!sourcePins.Any(x=>x.Kind=="practice-task"&&x.SourceId==pin.TaskId&&x.Revision==pin.Revision&&
                x.Grading=="native-practice"&&x.Sha256==item.Item.StatementSha256))return Error(409,"reviewed_bank_pins_required");
            if(await PracticeRevealGuard.TaskProtected(db,learner,pin.TaskId,now,ct))return Error(409,"bank_task_already_protected");
            resolved.Add(item);
        }
        if(await StudioBankAssessmentStore.Insert(db,teacher,assignment,digest,now,ct)!=1)throw new InvalidOperationException("Bank assessment insert failed.");
        foreach(var item in resolved)if(await StudioBankAssessmentStore.InsertItem(db,teacher.Workspace,id,item.Item,ct)!=1)
            throw new InvalidOperationException("Bank assessment pin insert failed.");
        var response=await View(db,actor,assignment,new(id,digest,now,null,null,null),true,clock,ct);
        if(response is not IStatusCodeHttpResult {StatusCode:200})return response;
        await tx.CommitAsync(ct);return response;
    }

    private static async Task<IResult> TeacherRead(Guid id,ClaimsPrincipal p,PlatformDbContext db,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(StudioTeacher.FromClaims(p) is not {} teacher)return Results.Forbid();
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var a=await StudioPersonalStore.ReadTeacher(db,teacher,id,ct);
        if(a is null||!await LockTeacher(p,teacher,a,db,authorization,clock,ct))return Absent();
        var h=await StudioBankAssessmentStore.Read(db,teacher.Workspace,a,ct);
        if(h is null)return await StudioPersonalStore.ReadAttempt(db,teacher.Workspace,a,ct) is {SubmittedAt:not null}
            ?Error(409,"lesson_already_submitted"):Error(404,"bank_assessment_not_activated");
        return await View(db,new(teacher.Workspace,teacher.Membership,"teacher"),a,h,true,clock,ct);
    }

    private static async Task<IResult> Cancel(Guid id,HttpRequest http,ClaimsPrincipal p,PlatformDbContext db,
        IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(StudioTeacher.FromClaims(p) is not {} teacher)return Results.Forbid();
        var read=await Body<CancelInput>(http,ct,CancelBodyLimit);if(read.Error is {} e)return e;
        if(id==Guid.Empty||!ValidCancellation(read.Value))return Error(400,"invalid_request");
        var input=read.Value!;
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var a=await StudioPersonalStore.ReadTeacher(db,teacher,id,ct);
        if(a is null||!await LockTeacherCancellation(p,teacher,a,db,authorization,clock,ct))return Absent();
        await PracticeRevealGuard.LockAssessment(db,teacher.Workspace,a.RecipientMembershipId,ct);
        var header=await StudioBankAssessmentStore.Read(db,teacher.Workspace,a,ct);
        if(header is null)return Absent();
        if(header.SubmittedAt.HasValue)return Error(409,"already_submitted");
        if(await StudioBankAssessmentStore.HasAnswers(db,teacher.Workspace,id,ct))return Broken();
        if(header.CancelledAt.HasValue)
            return header.CancellationOperationId==input.OperationId&&header.CancelledByMembershipId==teacher.Membership&&
                header.CancellationReason==input.Reason?CancellationView(header,true):Error(409,"cancellation_conflict");
        var now=clock.GetUtcNow();
        if(await StudioBankAssessmentStore.Cancel(db,teacher,id,input.OperationId,input.Reason!,now,ct)!=1)
            throw new InvalidOperationException("Bank assessment cancellation failed.");
        // Return the committed database timestamp representation on first
        // response as well as retry (PostgreSQL may truncate sub-microsecond ticks).
        var stored=await StudioBankAssessmentStore.Read(db,teacher.Workspace,a,ct);
        if(stored is null||stored.CancellationOperationId!=input.OperationId||stored.CancelledByMembershipId!=teacher.Membership||
            stored.CancellationReason!=input.Reason)return Broken();
        var response=CancellationView(stored,true);
        if(response is not IStatusCodeHttpResult {StatusCode:200})return response;
        await tx.CommitAsync(ct);return response;
    }

    private static IResult CancellationView(StudioBankAssessmentStore.Header header,bool teacher)
    {
        if(header.CancelledAt is null||header.SubmittedAt is not null||header.CancellationOperationId is not Guid op||op==Guid.Empty||
            header.CancelledByMembershipId is not Guid actor||actor==Guid.Empty||!CancellationReason(header.CancellationReason))return Broken();
        // No answers, rubric or private bank task ID on withdrawal. Teacher's
        // operation receipt is audit metadata; pupil sees only terminal state.
        return teacher?Results.Ok(new{assignmentId=header.AssignmentId,status="cancelled",submittedAt=(DateTimeOffset?)null,header.CancelledAt,
            operationId=op,cancelledByMembershipId=actor,reason=header.CancellationReason,canCancel=false,
            scoreLabel=StudioBankAssessmentStore.FeedbackLabel,items=Array.Empty<object>()}):
            Results.Ok(new{assignmentId=header.AssignmentId,status="cancelled",submittedAt=(DateTimeOffset?)null,header.CancelledAt,
                scoreLabel=StudioBankAssessmentStore.FeedbackLabel,items=Array.Empty<object>()});
    }

    private static async Task<IResult> StudentRead(Guid id,ClaimsPrincipal p,PlatformDbContext db,TimeProvider clock,CancellationToken ct)
    {
        if(!Student(p,out var w,out var member,out var student))return Results.Unauthorized();
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        // Same lock order as submission/activation: identity/class/assignment
        // first, then membership reveal gate; no inverse assignment lock path.
        if(!await HttpWriteAuthorization.LockStudentAsync(p,db,w,clock,ct))return Results.Unauthorized();
        var a=await StudioPersonalStore.ReadStudent(db,w,member,student,id,ct);
        if(a is null||!await LockStudent(db,w,a,ct))return Absent();
        await PracticeRevealGuard.LockStudy(db,w,member,ct);
        var h=await StudioBankAssessmentStore.Read(db,w,a,ct);
        if(h is null)return await StudioPersonalStore.ReadAttempt(db,w,a,ct) is {SubmittedAt:not null}
            ?Error(409,"lesson_already_submitted"):Error(404,"bank_assessment_not_activated");
        return await View(db,new(w,member,"student"),a,h,false,clock,ct);
    }

    private static async Task<IResult> Submit(Guid id,HttpRequest http,ClaimsPrincipal p,PlatformDbContext db,TimeProvider clock,CancellationToken ct)
    {
        if(!Student(p,out var w,out var member,out var student))return Results.Unauthorized();
        var read=await Body<SubmitInput>(http,ct);if(read.Error is {} error)return error;
        if(id==Guid.Empty||!Valid(read.Value))return Error(400,"invalid_request");
        var input=read.Value!;var actor=new PracticeActor(w,member,"student");
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        if(!await HttpWriteAuthorization.LockStudentAsync(p,db,w,clock,ct))return Results.Unauthorized();
        var a=await StudioPersonalStore.ReadStudent(db,w,member,student,id,ct);
        if(a is null||!await LockStudent(db,w,a,ct))return Absent();
        await PracticeRevealGuard.LockAssessment(db,w,member,ct);
        var header=await StudioBankAssessmentStore.Read(db,w,a,ct);
        if(header is null)return Absent();
        if(header.CancelledAt.HasValue)return Error(409,"bank_assessment_cancelled");
        var items=await StudioBankAssessmentStore.ReadResolved(db,actor,id,ct);
        if(items is null)return Broken();
        if(input.Answers!.Any(x=>!items.Any(i=>i.Item.ItemId==x!.ItemId)))return Error(400,"invalid_answer");
        var supplied=input.Answers!.ToDictionary(x=>x!.ItemId,x=>x!.Answer);
        var normalized=items.Select(i=>new{itemId=i.Item.ItemId,answer=supplied.GetValueOrDefault(i.Item.ItemId)}).ToArray();
        var digest=StudioBankAssessmentStore.SubmissionDigest(normalized.Select(x=>(x.itemId,x.answer)));
        if(header.SubmittedAt.HasValue)return header.SubmissionOperationId==input.OperationId&&header.SubmissionDigest==digest?
            await View(db,actor,a,header,false,clock,ct):Error(409,"already_submitted");
        var now=clock.GetUtcNow();List<StudioBankAssessmentStore.Answer> answers=[];
        for(int i=0;i<items.Length;i++)
        {
            var answer=normalized[i].answer;var rubric=items[i].Rubric;
            try
            {
                var score=StructuredHomeworkScoring.Score(rubric,answer is null?default:JsonSerializer.SerializeToElement(answer),default,foldExactDecimalSeparator:true);
                answers.Add(new(items[i].Item.ItemId,answer,score.Correct,score.Kind,now));
            }
            catch(ArgumentException){return Error(400,"invalid_answer");}
            catch(InvalidOperationException){return Broken();}
        }
        foreach(var answer in answers)if(await StudioBankAssessmentStore.InsertAnswer(db,w,id,answer,ct)!=1)
            throw new InvalidOperationException("Bank assessment answer insert failed.");
        if(await StudioBankAssessmentStore.Complete(db,w,id,input.OperationId,digest,now,ct)!=1)
            throw new InvalidOperationException("Bank assessment completion failed.");
        // The reveal fence only opens with committed final submission, not
        // individual answers or an untrusted client completion flag.
        var response=await View(db,actor,a,header with{SubmittedAt=now,SubmissionOperationId=input.OperationId,SubmissionDigest=digest},false,clock,ct);
        if(response is not IStatusCodeHttpResult {StatusCode:200})return response;
        await tx.CommitAsync(ct);return response;
    }

    private static async Task<IResult> View(PlatformDbContext db,PracticeActor actor,StudioPersonalStore.AssignmentRow a,
        StudioBankAssessmentStore.Header header,bool teacher,TimeProvider clock,CancellationToken ct)
    {
        if(header.CancelledAt.HasValue)return await StudioBankAssessmentStore.HasAnswers(db,actor.Workspace,a.Id,ct)?Broken():CancellationView(header,teacher);
        var items=await StudioBankAssessmentStore.ReadResolved(db,actor,a.Id,ct);if(items is null)return Broken();
        var stored=await StudioBankAssessmentStore.Answers(db,actor.Workspace,a.Id,ct);
        if(header.SubmittedAt.HasValue?stored.Count!=items.Length:stored.Count!=0)return Broken();
        var answers=stored.ToDictionary(x=>x.ItemId);List<object> result=[];
        foreach(var resolved in items)
        {
            var i=resolved.Item;answers.TryGetValue(i.ItemId,out var answer);
            if(header.SubmittedAt.HasValue&&(answer is null||answer.Kind!=i.AnswerKind))return Broken();
            // A second protected assignment (e.g. later native homework) must
            // not be undermined by this sidecar's historical result.
            var reveal=header.SubmittedAt.HasValue&&(teacher||!await PracticeRevealGuard.TaskProtected(db,actor,i.TaskId,clock.GetUtcNow(),ct));
            var feedback=reveal&&answer is not null?new{answer.Text,answer.Correct,answer.Kind,
                expectedAnswer=PracticeEndpoints.Json(resolved.Rubric.AnswerJson),solutions=PracticeEndpoints.Json(resolved.Rubric.SolutionsJson)}:null;
            if(teacher)result.Add(new{i.ItemId,i.Position,i.TaskId,i.TaskRevision,resolved.Prompt,i.AnswerKind,i.StatementSha256,result=feedback});
            else result.Add(new{i.ItemId,i.Position,resolved.Prompt,i.AnswerKind,result=feedback});
        }
        var status=header.SubmittedAt.HasValue?"submitted":"assigned";
        return teacher?Results.Ok(new{assignmentId=a.Id,status,header.SubmittedAt,canCancel=!header.SubmittedAt.HasValue,
            scoreLabel=StudioBankAssessmentStore.FeedbackLabel,items=result}):
            Results.Ok(new{assignmentId=a.Id,status,header.SubmittedAt,scoreLabel=StudioBankAssessmentStore.FeedbackLabel,items=result});
    }

    private static async Task<(T? Value,IResult? Error)> Body<T>(HttpRequest request,CancellationToken ct,int limit=BodyLimit) where T:class
    {
        if(request.ContentLength>limit)return (null,Error(413,"request_too_large"));
        if(!request.HasJsonContentType())return(null,Error(415,"json_required"));
        var buffer=new byte[limit+1];
        try
        {
            var read=await request.Body.ReadAtLeastAsync(buffer,buffer.Length,false,ct);
            return read>limit?(null,Error(413,"request_too_large")):(JsonSerializer.Deserialize<T>(buffer.AsSpan(0,read),Wire),null);
        }
        catch(JsonException){return(null,Error(400,"invalid_request"));}
        catch(BadHttpRequestException e) when(e.StatusCode==413){return(null,Error(413,"request_too_large"));}
    }
}
