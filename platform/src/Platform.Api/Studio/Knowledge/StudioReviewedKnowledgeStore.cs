using System.Globalization;
using System.Runtime.CompilerServices;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Studio.Knowledge;

internal static class StudioReviewedKnowledgeStore
{
    internal const int MaximumEvidence=10_000, MaximumSkillsPerItem=32, MaximumCandidates=2_000;
    internal const string ModelRevision="tas-reviewed-exact-bank-bkt-1";
    internal static readonly BktParameters PrototypeParameters=new(.2m,.1m,.2m,.1m);
    internal const string Label="Учебная модель освоения по подтверждённым самостоятельным ответам; не оценка ЕГЭ/ОГЭ";
    private static readonly JsonSerializerOptions Wire=new(JsonSerializerDefaults.Web);
    internal sealed record Skill(Guid Id,string Title,string Digest,int Position,string Exam,string Subject);
    internal sealed record Candidate(Guid TaskId,int TaskRevision,string TaskDigest,Guid SkillId,string SkillDigest,int Position);
    internal sealed record Receipt(Guid AssignmentId,Guid ItemId,Guid RecipientMembershipId,Guid RecipientStudentId,Guid StudioLessonId,int PublishedVersion,
        Guid SubmissionOperationId,DateTimeOffset SubmittedAt,string SubmissionDigest,Guid TaskId,int TaskRevision,string StatementSha256,string TaskDigest,
        string RubricDigest,string AnswerSha256,bool Correct,Guid SkillId,string SkillDigest,int SkillPosition,Guid ReviewOperationId,string ReviewDigest,
        Guid ReviewedByMembershipId,DateTimeOffset ReviewedAt,long CommittedSequence,bool ConfirmedUnaided)
    {
        internal KnowledgeSkillPin SkillPin=>new(SkillId.ToString("D")+"@"+SkillDigest,1);
        internal KnowledgeTaskPin TaskPin=>new(TaskId.ToString("D"),TaskRevision.ToString(CultureInfo.InvariantCulture));
        internal object View()=>new{AssignmentId,ItemId,TaskId,TaskRevision,SkillId,SkillDigest,SkillPosition,
            ReviewOperationId,ReviewedAt,CommittedSequence,ConfirmedUnaided,Correct,reason="teacher_confirmed_unaided",label=Label};
        internal KnowledgeEvidence Evidence(Guid workspace)=>new(new(workspace,RecipientMembershipId),ReviewOperationId,CommittedSequence,SkillPin,TaskPin,
            Correct?KnowledgeObservation.IndependentCorrect:KnowledgeObservation.IndependentIncorrect);
    }
    internal sealed record CompletedItem(StudioBankAssessmentStore.Item Item,StudioBankAssessmentStore.Answer Answer);
    internal sealed record CompletedAssessment(StudioBankAssessmentStore.Header Header,CompletedItem[] Items);
    internal sealed record ReviewPin(Guid OperationId,Guid SkillId,string SkillDigest,int SkillPosition,bool ConfirmedUnaided);
    internal static StudioSchemaReadiness.State CombineSchema(StudioSchemaReadiness.State heads,StudioSchemaReadiness.State evidence)=>
        heads==evidence?heads:StudioSchemaReadiness.State.Partial;

