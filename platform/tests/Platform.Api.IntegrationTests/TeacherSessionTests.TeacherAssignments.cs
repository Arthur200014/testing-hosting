using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task TeacherAssignmentsShadowOwnerOnlyTenantSafeAndRevocationDoesNotRevive()
    {
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"grants-north","grants-north@example.invalid","owner");
        var south=await SeedAsync(factory,"grants-south","grants-south@example.invalid","teacher");
        var foreignOwner=await SeedAsync(factory,"grants-foreign","grants-foreign@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,north.WorkspaceId,"Grants pupil",true);
        Guid member=Guid.NewGuid(),individual=Guid.NewGuid(),group=Guid.NewGuid(),foreignGroup=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var student=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=member,WorkspaceId=north.WorkspaceId,
                TeacherUserId=south.TeacherId,Role="teacher"});
            db.TeacherClasses.Add(new TeacherClass{Id=individual,WorkspaceId=north.WorkspaceId,
                RequestId=Guid.NewGuid(),StudentMembershipId=pupil,StudentId=student.StudentId,Title="Individual"});
            db.TeacherGroupClasses.AddRange(
                new TeacherGroupClass{Id=group,WorkspaceId=north.WorkspaceId,RequestId=Guid.NewGuid(),Title="Group"},
                new TeacherGroupClass{Id=foreignGroup,WorkspaceId=foreignOwner.WorkspaceId,RequestId=Guid.NewGuid(),Title="Foreign"});
            await db.SaveChangesAsync();
        }
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["TeacherAssignments:ShadowEnabled"]="true"})));
        using var client=host.CreateClient();
        const string path="/api/v1/teacher/workspace-access/class-assignments";
        async Task<string> SignIn(string slug,string email)
        {
            client.DefaultRequestHeaders.Authorization=null;
            var res=await LoginAsync(client,slug,email,Password);
            Assert.Equal(HttpStatusCode.OK,res.StatusCode);
            return (await res.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        }
        void Use(string token)=>client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
        var owner=await SignIn("grants-north","grants-north@example.invalid");
        var teacher=await SignIn("grants-north","grants-south@example.invalid");
        var foreign=await SignIn("grants-foreign","grants-foreign@example.invalid");
        var request=Guid.NewGuid();
        Task<HttpResponseMessage> Grant(Guid id,Guid who,string kind,Guid cls)=>
            client.PostAsJsonAsync(path,new{requestId=id,teacherMembershipId=who,classKind=kind,classId=cls});
        Use(teacher);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(path)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await Grant(request,member,"individual",individual)).StatusCode);
        Use(owner);
        Assert.Equal(HttpStatusCode.NotFound,(await Grant(Guid.NewGuid(),south.MembershipId,"individual",individual)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Grant(Guid.NewGuid(),member,"group",foreignGroup)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Grant(Guid.NewGuid(),north.MembershipId,"group",group)).StatusCode);
        Assert.Equal(HttpStatusCode.Created,(await Grant(request,member,"individual",individual)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Grant(request,member,"individual",individual)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await Grant(request,member,"group",group)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await Grant(Guid.NewGuid(),member,"individual",individual)).StatusCode);
        // The SQL constraints protect cross-tenant references even if an API
        // caller is bypassed. All identifiers here belong to synthetic fixtures.
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var wrongMember=await Assert.ThrowsAsync<PostgresException>(()=>db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."TeacherClassAssignments"
                  (workspace_id,id,teacher_membership_id,group_class_id,created_by,created_at)
                VALUES ({north.WorkspaceId},{Guid.NewGuid()},{south.MembershipId},{group},{north.MembershipId},now())
                """));
            Assert.Equal(PostgresErrorCodes.ForeignKeyViolation,wrongMember.SqlState);
            var wrongClass=await Assert.ThrowsAsync<PostgresException>(()=>db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."TeacherClassAssignments"
                  (workspace_id,id,teacher_membership_id,group_class_id,created_by,created_at)
                VALUES ({north.WorkspaceId},{Guid.NewGuid()},{member},{foreignGroup},{north.MembershipId},now())
                """));
            Assert.Equal(PostgresErrorCodes.ForeignKeyViolation,wrongClass.SqlState);
        }
        // Two independent request IDs racing for one class cannot produce two grants.
        var concurrent=await Task.WhenAll(Grant(Guid.NewGuid(),member,"group",group),
            Grant(Guid.NewGuid(),member,"group",group));
        Assert.Single(concurrent.Where(x=>x.StatusCode==HttpStatusCode.Created));
        Assert.Single(concurrent.Where(x=>x.StatusCode==HttpStatusCode.Conflict));
        static ClaimsPrincipal Principal(Guid workspace,Guid membership,Guid actor,string role)=>
            new(new ClaimsIdentity(new[]{new Claim("workspace_id",workspace.ToString()),new Claim("membership_id",membership.ToString()),
                new Claim("sub",actor.ToString()),new Claim("role","teacher"),new Claim("workspace_role",role)},"synthetic"));
        var teacherPrincipal=Principal(north.WorkspaceId,member,south.TeacherId,"teacher");
        var ownerPrincipal=Principal(north.WorkspaceId,north.MembershipId,north.TeacherId,"owner");
        async Task AssertShadow(params Guid[] expected)
        {
            await using var scope=factory.Services.CreateAsyncScope();
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var visible=await ClassResourceAccess.ListAssignedAsync(teacherPrincipal,"teacher",db,default);
            Assert.Equal(expected.Order(),visible.Select(x=>x.Id).Order());
            Assert.Equal(2,(await ClassResourceAccess.ListAsync(teacherPrincipal,"teacher",db,default)).Length);
            Assert.Equal(2,(await ClassResourceAccess.ListAssignedAsync(ownerPrincipal,"teacher",db,default)).Length);
        }
        await AssertShadow(individual,group);
        Use(foreign);
        Assert.Empty((await client.GetFromJsonAsync<JsonElement[]>(path))!);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsync(path+"/"+request+"/revoke",null)).StatusCode);
        Use(owner);
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(path+"/"+request+"/revoke",null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(path+"/"+request+"/revoke",null)).StatusCode);
        Assert.Equal(HttpStatusCode.Gone,(await Grant(request,member,"individual",individual)).StatusCode);
        await AssertShadow(group);
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync("/api/v1/teacher/workspace-access/members/"+member+"/revoke",null)).StatusCode);
        Assert.Empty((await client.GetFromJsonAsync<JsonElement[]>(path))!);
        Use(teacher);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync("/api/v1/teacher/me")).StatusCode);
        // Simulate reinvitation: persisted assignment history must remain revoked.
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.WorkspaceMemberships.Where(m=>m.Id==member).ExecuteUpdateAsync(s=>s.SetProperty(m=>m.IsActive,true));
            var history=await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."TeacherClassAssignments"
                WHERE workspace_id={north.WorkspaceId} AND teacher_membership_id={member}
                  AND revoked_at IS NOT NULL AND revoked_by={north.MembershipId}
                """).SingleAsync();
            Assert.Equal(2,history);
        }
        await AssertShadow();
        // Disabled by default, even with owner credentials.
        using var disabled=factory.CreateClient();
        disabled.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",owner);
        Assert.Equal(HttpStatusCode.NotFound,(await disabled.GetAsync(path)).StatusCode);
    }
    [Fact]
    public async Task LegacyTeacherRevocationWorksBeforeAssignmentMigration()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"grants-old","grants-old@example.invalid","owner");
        var other=await SeedAsync(factory,"grants-old-teacher","grants-old-teacher@example.invalid","teacher");
        var member=Guid.NewGuid();
        await using var scope=factory.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=member,WorkspaceId=owner.WorkspaceId,
            TeacherUserId=other.TeacherId,Role="teacher"});
        await db.SaveChangesAsync();
        var migrator=db.Database.GetService<IMigrator>();
        try
        {
            // Empty new table only; this is the disposable integration DB.
            await migrator.MigrateAsync("20261203220000_InteractiveEventArchive");
            Assert.False(await db.Database.SqlQueryRaw<bool>(
                "SELECT to_regclass('platform.\"TeacherClassAssignments\"') IS NOT NULL AS \"Value\"").SingleAsync());
            using var client=factory.CreateClient();
            var token=(await (await LoginAsync(client,"grants-old","grants-old@example.invalid",Password))
                .Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
            Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(
                "/api/v1/teacher/workspace-access/members/"+member+"/revoke",null)).StatusCode);
            Assert.False(await db.WorkspaceMemberships.AsNoTracking().Where(x=>x.Id==member).Select(x=>x.IsActive).SingleAsync());
        }
        finally
        {
            await migrator.MigrateAsync();
        }
    }

}
