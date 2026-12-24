using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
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
    public async Task Sa10StudioMediaRequiresCurrentTeacherGrantEvenOutsideRestrictedPilot()
    {
        RequireHttpWriteTestDatabase();
        using var lifetime = new CancellationTokenSource(TimeSpan.FromMinutes(2)); var ct = lifetime.Token;
        await using (var scope = factory.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var tag = Guid.NewGuid().ToString("N")[..10];
        var slug = "studio-media-scope-" + tag; var authorMail = "media-author-" + tag + "@example.invalid";
        var owner = await SeedAsync(factory, slug, slug + "@example.invalid", "owner");
        var authorUser = await SeedAsync(factory, "media-author-" + tag, authorMail, "owner");
        var member = Guid.NewGuid(); var grant = Guid.NewGuid();
        var classA = Guid.NewGuid(); var classB = Guid.NewGuid();
        var pupilA = await SeedStudentAsync(factory, owner.WorkspaceId, "Media scope A", true);
        var pupilB = await SeedStudentAsync(factory, owner.WorkspaceId, "Media scope B", true);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.WorkspaceMemberships.Add(new WorkspaceMembership
                { Id=member,WorkspaceId=owner.WorkspaceId,TeacherUserId=authorUser.TeacherId,Role="teacher" });
            var membershipA=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupilA,ct);
            var membershipB=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupilB,ct);
            db.TeacherClasses.AddRange(
                new TeacherClass{Id=classA,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),StudentMembershipId=pupilA,StudentId=membershipA.StudentId,Title="Media class A"},
                new TeacherClass{Id=classB,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),StudentMembershipId=pupilB,StudentId=membershipB.StudentId,Title="Media class B"});
            await db.SaveChangesAsync(ct);
        }
        using var own=factory.CreateClient(); using var author=factory.CreateClient();
        await Login(own,slug+"@example.invalid"); await Login(author,authorMail);
        var bytes="%PDF-1.4\n% synthetic scope\n%%EOF"u8.ToArray();
        var digest=Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
        using var upload=await own.PostAsync($"/api/v1/teacher/files/{Guid.NewGuid():D}?fileName=scope.pdf&title=Scope",new ByteArrayContent(bytes),ct);
        Assert.Equal(HttpStatusCode.Created,upload.StatusCode);
        var material=(await upload.Content.ReadFromJsonAsync<TeacherMaterialView>(ct))!;
        var file=material.FileId!.Value;
        foreach(var c in new[]{classA,classB})
            Assert.Equal(HttpStatusCode.Created,(await own.PostAsJsonAsync("/api/v1/teacher/class-materials",
                new TeacherClassMaterialWriteRequest(Guid.NewGuid(),c,"individual",material.Id),ct)).StatusCode);
        var lesson=Guid.NewGuid();var lessonPath=$"/api/v1/teacher/studio/lessons/{lesson:D}";
        var referencePath=$"/api/v1/teacher/studio/media/{file:D}/reference";
        var doc=new{schemaVersion=1,title="Scoped material",pages=new[]{new{id="page",blocks=new[]{new
            {id="media-a",type="media",version=1,config=new {fileId=file,sha256=digest,contentType="application/pdf",label="Лист"}}}}}};
        // In the legacy workspace the old library may retain broad read
        // compatibility. The new Studio reference must not inherit that scope.
        Assert.Equal(HttpStatusCode.OK,(await own.GetAsync(referencePath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await author.GetAsync(referencePath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await author.PutAsJsonAsync(lessonPath+"/draft",new{expectedRevision=0,document=doc},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await author.GetAsync(lessonPath,ct)).StatusCode);
        await Grant(grant);
        Assert.Equal(HttpStatusCode.OK,(await author.GetAsync(referencePath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Created,(await author.PutAsJsonAsync(lessonPath+"/draft",new{expectedRevision=0,document=doc},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await author.PostAsJsonAsync(lessonPath+"/publish",new{expectedRevision=1},ct)).StatusCode);
        var a=new{studioLessonId=lesson,version=1,classKind="individual",classId=classA,recipientMembershipId=pupilA};
        var room=new{studioLessonId=lesson,version=1,mode="teacher-led",classKind="individual",classId=classA,participantIds=new[]{pupilA}};
        var rejectedAssignment=Guid.NewGuid();var rejectedRoom=Guid.NewGuid();
        string Assignment(Guid id)=>$"/api/v1/teacher/studio/assignments/{id:D}";
        string Session(Guid id)=>$"/api/v1/teacher/studio/sessions/{id:D}";
        // The file is already attached to class B and the learner is eligible,
        // but the ordinary teacher lacks the concrete class grant. Both modes deny.
        Assert.Equal(HttpStatusCode.NotFound,(await author.PutAsJsonAsync(Assignment(rejectedAssignment),a with{classId=classB,recipientMembershipId=pupilB},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await author.PutAsJsonAsync(Session(rejectedRoom),room with{classId=classB,participantIds=new[]{pupilB}},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await own.GetAsync(Assignment(rejectedAssignment),ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await own.GetAsync(Session(rejectedRoom),ct)).StatusCode);
        var live=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.Created,(await author.PutAsJsonAsync(Assignment(Guid.NewGuid()),a,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await author.PutAsJsonAsync(Session(live),room,ct)).StatusCode);
        var content=Session(live)+"/blocks/media-a/content";
        Assert.Equal(bytes,await author.GetByteArrayAsync(content,ct));
        await Revoke(grant);
        Assert.Equal(HttpStatusCode.NotFound,(await author.GetAsync(referencePath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await author.GetAsync(content,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await author.PutAsJsonAsync(Assignment(Guid.NewGuid()),a,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await author.PutAsJsonAsync(Session(Guid.NewGuid()),room,ct)).StatusCode);
        Assert.Equal(bytes,await own.GetByteArrayAsync(content,ct));
        // Now engage the real restricted access path on the same synthetic
        // workspace. A new explicit grant, not the revoked grant, restores scope.
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({owner.WorkspaceId},'restricted',1,{owner.MembershipId},now())
                """,ct);
        }
        var grant2=Guid.NewGuid();await Grant(grant2);
        Assert.Equal(HttpStatusCode.OK,(await author.GetAsync(referencePath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Created,(await author.PutAsJsonAsync(Assignment(Guid.NewGuid()),a,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await author.PutAsJsonAsync(Session(Guid.NewGuid()),room,ct)).StatusCode);
        await Revoke(grant2);
        Assert.Equal(HttpStatusCode.NotFound,(await author.GetAsync(content,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await author.PutAsJsonAsync(Assignment(Guid.NewGuid()),a,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await author.PutAsJsonAsync(Session(Guid.NewGuid()),room,ct)).StatusCode);

        async Task Login(HttpClient client,string email)
        {
            using var response=await LoginAsync(client,slug,email,Password);response.EnsureSuccessStatusCode();
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);
        }
        async Task Grant(Guid id)
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."TeacherClassAssignments" (workspace_id,id,teacher_membership_id,individual_class_id,created_by,created_at)
                VALUES ({owner.WorkspaceId},{id},{member},{classA},{owner.MembershipId},now())
                """,ct);
        }
        async Task Revoke(Guid id)
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TeacherClassAssignments" SET revoked_at=now(),revoked_by={owner.MembershipId},revoked_reason='owner'
                WHERE workspace_id={owner.WorkspaceId} AND id={id}
                """,ct);
        }
    }
}
