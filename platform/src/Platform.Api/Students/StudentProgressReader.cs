using TestingHosting.Platform.Homework;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Students;

// Separate source groups avoid silently equating scores with different scales.
// For legacy date-only records, CompletedAt is null; missing scores stay null.
public sealed record StudentProgressEntry(
    Guid Id, string Title, int? TaskNumber, DateOnly? Date, DateTimeOffset? CompletedAt,
    int? ScorePercent, int? RawScore, int? MaxScore, int? SecondaryScore, int? GradeMark,
    bool? Answered = null, bool? IsCorrect = null);
public sealed record StudentProgressSource(IReadOnlyList<StudentProgressEntry> Items, bool HasMore);
public sealed record StudentProgressView(
    DateOnly From, DateOnly ToExclusive, string TimeZone, int LimitPerSource,
    StudentProgressSource LiveTests, StudentProgressSource HistoricalTests,
    StudentProgressSource MockResults, StudentProgressSource MockSessions,
    StudentProgressSource MockTasks, StudentProgressSource Homework);

internal sealed class StudentProgressReader(PlatformDbContext db, TimeProvider clock)
{
    internal const int Limit = 100;
    private static readonly TimeZoneInfo Moscow = TimeZoneInfo.FindSystemTimeZoneById("Europe/Moscow");

    private static DateTimeOffset Bound(DateOnly date) =>
        new(TimeZoneInfo.ConvertTimeToUtc(date.ToDateTime(TimeOnly.MinValue), Moscow));

    private static async Task<StudentProgressSource> TakeAsync(
        IQueryable<StudentProgressEntry> query, CancellationToken ct)
    {
        var items = await query.Take(Limit + 1).ToListAsync(ct);
        bool hasMore = items.Count > Limit;
        if (hasMore) items.RemoveAt(Limit);
        return new(items, hasMore);
    }

