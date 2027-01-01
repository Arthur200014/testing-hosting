using TestingHosting.Platform.Students;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Homework;

public sealed partial class NativeHomeworkService
{
    private static PracticeActor Actor(Guid workspace) => new(workspace,Guid.Empty,"teacher");
    private async Task<bool> ValidateStructuredSpec(Guid workspace,StructuredHomeworkSpec spec,CancellationToken ct)
    {
        if(spec.Items.Any(x=>x is null||x.PlacementId is not null||x.TaskId==Guid.Empty||x.Revision<1||x.MaxPoints is <1 or >10)||
            spec.Items.Select(x=>x.TaskId).Distinct().Count()!=spec.Items.Length)return false;
        if(!await PracticeCatalogSuppression.IsSelectable(db,workspace,spec.Items.Select(x=>x.TaskId),ct,fenceWrite:true))return false;
        List<StructuredHomeworkSelectionPin> rows=[];
        foreach(var pin in spec.Items)
        {
            var task=await PracticeEndpoints.ReadTask(db,Actor(workspace),pin.TaskId,pin.Revision,ct);
            if(task is null||await PracticeEndpoints.ReadAnswer(db,Actor(workspace),pin.TaskId,pin.Revision,ct) is null)return false;
            rows.Add(new(pin.TaskId,pin.Revision,task.Exam,task.Subject,task.Provider,task.Number,task.StimulusId,task.StimulusPosition));
        }
        try{StructuredHomeworkSelection.Validate(rows);}catch(ArgumentException){return false;}
        return true;
    }

    internal sealed record StoredHomeworkPin(Guid TaskId,int Revision,int Position);
    private async Task<(NativeHomeworkTask Task,StructuredHomeworkSpec Spec)?> StructuredTask(NativeHomeworkAssignment assignment,CancellationToken ct)
    {
        var task=await db.NativeHomeworkTasks.AsNoTracking().SingleOrDefaultAsync(t=>t.WorkspaceId==assignment.WorkspaceId&&
            t.Id==assignment.TaskId&&t.ProgramId==assignment.ProgramId,ct);
        if(task is null||StructuredHomeworkSpec.Read(assignment.StructuredVariant??task.StructuredSpec) is not {} spec||
            !StructuredHomeworkSpec.ValidPolicy(spec.Policy)||spec.Items.Length is <1 or >50)return null;
        var pins=assignment.StructuredVariant is null
            ? await db.Database.SqlQuery<StoredHomeworkPin>($"""
                SELECT practice_task_id AS "TaskId",revision AS "Revision",position AS "Position"
                FROM platform."NativeHomeworkTaskPracticePins" WHERE workspace_id={assignment.WorkspaceId}
                    AND native_task_id={assignment.TaskId} AND program_id={assignment.ProgramId}
                ORDER BY position
                """).ToListAsync(ct)
            : await db.Database.SqlQuery<StoredHomeworkPin>($"""
                SELECT practice_task_id AS "TaskId",revision AS "Revision",position AS "Position"
                FROM platform."NativeHomeworkAssignmentPracticePins" WHERE workspace_id={assignment.WorkspaceId}
                    AND assignment_id={assignment.Id}
                ORDER BY position
                """).ToListAsync(ct);
        if(pins.Count!=spec.Items.Length||pins.Where((pin,i)=>pin.Position!=i+1||
            pin.TaskId!=spec.Items[i].TaskId||pin.Revision!=spec.Items[i].Revision).Any())return null;
        return(task,spec);
    }

