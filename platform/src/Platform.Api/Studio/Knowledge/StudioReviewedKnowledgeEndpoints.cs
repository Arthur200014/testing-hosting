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
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Studio.Knowledge;

internal static class StudioReviewedKnowledgeEndpoints
{
    private const int BodyLimit=4096, MaximumProjectionSkills=32, MaximumProjectionEvidence=128, MaximumEligibilityChecks=64;
    private static readonly JsonSerializerOptions Wire=new(JsonSerializerDefaults.Web){UnmappedMemberHandling=JsonUnmappedMemberHandling.Disallow,
        PropertyNameCaseInsensitive=false,AllowDuplicateProperties=false,MaxDepth=5,NumberHandling=JsonNumberHandling.Strict};
    internal sealed record ReviewInput([property:JsonRequired]Guid OperationId,[property:JsonRequired]Guid SkillId,
        [property:JsonRequired]string SkillDigest,[property:JsonRequired]int SkillPosition,[property:JsonRequired]bool ConfirmedUnaided)
    {
        internal StudioReviewedKnowledgeStore.ReviewPin Pin()=>new(OperationId,SkillId,SkillDigest,SkillPosition,ConfirmedUnaided);
    }
    private static IResult Error(int status,string code)=>Results.Json(new{code},statusCode:status);
    private static IResult Absent()=>Results.NotFound();
    internal static bool GateEnabled(string environment,bool bankEnabled,bool explicitlyEnabled)=>
        explicitlyEnabled&&StudioBankAssessmentEndpoints.GateEnabled(environment,bankEnabled);
    internal static void Map(RouteGroupBuilder teachers)
    {
        async ValueTask<object?> Enabled(EndpointFilterInvocationContext context,EndpointFilterDelegate next)
        {
            var services=context.HttpContext.RequestServices;var configuration=services.GetRequiredService<IConfiguration>();
            if(!GateEnabled(services.GetRequiredService<IHostEnvironment>().EnvironmentName,configuration.GetValue<bool>("Studio:BankAssessmentEnabled"),configuration.GetValue<bool>("Studio:ReviewedKnowledgeEnabled")))
                return Error(404,"reviewed_knowledge_unavailable");
            var db=services.GetRequiredService<PlatformDbContext>();var ct=context.HttpContext.RequestAborted;
            if(await PracticeRevealGuard.Schema(db,ct)!=PracticeRevealGuard.BankSchema.Ready||await StudioReviewedKnowledgeStore.Schema(db,ct)!=StudioSchemaReadiness.State.Ready)
                return Error(503,"reviewed_knowledge_schema_unavailable");
            return await next(context);
        }
        var review=teachers.MapGroup("/{id:guid}/knowledge-review").AddEndpointFilter(Enabled);
        review.MapGet("",Read);
        review.MapPut("/{itemId:guid}",Review).WithMetadata(new RequestSizeLimitAttribute(BodyLimit)).RequireRateLimiting("sa10-studio-writes");
        review.MapGet("/next",Next);
    }

