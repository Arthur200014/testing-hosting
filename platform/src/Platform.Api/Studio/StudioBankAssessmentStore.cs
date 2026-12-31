using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Studio;

// A private formative bank sidecar. No rubric copy, public task IDs, official
// grades, native Studio numeric score coercion, or automatic BKT event.
internal static class StudioBankAssessmentStore
{
    internal const int MaximumItems=10;
    internal const string FeedbackLabel="Учебная проверка, не официальный балл экзамена";
    private const int MaximumAnswerBytes=256*1024, MaximumSolutionsBytes=512*1024;
    internal sealed record Header(Guid AssignmentId, string RequestDigest,DateTimeOffset CreatedAt,DateTimeOffset? SubmittedAt,
        Guid? SubmissionOperationId,string? SubmissionDigest,DateTimeOffset? CancelledAt=null,Guid? CancellationOperationId=null,
        Guid? CancelledByMembershipId=null,string? CancellationReason=null);
    internal sealed record Item(Guid ItemId,int Position,Guid TaskId,int TaskRevision,string StatementSha256,string TaskDigest,string RubricDigest,string AnswerKind);
    internal sealed record Answer(Guid ItemId,string? Text,bool? Correct,string Kind,DateTimeOffset SubmittedAt);
    internal sealed record Resolved(Item Item,string Prompt,PracticePrivateAnswer Rubric);

    internal static Task<Header?> Read(PlatformDbContext db,Guid w,StudioPersonalStore.AssignmentRow a,CancellationToken ct)=>
        db.Database.SqlQuery<Header>($"""
          SELECT assignment_id AS "AssignmentId",request_digest AS "RequestDigest",created_at AS "CreatedAt",submitted_at AS "SubmittedAt",
            submission_operation_id AS "SubmissionOperationId",submission_digest AS "SubmissionDigest",cancelled_at AS "CancelledAt",
            cancellation_operation_id AS "CancellationOperationId",cancelled_by_membership_id AS "CancelledByMembershipId",cancellation_reason AS "CancellationReason"
          FROM platform."StudioBankAssessments" WHERE workspace_id={w} AND assignment_id={a.Id}
            AND recipient_membership_id={a.RecipientMembershipId} AND recipient_student_id={a.RecipientStudentId}
            AND studio_lesson_id={a.StudioLessonId} AND published_version={a.Version}
          """).SingleOrDefaultAsync(ct);
    internal static Task<List<Item>> Items(PlatformDbContext db,Guid w,Guid assignment,CancellationToken ct)=>
        db.Database.SqlQuery<Item>($"""
          SELECT item_id AS "ItemId",position AS "Position",task_id AS "TaskId",task_revision AS "TaskRevision",
            statement_sha256 AS "StatementSha256",task_digest AS "TaskDigest",rubric_digest AS "RubricDigest",answer_kind AS "AnswerKind"
          FROM platform."StudioBankAssessmentItems" WHERE workspace_id={w} AND assignment_id={assignment} ORDER BY position
          """).ToListAsync(ct);
    internal static Task<List<Answer>> Answers(PlatformDbContext db,Guid w,Guid assignment,CancellationToken ct)=>
        db.Database.SqlQuery<Answer>($"""
          SELECT item_id AS "ItemId",answer AS "Text",correct AS "Correct",kind AS "Kind",submitted_at AS "SubmittedAt"
          FROM platform."StudioBankAssessmentAnswers" WHERE workspace_id={w} AND assignment_id={assignment}
          """).ToListAsync(ct);

    // Bound answer/solution bytes before reading the authoritative pinned row.
    private static Task<string?> TaskDigest(PlatformDbContext db,Guid w,Guid task,int revision,CancellationToken ct)=>
        db.Database.SqlQuery<string>($"""
          SELECT r.content_digest AS "Value" FROM platform."PracticeTaskRevisions" r JOIN platform."PracticeTaskAnswers" a
            ON (r.workspace_id,r.task_id,r.revision)=(a.workspace_id,a.task_id,a.revision)
          WHERE r.workspace_id={w} AND r.task_id={task} AND r.revision={revision}
            AND octet_length(a.answer::text)<={MaximumAnswerBytes} AND octet_length(a.solutions::text)<={MaximumSolutionsBytes}
          """).SingleOrDefaultAsync(ct);
    internal static string RubricDigest(PracticePrivateAnswer a)=>StudioLessonDefinition.Hash(StudioDocument.CanonicalPracticeBankJson(JsonSerializer.SerializeToElement(new
    {
        a.Exam,a.Subject,a.AnswerKind,answer=PracticeEndpoints.Json(a.AnswerJson),solutions=PracticeEndpoints.Json(a.SolutionsJson),
        spec=a.AnswerSpecJson is null?(JsonElement?)null:PracticeEndpoints.Json(a.AnswerSpecJson)
    })));

    // Shared receipt codec for the server submit and reviewed BKT
    // revalidation. Position order is authoritative, null remains explicit,
    // a missing answer is normalized to null BEFORE this method. Empty
    // string, literal "null", changed order and changed answer remain distinct.
    internal static string SubmissionDigest(IEnumerable<(Guid ItemId,string? Answer)> items)=>
        StudioLessonDefinition.Hash(StudioDocument.CanonicalPracticeBankJson(JsonSerializer.SerializeToElement(
            items.Select(x=>new{itemId=x.ItemId,answer=x.Answer}).ToArray())));

