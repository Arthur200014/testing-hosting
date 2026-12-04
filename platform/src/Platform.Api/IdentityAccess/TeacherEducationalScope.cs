using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IdentityAccess;

// Restricted-mode read scope under development. All predicates are composed in SQL
// at the read boundary; do not cache grants or materialize all workspace resources.
// Callers MUST first authorize the current teacher session. No live consumer yet.
internal sealed class TeacherEducationalScope
{
    private readonly PlatformDbContext db;
    private readonly ClaimsPrincipal principal;
    private readonly IQueryable<Workspace> workspaces;
    private readonly IQueryable<TeacherClass> individual;
    private readonly IQueryable<TeacherGroupClass> groups;
    private readonly bool owner;

    internal TeacherEducationalScope(ClaimsPrincipal principal, PlatformDbContext db)
    {
        this.db=db;
        this.principal=principal;
        var role=principal.FindFirstValue("workspace_role");
        owner=role=="owner";
        workspaces=db.Workspaces.Where(_=>false);
        individual=db.TeacherClasses.Where(_=>false);
        groups=db.TeacherGroupClasses.Where(_=>false);
        if (principal.Identity?.IsAuthenticated!=true || principal.FindFirstValue("role")!="teacher" ||
            role is not ("owner" or "teacher") ||
            !Guid.TryParse(principal.FindFirstValue("workspace_id"),out var workspace) || workspace==Guid.Empty ||
            !Guid.TryParse(principal.FindFirstValue("membership_id"),out var member) || member==Guid.Empty ||
            !Guid.TryParse(principal.FindFirstValue("sub"),out var actor) || actor==Guid.Empty)
            return;
        workspaces=db.Workspaces.AsNoTracking().Where(w=>w.Id==workspace && w.IsActive &&
            db.WorkspaceMemberships.Any(m=>m.WorkspaceId==w.Id && m.Id==member &&
                m.TeacherUserId==actor && m.Role==role && m.IsActive && m.TeacherUser.IsActive));
        (individual,groups)=ClassResourceAccess.AssignedVisible(principal,"teacher",db);
    }

    private IQueryable<WorkspaceStudentMembership> ActivePupils() =>
        db.WorkspaceStudentMemberships.AsNoTracking().Where(m=>workspaces.Any(w=>w.Id==m.WorkspaceId)
            && m.IsActive && m.Student.IsActive && m.Program.IsActive);

    // Directory eligibility does NOT grant global pupil history, private notes,
    // contacts, credentials or finance. Those need independent resource policies.
    internal IQueryable<WorkspaceStudentMembership> Pupils()
    {
        var pupils=ActivePupils();
        if(owner) return pupils;
        return pupils.Where(m=>individual.Any(c=>c.WorkspaceId==m.WorkspaceId && c.StudentMembershipId==m.Id
            && c.StudentId==m.StudentId) || groups.Any(g=>g.WorkspaceId==m.WorkspaceId &&
                g.Members.Any(e=>e.WorkspaceId==m.WorkspaceId && e.MembershipId==m.Id &&
                    e.StudentId==m.StudentId && e.IsApproved)));
    }

    internal IQueryable<TeacherScheduleRule> Rules()
    {
        var rules=db.TeacherScheduleRules.AsNoTracking().Where(r=>workspaces.Any(w=>w.Id==r.WorkspaceId));
        if(owner) return rules;
        return rules.Where(r=>individual.Any(c=>c.WorkspaceId==r.WorkspaceId && c.Id==r.IndividualClassId)
            || groups.Any(g=>g.WorkspaceId==r.WorkspaceId && g.Id==r.GroupClassId));
    }