    internal static async Task<StudioSchemaReadiness.State> Schema(PlatformDbContext db,CancellationToken ct)
    {
        const string migration="20261231024000_StudioReviewedKnowledge";
        // Catalog and ledger only. Missing tables/columns or unreadable ledger
        // are never used as data relations; no runtime privilege changes.
        var heads=await StudioSchemaReadiness.Check(db,"platform.\"StudioKnowledgeLearnerHeads\"",migration,
            ["workspace_id","recipient_membership_id","recipient_student_id","last_sequence"],ct);
        if(heads==StudioSchemaReadiness.State.Partial)return heads;
        var evidence=await StudioSchemaReadiness.Check(db,"platform.\"StudioReviewedKnowledgeEvidence\"",migration,
            ["workspace_id","assignment_id","item_id","recipient_membership_id","recipient_student_id","studio_lesson_id","published_version",
             "submission_operation_id","submitted_at","submission_digest","task_id","task_revision","statement_sha256","task_digest","rubric_digest",
             "answer_sha256","correct","skill_id","skill_digest","skill_position","review_operation_id","review_digest","reviewed_by_membership_id",
             "reviewed_at","committed_sequence","confirmed_unaided"],ct);
        return CombineSchema(heads,evidence);
    }
    internal static bool DigestValid(string? digest)=>digest is {Length:64}&&digest.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f');
    internal static string Hash(object value)=>StudioLessonDefinition.Hash(StudioDocument.CanonicalJson(JsonSerializer.SerializeToElement(value,Wire)));
    internal static string ReviewDigest(Guid assignment,Guid item,ReviewPin pin)=>Hash(new{assignment,item,pin.OperationId,pin.SkillId,pin.SkillDigest,pin.SkillPosition,pin.ConfirmedUnaided});
    internal static bool ValidPin(ReviewPin? pin)=>pin is {OperationId:var op,SkillId:var skill,SkillPosition:>=1 and <=500,ConfirmedUnaided:true}&&op!=Guid.Empty&&skill!=Guid.Empty&&DigestValid(pin.SkillDigest);

    // Verify persisted positional exact submission as a whole; no review of a
    // partially written answer set or client supplied result. Recompute native
    // exact scorer when resolving new evidence. Receipt replay may use the
    // immutable bank sidecar snapshot after a catalog change, never a new score.
    internal static CompletedAssessment? Completed(StudioBankAssessmentStore.Header? header,
        IReadOnlyList<StudioBankAssessmentStore.Item> items,IReadOnlyList<StudioBankAssessmentStore.Answer> answers)
    {
        if(header is not {SubmittedAt:not null,SubmissionOperationId:not null,SubmissionDigest:not null}||
            header.AssignmentId==Guid.Empty||header.SubmissionOperationId==Guid.Empty||!DigestValid(header.SubmissionDigest)||
            items.Count is <1 or >StudioBankAssessmentStore.MaximumItems||answers.Count!=items.Count||
            items.Select(i=>i.ItemId).Distinct().Count()!=items.Count||answers.Select(a=>a.ItemId).Distinct().Count()!=answers.Count)return null;
        var byId=answers.ToDictionary(a=>a.ItemId);List<CompletedItem> completed=[];
        foreach(var i in items.OrderBy(i=>i.Position))
        {
            if(i.Position!=completed.Count+1||i.ItemId==Guid.Empty||i.TaskId==Guid.Empty||i.TaskRevision<=0||
                !DigestValid(i.StatementSha256)||!DigestValid(i.TaskDigest)||!DigestValid(i.RubricDigest)||
                !byId.TryGetValue(i.ItemId,out var answer)||answer.SubmittedAt!=header.SubmittedAt||answer.Kind!=i.AnswerKind)return null;
            completed.Add(new(i,answer));
        }
        var normalized=completed.Select(i=>(i.Item.ItemId,i.Answer.Text));
        return StudioBankAssessmentStore.SubmissionDigest(normalized)==header.SubmissionDigest?new(header,completed.ToArray()):null;
    }
    internal static bool Reviewable(CompletedItem item,StudioBankAssessmentStore.Resolved? resolved)
    {
        if(resolved is null||resolved.Item!=item.Item||item.Item.AnswerKind!="exact"||item.Answer.Kind!="exact"||
            string.IsNullOrWhiteSpace(item.Answer.Text)||item.Answer.Correct is null)return false;
        try
        {
            var score=StructuredHomeworkScoring.Score(resolved.Rubric,JsonSerializer.SerializeToElement(item.Answer.Text),default,foldExactDecimalSeparator:true);
            return score.Kind=="exact"&&score.Correct==item.Answer.Correct;
        }
        catch(Exception e) when(e is ArgumentException or InvalidOperationException or JsonException or FormatException){return false;}
    }
    internal static bool MatchesReceipt(Receipt receipt,StudioPersonalStore.AssignmentRow row,CompletedAssessment completed,CompletedItem item)
        =>receipt.AssignmentId==row.Id&&receipt.ItemId==item.Item.ItemId&&receipt.RecipientMembershipId==row.RecipientMembershipId&&
        receipt.RecipientStudentId==row.RecipientStudentId&&receipt.StudioLessonId==row.StudioLessonId&&receipt.PublishedVersion==row.Version&&
        receipt.SubmissionOperationId==completed.Header.SubmissionOperationId&&receipt.SubmittedAt==completed.Header.SubmittedAt&&
        receipt.SubmissionDigest==completed.Header.SubmissionDigest&&receipt.TaskId==item.Item.TaskId&&receipt.TaskRevision==item.Item.TaskRevision&&
        receipt.StatementSha256==item.Item.StatementSha256&&receipt.TaskDigest==item.Item.TaskDigest&&receipt.RubricDigest==item.Item.RubricDigest&&
        item.Item.AnswerKind=="exact"&&item.Answer.Kind=="exact"&&!string.IsNullOrWhiteSpace(item.Answer.Text)&&item.Answer.Correct is not null&&
        receipt.AnswerSha256==Hash(item.Answer.Text)&&receipt.Correct==item.Answer.Correct&&receipt.ConfirmedUnaided;

