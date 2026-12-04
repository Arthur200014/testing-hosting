using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task ClassResourceAccessPreservesLegacyTeacherRightsAndDeniesInvalidScopes()
    {
        await ResetAsync(factory);
        var north = await SeedAsync(factory, "sa-access-north", "sa-access-north@example.invalid", "owner");
        var south = await SeedAsync(factory, "sa-access-south", "sa-access-south@example.invalid", "teacher");
        var first = await SeedStudentAsync(factory, north.WorkspaceId, "SA first", true);
        var second = await SeedStudentAsync(factory, north.WorkspaceId, "SA second", true);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var pupil = await db.WorkspaceStudentMemberships.SingleAsync(x => x.Id == first);
        var otherPupil = await db.WorkspaceStudentMemberships.SingleAsync(x => x.Id == second);
        var colleague = new WorkspaceMembership {
            Id=Guid.NewGuid(), WorkspaceId=north.WorkspaceId, TeacherUserId=south.TeacherId, Role="teacher"
        };
        var individual = new TeacherClass {
            Id=Guid.NewGuid(), WorkspaceId=north.WorkspaceId, RequestId=Guid.NewGuid(),
            StudentMembershipId=first, StudentId=pupil.StudentId, Title="SA individual"
        };
        var group = new TeacherGroupClass {
            Id=Guid.NewGuid(), WorkspaceId=north.WorkspaceId, RequestId=Guid.NewGuid(), Title="SA group"
        };
        var enrollment = new TeacherGroupEnrollment {
            Id=Guid.NewGuid(), WorkspaceId=north.WorkspaceId, GroupClassId=group.Id,
            MembershipId=first, StudentId=pupil.StudentId, IsApproved=true
        };
        db.WorkspaceMemberships.Add(colleague);
        db.TeacherClasses.Add(individual);
        db.TeacherGroupClasses.Add(group);
        db.TeacherGroupEnrollments.Add(enrollment);
        await db.SaveChangesAsync();

        static ClaimsPrincipal Principal(Guid workspace, Guid membership, Guid actor, string role,
            string workspaceRole = "", bool authenticated = true) => new(new ClaimsIdentity(new[] {
                new Claim("workspace_id", workspace.ToString()), new Claim("membership_id", membership.ToString()),
                new Claim("sub", actor.ToString()), new Claim("role", role), new Claim("workspace_role", workspaceRole)
            }, authenticated ? "synthetic" : null));
        var owner = Principal(north.WorkspaceId,north.MembershipId,north.TeacherId,"teacher","owner");
        var teacher = Principal(north.WorkspaceId,colleague.Id,south.TeacherId,"teacher","teacher");
        var foreign = Principal(south.WorkspaceId,south.MembershipId,south.TeacherId,"teacher","teacher");
        var student = Principal(north.WorkspaceId,first,pupil.StudentId,"student");
        var outsider = Principal(north.WorkspaceId,second,otherPupil.StudentId,"student");

        async Task AssertScope(ClaimsPrincipal principal, string role, bool canIndividual, bool canGroup)
        {
            var rows = await ClassResourceAccess.ListAsync(principal,role,db,default);
            Assert.Equal(canIndividual,rows.Any(x => x.Id == individual.Id && x.Kind == "individual"));
            Assert.Equal(canGroup,rows.Any(x => x.Id == group.Id && x.Kind == "group"));
            Assert.Equal(canIndividual,await ClassResourceAccess.CanAccessAsync(principal,role,"individual",individual.Id,db,default));
            Assert.Equal(canGroup,await ClassResourceAccess.CanAccessAsync(principal,role,"group",group.Id,db,default));
            if (!canIndividual && !canGroup) Assert.Empty(rows);
        }

        await AssertScope(owner,"teacher",true,true);
        await AssertScope(teacher,"teacher",true,true); // unchanged existing workspace policy
        await AssertScope(foreign,"teacher",false,false);
        await AssertScope(student,"student",true,true);
        await AssertScope(outsider,"student",false,false);
        await AssertScope(student,"teacher",false,false);
        await AssertScope(owner,"viewer",false,false);
        await AssertScope(Principal(north.WorkspaceId,north.MembershipId,north.TeacherId,"teacher","owner",false),"teacher",false,false);
        await AssertScope(Principal(north.WorkspaceId,north.MembershipId,south.TeacherId,"teacher","owner"),"teacher",false,false);
        await AssertScope(Principal(north.WorkspaceId,colleague.Id,south.TeacherId,"teacher","owner"),"teacher",false,false);
        await AssertScope(Principal(north.WorkspaceId,first,otherPupil.StudentId,"student"),"student",false,false);
        Assert.False(await ClassResourceAccess.CanAccessAsync(owner,"teacher","invalid",individual.Id,db,default));

        enrollment.IsApproved=false;
        colleague.IsActive=false;
        await db.SaveChangesAsync();
        await AssertScope(student,"student",true,false);
        await AssertScope(teacher,"teacher",false,false);
        await AssertScope(owner,"teacher",true,true);
        individual.IsArchived=true;
        await db.SaveChangesAsync();
        await AssertScope(owner,"teacher",false,true);
        await AssertScope(student,"student",false,false);
    }
}
