using TestingHosting.Platform.Students;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Homework;

// Legacy workspace readers keep historical unstructured visibility. New
// structured records always retain the current assigned educational scope.
internal static class StructuredHomeworkVisibility
{
    internal static IQueryable<NativeHomeworkAssignment> TeacherAssignments(PlatformDbContext db,
        IQueryable<NativeHomeworkAssignment> query,ClaimsPrincipal? principal)
    {
        if(principal is null)return query;
        var scoped=new TeacherEducationalScope(principal,db).NativeHomework();
        return query.Where(a=>!db.NativeHomeworkTasks.Any(t=>t.WorkspaceId==a.WorkspaceId&&t.Id==a.TaskId&&t.StructuredSpec!=null)
            ||scoped.Any(x=>x.Id==a.Id&&x.WorkspaceId==a.WorkspaceId));
    }
    internal static IQueryable<NativeHomeworkTask> TeacherTasks(PlatformDbContext db,
        IQueryable<NativeHomeworkTask> query,ClaimsPrincipal? principal)
    {
        if(principal is null)return query;
        var scoped=new TeacherEducationalScope(principal,db).NativeTasks();
        return query.Where(t=>t.StructuredSpec==null||scoped.Any(x=>x.Id==t.Id&&x.WorkspaceId==t.WorkspaceId));
    }
    internal static Task<bool> FeedbackHasHiddenStructured(PlatformDbContext db,ClaimsPrincipal principal,Guid workspace,Guid member,CancellationToken ct)
    {
        var scoped=new TeacherEducationalScope(principal,db).NativeHomework();
        return db.NativeHomeworkAssignments.AsNoTracking().AnyAsync(a=>a.WorkspaceId==workspace&&a.MembershipId==member&&
            db.NativeHomeworkTasks.Any(t=>t.WorkspaceId==workspace&&t.Id==a.TaskId&&t.StructuredSpec!=null)&&
            !scoped.Any(x=>x.Id==a.Id&&x.WorkspaceId==a.WorkspaceId),ct);
    }

    internal static IQueryable<NativeHomeworkAssignment> StudentAssignments(PlatformDbContext db,
        IQueryable<NativeHomeworkAssignment> query,StudentCabinetReadIdentity? identity)
    {
        if(identity is not {} pupil)
            return query.Where(a=>!db.NativeHomeworkTasks.Any(t=>t.WorkspaceId==a.WorkspaceId&&t.Id==a.TaskId&&t.StructuredSpec!=null));
        var active=pupil.ActiveMemberships(db);
        return query.Where(a=>!db.NativeHomeworkTasks.Any(t=>t.WorkspaceId==a.WorkspaceId&&t.Id==a.TaskId&&t.StructuredSpec!=null)||
            (active.Any(m=>m.ProgramId==a.ProgramId)&&
             ((a.IndividualClassId==null&&a.GroupClassId==null&&a.LessonId==null)||
              (a.IndividualClassId!=null&&a.GroupClassId==null&&db.TeacherClasses.Any(c=>c.WorkspaceId==a.WorkspaceId&&c.Id==a.IndividualClassId&&
                  !c.IsArchived&&c.StudentMembershipId==a.MembershipId&&c.StudentId==a.StudentId))||
              (a.GroupClassId!=null&&a.IndividualClassId==null&&db.TeacherGroupClasses.Any(g=>g.WorkspaceId==a.WorkspaceId&&g.Id==a.GroupClassId&&
                  !g.IsArchived&&g.Members.Any(e=>e.MembershipId==a.MembershipId&&e.StudentId==a.StudentId&&e.IsApproved))))&&
             (a.LessonId==null||db.Lessons.Any(l=>l.WorkspaceId==a.WorkspaceId&&l.Id==a.LessonId&&
                  l.IndividualClassId==a.IndividualClassId&&l.GroupClassId==a.GroupClassId&&
                  l.Participants.Any(m=>m.MembershipId==a.MembershipId&&m.StudentId==a.StudentId&&m.ProgramId==a.ProgramId)))));
    }
    // Called under the same learner study transaction used by Practice check,
    // detail, and asset guards. Do not query new tables if the schema is genuinely old.
    internal static IQueryable<Guid> HiddenStudentAssignments(PlatformDbContext db,Guid workspace,Guid member,DateTimeOffset now,
        PracticeRevealGuard.BankSchema lockedSchema)
    {
        var native=db.Database.SqlQuery<Guid>($"""
            SELECT a."Id" AS "Value" FROM platform."NativeHomeworkAssignments" a
            JOIN platform."NativeHomeworkTasks" t ON a."WorkspaceId"=t."WorkspaceId" AND a."TaskId"=t."Id" AND a."ProgramId"=t."ProgramId"
            WHERE a."WorkspaceId"={workspace} AND a."MembershipId"={member} AND t."StructuredSpec" IS NOT NULL AND
                (a."SubmittedAt" IS NULL OR NOT COALESCE(
                    t."StructuredSpec"::jsonb->'policy'->>'reveal'='afterSubmission' OR
                    (t."StructuredSpec"::jsonb->'policy'->>'reveal'='afterDeadline' AND a."DeadlineAt"<={now}) OR
                    (t."StructuredSpec"::jsonb->'policy'->>'reveal'='afterGrading' AND a."GradedAt" IS NOT NULL),false))
            """);
        if(lockedSchema==PracticeRevealGuard.BankSchema.Absent)return native;
        if(lockedSchema==PracticeRevealGuard.BankSchema.Partial)
            return db.NativeHomeworkAssignments.Where(a=>a.WorkspaceId==workspace&&a.MembershipId==member&&
                db.NativeHomeworkTasks.Any(t=>t.WorkspaceId==workspace&&t.Id==a.TaskId&&t.ProgramId==a.ProgramId&&t.StructuredSpec!=null))
                .Select(a=>a.Id);
        // Even historical aggregate scores/teacher feedback can disclose the
        // answer to a current check. Match the exact task ID, across revisions,
        // under the same recipient membership, not another pupil or bank label.
        var studio=db.Database.SqlQuery<Guid>($"""
            SELECT a."Id" AS "Value" FROM platform."NativeHomeworkAssignments" a
            JOIN platform."NativeHomeworkTasks" t ON a."WorkspaceId"=t."WorkspaceId" AND a."TaskId"=t."Id" AND a."ProgramId"=t."ProgramId"
            WHERE a."WorkspaceId"={workspace} AND a."MembershipId"={member} AND t."StructuredSpec" IS NOT NULL AND EXISTS(
              SELECT 1 FROM platform."StudioBankAssessments" h JOIN platform."StudioBankAssessmentItems" i
                ON (h.workspace_id,h.assignment_id)=(i.workspace_id,i.assignment_id)
              WHERE h.workspace_id=a."WorkspaceId" AND h.recipient_membership_id=a."MembershipId" AND h.submitted_at IS NULL AND h.cancelled_at IS NULL
                AND ((a."StructuredVariant" IS NULL AND EXISTS(
                  SELECT FROM platform."NativeHomeworkTaskPracticePins" p WHERE p.workspace_id=a."WorkspaceId"
                    AND p.native_task_id=a."TaskId" AND p.program_id=a."ProgramId" AND p.practice_task_id=i.task_id))
                  OR EXISTS(SELECT FROM platform."NativeHomeworkAssignmentPracticePins" p WHERE p.workspace_id=a."WorkspaceId"
                    AND p.assignment_id=a."Id" AND p.practice_task_id=i.task_id)))
            """);
        return native.Union(studio);
    }
}