    // Exactly the bank assessment lock order: active teacher, class grant,
    // current participant roster, same immutable assignment. Evidence head
    // lock is always acquired later, never in the inverse direction.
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
    private static async Task<StudioReviewedKnowledgeStore.CompletedAssessment?> Completed(PlatformDbContext db,Guid w,StudioPersonalStore.AssignmentRow a,CancellationToken ct)
    {
        var header=await StudioBankAssessmentStore.Read(db,w,a,ct);
        if(header is not {SubmittedAt:not null})return null;
        return StudioReviewedKnowledgeStore.Completed(header,await StudioBankAssessmentStore.Items(db,w,a.Id,ct),await StudioBankAssessmentStore.Answers(db,w,a.Id,ct));
    }
    private static async Task<IResult> Read(Guid id,ClaimsPrincipal p,PlatformDbContext db,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(StudioTeacher.FromClaims(p) is not {} teacher)return Results.Forbid();
        if(id==Guid.Empty)return Error(400,"invalid_request");
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var a=await StudioPersonalStore.ReadTeacher(db,teacher,id,ct);
        if(a is null||!await LockTeacher(p,teacher,a,db,authorization,clock,ct))return Absent();
        var header=await StudioBankAssessmentStore.Read(db,teacher.Workspace,a,ct);
        if(header is null)return Absent();if(header.SubmittedAt is null)return Results.Ok(new{assignmentId=id,status="awaiting_submission",items=Array.Empty<object>(),label=StudioReviewedKnowledgeStore.Label});
        var completed=await Completed(db,teacher.Workspace,a,ct);if(completed is null)return Error(409,"pinned_submission_unavailable");
        var resolved=await StudioBankAssessmentStore.ReadResolved(db,new(teacher.Workspace,teacher.Membership,"teacher"),id,ct);
        var receipts=await StudioReviewedKnowledgeStore.Receipts(db,teacher.Workspace,id,ct);
        List<object> items=[];
        foreach(var item in completed.Items)
        {
            var receipt=receipts.SingleOrDefault(r=>r.ItemId==item.Item.ItemId);
            if(receipt is not null&&!StudioReviewedKnowledgeStore.MatchesReceipt(receipt,a,completed,item))return Error(409,"reviewed_receipt_unavailable");
            var reviewable=receipt is null&&StudioReviewedKnowledgeStore.Reviewable(item,resolved?.SingleOrDefault(r=>r.Item.ItemId==item.Item.ItemId));
            var skills=reviewable?await StudioReviewedKnowledgeStore.Skills(db,teacher.Workspace,item.Item.TaskId,item.Item.TaskRevision,ct):[];
            var conflict=reviewable&&await StudioReviewedKnowledgeStore.Conflicts(db,teacher.Workspace,a.RecipientMembershipId,item.Item.TaskId,item.Item.TaskRevision,Guid.Empty,ct);
            items.Add(new{item.Item.ItemId,item.Item.Position,item.Item.TaskId,item.Item.TaskRevision,item.Item.AnswerKind,
                status=receipt is not null?"reviewed":!reviewable?"not_eligible":conflict?"task_already_reviewed":skills.Count is <1 or >StudioReviewedKnowledgeStore.MaximumSkillsPerItem?"skill_unavailable":"awaiting_review",
                skills=reviewable&&!conflict&&skills.Count<=StudioReviewedKnowledgeStore.MaximumSkillsPerItem?skills.Select(s=>new{s.Id,s.Title,s.Digest,s.Position}):null,
                receipt=receipt?.View()});
        }
        return Results.Ok(new{assignmentId=id,status="submitted",items,label=StudioReviewedKnowledgeStore.Label,requiresExplicitUnaidedConfirmation=true});
    }
    private static async Task<IResult> Review(Guid id,Guid itemId,HttpRequest http,ClaimsPrincipal p,PlatformDbContext db,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(StudioTeacher.FromClaims(p) is not {} teacher)return Results.Forbid();
        var body=await Body(http,ct);if(body.Error is {} error)return error;
        var pin=body.Value?.Pin();if(id==Guid.Empty||itemId==Guid.Empty||!StudioReviewedKnowledgeStore.ValidPin(pin))return Error(400,"invalid_request");
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var a=await StudioPersonalStore.ReadTeacher(db,teacher,id,ct);
        if(a is null||!await LockTeacher(p,teacher,a,db,authorization,clock,ct))return Absent();
        var completed=await Completed(db,teacher.Workspace,a,ct);
        if(completed is null)return Error(409,"completed_bank_submission_required");
        var item=completed.Items.SingleOrDefault(i=>i.Item.ItemId==itemId);if(item is null)return Absent();
        var head=await StudioReviewedKnowledgeStore.LockHead(db,teacher.Workspace,a,true,ct);
        if(head is null)return Error(409,"knowledge_scope_unavailable");
        var prior=await StudioReviewedKnowledgeStore.Read(db,teacher.Workspace,id,itemId,ct);
        var digest=StudioReviewedKnowledgeStore.ReviewDigest(id,itemId,pin!);
        if(prior is not null)
        {
            if(!StudioReviewedKnowledgeStore.MatchesReceipt(prior,a,completed,item))return Error(409,"reviewed_receipt_unavailable");
            if(prior.ReviewOperationId!=pin!.OperationId||prior.ReviewDigest!=digest||prior.ReviewedByMembershipId!=teacher.Membership)return Error(409,"review_already_committed");
            await tx.CommitAsync(ct);return Results.Ok(prior.View());
        }
        if(head>=StudioReviewedKnowledgeStore.MaximumEvidence)return Error(409,"reviewed_evidence_limit");
        if(await StudioReviewedKnowledgeStore.Conflicts(db,teacher.Workspace,a.RecipientMembershipId,item.Item.TaskId,item.Item.TaskRevision,pin!.OperationId,ct))return Error(409,"review_conflict");
        if(item.Item.AnswerKind!="exact"||item.Answer.Correct is null||string.IsNullOrWhiteSpace(item.Answer.Text))return Error(409,"exact_answer_required");
        try
        {
            if(!await StudioReviewedKnowledgeStore.LockCatalog(db,teacher.Workspace,item.Item,pin,ct))return Error(409,"verified_skill_pin_required");
        }
        catch(PostgresException e) when(e.SqlState is PostgresErrorCodes.DeadlockDetected or PostgresErrorCodes.SerializationFailure)
        {await tx.RollbackAsync(ct);return Error(409,"review_source_changed");}
        var resolved=await StudioBankAssessmentStore.ReadResolved(db,new(teacher.Workspace,teacher.Membership,"teacher"),id,ct);
        if(!StudioReviewedKnowledgeStore.Reviewable(item,resolved?.SingleOrDefault(r=>r.Item.ItemId==itemId)))return Error(409,"exact_answer_required");
        var skill=StudioReviewedKnowledgeStore.Choose(await StudioReviewedKnowledgeStore.Skills(db,teacher.Workspace,item.Item.TaskId,item.Item.TaskRevision,ct),pin);
        if(skill is null)return Error(409,"verified_skill_pin_required");
        var now=clock.GetUtcNow();if(now<completed.Header.SubmittedAt)return Error(409,"review_time_unavailable");
        var receipt=StudioReviewedKnowledgeStore.CreateReceipt(teacher,a,completed,item,skill,pin,head.Value+1,now);
        try
        {
            if(await StudioReviewedKnowledgeStore.Insert(db,teacher.Workspace,receipt,ct)!=1||
                await StudioReviewedKnowledgeStore.Advance(db,teacher.Workspace,a,head.Value,ct)!=1)throw new InvalidOperationException("Evidence commit failed.");
            await tx.CommitAsync(ct);
        }
        catch(PostgresException e) when(e.SqlState==PostgresErrorCodes.UniqueViolation)
        {await tx.RollbackAsync(ct);return Error(409,"review_conflict");}
        return Results.Ok(receipt.View());
    }