    internal IQueryable<Lesson> Lessons()
    {
        var lessons=db.Lessons.AsNoTracking().Where(l=>workspaces.Any(w=>w.Id==l.WorkspaceId));
        // Preserve owner access to legacy unlinked history and archived classes.
        if(owner) return lessons;
        // An assigned pupil's other classes/lessons are NOT implicitly visible.
        // Fail closed on missing class link, empty or mixed/stale participants.
        // The entire lesson is excluded rather than returning a partial roster.
        var pupils=ActivePupils();
        return lessons.Where(l=>l.Participants.Any() &&
            !l.Participants.Any(p=>!pupils.Any(m=>m.WorkspaceId==p.WorkspaceId && m.Id==p.MembershipId &&
                m.StudentId==p.StudentId && m.ProgramId==p.ProgramId)) &&
            (individual.Any(c=>c.WorkspaceId==l.WorkspaceId && c.Id==l.IndividualClassId &&
                !l.Participants.Any(p=>p.MembershipId!=c.StudentMembershipId || p.StudentId!=c.StudentId)) ||
             groups.Any(g=>g.WorkspaceId==l.WorkspaceId && g.Id==l.GroupClassId &&
                !l.Participants.Any(p=>!g.Members.Any(e=>e.WorkspaceId==p.WorkspaceId &&
                    e.MembershipId==p.MembershipId && e.StudentId==p.StudentId && e.IsApproved)))));
    }
    internal IQueryable<NativeHomeworkAssignment> NativeHomework()
    {
        var rows=db.NativeHomeworkAssignments.AsNoTracking().Where(a=>workspaces.Any(w=>w.Id==a.WorkspaceId));
        if(owner) return rows;
        var pupils=ActivePupils();
        var lessons=Lessons();
        return rows.Where(a=>pupils.Any(m=>m.WorkspaceId==a.WorkspaceId && m.Id==a.MembershipId &&
                m.StudentId==a.StudentId && m.ProgramId==a.ProgramId) &&
            (individual.Any(c=>c.WorkspaceId==a.WorkspaceId && c.Id==a.IndividualClassId &&
                c.StudentMembershipId==a.MembershipId && c.StudentId==a.StudentId) ||
             groups.Any(g=>g.WorkspaceId==a.WorkspaceId && g.Id==a.GroupClassId &&
                g.Members.Any(e=>e.WorkspaceId==a.WorkspaceId && e.MembershipId==a.MembershipId &&
                    e.StudentId==a.StudentId && e.IsApproved))) &&
            (!a.LessonId.HasValue || lessons.Any(l=>l.WorkspaceId==a.WorkspaceId && l.Id==a.LessonId &&
                l.IndividualClassId==a.IndividualClassId && l.GroupClassId==a.GroupClassId &&
                l.Participants.Any(p=>p.WorkspaceId==a.WorkspaceId && p.MembershipId==a.MembershipId &&
                    p.StudentId==a.StudentId && p.ProgramId==a.ProgramId))));
    }

    // Imported homework has no authoritative class FK. A verified legacy
    // lesson reference and exact participant identity are required, not a
    // guessed association by name, date, request prefix or current pupil.
    internal IQueryable<HomeworkAssignment> ImportedHomework()
    {
        var rows=db.HomeworkAssignments.AsNoTracking().Where(a=>workspaces.Any(w=>w.Id==a.WorkspaceId));
        if(owner) return rows;
        var lessons=Lessons();
        return rows.Where(a=>a.LegacyLessonId!=null && a.LegacyLessonId!="" &&
            lessons.Any(l=>l.WorkspaceId==a.WorkspaceId && l.LegacyLessonId==a.LegacyLessonId &&
                l.Participants.Any(p=>p.WorkspaceId==a.WorkspaceId && p.MembershipId==a.MembershipId &&
                    p.StudentId==a.StudentId && p.ProgramId==a.ProgramId)));
    }

    internal IQueryable<HomeworkSubmission> ImportedSubmissions()
    {
        var assignments=ImportedHomework();
        return db.HomeworkSubmissions.AsNoTracking().Where(s=>assignments.Any(a=>
            a.WorkspaceId==s.WorkspaceId && a.Id==s.AssignmentId && a.MembershipId==s.MembershipId &&
            a.StudentId==s.StudentId && a.ProgramId==s.ProgramId));
    }

