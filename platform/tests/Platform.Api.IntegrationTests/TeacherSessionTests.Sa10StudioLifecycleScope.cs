using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa10StudioRealtimeEndRequiresCurrentClassGrantAndRoomAuthorOrOwner()
    {
        RequireHttpWriteTestDatabase();
        await using (var scope = factory.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync();
        var tag = Guid.NewGuid().ToString("N")[..10];
        var slug = "studio-close-" + tag;
        var owner = await SeedAsync(factory, slug, slug + "@example.invalid", "owner");
        var authorUser = await SeedAsync(factory, "studio-author-" + tag, "studio-author-" + tag + "@example.invalid", "owner");
        var otherUser = await SeedAsync(factory, "studio-other-" + tag, "studio-other-" + tag + "@example.invalid", "owner");
        var pupil = await SeedStudentAsync(factory, owner.WorkspaceId, "Studio close learner", true);
        var author = Guid.NewGuid(); var other = Guid.NewGuid(); var classId = Guid.NewGuid();
        var authorGrant = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member = await db.WorkspaceStudentMemberships.SingleAsync(x => x.Id == pupil);
            db.WorkspaceMemberships.AddRange(
                new WorkspaceMembership { Id=author,WorkspaceId=owner.WorkspaceId,TeacherUserId=authorUser.TeacherId,Role="teacher" },
                new WorkspaceMembership { Id=other,WorkspaceId=owner.WorkspaceId,TeacherUserId=otherUser.TeacherId,Role="teacher" });
            db.TeacherClasses.Add(new TeacherClass
            {
                Id=classId,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),
                StudentMembershipId=pupil,StudentId=member.StudentId,Title="Studio lifecycle class"
            });
            await db.SaveChangesAsync();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({owner.WorkspaceId},'restricted',1,{owner.MembershipId},now())
                """);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."TeacherClassAssignments" (workspace_id,id,teacher_membership_id,individual_class_id,created_by,created_at)
                VALUES ({owner.WorkspaceId},{authorGrant},{author},{classId},{owner.MembershipId},now()),
                       ({owner.WorkspaceId},{Guid.NewGuid()},{other},{classId},{owner.MembershipId},now())
                """);
        }

        using var a=factory.CreateClient(); using var b=factory.CreateClient(); using var own=factory.CreateClient();
        async Task Login(HttpClient client,string email)
        {
            using var response = await LoginAsync(client,slug,email,Password);
            response.EnsureSuccessStatusCode();
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        }
        await Login(a,"studio-author-"+tag+"@example.invalid");
        await Login(b,"studio-other-"+tag+"@example.invalid");
        await Login(own,slug+"@example.invalid");
        var lesson=Guid.NewGuid(); var lessonPath=$"/api/v1/teacher/studio/lessons/{lesson:D}";
        var doc=new { schemaVersion=1,title="Lifecycle",pages=new[] { new { id="page",blocks=
            new[] { new { id="theory",type="theory",version=1,config=new { text="Private lesson." } } } } } };
        Assert.Equal(HttpStatusCode.Created,(await a.PutAsJsonAsync(lessonPath+"/draft",new {expectedRevision=0,document=doc})).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await a.PostAsJsonAsync(lessonPath+"/publish",new {expectedRevision=1})).StatusCode);
        const string rooms="/api/v1/teacher/studio/sessions/";
        var room1=rooms+Guid.NewGuid().ToString("D"); var room2=rooms+Guid.NewGuid().ToString("D");
        var input=new { studioLessonId=lesson,version=1,mode="shared",classKind="individual",classId,participantIds=new[] { pupil } };
        Assert.Equal(HttpStatusCode.OK,(await a.PutAsJsonAsync(room1,input)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await a.PutAsJsonAsync(room2,input)).StatusCode);
        // Merely sharing the assigned class is not sufficient to close the
        // room. The creator can close it while their grant is live.
        Assert.Equal(HttpStatusCode.NotFound,(await b.PutAsync(room1+"/end",null)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await a.PutAsync(room1+"/end",null)).StatusCode);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TeacherClassAssignments"
                SET revoked_at=now(),revoked_by={owner.MembershipId},revoked_reason='owner'
                WHERE workspace_id={owner.WorkspaceId} AND id={authorGrant}
                """);
        }
        // Document authorship cannot bypass a current class revocation, on
        // either a fresh end or an idempotent retry of a prior end.
        Assert.Equal(HttpStatusCode.NotFound,(await a.PutAsync(room2+"/end",null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await a.PutAsync(room1+"/end",null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await b.PutAsync(room2+"/end",null)).StatusCode);
        var ownerView=await own.GetFromJsonAsync<JsonElement>(room2);
        Assert.Equal("active",ownerView.GetProperty("status").GetString());
        using var closed=await own.PutAsync(room2+"/end",null);
        Assert.Equal(HttpStatusCode.OK,closed.StatusCode);
        Assert.True(closed.Headers.CacheControl?.NoStore == true);
        Assert.Equal("ended",(await closed.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("status").GetString());
    }
}