    private static async Task<IResult> Next(Guid id,ClaimsPrincipal p,PlatformDbContext db,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(StudioTeacher.FromClaims(p) is not {} teacher)return Results.Forbid();
        if(id==Guid.Empty)return Error(400,"invalid_request");
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var a=await StudioPersonalStore.ReadTeacher(db,teacher,id,ct);
        if(a is null||!await LockTeacher(p,teacher,a,db,authorization,clock,ct))return Absent();
        // Recommendation is a read of this currently authorized student's
        // visible class history only, never workspace-wide/private other class.
        await PracticeRevealGuard.LockStudy(db,teacher.Workspace,a.RecipientMembershipId,ct);
        var head=await StudioReviewedKnowledgeStore.LockHead(db,teacher.Workspace,a,false,ct);
        if(head is null)return EmptyNext("no_reviewed_evidence");
        var receipts=await StudioReviewedKnowledgeStore.History(db,teacher,a,ct);
        var matches=await StudioReviewedKnowledgeStore.CurrentMatches(db,teacher,a,ct);
        if(receipts.Count>StudioReviewedKnowledgeStore.MaximumEvidence||matches.Count>StudioReviewedKnowledgeStore.MaximumEvidence||
            matches.Select(m=>m.ReviewOperationId).Distinct().Count()!=matches.Count)return Error(409,"knowledge_history_unavailable");
        // A prototype with explicit bounded verification, not a silently
        // truncated cumulative model. Re-resolve every candidate historical
        // rubric before projecting, so a changed private answer under a
        // nominally identical task revision cannot reinterpret mastery.
        if(receipts.Count>MaximumProjectionEvidence)return Error(409,"knowledge_history_limit");
        var byOperation=matches.ToDictionary(m=>m.ReviewOperationId);List<StudioReviewedKnowledgeStore.Receipt> checkedReceipts=[];
        foreach(var r in receipts)
        {
            if(r.CommittedSequence>head||r.CommittedSequence<=0||!r.ConfirmedUnaided||!byOperation.TryGetValue(r.ReviewOperationId,out var match)||
                string.IsNullOrWhiteSpace(match.AnswerText)||StudioReviewedKnowledgeStore.Hash(match.AnswerText)!=r.AnswerSha256||match.SkillId!=r.SkillId||match.SkillDigest!=r.SkillDigest)continue;
            var current=await StudioBankAssessmentStore.Resolve(db,new(teacher.Workspace,teacher.Membership,"teacher"),r.TaskId,r.TaskRevision,r.ItemId,1,ct);
            if(current is null||current.Item.TaskDigest!=r.TaskDigest||current.Item.StatementSha256!=r.StatementSha256||current.Item.RubricDigest!=r.RubricDigest||
                !StudioReviewedKnowledgeStore.Reviewable(new(current.Item,new(r.ItemId,match.AnswerText,r.Correct,"exact",r.SubmittedAt)),current))continue;
            checkedReceipts.Add(r);
        }
        var verified=checkedReceipts.ToArray();var excluded=receipts.Count-verified.Length;if(verified.Length==0)return EmptyNext("no_reviewed_evidence",excluded);
        var skillRows=verified.Select(r=>byOperation[r.ReviewOperationId]).GroupBy(m=>(m.SkillId,m.SkillDigest)).Select(g=>g.First()).ToArray();
        if(skillRows.Length>MaximumProjectionSkills)return Error(409,"knowledge_scope_too_large");
        var modelSkills=verified.GroupBy(r=>r.SkillPin).Select(g=>new KnowledgeSkill(g.Key,StudioReviewedKnowledgeStore.PrototypeParameters)).ToArray();
        var observed=verified.Select(r=>new KnowledgeTask(r.TaskPin,r.SkillPin,r.SkillPosition)).ToArray();
        var evidence=verified.Select(r=>r.Evidence(teacher.Workspace)).ToArray();
        List<StudioReviewedKnowledgeStore.Candidate> candidates=[];
        foreach(var skill in skillRows)
        {
            var rows=await StudioReviewedKnowledgeStore.Candidates(db,teacher.Workspace,a.RecipientMembershipId,skill,ct);
            if(rows.Count>500||candidates.Count+rows.Count>StudioReviewedKnowledgeStore.MaximumCandidates)return Error(409,"knowledge_candidate_limit");
            candidates.AddRange(rows);
        }
        var observedPins=observed.Select(t=>t.Pin).ToHashSet();
        // One primary mapping per task revision in this projection: ambiguous
        // candidates are not silently assigned a skill.
        var eligible=candidates.GroupBy(c=>(c.TaskId,c.TaskRevision)).Where(g=>g.Count()==1).Select(g=>g.Single()).Where(c=>
            StudioReviewedKnowledgeStore.DigestValid(c.TaskDigest)&&StudioReviewedKnowledgeStore.DigestValid(c.SkillDigest)&&
            !observedPins.Contains(TaskPin(c))).ToArray();
        var tasks=observed.Concat(eligible.Select(c=>new KnowledgeTask(TaskPin(c),SkillPin(c),c.Position))).ToArray();
        var model=new BayesianKnowledgeModel(StudioReviewedKnowledgeStore.ModelRevision,modelSkills,tasks);
        var scope=new KnowledgeScope(teacher.Workspace,a.RecipientMembershipId);var projection=model.Project(scope,evidence);
        var actor=new PracticeActor(teacher.Workspace,a.RecipientMembershipId,"student");
        var ranked=model.Rank(scope,projection,eligible.Select(TaskPin));var lookup=eligible.ToDictionary(TaskPin);
        object? recommendation=null;var checkedCount=0;
        foreach(var rank in ranked.Take(MaximumEligibilityChecks))
        {
            checkedCount++;var candidate=lookup[rank.Task];
            if(await PracticeRevealGuard.TaskProtected(db,actor,candidate.TaskId,clock.GetUtcNow(),ct))continue;
            var item=await StudioBankAssessmentStore.Resolve(db,actor,candidate.TaskId,candidate.TaskRevision,Guid.NewGuid(),1,ct);
            if(item is null||item.Item.TaskDigest!=candidate.TaskDigest||item.Item.AnswerKind!="exact")continue;
            recommendation=new{candidate.TaskId,candidate.TaskRevision,candidate.SkillId,candidate.SkillDigest,
                mastery=rank.Mastery,reason="lowest_reviewed_skill_mastery_then_existing_skill_order"};break;
        }
        var mastery=skillRows.OrderBy(s=>s.SkillTitle,StringComparer.Ordinal).ThenBy(s=>s.SkillId).Select(s=>new{s.SkillId,s.SkillTitle,s.SkillDigest,
            probability=projection.BySkill[new(s.SkillId.ToString("D")+"@"+s.SkillDigest,1)].Probability,
            independentAttempts=projection.BySkill[new(s.SkillId.ToString("D")+"@"+s.SkillDigest,1)].IndependentAttempts});
        return Results.Ok(new{status=recommendation is not null?"recommended":ranked.Length>checkedCount?"bounded_shortlist_unavailable":"no_eligible_existing_task",
            modelRevision=StudioReviewedKnowledgeStore.ModelRevision,parameters=StudioReviewedKnowledgeStore.PrototypeParameters,calibration="fixed_untrained_prototype",
            label=StudioReviewedKnowledgeStore.Label,reviewedEvidence=verified.Length,excludedStaleEvidence=excluded,mastery,recommendation});
    }
    private static KnowledgeTaskPin TaskPin(StudioReviewedKnowledgeStore.Candidate c)=>new(c.TaskId.ToString("D"),c.TaskRevision.ToString(System.Globalization.CultureInfo.InvariantCulture));
    private static KnowledgeSkillPin SkillPin(StudioReviewedKnowledgeStore.Candidate c)=>new(c.SkillId.ToString("D")+"@"+c.SkillDigest,1);
    private static IResult EmptyNext(string status,int excluded=0)=>Results.Ok(new{status,modelRevision=StudioReviewedKnowledgeStore.ModelRevision,calibration="fixed_untrained_prototype",
        label=StudioReviewedKnowledgeStore.Label,reviewedEvidence=0,excludedStaleEvidence=excluded,mastery=Array.Empty<object>(),recommendation=(object?)null});
    private static async Task<(ReviewInput? Value,IResult? Error)> Body(HttpRequest request,CancellationToken ct)
    {
        if(request.ContentLength>BodyLimit)return(null,Error(413,"request_too_large"));
        if(!request.HasJsonContentType())return(null,Error(415,"json_required"));
        var buffer=new byte[BodyLimit+1];
        try{var read=await request.Body.ReadAtLeastAsync(buffer,buffer.Length,false,ct);return read>BodyLimit?(null,Error(413,"request_too_large")):(JsonSerializer.Deserialize<ReviewInput>(buffer.AsSpan(0,read),Wire),null);}
        catch(JsonException){return(null,Error(400,"invalid_request"));}
        catch(BadHttpRequestException e) when(e.StatusCode==413){return(null,Error(413,"request_too_large"));}
    }
}