    internal static Task<List<Skill>> Skills(PlatformDbContext db,Guid workspace,Guid task,int revision,CancellationToken ct)=>db.Database.SqlQuery<Skill>($"""
        SELECT s.id AS "Id",s.title AS "Title",s.content_digest AS "Digest",min(st.position)::int AS "Position",s.exam AS "Exam",s.subject AS "Subject"
        FROM platform."PracticeSkillTasks" st JOIN platform."PracticeSkills" s ON (s.workspace_id,s.id)=(st.workspace_id,st.skill_id)
        JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(st.workspace_id,st.task_id,st.revision)
        WHERE st.workspace_id={workspace} AND st.task_id={task} AND st.revision={revision} AND r.subject=s.subject AND r.exam=s.exam
        GROUP BY s.id,s.title,s.content_digest,s.exam,s.subject HAVING count(*)=1
        ORDER BY s.title,s.id LIMIT {MaximumSkillsPerItem+1}
        """).ToListAsync(ct);
    internal static Skill? Choose(IReadOnlyList<Skill> skills,ReviewPin pin)
    {
        if(skills.Count>MaximumSkillsPerItem)return null;
        return skills.Where(s=>s.Id==pin.SkillId&&s.Digest==pin.SkillDigest&&s.Position==pin.SkillPosition&&DigestValid(s.Digest)).Take(2).ToArray() is [var match]?match:null;
    }

    // Hold the exact selected skill's row (including new relation inserts)
    // and immutable task/answer rows for the review transaction. Source
    // refresh cannot change the evaluated rubric or skill relation between
    // verification and authoritative receipt commit.
    internal static async Task<bool> LockCatalog(PlatformDbContext db,Guid workspace,StudioBankAssessmentStore.Item item,ReviewPin pin,CancellationToken ct)
    {
        var rows=await db.Database.SqlQuery<int>($"""
            SELECT 1 AS "Value" FROM platform."PracticeSkillTasks" st
            JOIN platform."PracticeSkills" s ON (s.workspace_id,s.id)=(st.workspace_id,st.skill_id)
            JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(st.workspace_id,st.task_id,st.revision)
            JOIN platform."PracticeTaskAnswers" ans ON (ans.workspace_id,ans.task_id,ans.revision)=(r.workspace_id,r.task_id,r.revision)
            WHERE st.workspace_id={workspace} AND st.skill_id={pin.SkillId} AND st.position={pin.SkillPosition}
              AND st.task_id={item.TaskId} AND st.revision={item.TaskRevision} AND s.content_digest={pin.SkillDigest}
              AND r.content_digest={item.TaskDigest} AND r.answer_kind='exact' AND r.exam=s.exam AND r.subject=s.subject
            FOR UPDATE OF s FOR SHARE OF st,r,ans
            """).ToListAsync(ct);
        return rows.Count==1;
    }