    private async Task<object> StructuredView(NativeHomeworkAssignment assignment,NativeHomeworkTask template,
        StructuredHomeworkSpec spec,StructuredHomeworkState state,bool teacher,CancellationToken ct)
    {
        var reveal=teacher||state.SubmittedAt.HasValue&&(spec.Policy.Reveal=="afterSubmission"||
            spec.Policy.Reveal=="afterDeadline"&&clock.GetUtcNow()>=assignment.DeadlineAt||
            spec.Policy.Reveal=="afterGrading"&&assignment.GradedAt.HasValue);
        List<object> items=[];var withheld=false;
        var actor=Actor(assignment.WorkspaceId);
        var protectedTasks=reveal&&!teacher?await PracticeRevealGuard.StudioProtectedTasks(db,assignment.WorkspaceId,assignment.MembershipId,
            spec.Items.Select(pin=>pin.TaskId).ToArray(),ct):new HashSet<Guid>();
        foreach(var pin in spec.Items)
        {
            var task=await PracticeEndpoints.ReadTask(db,actor,pin.TaskId,pin.Revision,ct)
                ?? throw new InvalidOperationException("Pinned task unavailable.");
            state.Drafts.TryGetValue(pin.TaskId,out var draft);
            state.Results.TryGetValue(pin.TaskId,out var result);
            var itemReveal=reveal&&(teacher||!protectedTasks.Contains(pin.TaskId));
            if(reveal&&!itemReveal)withheld=true;
            var key=itemReveal&&state.SubmittedAt.HasValue
                ? await PracticeEndpoints.ReadAnswer(db,actor,pin.TaskId,pin.Revision,ct):null;
            var statement=PracticeEndpoints.Json(task.StatementJson);
            // Imported task statements have no trusted common-condition boundary.
            // Keep each reviewed statement intact, rather than copying another question.
            JsonElement? sharedStatement=null;
            items.Add(new { sharedStatement,itemId=pin.TaskId, taskId=pin.TaskId,pin.Revision,pin.MaxPoints,task.Number,task.Topic,task.Subtopic,
                task.Exam,task.Subject,sourceId=itemReveal?task.SourceId:null,sourceUrl=itemReveal?task.SourceUrl:null,task.FamilyId,task.Difficulty,task.Provider,task.StimulusId,task.StimulusPosition,
                banks=itemReveal?PracticeEndpoints.Json(task.BanksJson):JsonSerializer.SerializeToElement(Array.Empty<object>()),classifications=PracticeEndpoints.Json(task.ClassificationsJson),
                statement,task.AnswerKind,
                choices=task.ChoicesJson is null?(JsonElement?)null:PracticeEndpoints.Json(task.ChoicesJson),
                answerSpec=task.AnswerSpecJson is null?(JsonElement?)null:PracticeEndpoints.Json(task.AnswerSpecJson),
                draft=teacher&&!state.SubmittedAt.HasValue?null:draft,
                result=itemReveal&&result is not null?new {result.Correct,result.Kind,result.Feedback,result.TeacherDrawing,result.Points,result.MaxPoints,
                    solution=key is null?(JsonElement?)null:PracticeEndpoints.Json(key.SolutionsJson),
                    answer=key is null?(JsonElement?)null:PracticeEndpoints.Json(key.AnswerJson)}:null });
        }
        return new {assignment.Id,template.Title,template.Prompt,assignment.DeadlineAt, assignment.AssignedAt,
            policy=spec.Policy, scoreLabel="Доля баллов по работе, не официальный балл экзамена", scorePercent=reveal&&!withheld?assignment.ScorePercent:null, gradedAt=reveal&&!withheld?assignment.GradedAt:null,
            completedCount=teacher&&!state.SubmittedAt.HasValue?0:state.Drafts.Values.Count(d=>d.HasEvidence),totalCount=spec.Items.Length,
            attempt=new {state.Id,state.Version,state.StartedAt,state.ExpiresAt,state.SubmittedAt},
            items, history=teacher?state.History.ToArray():null};
    }

