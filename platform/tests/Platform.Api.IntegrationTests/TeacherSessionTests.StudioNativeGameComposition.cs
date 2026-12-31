using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa10StudioNativeGameCompositionAuthoredAndPublishedReuseThroughTeacherHttp()
    {
        RequireHttpWriteTestDatabase();await ResetAsync(factory);
        var ownerSlug="studio-game-composer";var foreignSlug="studio-game-composer-foreign";
        var n=await SeedAsync(factory,ownerSlug,ownerSlug+"@example.invalid","owner");
        var f=await SeedAsync(factory,foreignSlug,foreignSlug+"@example.invalid","owner");
        var member=Guid.NewGuid();var group=Guid.NewGuid();var pupilMember=await SeedStudentAsync(factory,n.WorkspaceId,"Composer pupil",true);
        const string pupilCode="STUDIO-GAME-COMP";
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=member,WorkspaceId=n.WorkspaceId,TeacherUserId=f.TeacherId,Role="teacher"});
            db.TeacherGroupClasses.Add(new TeacherGroupClass{Id=group,WorkspaceId=n.WorkspaceId,RequestId=Guid.NewGuid(),Title="Native game composition"});
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();Assert.True(hasher.TryNormalizeWorkspace(ownerSlug,out var normalizedWorkspace));Assert.True(hasher.TryNormalizeCode(pupilCode,out var normalizedCode));
            var pupil=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupilMember);pupil.CodeHash=hasher.Hash(normalizedWorkspace,normalizedCode);
            db.TeacherGroupEnrollments.Add(new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=n.WorkspaceId,GroupClassId=group,MembershipId=pupilMember,StudentId=pupil.StudentId});
            await db.SaveChangesAsync();
        }
        using var owner=factory.CreateClient();using var foreign=factory.CreateClient();using var scoped=factory.CreateClient();using var anon=factory.CreateClient();using var pupilClient=factory.CreateClient();
        async Task SignIn(HttpClient client,string slug,string email)
        {
            using var response=await LoginAsync(client,slug,email,Password);Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            var session=Assert.IsType<TeacherLoginResponse>(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>());client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",session.AccessToken);
        }
        await SignIn(owner,ownerSlug,ownerSlug+"@example.invalid");await SignIn(foreign,foreignSlug,foreignSlug+"@example.invalid");await SignIn(scoped,ownerSlug,foreignSlug+"@example.invalid");
        using var pupilLogin=await pupilClient.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=ownerSlug,code=pupilCode});Assert.Equal(HttpStatusCode.OK,pupilLogin.StatusCode);
        pupilClient.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await pupilLogin.Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken);
        const string lessons="/api/v1/teacher/studio/lessons";const string preview="/api/v1/teacher/studio/compositions/preview";const string receipts="/api/v1/teacher/studio/compositions";
        var authoredBlock=StudioMazeTests.MazeBlock();var reusableBlock=StudioPaperFactoryNativeTests.Block();
        var sourceLesson=Guid.NewGuid();var sourcePath=$"{lessons}/{sourceLesson:D}";
        var doc=JsonSerializer.SerializeToElement(new{schemaVersion=1,title="Учебный источник",pages=new[]{new{id="p-source",blocks=new[]{authoredBlock,reusableBlock}}}});
        Assert.Equal(HttpStatusCode.Created,(await owner.PutAsJsonAsync(sourcePath+"/draft",new{expectedRevision=0,document=doc})).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await owner.PostAsJsonAsync(sourcePath+"/publish",new{expectedRevision=1})).StatusCode);
        object Plan(int version=1,string blockId="factory-a")=>new{schemaVersion=1,title="Игровой урок",minutes=10,steps=new object[]{
            new{id="local",minutes=5,kind="native-game",block=authoredBlock},
            new{id="reuse",minutes=5,kind="native-game-version",lessonId=sourceLesson,version,blockId}}};
        Assert.Equal(HttpStatusCode.Unauthorized,(await anon.PostAsJsonAsync(preview,Plan())).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await pupilClient.PostAsJsonAsync(preview,Plan())).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await foreign.PostAsJsonAsync(preview,Plan())).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await scoped.PostAsJsonAsync(preview,Plan())).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await owner.PostAsJsonAsync(preview,Plan(2))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await owner.PostAsJsonAsync(preview,Plan(blockId:"unknown"))).StatusCode);
        using var response=await owner.PostAsJsonAsync(preview,Plan());Assert.Equal(HttpStatusCode.OK,response.StatusCode);Assert.True(response.Headers.CacheControl?.NoStore==true);
        var candidate=await response.Content.ReadFromJsonAsync<JsonElement>();var pin=Assert.Single(candidate.GetProperty("sourcePins").EnumerateArray());
        Assert.Equal("native-game-version",pin.GetProperty("kind").GetString());Assert.Equal(sourceLesson,pin.GetProperty("sourceId").GetGuid());Assert.Equal(1,pin.GetProperty("revision").GetInt32());Assert.Equal(1,pin.GetProperty("blockIndex").GetInt32());
        Assert.Equal(64,pin.GetProperty("blockSha256").GetString()!.Length);Assert.Equal(2,candidate.GetProperty("document").GetProperty("pages").GetArrayLength());
        var outputDigest=candidate.GetProperty("documentSha256").GetString();var composed=Guid.NewGuid();var composedReceipt=$"{receipts}/{composed:D}/draft";
        object Save(bool reviewed,string? digest)=>new{expectedRevision=0,definition=Plan(),expectedDocumentSha256=digest,reviewed};
        Assert.Equal(HttpStatusCode.BadRequest,(await owner.PutAsJsonAsync(composedReceipt,Save(false,outputDigest))).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await owner.PutAsJsonAsync(composedReceipt,Save(true,new string('0',64)))).StatusCode);
        Assert.Equal(HttpStatusCode.Created,(await owner.PutAsJsonAsync(composedReceipt,Save(true,outputDigest))).StatusCode);
        var receipt=await owner.GetFromJsonAsync<JsonElement>(composedReceipt+"/1");var storedPin=Assert.Single(receipt.GetProperty("sourcePins").EnumerateArray());
        Assert.Equal(pin.GetProperty("sourceId").GetGuid(),storedPin.GetProperty("sourceId").GetGuid());Assert.Equal(pin.GetProperty("sha256").GetString(),storedPin.GetProperty("sha256").GetString());Assert.Equal(pin.GetProperty("blockIndex").GetInt32(),storedPin.GetProperty("blockIndex").GetInt32());Assert.Equal(pin.GetProperty("blockSha256").GetString(),storedPin.GetProperty("blockSha256").GetString());
        Assert.Equal(HttpStatusCode.Forbidden,(await pupilClient.GetAsync(composedReceipt+"/1")).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await owner.PostAsJsonAsync($"{lessons}/{composed:D}/publish",new{expectedRevision=1})).StatusCode);
        // Change source to a newer version that does not contain the chosen game.
        // Exact v1 remains usable and v2 cannot silently rebound to the old block.
        var changed=JsonSerializer.SerializeToElement(new{schemaVersion=1,title="Новый источник",pages=new[]{new{id="p-source",blocks=new[]{authoredBlock}}}});
        Assert.Equal(HttpStatusCode.OK,(await owner.PutAsJsonAsync(sourcePath+"/draft",new{expectedRevision=1,document=changed})).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await owner.PostAsJsonAsync(sourcePath+"/publish",new{expectedRevision=2})).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await owner.PostAsJsonAsync(preview,Plan(2))).StatusCode);
        var original=await (await owner.PostAsJsonAsync(preview,Plan())).Content.ReadFromJsonAsync<JsonElement>();Assert.Equal(outputDigest,original.GetProperty("documentSha256").GetString());
        var room=Guid.NewGuid();using var launch=await owner.PutAsJsonAsync($"/api/v1/teacher/studio/sessions/{room:D}",new{studioLessonId=composed,version=1,mode="teacher-led",classKind="group",classId=group,participantIds=new[]{pupilMember}});
        Assert.Equal(HttpStatusCode.OK,launch.StatusCode);
        var learner=await pupilClient.GetFromJsonAsync<JsonElement>($"/api/v1/student/studio/sessions/{room:D}");var text=learner.GetRawText();
        foreach(var secret in new[]{"rubric","correctAnswer","authoredGroupId","openingA3","sourcePins","blockSha256","definitionSha256",sourceLesson.ToString("D")})Assert.DoesNotContain(secret,text,StringComparison.OrdinalIgnoreCase);
        Assert.Equal("paper-factory",learner.GetProperty("document").GetProperty("pages")[1].GetProperty("blocks")[0].GetProperty("type").GetString());
    }
}
