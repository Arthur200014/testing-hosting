using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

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
    internal static IQueryable<Guid> HiddenStudentAssignments(PlatformDbContext db,Guid workspace,Guid member,DateTimeOffset now)
        =>db.Database.SqlQuery<Guid>($"""
            SELECT a."Id" AS "Value" FROM platform."NativeHomeworkAssignments" a
            JOIN platform."NativeHomeworkTasks" t ON a."WorkspaceId"=t."WorkspaceId" AND a."TaskId"=t."Id" AND a."ProgramId"=t."ProgramId"
            WHERE a."WorkspaceId"={workspace} AND a."MembershipId"={member} AND t."StructuredSpec" IS NOT NULL AND
                (a."SubmittedAt" IS NULL OR NOT COALESCE(
                    t."StructuredSpec"::jsonb->'policy'->>'reveal'='afterSubmission' OR
                    (t."StructuredSpec"::jsonb->'policy'->>'reveal'='afterDeadline' AND a."DeadlineAt"<={now}) OR
                    (t."StructuredSpec"::jsonb->'policy'->>'reveal'='afterGrading' AND a."GradedAt" IS NOT NULL),false))
            """);
}