    internal async Task<(int Status,object? Value)> StructuredRead(ClaimsPrincipal p,Guid id,bool teacher,CancellationToken ct)
    {
        IQueryable<NativeHomeworkAssignment> scoped;
        await using var study=teacher?null:await db.Database.BeginTransactionAsync(ct);
        if(teacher)
            scoped=StructuredTeacherScope(p);
        else
        {
            if(!StudentCabinetReadIdentity.TryCreate(p,out var identity))return (401,null);
            await PracticeRevealGuard.LockStudy(db,identity.WorkspaceId,identity.MembershipId,ct);
            scoped=StructuredHomeworkVisibility.StudentAssignments(db,
                StudentOwnedAssignments(identity.WorkspaceId,identity.MembershipId,identity.StudentId),identity);
        }
        var a=await scoped.AsNoTracking().SingleOrDefaultAsync(x=>x.Id==id,ct);
        if(a is null||await StructuredTask(a,ct) is not {} pair)return (404,null);
        var view=await StructuredView(a,pair.Task,pair.Spec,StructuredHomeworkState.Read(a),teacher,ct);
        // Current class/program access may have changed during the multi-query
        // read. Do not return a result if the previously scoped row is gone.
        if(!await scoped.AnyAsync(x=>x.Id==id,ct))return(404,null);
        return (200,view);

    }

    private IQueryable<NativeHomeworkAssignment> StructuredTeacherScope(ClaimsPrincipal p)
        =>new TeacherEducationalScope(p,db).NativeHomework();

    private bool HardLate(NativeHomeworkAssignment a,StructuredHomeworkSpec spec,DateTimeOffset now)
        =>!spec.Policy.AllowLate&&now>=a.DeadlineAt;

    // These operations share the existing assignment lock, not a second attempt transport.
    private async Task<(int Status,object? Value)> StudentStructuredWrite(ClaimsPrincipal p,Guid id,
        Func<NativeHomeworkAssignment,NativeHomeworkTask,StructuredHomeworkSpec,StructuredHomeworkState,Task<(int,object?)>> run,CancellationToken ct)
    {
        if(id==Guid.Empty)return (400,new{code="invalid_request"});
        if(!StudentCabinetReadIdentity.TryCreate(p,out var identity))return (401,null);
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        await LockAsync(identity.WorkspaceId,id,ct);
        // Reuse the proven bound student session, active program and exact
        // assignment/class/lesson participant locks even in a legacy workspace.
        var locked=await NativeHomeworkAttachmentStore.LockStudent(db,p,id,clock,ct);
        if(locked.Assignment is null)return (locked.Status,null);
        var a=await StudentOwnedAssignments(identity.WorkspaceId,identity.MembershipId,identity.StudentId)
            .SingleOrDefaultAsync(x=>x.Id==id&&x.ProgramId==locked.Assignment.ProgramId,ct);
        if(a is null||await StructuredTask(a,ct) is not {} pair)return (404,null);
        await PracticeRevealGuard.LockStudy(db,identity.WorkspaceId,identity.MembershipId,ct);
        var (status,value)=await run(a,pair.Task,pair.Spec,StructuredHomeworkState.Read(a));
        if(status is >=200 and <300){await db.SaveChangesAsync(ct);await tx.CommitAsync(ct);}
        return (status,value);
    }

    internal Task<(int Status,object? Value)> StructuredStart(ClaimsPrincipal p,Guid id,StructuredHomeworkStart request,CancellationToken ct)
      => StudentStructuredWrite(p,id,(a,task,spec,state)=>
    {
        if(request.OperationId==Guid.Empty)return Task.FromResult<(int,object?)>((400,new {code="invalid_request"}));
        if(state.History.Any(x=>x.StartOperation==request.OperationId))return Task.FromResult<(int,object?)>((409,new {code="prior_attempt"}));
        if(state.StartOperation==request.OperationId)return Task.FromResult<(int,object?)>((200,new {state.Id,state.Version,state.StartedAt,state.ExpiresAt}));
        if(state.StartedAt.HasValue||state.SubmittedAt.HasValue||HardLate(a,spec,clock.GetUtcNow()))
            return Task.FromResult<(int,object?)>((409,new {code="attempt_unavailable"}));
        var now=clock.GetUtcNow();
        state.StartOperation=request.OperationId;state.StartedAt=now;state.Version++;
        state.ExpiresAt=spec.Policy.TimerMinutes is int minutes?now.AddMinutes(minutes):null;
        if(!spec.Policy.AllowLate&&(state.ExpiresAt is null||state.ExpiresAt>a.DeadlineAt))state.ExpiresAt=a.DeadlineAt;
        if(!state.Save(a))return Task.FromResult<(int,object?)>((409,new{code="state_limit"}));
        return Task.FromResult<(int,object?)>((200,new {state.Id,state.Version,state.StartedAt,state.ExpiresAt}));
    },ct);

