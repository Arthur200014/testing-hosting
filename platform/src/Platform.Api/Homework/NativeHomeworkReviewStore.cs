using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.AI;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Homework;

internal static class NativeHomeworkReviewStore
{
    internal sealed record ReviewDecision(Guid EvaluationId, string Decision, int ScorePercent, DateTimeOffset ReviewedAt);

    internal static Task<Guid?> RequestId(PlatformDbContext db, Guid w, Guid assignment,Guid submission,CancellationToken ct) =>
        db.Database.SqlQuery<Guid?>($"""
            SELECT request_id AS "Value" FROM platform."NativeHomeworkAiChecks"
            WHERE workspace_id={w} AND assignment_id={assignment} AND submission_id={submission}
            """).SingleOrDefaultAsync(ct);

    internal static async Task<AiGradeStatus?> ReadRequest(PlatformDbContext db,Guid w,NativeHomeworkAssignment assignment,
        NativeHomeworkRubricStore.VersionRow? pin,CancellationToken ct)
    {
        if(assignment.SubmissionId is not Guid submission||pin is null||assignment.Answer is null)return null;
        var id=await RequestId(db,w,assignment.Id,submission,ct);
        if(id is null)return null;
        var result=await AiGradeQueue.ReadAsync(db,w,assignment.Id,submission,id.Value,ct);
        if(result is null||result.Id!=id||result.SubmissionId!=submission||result.RubricVersion!=pin.Version||
            result.InputSha256!=NumericHomeworkEvaluator.AnswerSha256(assignment.Answer)||
            result.RubricSha256!=pin.RubricSha256)
            throw new InvalidOperationException("Homework review receipt mismatch.");
        return result;
    }

    internal static Task<int> BindRequest(PlatformDbContext db,Guid w,Guid assignment,Guid submission,Guid request,
        int version,Guid member,CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."NativeHomeworkAiChecks" (workspace_id,assignment_id,submission_id,request_id,
                rubric_version,requested_by_membership_id)
            VALUES ({w},{assignment},{submission},{request},{version},{member}) ON CONFLICT DO NOTHING
            """,ct);

    internal static Task<ReviewDecision?> Decision(PlatformDbContext db,Guid w,Guid assignment,CancellationToken ct) =>
        db.Database.SqlQuery<ReviewDecision>($"""
            SELECT evaluation_id AS "EvaluationId",decision AS "Decision",score_percent AS "ScorePercent",
                reviewed_at AS "ReviewedAt" FROM platform."NativeHomeworkReviewDecisions"
            WHERE workspace_id={w} AND assignment_id={assignment}
            """).SingleOrDefaultAsync(ct);

    internal static async Task<bool> IsReadyDecision(PlatformDbContext db,Guid w,NativeHomeworkAssignment assignment,
        GradeNativeAnswerRequest grade,CancellationToken ct)
    {
        if(grade.EvaluationId is not Guid id||id==Guid.Empty||grade.Decision is not ("accepted" or "overridden"))return false;
        var pin=await NativeHomeworkRubricStore.Pin(db,w,assignment.Id,ct);
        if(pin is null||!pin.Valid())return false;
        var request=await ReadRequest(db,w,assignment,pin,ct);
        if(request is not {State:"ready",Evidence:not null}||request.Id!=id)return false;
        return grade.Decision=="overridden" || request.Evidence.SuggestedScorePercent.HasValue&&
            request.Evidence.SuggestedScorePercent.Value==grade.ScorePercent;
    }

    internal static Task<int> SaveDecision(PlatformDbContext db,Guid w,NativeHomeworkAssignment assignment,
        GradeNativeAnswerRequest request,Guid reviewer,DateTimeOffset now,CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."NativeHomeworkReviewDecisions" (workspace_id,assignment_id,submission_id,
                evaluation_id,grade_request_id,reviewer_membership_id,decision,score_percent,reviewed_at)
            VALUES ({w},{assignment.Id},{assignment.SubmissionId!.Value},{request.EvaluationId!.Value},
                {request.RequestId},{reviewer},{request.Decision},{request.ScorePercent},{now})
            """,ct);
}