    internal IQueryable<TeacherClassTopic> Topics()
    {
        var rows=db.TeacherClassTopics.AsNoTracking().Where(t=>workspaces.Any(w=>w.Id==t.WorkspaceId));
        if(owner)return rows;
        return rows.Where(t=>individual.Any(c=>c.WorkspaceId==t.WorkspaceId&&c.Id==t.IndividualClassId)
            ||groups.Any(c=>c.WorkspaceId==t.WorkspaceId&&c.Id==t.GroupClassId));
    }
    internal IQueryable<TeacherClassMaterialLink> ClassMaterialLinks()
    {
        var rows=db.TeacherClassMaterialLinks.AsNoTracking().Where(t=>workspaces.Any(w=>w.Id==t.WorkspaceId));
        if(owner)return rows;
        return rows.Where(t=>individual.Any(c=>c.WorkspaceId==t.WorkspaceId&&c.Id==t.IndividualClassId)
            ||groups.Any(c=>c.WorkspaceId==t.WorkspaceId&&c.Id==t.GroupClassId));
    }
    internal IQueryable<TeacherLessonMaterialLink> LessonMaterialLinks()
    {
        var lessons=Lessons();
        return db.TeacherLessonMaterialLinks.AsNoTracking().Where(t=>lessons.Any(l=>l.WorkspaceId==t.WorkspaceId&&l.Id==t.LessonId));
    }
    internal IQueryable<TeacherTopicMaterialLink> TopicMaterialLinks()
    {
        var topics=Topics();
        return db.TeacherTopicMaterialLinks.AsNoTracking().Where(t=>topics.Any(l=>l.WorkspaceId==t.WorkspaceId&&l.Id==t.TopicId));
    }
    private sealed record SharedMaterialKey(Guid WorkspaceId,Guid MaterialId);
    internal IQueryable<TeacherMaterial> Materials()
    {
        var rows=db.TeacherMaterials.AsNoTracking().Where(m=>workspaces.Any(w=>w.Id==m.WorkspaceId)
            &&m.DeletedAt==null&&(m.FileAssetId==null||m.FileAsset!.DeletedAt==null));
        if(owner)return rows;
        var classLinks=ClassMaterialLinks();var lessonLinks=LessonMaterialLinks();var topicLinks=TopicMaterialLinks();
        var shared=db.Database.SqlQueryRaw<SharedMaterialKey>("""
            SELECT workspace_id AS "WorkspaceId", material_id AS "MaterialId"
            FROM platform."TeacherMaterialShares" WHERE revoked_at IS NULL
            """);
        // No implicit sharing from a common folder or an absent class link.
        var owned=TeacherLibraryOwnership.Materials(principal,db);
        return rows.Where(m=>owned.Any(o=>o.WorkspaceId==m.WorkspaceId&&o.ResourceId==m.Id)||shared.Any(x=>x.WorkspaceId==m.WorkspaceId&&x.MaterialId==m.Id)
            ||classLinks.Any(x=>x.WorkspaceId==m.WorkspaceId&&x.MaterialId==m.Id)
            ||lessonLinks.Any(x=>x.WorkspaceId==m.WorkspaceId&&x.MaterialId==m.Id)
            ||topicLinks.Any(x=>x.WorkspaceId==m.WorkspaceId&&x.MaterialId==m.Id));
    }
    internal IQueryable<LessonRecording> Recordings()
    {
        var lessons=Lessons();
        return db.LessonRecordings.AsNoTracking().Where(r=>lessons.Any(l=>l.WorkspaceId==r.WorkspaceId&&l.Id==r.LessonId));
    }

    internal IQueryable<NativeHomeworkTask> NativeTasks()
    {
        var tasks=db.NativeHomeworkTasks.AsNoTracking().Where(t=>workspaces.Any(w=>w.Id==t.WorkspaceId));
        if(owner)return tasks;
        var topics=Topics();var assignments=NativeHomework();
        // A task template is not globally shared merely because it uses the
        // same program. Read/reuse only an explicitly scoped attachment or
        // previously visible assignment. New private ownership is separate.
        var owned=TeacherNativeTaskOwnership.Active(principal,db);
        return tasks.Where(t=>owned.Any(o=>o.WorkspaceId==t.WorkspaceId&&o.TaskId==t.Id&&o.ProgramId==t.ProgramId)
            ||assignments.Any(a=>a.WorkspaceId==t.WorkspaceId&&a.TaskId==t.Id&&a.ProgramId==t.ProgramId)
            ||db.TeacherTopicTaskLinks.Any(l=>l.WorkspaceId==t.WorkspaceId&&l.TaskId==t.Id&&l.ProgramId==t.ProgramId&&
                topics.Any(x=>x.WorkspaceId==l.WorkspaceId&&x.Id==l.TopicId)));
    }

}