    internal Task<(int Status,object? Value)> StructuredSaveDraft(ClaimsPrincipal p,Guid id,StructuredHomeworkDraft request,CancellationToken ct)
       => StudentStructuredWrite(p,id,async(a,task,spec,state)=>
    {
        if(request.OperationId==Guid.Empty||request.ItemId==Guid.Empty||request.Version<0||
            request.Answer?.Length>10000||!StructuredHomeworkDrawing.Valid(request.Drawing)||
            request.Rows.HasValue&&request.Rows.Value.GetRawText().Length>16384||
            request.Answer is not null&&request.Rows.HasValue)return (400,new{code="draft_invalid"});
        var pin=spec.Items.FirstOrDefault(x=>x.TaskId==request.ItemId);
        if(pin is null)return (404,null);
        var digest=StructuredHomeworkSpec.Digest(request);
        if(state.Operations.TryGetValue(request.OperationId,out var receipt))
            return receipt.Digest==digest?(200,new {version=state.Version,appliedVersion=receipt.Version,replayed=true}):(409,new {code="operation_conflict"});
        if(state.StartedAt is null||state.SubmittedAt.HasValue||HardLate(a,spec,clock.GetUtcNow())||
            state.ExpiresAt<=clock.GetUtcNow()||state.Version!=request.Version||state.Operations.Count>=2000)
            return (409,new {code="attempt_version_or_time",version=state.Version});
        if(request.Rows is {} rows)
        {
            var row=await PracticeEndpoints.ReadTask(db,Actor(a.WorkspaceId),pin.TaskId,pin.Revision,ct);
            if(row?.AnswerKind!="ordered-table"||!StructuredHomeworkDraftRows.Valid(rows))return (400,new{code="rows_invalid"});
        }
        else if(request.Answer is not null)
        {
            var row=await PracticeEndpoints.ReadTask(db,Actor(a.WorkspaceId),pin.TaskId,pin.Revision,ct);
            if(row?.AnswerKind=="ordered-table")return (400,new{code="answer_invalid"});
        }
        state.Drafts[pin.TaskId]=new(request.Answer,request.Rows,request.Drawing);
        state.Version++;
        state.Operations[request.OperationId]=new(digest,state.Version);
        if(!state.Save(a))return (409,new{code="state_limit"});
        return (200,new {version=state.Version});
    },ct);