    internal async Task<StudentProgressView?> ReadAsync(
        StudentCabinetReadIdentity identity, DateOnly from, DateOnly to, CancellationToken ct, bool joinTransaction = false)
    {
        if (joinTransaction && db.Database.CurrentTransaction is null) throw new InvalidOperationException("Missing Telegram transaction.");
        var active = identity.ActiveMemberships(db);
        // Current active program—not a user-supplied program or stale token claim.
        var currentProgram = await active.Select(m => (Guid?)m.ProgramId).SingleOrDefaultAsync(ct);
        if (currentProgram is not Guid program) return null;
        var workspace = identity.WorkspaceId;
        var member = identity.MembershipId;
        var student = identity.StudentId;
        var begin = Bound(from);
        var end = Bound(to);
        var now = clock.GetUtcNow();
        var minimumDate = DateTimeOffset.UnixEpoch;

        var live = db.TestAttempts.AsNoTracking().Where(x =>
            x.WorkspaceId == workspace && x.MembershipId == member && x.StudentId == student &&
            x.ProgramId == program && active.Any(m => m.ProgramId == program) &&
            x.CompletedAt >= begin && x.CompletedAt < end && x.CompletedAt <= now);

        var tests = db.HistoricalTestResults.AsNoTracking().Where(x =>
            x.WorkspaceId == workspace && x.MembershipId == member && x.StudentId == student &&
            x.ProgramId == program && active.Any(m => m.ProgramId == program) &&
            x.TestDate >= from && x.TestDate < to && x.ServerSubmittedAt >= minimumDate &&
            x.ServerSubmittedAt <= now && (x.FinishedAt == null || x.FinishedAt <= now));

        var sessions = db.HistoricalMockSessions.AsNoTracking().Where(x =>
            x.WorkspaceId == workspace && x.MembershipId == member && x.StudentId == student &&
            x.ProgramId == program && active.Any(m => m.ProgramId == program));

        // Imported summary events are completed result records. When an exact
        // event/session relationship exists, contradictory unfinished state
        // suppresses that event. Never infer identity from MockId/date alone.
        var summaries = db.HistoricalMockResults.AsNoTracking().Where(x =>
            x.WorkspaceId == workspace && x.MembershipId == member && x.StudentId == student &&
            x.ProgramId == program && active.Any(m => m.ProgramId == program) &&
            x.MockDate >= from && x.MockDate < to && x.ServerSubmittedAt >= minimumDate &&
            x.ServerSubmittedAt <= now &&
            !sessions.Any(s => s.ProgramId == x.ProgramId && s.EventId == x.EventId &&
                s.MockId == x.MockId &&
                (s.Status != "submitted" || s.SubmittedAt == null || s.SubmittedAt > now || s.SubmittedAt < s.StartedAt)));

        var submittedSessions = sessions.Where(x => x.Status == "submitted" &&
            x.SubmittedAt != null && x.SubmittedAt >= begin && x.SubmittedAt < end &&
            x.SubmittedAt <= now && x.SubmittedAt >= x.StartedAt);

        // Independent legacy task events without a proved summary are not
        // learner-visible. Full evidence requires the same result event,
        // program, membership, mock and date. No answer/config JSON is read.
        var tasks = db.HistoricalMockTaskResults.AsNoTracking().Where(x =>
            x.WorkspaceId == workspace && x.MembershipId == member && x.StudentId == student &&
            x.ProgramId == program && active.Any(m => m.ProgramId == program) &&
            x.MockDate >= from && x.MockDate < to && x.ServerSubmittedAt >= minimumDate &&
            x.ServerSubmittedAt <= now &&
            summaries.Any(r => r.ProgramId == x.ProgramId && r.EventId == x.EventId &&
                r.MockId == x.MockId && r.MockDate == x.MockDate));

        var liveRows = await TakeAsync(live.OrderByDescending(x => x.CompletedAt).ThenBy(x => x.Id)
            .Select(x => new StudentProgressEntry(x.Id, x.Topic, x.TaskNumber, null, x.CompletedAt,
                x.Percent, x.Correct, x.Total, null, null, null, null)), ct);
        var testRows = await TakeAsync(tests.OrderByDescending(x => x.TestDate).ThenBy(x => x.Id)
            .Select(x => new StudentProgressEntry(x.Id, x.TopicName, x.TaskNumber, x.TestDate, x.FinishedAt,
                x.ScorePercent, x.CorrectCount, x.TotalCount, null, null, null, null)), ct);
        var mockRows = await TakeAsync(summaries.OrderByDescending(x => x.MockDate).ThenBy(x => x.Id)
            .Select(x => new StudentProgressEntry(x.Id, x.VariantName, null, x.MockDate, null,
                x.ScorePercent, x.PrimaryScore, x.MaxPrimaryScore, x.Score, x.GradeMark, null, null)), ct);
        var sessionRows = await TakeAsync(submittedSessions.OrderByDescending(x => x.SubmittedAt).ThenBy(x => x.Id)
            .Select(x => new StudentProgressEntry(x.Id, x.MockId, null, null, x.SubmittedAt,
                x.ScorePercent, x.PrimaryScore, x.MaxPrimaryScore, x.TestScore, x.GradeMark, null, null)), ct);
        var taskRows = await TakeAsync(tasks.OrderByDescending(x => x.MockDate).ThenBy(x => x.TaskNumber).ThenBy(x => x.Id)
            .Select(x => new StudentProgressEntry(x.Id, x.TopicName, x.TaskNumber, x.MockDate, null,
                null, x.EarnedPoints, x.MaxPoints, null, null, x.Answered, x.IsCorrect)), ct);
        // Keep the learner gate short: unrelated test/mock reads have already
        // finished, then lock only the native homework result projection.
        await using var study=joinTransaction?null:await db.Database.BeginTransactionAsync(ct);
        var schema=await PracticeRevealGuard.LockStudy(db,workspace,member,ct);
        var hiddenHomework=StructuredHomeworkVisibility.HiddenStudentAssignments(db,workspace,member,now,schema);
        var homework = StructuredHomeworkVisibility.StudentAssignments(db,db.NativeHomeworkAssignments.AsNoTracking(),identity).Where(x => !hiddenHomework.Any(id=>id==x.Id) &&
            x.WorkspaceId == workspace && x.MembershipId == member && x.StudentId == student &&
            x.ProgramId == program && active.Any(m => m.ProgramId == program) &&
            x.GradedAt != null && x.ScorePercent != null && x.SubmittedAt != null &&
            x.GradedAt >= begin && x.GradedAt < end && x.GradedAt <= now &&
            x.GradedAt >= x.SubmittedAt &&
            db.NativeHomeworkTasks.Any(t => t.WorkspaceId == workspace && t.Id == x.TaskId &&
                t.ProgramId == x.ProgramId));

        var homeworkRows = await TakeAsync(homework.OrderByDescending(x => x.GradedAt).ThenBy(x => x.Id)
            .Select(x => new StudentProgressEntry(x.Id,
                db.NativeHomeworkTasks.Where(t => t.WorkspaceId == workspace && t.Id == x.TaskId &&
                    t.ProgramId == x.ProgramId).Select(t => t.Title).First(),
                null, null, x.GradedAt, x.ScorePercent, null, null, null, null, null, null)), ct);

        // Detect membership archive during the bounded read rather than emit a
        // partial history as if a missing result were a zero.
        if (!await active.AnyAsync(m => m.ProgramId == program, ct)) return null;
        return new(from, to, "Europe/Moscow", Limit, liveRows, testRows, mockRows,
            sessionRows, taskRows, homeworkRows);
    }
}