    internal static async Task<Resolved?> Resolve(PlatformDbContext db,PracticeActor actor,Guid task,int revision,Guid itemId,int position,CancellationToken ct)
    {
        var digest=await TaskDigest(db,actor.Workspace,task,revision,ct);
        if(digest is not {Length:64}||!digest.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f'))return null;
        var source=await PracticeEndpoints.ReadTask(db,actor,task,revision,ct);
        var rubric=await PracticeEndpoints.ReadAnswer(db,actor,task,revision,ct);
        if(source is null||rubric is null||source.AnswerKind!=rubric.AnswerKind)return null;
        // Reuse the already strictly admitted complete text-only Mathematics
        // statement. Coherent ОГЭ 1–5, figures, choice/table and arbitrary
        // expression equivalence are expressly not enabled by this lane.
        try
        {
            var fragment=StudioCompositionEndpoints.PracticeFragment(new("bank",1,"practice-task",default),source);
            if(fragment is null)return null;
            _=StructuredHomeworkScoring.Score(rubric,default,default,foldExactDecimalSeparator:true);
            var prompt=fragment.Document.GetProperty("pages")[0].GetProperty("blocks")[0].GetProperty("config").GetProperty("text").GetString()!;
            return new(new(itemId,position,task,revision,fragment.Pin.Sha256,digest,RubricDigest(rubric),source.AnswerKind),prompt,rubric);
        }
        catch(Exception ex) when(ex is JsonException or InvalidOperationException or ArgumentException or FormatException){return null;}
    }
    internal static async Task<Resolved[]?> ReadResolved(PlatformDbContext db,PracticeActor actor,Guid assignment,CancellationToken ct)
    {
        var items=await Items(db,actor.Workspace,assignment,ct);
        if(items.Count is <1 or >MaximumItems)return null;
        List<Resolved> result=[];
        foreach(var item in items)
        {
            var current=await Resolve(db,actor,item.TaskId,item.TaskRevision,item.ItemId,item.Position,ct);
            if(current is null||current.Item!=item||item.Position!=result.Count+1)return null;
            result.Add(current);
        }
        return result.ToArray();
    }
    internal static Task<int> Insert(PlatformDbContext db,StudioTeacher teacher,StudioPersonalStore.AssignmentRow a,string digest,DateTimeOffset now,CancellationToken ct)=>
        db.Database.ExecuteSqlInterpolatedAsync($"""
          INSERT INTO platform."StudioBankAssessments"(workspace_id,assignment_id,recipient_membership_id,recipient_student_id,studio_lesson_id,published_version,
            created_by_membership_id,created_at,request_digest)
          VALUES({teacher.Workspace},{a.Id},{a.RecipientMembershipId},{a.RecipientStudentId},{a.StudioLessonId},{a.Version},{teacher.Membership},{now},{digest})
          """,ct);
    internal static Task<int> InsertItem(PlatformDbContext db,Guid w,Guid assignment,Item i,CancellationToken ct)=>
        db.Database.ExecuteSqlInterpolatedAsync($"""
          INSERT INTO platform."StudioBankAssessmentItems"(workspace_id,assignment_id,item_id,position,task_id,task_revision,statement_sha256,task_digest,rubric_digest,answer_kind)
          VALUES({w},{assignment},{i.ItemId},{i.Position},{i.TaskId},{i.TaskRevision},{i.StatementSha256},{i.TaskDigest},{i.RubricDigest},{i.AnswerKind})
          """,ct);
    internal static Task<int> InsertAnswer(PlatformDbContext db,Guid w,Guid assignment,Answer a,CancellationToken ct)=>
        db.Database.ExecuteSqlInterpolatedAsync($"""
          INSERT INTO platform."StudioBankAssessmentAnswers"(workspace_id,assignment_id,item_id,answer,correct,kind,submitted_at)
          VALUES({w},{assignment},{a.ItemId},{a.Text},{a.Correct},{a.Kind},{a.SubmittedAt})
          """,ct);
    internal static Task<int> Complete(PlatformDbContext db,Guid w,Guid assignment,Guid op,string digest,DateTimeOffset now,CancellationToken ct)=>
        db.Database.ExecuteSqlInterpolatedAsync($"""
          UPDATE platform."StudioBankAssessments" SET submitted_at={now},submission_operation_id={op},submission_digest={digest}
          WHERE workspace_id={w} AND assignment_id={assignment} AND submitted_at IS NULL AND cancelled_at IS NULL
          """,ct);
    internal static Task<bool> HasAnswers(PlatformDbContext db,Guid w,Guid assignment,CancellationToken ct)=>
        db.Database.SqlQuery<bool>($"""
          SELECT EXISTS(SELECT 1 FROM platform."StudioBankAssessmentAnswers" WHERE workspace_id={w} AND assignment_id={assignment}) AS "Value"
          """).SingleAsync(ct);
    internal static Task<int> Cancel(PlatformDbContext db,StudioTeacher teacher,Guid assignment,Guid op,string reason,DateTimeOffset now,CancellationToken ct)=>
        db.Database.ExecuteSqlInterpolatedAsync($"""
          UPDATE platform."StudioBankAssessments" SET cancelled_at={now},cancellation_operation_id={op},
            cancelled_by_membership_id={teacher.Membership},cancellation_reason={reason}
          WHERE workspace_id={teacher.Workspace} AND assignment_id={assignment} AND submitted_at IS NULL AND cancelled_at IS NULL
          """,ct);
}