    internal Task<(int Status,object? Value)> StructuredFinish(ClaimsPrincipal p,Guid id,StructuredHomeworkSubmit request,CancellationToken ct)
        =>StudentStructuredWrite(p,id,async(a,task,spec,state)=>
    {
        var attachments=request.AttachmentIds??[];
        if(request.SubmissionId==Guid.Empty||request.Version<0||attachments.Length>1||attachments.Any(x=>x==Guid.Empty))
            return(400,new{code="invalid_request"});
        var digest=StructuredHomeworkSpec.Digest(request);
        if(state.SubmissionId.HasValue)
            return state.SubmissionId==request.SubmissionId&&state.SubmissionDigest==digest
                ?(200,await StructuredView(a,task,spec,state,false,ct)):(409,new{code="already_submitted"});
        var now=clock.GetUtcNow();
        if(state.StartedAt is null||state.Version!=request.Version||HardLate(a,spec,now))return(409,new{code="attempt_version_or_time",version=state.Version});
        var active=await NativeHomeworkAttachmentStore.Active(db,a.WorkspaceId,id,ct);
        Guid? selected=attachments.Length==1?attachments[0]:null;
        if(selected.HasValue)
        {
            var strict=await NativeHomeworkAttachmentStore.LockStudent(db,p,id,clock,ct);
            if(strict.Assignment is null)return (strict.Status,null);
            if(active is not {State:"staged"}||active.Id!=selected.Value||!active.Belongs(a))
                return (409,new{code="attachment_not_staged"});
        }
        else if(active is not null)return (409,new{code="attachment_remove_or_include"});
        foreach(var pin in spec.Items)
        {
            var rubric=await PracticeEndpoints.ReadAnswer(db,Actor(a.WorkspaceId),pin.TaskId,pin.Revision,ct);
            if(rubric is null)return(409,new{code="pinned_answer_missing"});
            state.Drafts.TryGetValue(pin.TaskId,out var draft);
            var scalar=string.IsNullOrWhiteSpace(draft?.Answer)?default:JsonSerializer.SerializeToElement(draft!.Answer);
            var rows=draft?.Rows??default;
            try
            {
                var score=StructuredHomeworkScoring.Score(rubric,scalar,rows);
                var correct=score.Kind=="manual"?(bool?)null:score.Correct??false;
                state.Results[pin.TaskId]=new(correct,score.Kind,Points:correct is null?null:correct.Value?pin.MaxPoints:0,MaxPoints:pin.MaxPoints);
            }
            catch(InvalidOperationException){return(409,new{code="pinned_answer_unavailable"});}
            catch(ArgumentException)
            {
                // Incomplete/invalid task answers do not block partial official submission.
                state.Results[pin.TaskId]=new(rubric.AnswerKind=="manual"?null:false,rubric.AnswerKind,Points:rubric.AnswerKind=="manual"?null:0,MaxPoints:pin.MaxPoints);
            }
        }
        if(active is not null)
        {
            if(await NativeHomeworkAttachmentStore.Seal(db,active,request.SubmissionId,now,ct)!=1)
                throw new InvalidOperationException("Attachment seal failed.");
            a.SubmissionAttachmentId=active.Id;a.SubmissionAttachmentSha256=active.Sha256;
        }
        state.SubmissionId=request.SubmissionId;state.SubmissionDigest=digest;state.SubmittedAt=now;state.Version++;
        a.SubmissionId=request.SubmissionId;a.SubmittedAt=now;a.Answer="Структурированная работа";
        FinalizeIfComplete(a,state,request.SubmissionId,now);
        if(!state.Save(a))return(409,new{code="state_limit"});
        return(201,await StructuredView(a,task,spec,state,false,ct));
    },ct);

    private static void FinalizeIfComplete(NativeHomeworkAssignment a,StructuredHomeworkState state,Guid operation,DateTimeOffset now,bool force=false)
    {
        if(state.Results.Count==0)return;
        var score=StructuredHomeworkGradeTotals.Calculate(state.Results.Values.Select(x=>(x.Points,x.MaxPoints)).ToArray());
        if(score is null||!force&&a.GradedAt.HasValue&&a.ScorePercent==score)return;
        a.ScorePercent=score;a.GradeRequestId=operation;a.GradedAt=now;
    }

