using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Students;

// A fresh, private input to the existing shared teacher-report.mjs model. It
// deliberately does not implement a second 80/20 score or a new grade writer.
// This projection includes only one pupil's report fields, not complete records,
// contact data, raw pupil answers, attachment keys, URLs or finance information.
internal static class PupilReportExport
{
    private const string Permit = "sa13-pupil-report-exports";
    internal const int SourceLimit = 300;
    internal const int ByteLimit = 1_048_576;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly TimeZoneInfo Moscow = TimeZoneInfo.FindSystemTimeZoneById("Europe/Moscow");

    internal static void Register(IServiceCollection services) => services.AddRateLimiter(options =>
        options.AddConcurrencyLimiter(Permit, limiter => { limiter.PermitLimit = 2; limiter.QueueLimit = 0; }));

    internal static void Map(WebApplication app) => app.MapGet(
        "/api/v1/teacher/students/{membershipId:guid}/report-export", Export)
        .RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered)
        .RequireRateLimiting(Permit);

    private static IResult Error(int status, string code) => Results.Json(new { code }, statusCode: status);
    private static DateOnly Day(DateTimeOffset value) => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(value, Moscow).DateTime);
    private static DateTimeOffset Bound(DateOnly date) =>
        new(TimeZoneInfo.ConvertTimeToUtc(date.ToDateTime(TimeOnly.MinValue), Moscow));

    internal sealed record StudentRow(Guid MembershipId, string StudentName, string ProgramName);
    internal sealed record ParticipantRow(Guid MembershipId, int DurationMinutes, string? TaskNumbers,
        string? TopicComment, string AttendanceStatus);
    private sealed record LessonRow(Guid Id, DateTimeOffset LessonAt, ParticipantRow[] Participants);
    private sealed record FlatLesson(Guid Id, DateTimeOffset LessonAt, ParticipantRow Participant);
    private sealed record ImportedRow(Guid Id, Guid MembershipId, string Name, DateTimeOffset AssignedAt,
        DateTimeOffset DeadlineAt, DateTimeOffset? SubmittedAt, string Status, int? ScorePercent);
    private sealed record NativeRow(Guid Id, Guid MembershipId, string Title, DateTimeOffset AssignedAt,
        DateTimeOffset DeadlineAt, DateTimeOffset? SubmittedAt, int? ScorePercent, string? TeacherFeedback,
        DateTimeOffset? GradedAt);
    private sealed record TestRow(string TestId, Guid MembershipId, DateOnly TestDate, string TopicName,
        int TaskNumber, int ScorePercent);
    private sealed record LiveRow(string TestId, Guid MembershipId, DateTimeOffset CompletedAt, string Topic,
        int TaskNumber, int Percent);
    private sealed record MockRow(Guid MembershipId, DateOnly MockDate, string VariantName,
        int PrimaryScore, int MaxPrimaryScore, int ScorePercent);
    private sealed record Snapshot(DateTimeOffset AsOf, bool Restricted, StudentRow[] Students,
        LessonRow[] Lessons, ImportedRow[] Assignments, NativeRow[] NativeAssignments,
        TestRow[] Tests, LiveRow[] LiveTests, MockRow[] Mocks);
    internal sealed record ReadResult(int Status, byte[]? Payload = null);

    private static async Task<IResult> Export(Guid membershipId, HttpContext http, ClaimsPrincipal principal,
        PlatformDbContext db, IAuthorizationService authorization, TimeProvider clock)
    {
        http.Response.Headers.CacheControl = "no-store";
        http.Response.Headers["Referrer-Policy"] = "no-referrer";
        http.Response.Headers["X-Content-Type-Options"] = "nosniff";
        if (http.Request.Query.Count != 0) return Error(400, "invalid_report_export");
        if (membershipId == Guid.Empty || !Guid.TryParse(principal.FindFirstValue("workspace_id"), out var workspace))
            return Results.NotFound();
        // Bounded work even under a competing revoke / unavailable database.
        using var lifetime = CancellationTokenSource.CreateLinkedTokenSource(http.RequestAborted);
        lifetime.CancelAfter(TimeSpan.FromSeconds(8));
        var ct = lifetime.Token;
        try
        {
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            // Shared counterpart of WorkspaceAccessEndpoints.LockEditsAsync.
            // Read committed is intentional: never obtain a stale scope snapshot
            // while waiting for the exclusive edit/revoke fence to finish.
            await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock_shared(8175201964312)", ct);
            if (!await HttpWriteAuthorization.TeacherAsync(principal, db, authorization, ct, clock))
                return Results.Forbid();
            if (!await new TeacherEducationalScope(principal, db).Pupils().AnyAsync(m =>
                    m.WorkspaceId == workspace && m.Id == membershipId, ct)) return Results.NotFound();
            // A pupil archive/code/account/program mutation cannot complete before
            // this short authorized read. No grade or business row is written.
            var active = await db.Database.SqlQuery<int>($"""
                SELECT 1 AS "Value" FROM platform."WorkspaceStudentMemberships" m
                JOIN platform."Students" s ON s."Id"=m."StudentId"
                JOIN platform."Programs" p ON p."Id"=m."ProgramId" AND p."WorkspaceId"=m."WorkspaceId"
                WHERE m."WorkspaceId"={workspace} AND m."Id"={membershipId}
                  AND m."IsActive" AND s."IsActive" AND p."IsActive"
                FOR SHARE OF m,s,p
                """).ToListAsync(ct);
            if (active.Count != 1) return Results.NotFound();
            var result = await ReadAuthorizedAsync(db, principal, workspace, membershipId, clock.GetUtcNow(), ct);
            if (result.Status != 200)
                return result.Status == 404 ? Results.NotFound() : Error(result.Status, "report_export_too_large");
            // Revalidate the bound session at release (including its expiry).
            if (!await HttpWriteAuthorization.TeacherAsync(principal, db, authorization, ct, clock))
                return Results.Forbid();
            await tx.CommitAsync(ct);
            return Results.Bytes(result.Payload!, "application/json; charset=utf-8");
        }
        catch (OperationCanceledException) when (!http.RequestAborted.IsCancellationRequested)
        { return Error(503, "report_export_unavailable"); }
        catch (PostgresException ex) when (ex.SqlState is "40001" or "40P01" or "57014" or "55P03")
        { return Error(503, "report_export_unavailable"); }
        catch (InvalidOperationException ex) when (ex.InnerException is PostgresException p &&
            p.SqlState is "40001" or "40P01" or "57014" or "55P03")
        { return Error(503, "report_export_unavailable"); }
    }

    // Called only inside the HTTP transaction after authenticating the current
    // identity and acquiring the edit and pupil fences. Unlike global legacy
    // read routes, new exports always require explicit assigned-class scope for
    // staff in either access mode. Mere pupil visibility never grants global
    // results. The owner sees its own workspace only.
    internal static async Task<ReadResult> ReadAuthorizedAsync(PlatformDbContext db, ClaimsPrincipal principal,
        Guid workspace, Guid membershipId, DateTimeOffset asOf, CancellationToken ct)
    {
        var scope = new TeacherEducationalScope(principal, db);
        var pupil = await scope.Pupils().Where(m => m.WorkspaceId == workspace && m.Id == membershipId)
            .Select(m => new { m.StudentId, m.ProgramId, View = new StudentRow(m.Id, m.Student.DisplayName, m.Program.DisplayName) })
            .SingleOrDefaultAsync(ct);
        if (pupil is null) return new(404);
        var restricted = principal.FindFirstValue("workspace_role") != "owner";
        // Explicit projection of only the selected pupil from each lesson. The
        // same SQL scope first proves the entire lesson's class/approved roster.
        // Last eight order matches the shared report model (including ID ties).
        var lessonQuery = scope.Lessons().Where(l => l.WorkspaceId == workspace && l.LessonAt <= asOf)
            .SelectMany(l => l.Participants.Where(p => p.MembershipId == membershipId &&
                p.StudentId == pupil.StudentId && p.ProgramId == pupil.ProgramId && p.WorkspaceId == workspace),
                (l, p) => new { l.Id, l.LessonAt, p.MembershipId, p.DurationMinutes,
                    p.TaskNumbers, p.TopicComment, p.AttendanceStatus });
        var recent = await lessonQuery.OrderByDescending(x => x.LessonAt).ThenByDescending(x => x.Id).Take(8)
            .Select(x => new FlatLesson(x.Id, x.LessonAt, new ParticipantRow(x.MembershipId, x.DurationMinutes,
                x.TaskNumbers, x.TopicComment, x.AttendanceStatus))).ToListAsync(ct);
        var lessons = recent.Select(x => new LessonRow(x.Id, x.LessonAt, [x.Participant])).ToArray();
        Snapshot snapshot = new(asOf, restricted, [pupil.View], lessons, [], [], [], [], []);
        if (recent.Count > 0)
        {
            var first = Day(recent[^1].LessonAt);
            var through = Day(asOf);
            var from = Bound(first);
            var to = Bound(through.AddDays(1));
            var imported = await scope.ImportedHomework().Where(a => a.WorkspaceId == workspace &&
                a.MembershipId == membershipId && a.StudentId == pupil.StudentId && a.ProgramId == pupil.ProgramId &&
                a.AssignedAt >= from && a.AssignedAt < to)
                .OrderByDescending(a => a.AssignedAt).ThenBy(a => a.Id).Take(SourceLimit + 1)
                .Select(a => new ImportedRow(a.Id, a.MembershipId, a.Name, a.AssignedAt,
                    a.DeadlineAt, a.SubmittedAt, a.Status, a.ScorePercent)).ToArrayAsync(ct);
            if (imported.Length > SourceLimit) return new(413);
            var native = await scope.NativeHomework().Where(a => a.WorkspaceId == workspace &&
                a.MembershipId == membershipId && a.StudentId == pupil.StudentId && a.ProgramId == pupil.ProgramId &&
                a.AssignedAt >= from && a.AssignedAt < to)
                .OrderByDescending(a => a.AssignedAt).ThenByDescending(a => a.Id).Take(SourceLimit + 1)
                .Select(a => new NativeRow(a.Id, a.MembershipId, db.NativeHomeworkTasks.Where(t =>
                    t.WorkspaceId == a.WorkspaceId && t.Id == a.TaskId && t.ProgramId == a.ProgramId)
                    .Select(t => t.Title).First(), a.AssignedAt, a.DeadlineAt, a.SubmittedAt,
                    a.ScorePercent, a.TeacherFeedback, a.GradedAt)).ToArrayAsync(ct);
            if (native.Length > SourceLimit) return new(413);
            snapshot = snapshot with { Assignments = imported, NativeAssignments = native };
            if (!restricted)
            {
                // Directly project the authoritative attempt/result sources.
                // Their period and scoring are computed by the same JS report,
                // with separate test identifiers and catalog/native sources.
                var tests = await db.HistoricalTestResults.AsNoTracking().Where(x => x.WorkspaceId == workspace &&
                    x.MembershipId == membershipId && x.StudentId == pupil.StudentId && x.ProgramId == pupil.ProgramId &&
                    x.TestDate >= first && x.TestDate <= through)
                    .OrderByDescending(x => x.TestDate).ThenBy(x => x.Id).Take(SourceLimit + 1)
                    .Select(x => new TestRow(x.TestId, x.MembershipId, x.TestDate, x.TopicName, x.TaskNumber, x.ScorePercent))
                    .ToArrayAsync(ct);
                if (tests.Length > SourceLimit) return new(413);
                var live = await db.TestAttempts.AsNoTracking().Where(x => x.WorkspaceId == workspace &&
                    x.MembershipId == membershipId && x.StudentId == pupil.StudentId && x.ProgramId == pupil.ProgramId &&
                    x.CompletedAt >= from && x.CompletedAt < to)
                    .OrderByDescending(x => x.CompletedAt).ThenBy(x => x.Id).Take(SourceLimit + 1)
                    .Select(x => new LiveRow(x.TestId, x.MembershipId, x.CompletedAt, x.Topic, x.TaskNumber, x.Percent))
                    .ToArrayAsync(ct);
                if (live.Length > SourceLimit) return new(413);
                var mocks = await db.HistoricalMockResults.AsNoTracking().Where(x => x.WorkspaceId == workspace &&
                    x.MembershipId == membershipId && x.StudentId == pupil.StudentId && x.ProgramId == pupil.ProgramId &&
                    x.MockDate >= first && x.MockDate <= through)
                    .OrderByDescending(x => x.MockDate).ThenBy(x => x.Id).Take(SourceLimit + 1)
                    .Select(x => new MockRow(x.MembershipId, x.MockDate, x.VariantName,
                        x.PrimaryScore, x.MaxPrimaryScore, x.ScorePercent)).ToArrayAsync(ct);
                if (mocks.Length > SourceLimit) return new(413);
                snapshot = snapshot with { Tests = tests, LiveTests = live, Mocks = mocks };
            }
        }
        var bytes = JsonSerializer.SerializeToUtf8Bytes(snapshot, Json);
        if (bytes.Length > ByteLimit) return new(413);
        // Check the exact projected source IDs against current scope before
        // releasing, also covering legacy class/roster changes which need not
        // use the restricted workspace edit fence. No stale grant cache.
        if (!await scope.Pupils().AnyAsync(m => m.WorkspaceId == workspace && m.Id == membershipId &&
                m.StudentId == pupil.StudentId && m.ProgramId == pupil.ProgramId, ct)) return new(404);
        if (restricted)
        {
            var lessonIds = lessons.Select(l => l.Id).ToArray();
            var importedIds = snapshot.Assignments.Select(a => a.Id).ToArray();
            var nativeIds = snapshot.NativeAssignments.Select(a => a.Id).ToArray();
            if (lessonIds.Length != 0 && await lessonQuery.CountAsync(l => lessonIds.Contains(l.Id), ct) != lessonIds.Length ||
                importedIds.Length != 0 && await scope.ImportedHomework().CountAsync(a => importedIds.Contains(a.Id) &&
                    a.WorkspaceId == workspace && a.MembershipId == membershipId && a.StudentId == pupil.StudentId && a.ProgramId == pupil.ProgramId, ct) != importedIds.Length ||
                nativeIds.Length != 0 && await scope.NativeHomework().CountAsync(a => nativeIds.Contains(a.Id) &&
                    a.WorkspaceId == workspace && a.MembershipId == membershipId && a.StudentId == pupil.StudentId && a.ProgramId == pupil.ProgramId, ct) != nativeIds.Length)
                return new(404);
        }
        return new(200, bytes);
    }
}
