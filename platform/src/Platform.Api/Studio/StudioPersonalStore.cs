using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Studio;

internal sealed record StudioAssignment(Guid Id, Guid StudioLessonId, int Version,
    string ClassKind, Guid ClassId, Guid RecipientMembershipId, Guid? LessonId, DateTimeOffset CreatedAt);
// Read-only additive projection. An assigned lesson is not a gradebook
// result; null score means that no finalized attempt exists.
internal sealed record StudioTeacherAssignment(Guid Id, Guid StudioLessonId, int Version,
    string ClassKind, Guid ClassId, Guid RecipientMembershipId, Guid? LessonId, DateTimeOffset CreatedAt,
    string Title, string Status, DateTimeOffset? SubmittedAt, int? Points, int? MaxPoints);
internal sealed record StudioStudentAssignment(Guid Id, string Title, int Version, DateTimeOffset CreatedAt, string Status);
internal sealed record StudioAttempt(Guid Id, int Revision, string Status,
    StudioAnswer[] Answers, DateTimeOffset? SubmittedAt, int? Points, int? MaxPoints);

internal static class StudioPersonalStore
{
    internal const int PageSize = 30;
    internal const int MaxOffset = 3000;

    internal sealed record AssignmentRow(Guid Id, Guid StudioLessonId, int Version,
        Guid? IndividualClassId, Guid? GroupClassId, Guid RecipientMembershipId, Guid RecipientStudentId,
        Guid? LessonId, DateTimeOffset CreatedAt, string Title, string Document)
    {
        internal string ClassKind => IndividualClassId.HasValue ? "individual" : "group";
        internal Guid ClassId => IndividualClassId ?? GroupClassId!.Value;
        internal StudioAssignment View() => new(Id, StudioLessonId, Version, ClassKind, ClassId,
            RecipientMembershipId, LessonId, CreatedAt);
    }

    internal sealed record AttemptRow(Guid Id, int Revision, Guid LastOperationId, string Answers,
        DateTimeOffset? SubmittedAt, int? Points, int? MaxPoints)
    {
        internal StudioAttempt View() => new(Id, Revision, SubmittedAt.HasValue ? "submitted" : "draft",
            StudioDeliveryDocument.ReadAnswers(Answers), SubmittedAt, Points, MaxPoints);
    }

    internal static Task<Guid?> ResolveRecipient(PlatformDbContext db, Guid w, Guid member, CancellationToken ct) =>
        db.WorkspaceStudentMemberships.Where(m => m.WorkspaceId == w && m.Id == member)
            .Select(m => (Guid?)m.StudentId).SingleOrDefaultAsync(ct);

    internal static async Task<bool> IsScheduledRosterMember(PlatformDbContext db, Guid w, Guid lesson,
        string classKind, Guid classId, Guid membershipId, Guid studentId, CancellationToken ct)
    {
        // Do not accept a generic workspace lesson or the wrong roster. These
        // rows remain stable until the assignment transaction commits.
        var individual = classKind == "individual";
        var rows = await db.Database.SqlQuery<bool>($"""
            SELECT true AS "Value" FROM platform."Lessons" l
            JOIN platform."LessonParticipants" p ON p."WorkspaceId"=l."WorkspaceId" AND p."LessonId"=l."Id"
            WHERE l."WorkspaceId"={w} AND l."Id"={lesson}
              AND (({individual} AND l."IndividualClassId"={classId}) OR (NOT {individual} AND l."GroupClassId"={classId}))
              AND p."MembershipId"={membershipId} AND p."StudentId"={studentId}
            FOR SHARE OF l,p
            """).ToListAsync(ct);
        return rows.Count == 1;
    }