    private const string Columns="""
        e.assignment_id AS "AssignmentId",e.item_id AS "ItemId",e.recipient_membership_id AS "RecipientMembershipId",e.recipient_student_id AS "RecipientStudentId",
        e.studio_lesson_id AS "StudioLessonId",e.published_version AS "PublishedVersion",e.submission_operation_id AS "SubmissionOperationId",e.submitted_at AS "SubmittedAt",
        e.submission_digest AS "SubmissionDigest",e.task_id AS "TaskId",e.task_revision AS "TaskRevision",e.statement_sha256 AS "StatementSha256",e.task_digest AS "TaskDigest",
        e.rubric_digest AS "RubricDigest",e.answer_sha256 AS "AnswerSha256",e.correct AS "Correct",e.skill_id AS "SkillId",e.skill_digest AS "SkillDigest",e.skill_position AS "SkillPosition",
        e.review_operation_id AS "ReviewOperationId",e.review_digest AS "ReviewDigest",e.reviewed_by_membership_id AS "ReviewedByMembershipId",e.reviewed_at AS "ReviewedAt",
        e.committed_sequence AS "CommittedSequence",e.confirmed_unaided AS "ConfirmedUnaided"
        """;
    private static FormattableString ReceiptQuery(FormattableString suffix)=>FormattableStringFactory.Create("SELECT "+Columns+" FROM platform.\"StudioReviewedKnowledgeEvidence\" e "+suffix.Format,suffix.GetArguments());
    internal static Task<List<Receipt>> Receipts(PlatformDbContext db,Guid workspace,Guid assignment,CancellationToken ct)=>db.Database.SqlQuery<Receipt>(ReceiptQuery($"WHERE e.workspace_id={workspace} AND e.assignment_id={assignment} ORDER BY e.committed_sequence")).ToListAsync(ct);
    internal static Task<Receipt?> Read(PlatformDbContext db,Guid workspace,Guid assignment,Guid item,CancellationToken ct)=>db.Database.SqlQuery<Receipt>(ReceiptQuery($"WHERE e.workspace_id={workspace} AND e.assignment_id={assignment} AND e.item_id={item}")).SingleOrDefaultAsync(ct);
    internal static Task<bool> Conflicts(PlatformDbContext db,Guid workspace,Guid member,Guid task,int revision,Guid operation,CancellationToken ct)=>db.Database.SqlQuery<bool>($"""
        SELECT EXISTS(SELECT 1 FROM platform."StudioReviewedKnowledgeEvidence" WHERE workspace_id={workspace} AND
            (review_operation_id={operation} OR (recipient_membership_id={member} AND task_id={task} AND task_revision={revision}))) AS "Value"
        """).SingleAsync(ct);

