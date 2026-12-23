using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Students;

internal sealed record StudentUpcomingLesson(Guid LessonId, Guid ClassId, string ClassKind,
    string ClassTitle, DateTimeOffset LessonAt, int DurationMinutes);
internal sealed record StudentUpcomingLessonPage(DateTimeOffset From, DateTimeOffset To, DateTimeOffset AsOf,
    int Limit, bool HasMore, IReadOnlyList<StudentUpcomingLesson> Items);

internal static class StudentUpcomingLessonReader
{
    internal const int Limit = 100;
    internal static async Task<StudentUpcomingLessonPage> ReadAsync(PlatformDbContext db, ClaimsPrincipal principal,
        StudentCabinetReadIdentity identity, DateTimeOffset from, DateTimeOffset to, DateTimeOffset now, CancellationToken ct)
    {
        // Use the ordinary student class policy in the same SQL query as the participant.
        // This rechecks active workspace, membership, student, program and group approval
        // instead of using a previously fetched list of accessible class IDs.
        var (individual, groups) = ClassResourceAccess.StudentVisible(principal, db);
        individual = individual.Where(c => c.StudentId == identity.StudentId);
        groups = groups.Where(c => db.TeacherGroupEnrollments.Any(e => e.WorkspaceId == identity.WorkspaceId &&
            e.GroupClassId == c.Id && e.MembershipId == identity.MembershipId &&
            e.StudentId == identity.StudentId && e.IsApproved));

        // No date or class IDs supplied by the learner can change the identity scope.
        // Only a genuinely future, uncompleted and unmarked participant is upcoming.
        // Imported Canceled/Rescheduled and other unknown attendance values fail closed.
        // Legacy rows without an explicit class link have no current class permission.
        var anchor = from > now ? from : now;
        var rows = await db.LessonParticipants.AsNoTracking().TagWith("student-upcoming-lessons")
            .Where(p => p.WorkspaceId == identity.WorkspaceId && p.MembershipId == identity.MembershipId &&
                p.StudentId == identity.StudentId && p.Membership.ProgramId == p.ProgramId &&
                p.Lesson.WorkspaceId == identity.WorkspaceId && p.Lesson.LessonAt >= anchor &&
                p.Lesson.LessonAt < to && p.Lesson.CompletedAt == null && p.AttendanceStatus == "Unknown" &&
                ((p.Lesson.IndividualClassId != null && p.Lesson.GroupClassId == null &&
                    individual.Any(c => c.Id == p.Lesson.IndividualClassId)) ||
                 (p.Lesson.GroupClassId != null && p.Lesson.IndividualClassId == null &&
                    groups.Any(c => c.Id == p.Lesson.GroupClassId))))
            .OrderBy(p => p.Lesson.LessonAt).ThenBy(p => p.LessonId)
            .Select(p => new StudentUpcomingLesson(p.LessonId,
                (p.Lesson.IndividualClassId ?? p.Lesson.GroupClassId)!.Value,
                p.Lesson.IndividualClassId.HasValue ? "individual" : "group",
                p.Lesson.IndividualClassId.HasValue
                    ? individual.Where(c => c.Id == p.Lesson.IndividualClassId).Select(c => c.Title).First()
                    : groups.Where(c => c.Id == p.Lesson.GroupClassId).Select(c => c.Title).First(),
                p.Lesson.LessonAt, p.DurationMinutes))
            .Take(Limit + 1).ToListAsync(ct);
        // Only already-authorized class titles are exposed. A lesson title/description,
        // other attendees, teacher notes, scores, finance and credentials are omitted.
        return new(from, to, now, Limit, rows.Count > Limit, rows.Take(Limit).ToArray());
    }
}
