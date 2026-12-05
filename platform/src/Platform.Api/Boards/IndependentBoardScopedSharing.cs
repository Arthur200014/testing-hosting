using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Boards;

internal static class IndependentBoardScopedSharing
{
    internal sealed record Source(Guid Id,Guid? IndividualClassId,Guid? GroupClassId);
    internal sealed record Share(Guid BoardId,string Title,Guid GrantId,string Role,Guid MembershipId,Guid OwnerId,
        Guid? IndividualClassId,Guid? GroupClassId,Guid? LessonId,Guid? SourceIndividual,Guid? SourceGroup);

    // Every restricted share is backed by the exact still-active assignment incarnation.
    // Regranting a class with a new assignment ID does not revive an old board permit.
    internal static IQueryable<Share> Active(PlatformDbContext db,Guid workspace)
    {
        var rows=db.Database.SqlQuery<Share>($"""
            SELECT b."Id" AS "BoardId",b."Title",g."GrantId",g."Role",g."MembershipId",b."OwnerId",
                   b."IndividualClassId",b."GroupClassId",b."LessonId",
                   a.individual_class_id AS "SourceIndividual",a.group_class_id AS "SourceGroup"
            FROM platform."IndependentBoardScopedShares" s
            JOIN platform."IndependentBoards" b ON b."Id"=s.board_id AND b."WorkspaceId"=s.workspace_id
            JOIN platform."IndependentBoardGrants" g ON g."BoardId"=b."Id" AND g."MembershipId"=s.membership_id
                AND g."GrantId"=s.board_grant_id
            JOIN platform."TeacherClassAssignments" a ON a.workspace_id=s.workspace_id AND a.id=s.assignment_id AND a.revoked_at IS NULL
            JOIN platform."WorkspaceMemberships" tm ON tm."WorkspaceId"=a.workspace_id AND tm."Id"=a.teacher_membership_id
                AND tm."TeacherUserId"=b."OwnerId" AND tm."IsActive" AND tm."Role"='teacher'
            JOIN platform."TeacherUsers" t ON t."Id"=tm."TeacherUserId" AND t."IsActive"
            JOIN platform."Workspaces" w ON w."Id"=s.workspace_id AND w."IsActive"
            WHERE s.workspace_id={workspace}
            """);
        var pupils=db.WorkspaceStudentMemberships.AsNoTracking().Where(m=>m.WorkspaceId==workspace&&
            m.IsActive&&m.Student.IsActive&&m.Program.IsActive);
        var individual=db.TeacherClasses.AsNoTracking().Where(c=>c.WorkspaceId==workspace&&!c.IsArchived);
        var groups=db.TeacherGroupClasses.AsNoTracking().Where(c=>c.WorkspaceId==workspace&&!c.IsArchived);
        return rows.Where(s=>
            ((!s.IndividualClassId.HasValue&&!s.GroupClassId.HasValue&&!s.LessonId.HasValue)||
              (s.IndividualClassId==s.SourceIndividual&&s.GroupClassId==s.SourceGroup)) &&
            pupils.Any(m=>m.Id==s.MembershipId&&
                (individual.Any(c=>c.Id==s.SourceIndividual&&c.StudentMembershipId==m.Id&&c.StudentId==m.StudentId)||
                 groups.Any(g=>g.Id==s.SourceGroup&&g.Members.Any(e=>e.WorkspaceId==workspace&&e.MembershipId==m.Id&&e.StudentId==m.StudentId&&e.IsApproved))))&&
            (!s.LessonId.HasValue||db.Lessons.Any(l=>l.WorkspaceId==workspace&&l.Id==s.LessonId&&
                l.IndividualClassId==s.SourceIndividual&&l.GroupClassId==s.SourceGroup&&
                l.Participants.Any(p=>p.MembershipId==s.MembershipId)&&
                !l.Participants.Any(p=>!pupils.Any(m=>m.Id==p.MembershipId&&m.StudentId==p.StudentId&&m.ProgramId==p.ProgramId))&&
                (individual.Any(c=>c.Id==l.IndividualClassId&&!l.Participants.Any(p=>p.MembershipId!=c.StudentMembershipId||p.StudentId!=c.StudentId))||
                 groups.Any(g=>g.Id==l.GroupClassId&&!l.Participants.Any(p=>!g.Members.Any(e=>e.WorkspaceId==workspace&&e.MembershipId==p.MembershipId&&e.StudentId==p.StudentId&&e.IsApproved)))))));
    }

    internal static async Task<Guid?> FindSource(ClaimsPrincipal p,PlatformDbContext db,Guid board,Guid pupil,CancellationToken ct)
    {
        var workspace=TeacherOperationalMutations.Workspace(p);
        var owner=Guid.Parse(p.FindFirstValue("sub")!);
        var member=Guid.Parse(p.FindFirstValue("membership_id")!);
        var b=await (await IndependentBoardEndpoints.VisibleAsync(p,db,workspace,owner,ct)).SingleOrDefaultAsync(x=>x.Id==board,ct);
        if(b is null)return null;
        var scope=new TeacherEducationalScope(p,db);
        if(b.LessonId is Guid lesson&&!await scope.Lessons().AnyAsync(l=>l.Id==lesson&&l.Participants.Any(x=>x.MembershipId==pupil),ct))return null;
        var (individual,groups)=ClassResourceAccess.AssignedVisible(p,"teacher",db);
        var pupils=scope.Pupils().Where(m=>m.Id==pupil);
        var sources=db.Database.SqlQuery<Source>($"""
            SELECT id AS "Id",individual_class_id AS "IndividualClassId",group_class_id AS "GroupClassId"
            FROM platform."TeacherClassAssignments"
            WHERE workspace_id={workspace} AND teacher_membership_id={member} AND revoked_at IS NULL
            """);
        var linked=b.IndividualClassId.HasValue||b.GroupClassId.HasValue;
        return await sources.Where(a=>(!linked||(a.IndividualClassId==b.IndividualClassId&&a.GroupClassId==b.GroupClassId))&&
            (individual.Any(c=>c.Id==a.IndividualClassId&&pupils.Any(m=>m.Id==c.StudentMembershipId&&m.StudentId==c.StudentId))||
             groups.Any(g=>g.Id==a.GroupClassId&&g.Members.Any(e=>e.WorkspaceId==workspace&&e.IsApproved&&pupils.Any(m=>m.Id==e.MembershipId&&m.StudentId==e.StudentId)))))
            .OrderBy(a=>a.Id).Select(a=>(Guid?)a.Id).FirstOrDefaultAsync(ct);
    }
}