    internal static async Task<long?> LockHead(PlatformDbContext db,Guid workspace,StudioPersonalStore.AssignmentRow a,bool create,CancellationToken ct)
    {
        if(create)await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."StudioKnowledgeLearnerHeads"(workspace_id,recipient_membership_id,recipient_student_id,last_sequence)
            VALUES({workspace},{a.RecipientMembershipId},{a.RecipientStudentId},0) ON CONFLICT(workspace_id,recipient_membership_id) DO NOTHING
            """,ct);
        var rows=await db.Database.SqlQuery<long>($"""
            SELECT last_sequence AS "Value" FROM platform."StudioKnowledgeLearnerHeads" WHERE workspace_id={workspace}
              AND recipient_membership_id={a.RecipientMembershipId} AND recipient_student_id={a.RecipientStudentId} FOR UPDATE
            """).ToListAsync(ct);
        return rows.Count==1?rows[0]:null;
    }
    internal static Task<int> Advance(PlatformDbContext db,Guid workspace,StudioPersonalStore.AssignmentRow a,long prior,CancellationToken ct)=>db.Database.ExecuteSqlInterpolatedAsync($"""
        UPDATE platform."StudioKnowledgeLearnerHeads" SET last_sequence={prior+1} WHERE workspace_id={workspace}
          AND recipient_membership_id={a.RecipientMembershipId} AND recipient_student_id={a.RecipientStudentId} AND last_sequence={prior}
        """,ct);
    internal static Task<int> Insert(PlatformDbContext db,Guid workspace,Receipt r,CancellationToken ct)=>db.Database.ExecuteSqlInterpolatedAsync($"""
      INSERT INTO platform."StudioReviewedKnowledgeEvidence"(workspace_id,assignment_id,item_id,recipient_membership_id,recipient_student_id,
        studio_lesson_id,published_version,submission_operation_id,submitted_at,submission_digest,task_id,task_revision,statement_sha256,task_digest,
        rubric_digest,answer_sha256,correct,skill_id,skill_digest,skill_position,review_operation_id,review_digest,reviewed_by_membership_id,reviewed_at,committed_sequence,confirmed_unaided)
      VALUES({workspace},{r.AssignmentId},{r.ItemId},{r.RecipientMembershipId},{r.RecipientStudentId},{r.StudioLessonId},{r.PublishedVersion},
        {r.SubmissionOperationId},{r.SubmittedAt},{r.SubmissionDigest},{r.TaskId},{r.TaskRevision},{r.StatementSha256},{r.TaskDigest},{r.RubricDigest},{r.AnswerSha256},{r.Correct},
        {r.SkillId},{r.SkillDigest},{r.SkillPosition},{r.ReviewOperationId},{r.ReviewDigest},{r.ReviewedByMembershipId},{r.ReviewedAt},{r.CommittedSequence},{r.ConfirmedUnaided})
      """,ct);
    internal static Receipt CreateReceipt(StudioTeacher teacher,StudioPersonalStore.AssignmentRow a,CompletedAssessment completed,CompletedItem item,Skill skill,ReviewPin pin,long sequence,DateTimeOffset now)=>
        new(a.Id,item.Item.ItemId,a.RecipientMembershipId,a.RecipientStudentId,a.StudioLessonId,a.Version,
            completed.Header.SubmissionOperationId!.Value,completed.Header.SubmittedAt!.Value,completed.Header.SubmissionDigest!,
            item.Item.TaskId,item.Item.TaskRevision,item.Item.StatementSha256,item.Item.TaskDigest,item.Item.RubricDigest,Hash(item.Answer.Text!),item.Answer.Correct!.Value,
            skill.Id,skill.Digest,skill.Position,pin.OperationId,ReviewDigest(a.Id,item.Item.ItemId,pin),teacher.Membership,now,sequence,true);
    internal sealed record CurrentMatch(Guid ReviewOperationId,string AnswerText,Guid SkillId,string SkillTitle,string SkillDigest,string Exam,string Subject);
    internal static Task<List<Receipt>> History(PlatformDbContext db,StudioTeacher teacher,StudioPersonalStore.AssignmentRow a,CancellationToken ct)=>
        db.Database.SqlQuery<Receipt>(ReceiptQuery($"""
            JOIN platform."StudioAssignments" assignment ON (assignment.workspace_id,assignment.id)=(e.workspace_id,e.assignment_id)
            JOIN platform."StudioLessons" lesson ON (lesson.workspace_id,lesson.id)=(assignment.workspace_id,assignment.studio_lesson_id)
            WHERE e.workspace_id={teacher.Workspace} AND e.recipient_membership_id={a.RecipientMembershipId} AND e.recipient_student_id={a.RecipientStudentId}
              AND (({a.ClassKind}='individual' AND assignment.individual_class_id={a.ClassId}) OR ({a.ClassKind}='group' AND assignment.group_class_id={a.ClassId}))
              AND ({teacher.Owner} OR lesson.creator_membership_id={teacher.Membership})
            ORDER BY e.committed_sequence LIMIT {MaximumEvidence+1}
            """)).ToListAsync(ct);
    internal static Task<List<CurrentMatch>> CurrentMatches(PlatformDbContext db,StudioTeacher teacher,StudioPersonalStore.AssignmentRow a,CancellationToken ct)=>
        db.Database.SqlQuery<CurrentMatch>($"""
            SELECT e.review_operation_id AS "ReviewOperationId", answer.answer AS "AnswerText", s.id AS "SkillId",s.title AS "SkillTitle",s.content_digest AS "SkillDigest",s.exam AS "Exam",s.subject AS "Subject"
            FROM platform."StudioReviewedKnowledgeEvidence" e
            JOIN platform."StudioAssignments" assignment ON (assignment.workspace_id,assignment.id)=(e.workspace_id,e.assignment_id)
            JOIN platform."StudioLessons" lesson ON (lesson.workspace_id,lesson.id)=(assignment.workspace_id,assignment.studio_lesson_id)
            JOIN platform."StudioBankAssessments" assessment ON (assessment.workspace_id,assessment.assignment_id)=(e.workspace_id,e.assignment_id)
            JOIN platform."StudioBankAssessmentItems" i ON (i.workspace_id,i.assignment_id,i.item_id)=(e.workspace_id,e.assignment_id,e.item_id)
            JOIN platform."StudioBankAssessmentAnswers" answer ON (answer.workspace_id,answer.assignment_id,answer.item_id)=(e.workspace_id,e.assignment_id,e.item_id)
            JOIN platform."PracticeSkillTasks" st ON (st.workspace_id,st.skill_id,st.position)=(e.workspace_id,e.skill_id,e.skill_position)
            JOIN platform."PracticeSkills" s ON (s.workspace_id,s.id)=(st.workspace_id,st.skill_id)
            JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(st.workspace_id,st.task_id,st.revision)
            WHERE e.workspace_id={teacher.Workspace} AND e.recipient_membership_id={a.RecipientMembershipId} AND e.recipient_student_id={a.RecipientStudentId}
              AND (({a.ClassKind}='individual' AND assignment.individual_class_id={a.ClassId}) OR ({a.ClassKind}='group' AND assignment.group_class_id={a.ClassId}))
              AND ({teacher.Owner} OR lesson.creator_membership_id={teacher.Membership}) AND e.confirmed_unaided
              AND assessment.recipient_membership_id=e.recipient_membership_id AND assessment.recipient_student_id=e.recipient_student_id
              AND assessment.studio_lesson_id=e.studio_lesson_id AND assessment.published_version=e.published_version
              AND assessment.submission_operation_id=e.submission_operation_id AND assessment.submission_digest=e.submission_digest AND assessment.submitted_at=e.submitted_at
              AND i.task_id=e.task_id AND i.task_revision=e.task_revision AND i.statement_sha256=e.statement_sha256 AND i.task_digest=e.task_digest AND i.rubric_digest=e.rubric_digest AND i.answer_kind='exact'
              AND answer.kind='exact' AND answer.correct=e.correct AND answer.submitted_at=e.submitted_at AND answer.answer IS NOT NULL
              AND st.task_id=e.task_id AND st.revision=e.task_revision AND s.content_digest=e.skill_digest AND r.content_digest=e.task_digest
              AND r.exam=s.exam AND r.subject=s.subject
              AND (SELECT count(*) FROM platform."PracticeSkillTasks" d WHERE d.workspace_id=e.workspace_id AND d.skill_id=e.skill_id AND d.task_id=e.task_id AND d.revision=e.task_revision)=1
            ORDER BY e.committed_sequence LIMIT {MaximumEvidence+1}
            """).ToListAsync(ct);
    internal static Task<List<Candidate>> Candidates(PlatformDbContext db,Guid workspace,Guid member,CurrentMatch match,CancellationToken ct)=>
        db.Database.SqlQuery<Candidate>($"""
            SELECT st.task_id AS "TaskId",st.revision AS "TaskRevision",r.content_digest AS "TaskDigest",s.id AS "SkillId",s.content_digest AS "SkillDigest",min(st.position)::int AS "Position"
            FROM platform."PracticeSkillTasks" st JOIN platform."PracticeSkills" s ON (s.workspace_id,s.id)=(st.workspace_id,st.skill_id)
            JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(st.workspace_id,st.task_id,st.revision)
            JOIN platform."PracticeCatalogTasks" t ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
            WHERE st.workspace_id={workspace} AND st.skill_id={match.SkillId} AND s.content_digest={match.SkillDigest}
              AND r.exam=s.exam AND r.subject=s.subject AND r.answer_kind='exact'
              AND NOT EXISTS(SELECT 1 FROM platform."StudioBankAssessments" a JOIN platform."StudioBankAssessmentItems" i ON (i.workspace_id,i.assignment_id)=(a.workspace_id,a.assignment_id)
                WHERE a.workspace_id={workspace} AND a.recipient_membership_id={member} AND i.task_id=st.task_id)
            GROUP BY st.task_id,st.revision,r.content_digest,s.id,s.content_digest HAVING count(*)=1
            ORDER BY min(st.position),st.task_id,st.revision LIMIT 501
            """).ToListAsync(ct);

}