    internal static Task<int> InsertAssignment(PlatformDbContext db, StudioTeacher actor, Guid id,
        StudioAssignmentInput request, Guid studentId, DateTimeOffset now, CancellationToken ct)
    {
        Guid? individual = request.ClassKind == "individual" ? request.ClassId : null;
        Guid? group = request.ClassKind == "group" ? request.ClassId : null;
        return db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."StudioAssignments" (workspace_id, id, studio_lesson_id, published_version,
                individual_class_id, group_class_id, recipient_membership_id, recipient_student_id,
                created_by_membership_id, lesson_id, created_at)
            VALUES ({actor.Workspace}, {id}, {request.StudioLessonId}, {request.Version},
                {individual}, {group}, {request.RecipientMembershipId}, {studentId}, {actor.Membership},
                {request.LessonId}, {now})
            ON CONFLICT (workspace_id,id) DO NOTHING
            """, ct);
    }

    internal static Task<AssignmentRow?> ReadTeacher(PlatformDbContext db, StudioTeacher actor, Guid id,
        CancellationToken ct) => db.Database.SqlQuery<AssignmentRow>($"""
            SELECT a.id AS "Id", a.studio_lesson_id AS "StudioLessonId", a.published_version AS "Version",
                   a.individual_class_id AS "IndividualClassId", a.group_class_id AS "GroupClassId",
                   a.recipient_membership_id AS "RecipientMembershipId", a.recipient_student_id AS "RecipientStudentId",
                   a.lesson_id AS "LessonId", a.created_at AS "CreatedAt",
                   v.document->>'title' AS "Title", v.document::text AS "Document"
            FROM platform."StudioAssignments" a JOIN platform."StudioLessonVersions" v
              ON v.workspace_id=a.workspace_id AND v.lesson_id=a.studio_lesson_id AND v.version=a.published_version
            JOIN platform."StudioLessons" l ON l.workspace_id=v.workspace_id AND l.id=v.lesson_id
            WHERE a.workspace_id={actor.Workspace} AND a.id={id}
              AND ({actor.Owner} OR l.creator_membership_id={actor.Membership})
            """).SingleOrDefaultAsync(ct);

    internal static Task<List<StudioTeacherAssignment>> ListTeacher(PlatformDbContext db, StudioTeacher actor,
        string classKind, Guid classId, int offset, CancellationToken ct, Guid? studioLessonId = null)
    {
        var individual = classKind == "individual";
        return db.Database.SqlQuery<StudioTeacherAssignment>($"""
            SELECT a.id AS "Id", a.studio_lesson_id AS "StudioLessonId", a.published_version AS "Version",
                   {classKind} AS "ClassKind", {classId} AS "ClassId", a.recipient_membership_id AS "RecipientMembershipId",
                   a.lesson_id AS "LessonId", a.created_at AS "CreatedAt", v.document->>'title' AS "Title",
                   CASE WHEN t.submitted_at IS NOT NULL THEN 'submitted'
                        WHEN t.id IS NOT NULL THEN 'draft' ELSE 'assigned' END AS "Status",
                   t.submitted_at AS "SubmittedAt", t.points AS "Points", t.max_points AS "MaxPoints"
            FROM platform."StudioAssignments" a JOIN platform."StudioLessons" l
               ON l.workspace_id=a.workspace_id AND l.id=a.studio_lesson_id
            JOIN platform."StudioLessonVersions" v ON v.workspace_id=a.workspace_id
                 AND v.lesson_id=a.studio_lesson_id AND v.version=a.published_version
            LEFT JOIN platform."StudioAttempts" t ON t.workspace_id=a.workspace_id AND t.assignment_id=a.id
                 AND t.recipient_membership_id=a.recipient_membership_id AND t.recipient_student_id=a.recipient_student_id
                 AND t.studio_lesson_id=a.studio_lesson_id AND t.published_version=a.published_version
            WHERE a.workspace_id={actor.Workspace}
              AND (({individual} AND a.individual_class_id={classId}) OR (NOT {individual} AND a.group_class_id={classId}))
              AND ({actor.Owner} OR l.creator_membership_id={actor.Membership})
              AND ({!studioLessonId.HasValue} OR a.studio_lesson_id={studioLessonId ?? Guid.Empty})
            ORDER BY a.created_at DESC, a.id OFFSET {offset} LIMIT {PageSize + 1}
            """).ToListAsync(ct);
    }

    internal static Task<AssignmentRow?> ReadStudent(PlatformDbContext db, Guid w, Guid member, Guid student,
        Guid id, CancellationToken ct) => db.Database.SqlQuery<AssignmentRow>($"""
            SELECT a.id AS "Id", a.studio_lesson_id AS "StudioLessonId", a.published_version AS "Version",
                   a.individual_class_id AS "IndividualClassId", a.group_class_id AS "GroupClassId",
                   a.recipient_membership_id AS "RecipientMembershipId", a.recipient_student_id AS "RecipientStudentId",
                   a.lesson_id AS "LessonId", a.created_at AS "CreatedAt",
                   v.document->>'title' AS "Title", v.document::text AS "Document"
            FROM platform."StudioAssignments" a JOIN platform."StudioLessonVersions" v
              ON v.workspace_id=a.workspace_id AND v.lesson_id=a.studio_lesson_id AND v.version=a.published_version
            WHERE a.workspace_id={w} AND a.id={id} AND a.recipient_membership_id={member} AND a.recipient_student_id={student}
            """).SingleOrDefaultAsync(ct);

    internal static Task<List<StudioStudentAssignment>> ListStudent(PlatformDbContext db, Guid w,
        Guid member, Guid student, int offset, CancellationToken ct) => db.Database.SqlQuery<StudioStudentAssignment>($"""
            SELECT a.id AS "Id", v.document->>'title' AS "Title", a.published_version AS "Version",
                   a.created_at AS "CreatedAt",
                   CASE WHEN t.submitted_at IS NOT NULL THEN 'submitted'
                        WHEN t.id IS NOT NULL THEN 'draft' ELSE 'assigned' END AS "Status"
            FROM platform."StudioAssignments" a JOIN platform."StudioLessonVersions" v
              ON v.workspace_id=a.workspace_id AND v.lesson_id=a.studio_lesson_id AND v.version=a.published_version
            JOIN platform."WorkspaceStudentMemberships" m ON m."WorkspaceId"=a.workspace_id
                 AND m."Id"=a.recipient_membership_id AND m."StudentId"=a.recipient_student_id
            JOIN platform."Workspaces" w ON w."Id"=m."WorkspaceId"
            JOIN platform."Students" s ON s."Id"=m."StudentId"
            JOIN platform."Programs" p ON p."WorkspaceId"=m."WorkspaceId" AND p."Id"=m."ProgramId"
            LEFT JOIN platform."StudioAttempts" t ON t.workspace_id=a.workspace_id AND t.assignment_id=a.id
            WHERE a.workspace_id={w} AND a.recipient_membership_id={member} AND a.recipient_student_id={student}
              AND m."IsActive" AND w."IsActive" AND s."IsActive" AND p."IsActive"
              AND (
                EXISTS (SELECT 1 FROM platform."TeacherClasses" c
                    WHERE c."WorkspaceId"=a.workspace_id AND c."Id"=a.individual_class_id AND NOT c."IsArchived"
                      AND c."StudentMembershipId"=m."Id" AND c."StudentId"=m."StudentId") OR
                EXISTS (SELECT 1 FROM platform."TeacherGroupClasses" c JOIN platform."TeacherGroupEnrollments" e
                    ON e."WorkspaceId"=c."WorkspaceId" AND e."GroupClassId"=c."Id"
                    WHERE c."WorkspaceId"=a.workspace_id AND c."Id"=a.group_class_id AND NOT c."IsArchived"
                      AND e."MembershipId"=m."Id" AND e."StudentId"=m."StudentId" AND e."IsApproved"))
            ORDER BY a.created_at DESC, a.id OFFSET {offset} LIMIT {PageSize + 1}
            """).ToListAsync(ct);

    internal static async Task<bool> LockAssignment(PlatformDbContext db, Guid w, AssignmentRow a,
        CancellationToken ct)
    {
        // Serialize the one attempt per assignment even when it does not yet
        // exist. Lock only the concrete owned assignment, never the workspace.
        var rows = await db.Database.SqlQuery<Guid>($"""
            SELECT id AS "Value" FROM platform."StudioAssignments"
            WHERE workspace_id={w} AND id={a.Id} AND recipient_membership_id={a.RecipientMembershipId}
              AND recipient_student_id={a.RecipientStudentId} AND studio_lesson_id={a.StudioLessonId}
              AND published_version={a.Version} FOR UPDATE
            """).ToListAsync(ct);
        return rows.Count == 1;
    }

    internal static Task<AttemptRow?> ReadAttempt(PlatformDbContext db, Guid w, AssignmentRow a,
        CancellationToken ct) => db.Database.SqlQuery<AttemptRow>($"""
            SELECT id AS "Id", revision AS "Revision", last_operation_id AS "LastOperationId",
                   answers::text AS "Answers", submitted_at AS "SubmittedAt", points AS "Points", max_points AS "MaxPoints"
            FROM platform."StudioAttempts" WHERE workspace_id={w} AND assignment_id={a.Id}
              AND recipient_membership_id={a.RecipientMembershipId} AND recipient_student_id={a.RecipientStudentId}
              AND studio_lesson_id={a.StudioLessonId} AND published_version={a.Version}
            """).SingleOrDefaultAsync(ct);

    internal static async Task<StudioAttempt> Save(PlatformDbContext db, Guid w, AssignmentRow a,
        AttemptRow? prior, StudioSaveAttemptInput input, StudioAnswer[] answers, StudioScore? score,
        DateTimeOffset now, CancellationToken ct)
    {
        var id = prior?.Id ?? Guid.NewGuid();
        var revision = (prior?.Revision ?? 0) + 1;
        var json = StudioDeliveryDocument.WriteAnswers(answers);
        DateTimeOffset? submittedAt = input.Submit ? now : null;
        var written = prior is null
            ? await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."StudioAttempts" (workspace_id, assignment_id, recipient_membership_id,
                    recipient_student_id, studio_lesson_id, published_version, id, revision, last_operation_id,
                    answers, updated_at, submitted_at, points, max_points)
                VALUES ({w}, {a.Id}, {a.RecipientMembershipId}, {a.RecipientStudentId}, {a.StudioLessonId}, {a.Version},
                    {id}, {revision}, {input.OperationId}, CAST({json} AS jsonb), {now}, {submittedAt}, {score?.Points}, {score?.MaxPoints})
                """, ct)
            : await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."StudioAttempts" SET revision={revision}, last_operation_id={input.OperationId},
                    answers=CAST({json} AS jsonb), updated_at={now}, submitted_at={submittedAt},
                    points={score?.Points}, max_points={score?.MaxPoints}
                WHERE workspace_id={w} AND assignment_id={a.Id} AND id={id} AND revision={prior.Revision}
                  AND recipient_membership_id={a.RecipientMembershipId} AND recipient_student_id={a.RecipientStudentId}
                  AND studio_lesson_id={a.StudioLessonId} AND published_version={a.Version} AND submitted_at IS NULL
                """, ct);
        if (written != 1) throw new InvalidOperationException("Studio attempt did not commit a single revision.");
        return new(id, revision, submittedAt is null ? "draft" : "submitted", answers, submittedAt, score?.Points, score?.MaxPoints);
    }
}
