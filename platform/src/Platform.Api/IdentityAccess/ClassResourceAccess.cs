using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// Resource-level authorization shared by class boards and interactive sessions.
// Callers MUST first apply the relevant authentication/session policy.
// This check is not a replacement for ActiveTeacherSession or token validation.
// Existing active owner/teacher memberships retain workspace-wide class access
// until class assignment grants have been approved, backfilled and enabled.
public static class ClassResourceAccess
{
    public sealed record Row(Guid Id, string Kind, string Title);

    private static (IQueryable<TeacherClass> Individual, IQueryable<TeacherGroupClass> Groups) Visible(
        ClaimsPrincipal principal, string role, PlatformDbContext db)
    {
        var individual = db.TeacherClasses.AsNoTracking();
        var groups = db.TeacherGroupClasses.AsNoTracking();

        if (principal.Identity?.IsAuthenticated != true ||
            role is not ("teacher" or "student") ||
            principal.FindFirstValue("role") != role ||
            !Guid.TryParse(principal.FindFirstValue("workspace_id"), out var workspace) || workspace == Guid.Empty ||
            !Guid.TryParse(principal.FindFirstValue("membership_id"), out var member) || member == Guid.Empty ||
            !Guid.TryParse(principal.FindFirstValue("sub"), out var actor) || actor == Guid.Empty)
            return (individual.Where(_ => false), groups.Where(_ => false));

        var workspaces = db.Workspaces.Where(x => x.Id == workspace && x.IsActive);
        if (role == "teacher")
        {
            var workspaceRole = principal.FindFirstValue("workspace_role");
            if (workspaceRole is not ("owner" or "teacher"))
                return (individual.Where(_ => false), groups.Where(_ => false));

            workspaces = workspaces.Where(w => db.WorkspaceMemberships.Any(m =>
                m.WorkspaceId == w.Id && m.Id == member && m.TeacherUserId == actor &&
                m.IsActive && m.TeacherUser.IsActive && m.Role == workspaceRole));

            return (
                individual.Where(x => x.WorkspaceId == workspace && !x.IsArchived &&
                    workspaces.Any(w => w.Id == x.WorkspaceId)),
                groups.Where(x => x.WorkspaceId == workspace && !x.IsArchived &&
                    workspaces.Any(w => w.Id == x.WorkspaceId)));
        }

        workspaces = workspaces.Where(w => db.WorkspaceStudentMemberships.Any(m =>
            m.WorkspaceId == w.Id && m.Id == member && m.StudentId == actor &&
            m.IsActive && m.Student.IsActive && m.Program.IsActive));

        return (
            individual.Where(x => x.WorkspaceId == workspace && !x.IsArchived &&
                x.StudentMembershipId == member && workspaces.Any(w => w.Id == x.WorkspaceId)),
            groups.Where(x => x.WorkspaceId == workspace && !x.IsArchived &&
                workspaces.Any(w => w.Id == x.WorkspaceId) && db.TeacherGroupEnrollments.Any(e =>
                    e.WorkspaceId == workspace && e.GroupClassId == x.Id &&
                    e.MembershipId == member && e.IsApproved)));
    }

    // Current student class scope, usable as part of a single participant query.
    internal static (IQueryable<TeacherClass> Individual, IQueryable<TeacherGroupClass> Groups) StudentVisible(
        ClaimsPrincipal principal, PlatformDbContext db) => Visible(principal, "student", db);

    private sealed record AssignmentKey(Guid? IndividualClassId, Guid? GroupClassId);

    // Shadow-only proposed policy. Not wired to live class or board endpoints.
    // Owner/student scopes stay identical; teacher gains only explicit grants.
    internal static (IQueryable<TeacherClass> Individual, IQueryable<TeacherGroupClass> Groups) AssignedVisible(
        ClaimsPrincipal principal, string role, PlatformDbContext db)
    {
        var (individual, groups) = Visible(principal,role,db);
        if (role == "teacher" && principal.FindFirstValue("workspace_role") == "teacher")
        {
            if (!Guid.TryParse(principal.FindFirstValue("workspace_id"),out var workspace) ||
                !Guid.TryParse(principal.FindFirstValue("membership_id"),out var member))
                return (individual.Where(_=>false),groups.Where(_=>false));
            var grants = db.Database.SqlQuery<AssignmentKey>($"""
                SELECT individual_class_id AS "IndividualClassId", group_class_id AS "GroupClassId"
                FROM platform."TeacherClassAssignments"
                WHERE workspace_id={workspace} AND teacher_membership_id={member} AND revoked_at IS NULL
                """);
            individual=individual.Where(x=>grants.Any(g=>g.IndividualClassId==x.Id));
            groups=groups.Where(x=>grants.Any(g=>g.GroupClassId==x.Id));
        }
        return (individual,groups);
    }

    public static Task<Row[]> ListAssignedAsync(ClaimsPrincipal principal, string role, PlatformDbContext db, CancellationToken ct)
    {
        var (individual,groups)=AssignedVisible(principal,role,db);
        return individual.Select(x=>new {x.Id,Kind="individual",x.Title})
            .Concat(groups.Select(x=>new {x.Id,Kind="group",x.Title}))
            .Select(x=>new Row(x.Id,x.Kind,x.Title)).ToArrayAsync(ct);
    }

    public static Task<Row[]> ListAsync(ClaimsPrincipal principal, string role, PlatformDbContext db, CancellationToken ct)
    {
        var (individual, groups) = Visible(principal, role, db);
        return individual.Select(x => new { x.Id, Kind = "individual", x.Title })
            .Concat(groups.Select(x => new { x.Id, Kind = "group", x.Title }))
            .Select(x => new Row(x.Id, x.Kind, x.Title))
            .ToArrayAsync(ct);
    }

    internal static Task<bool> CanAccessAssignedAsync(ClaimsPrincipal principal,string role,string kind,Guid id,
        PlatformDbContext db,CancellationToken ct)
    {
        if(id==Guid.Empty || kind is not ("individual" or "group")) return Task.FromResult(false);
        var classes=AssignedVisible(principal,role,db);
        return kind=="individual" ? classes.Individual.AnyAsync(x=>x.Id==id,ct)
            : classes.Groups.AnyAsync(x=>x.Id==id,ct);
    }

    public static Task<bool> CanAccessAsync(ClaimsPrincipal principal, string role, string kind, Guid id,
        PlatformDbContext db, CancellationToken ct)
    {
        if (id == Guid.Empty || kind is not ("individual" or "group"))
            return Task.FromResult(false);
        var classes = Visible(principal, role, db);
        return kind == "individual"
            ? classes.Individual.AnyAsync(x => x.Id == id, ct)
            : classes.Groups.AnyAsync(x => x.Id == id, ct);
    }
}