    internal async Task<(int Status,object? Value)> StructuredTeacherReview(ClaimsPrincipal p,Guid id,
        StructuredHomeworkReview request,IAuthorizationService authorization,CancellationToken ct)
    {
        if(request.OperationId==Guid.Empty||request.ItemId==Guid.Empty||request.Feedback?.Length>2000||!StructuredHomeworkDrawing.Valid(request.TeacherDrawing))
            return(400,new{code="invalid_request"});
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
        if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock))return(403,null);
        var w=TeacherOperationalMutations.Workspace(p);
        await LockAsync(w,id,ct);
        if(await NativeHomeworkRubricStore.LockScoped(db,p,id,clock,ct) is null)return(404,null);
        var a=await Query(w).SingleOrDefaultAsync(x=>x.Id==id,ct);
        if(a is null||await StructuredTask(a,ct) is not {} pair)return(404,null);
        var state=StructuredHomeworkState.Read(a);var digest=StructuredHomeworkSpec.Digest(request);
        if(state.Operations.TryGetValue(request.OperationId,out var receipt))
            return receipt.Digest==digest?(200,await StructuredView(a,pair.Task,pair.Spec,state,true,ct)):(409,new{code="operation_conflict"});
        if(!state.SubmittedAt.HasValue||state.Version!=request.Version||
            !state.Results.TryGetValue(request.ItemId,out var result)||state.Operations.Count>=2000||state.Reviews.Count>=500)
            return(409,new{code="review_unavailable"});
        decimal points=request.Points??(request.Correct?result.MaxPoints:0);
        if(points<0||points>result.MaxPoints||decimal.Round(points,2)!=points||
            result.Kind!="manual"&&(result.Points!=points||result.Correct!=request.Correct))
            return(400,new{code="review_points_invalid"});
        var next=result with {Correct=points==result.MaxPoints,Points=points,Feedback=request.Feedback?.Trim(),TeacherDrawing=request.TeacherDrawing};
        state.Reviews.Add(new(request.OperationId,Guid.Parse(p.FindFirstValue("membership_id")!),request.ItemId,clock.GetUtcNow(),result,next));
        state.Results[request.ItemId]=next;state.Version++;
        state.Operations[request.OperationId]=new(digest,state.Version);
        FinalizeIfComplete(a,state,request.OperationId,clock.GetUtcNow(),result.Kind=="manual"&&result.Points!=points);
        if(!state.Save(a))return(409,new{code="state_limit"});
        await db.SaveChangesAsync(ct);await tx.CommitAsync(ct);
        return(200,await StructuredView(a,pair.Task,pair.Spec,state,true,ct));
    }

    internal async Task<(int Status,object? Value)> StructuredTeacherReopen(ClaimsPrincipal p,Guid id,
        StructuredHomeworkStart request,IAuthorizationService authorization,CancellationToken ct)
    {
        if(request.OperationId==Guid.Empty)return(400,new{code="invalid_request"});
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
        if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock))return(403,null);
        var w=TeacherOperationalMutations.Workspace(p);
        await LockAsync(w,id,ct);
        if(await NativeHomeworkRubricStore.LockScoped(db,p,id,clock,ct) is null)return(404,null);
        var a=await Query(w).SingleOrDefaultAsync(x=>x.Id==id,ct);
        if(a is null||await StructuredTask(a,ct) is not {} pair)return(404,null);
        var state=StructuredHomeworkState.Read(a);
        if(state.History.Any(x=>x.ReopenOperation==request.OperationId))return(409,new {code="prior_attempt"});
        if(state.ReopenOperation==request.OperationId)return(200,new {state.Id,state.Version});
        if(!pair.Spec.Policy.AllowResubmission||state.SubmissionId is not Guid previous||state.SubmittedAt is not {} submitted||
            state.History.Count>=4||a.SubmissionAttachmentId.HasValue||HardLate(a,pair.Spec,clock.GetUtcNow()))
            return(409,new{code="reopen_unavailable"});
        state.History.Add(new(state.Id,previous,submitted,state.Drafts,state.Results,a.ScorePercent,state.StartOperation,state.ReopenOperation,state.Reviews));
        var next=new StructuredHomeworkState{Id=Guid.NewGuid(),Version=state.Version+1,ReopenOperation=request.OperationId,History=state.History};
        a.Answer=null;a.SubmissionId=null;a.SubmittedAt=null;a.ScorePercent=null;a.TeacherFeedback=null;a.GradedAt=null;a.GradeRequestId=null;
        if(!next.Save(a))return(409,new{code="state_limit"});
        await db.SaveChangesAsync(ct);await tx.CommitAsync(ct);
        return(200,new {next.Id,next.Version});
    }
}
