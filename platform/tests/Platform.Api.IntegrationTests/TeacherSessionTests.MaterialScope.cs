using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task RestrictedMaterialReadsProtectDirectFilesRecordingsAndExplicitShares()
    {
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"material-north","material-north@example.invalid","owner");
        var south=await SeedAsync(factory,"material-south","material-south@example.invalid","teacher");
        var pupil=await SeedStudentAsync(factory,north.WorkspaceId,"Material pupil",true);
        Guid member=Guid.NewGuid(),first=Guid.NewGuid(),other=Guid.NewGuid(),lesson=Guid.NewGuid(),otherLesson=Guid.NewGuid(),
            topic=Guid.NewGuid(),otherTopic=Guid.NewGuid(),recording=Guid.NewGuid(),privateRecording=Guid.NewGuid();
        var assets=new Dictionary<string,(Guid Material,Guid File)>();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=member,WorkspaceId=north.WorkspaceId,
                TeacherUserId=south.TeacherId,Role="teacher"});
            db.TeacherClasses.AddRange(new[]{first,other}.Select(id=>new TeacherClass{Id=id,WorkspaceId=north.WorkspaceId,
                StudentMembershipId=pupil,StudentId=m.StudentId,Title="Synthetic class",RequestId=Guid.NewGuid()}));
            var now=DateTimeOffset.UtcNow;
            Lesson MakeLesson(Guid id,Guid cls)=>new(){Id=id,WorkspaceId=north.WorkspaceId,IndividualClassId=cls,
                LegacyLessonId="synthetic-"+id.ToString("N"),LessonAt=now,CreatedAt=now,
                Participants=[new LessonParticipant{Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,LessonId=id,
                    MembershipId=pupil,StudentId=m.StudentId,ProgramId=m.ProgramId,DurationMinutes=60,AttendanceStatus="Unknown",CreatedAt=now}]};
            db.Lessons.AddRange(MakeLesson(lesson,first),MakeLesson(otherLesson,other));
            db.TeacherClassTopics.AddRange(new TeacherClassTopic{Id=topic,WorkspaceId=north.WorkspaceId,IndividualClassId=first,
                RequestId=Guid.NewGuid(),Title="Allowed topic",CreatedAt=now},new TeacherClassTopic{Id=otherTopic,WorkspaceId=north.WorkspaceId,
                    IndividualClassId=other,RequestId=Guid.NewGuid(),Title="Private topic",CreatedAt=now});
            foreach(var name in new[]{"class","lesson","topic","private","shared","foreign"})
            {
                var workspace=name=="foreign"?south.WorkspaceId:north.WorkspaceId;
                var file=Guid.NewGuid();var material=Guid.NewGuid();var bytes=Encoding.UTF8.GetBytes("synthetic "+name);
                assets[name]=(material,file);
                db.TeacherFileAssets.Add(new TeacherFileAsset{Id=file,WorkspaceId=workspace,RequestId=Guid.NewGuid(),
                    FileName=name+".txt",ContentType="text/plain",Sha256=Convert.ToHexString(SHA256.HashData(bytes)),
                    SizeBytes=bytes.Length,CreatedAt=now});
                db.TeacherFileContents.Add(new TeacherFileContent{WorkspaceId=workspace,FileId=file,Bytes=bytes});
                db.TeacherMaterials.Add(new TeacherMaterial{Id=material,WorkspaceId=workspace,Title=name,Url="",FileAssetId=file,CreatedAt=now});
            }
            db.TeacherClassMaterialLinks.AddRange(new TeacherClassMaterialLink{Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,
                RequestId=Guid.NewGuid(),IndividualClassId=first,MaterialId=assets["class"].Material,CreatedAt=now},
                new TeacherClassMaterialLink{Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,RequestId=Guid.NewGuid(),
                    IndividualClassId=other,MaterialId=assets["private"].Material,CreatedAt=now},
                new TeacherClassMaterialLink{Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,RequestId=Guid.NewGuid(),
                    IndividualClassId=other,MaterialId=assets["shared"].Material,CreatedAt=now});
            db.TeacherLessonMaterialLinks.Add(new TeacherLessonMaterialLink{Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,
                RequestId=Guid.NewGuid(),LessonId=lesson,MaterialId=assets["lesson"].Material,CreatedAt=now});
            db.TeacherTopicMaterialLinks.Add(new TeacherTopicMaterialLink{Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,
                RequestId=Guid.NewGuid(),TopicId=topic,MaterialId=assets["topic"].Material,CreatedAt=now});
            db.LessonRecordings.AddRange(new LessonRecording{Id=recording,WorkspaceId=north.WorkspaceId,LessonId=lesson,
                Title="Allowed recording",SourceUrl="https://example.invalid/allowed",CreatedAt=now,IsAvailable=true},
                new LessonRecording{Id=privateRecording,WorkspaceId=north.WorkspaceId,LessonId=otherLesson,
                Title="Private recording",SourceUrl="https://example.invalid/private",CreatedAt=now,IsAvailable=true});
            await db.SaveChangesAsync();
        }
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["TeacherAssignments:ShadowEnabled"]="true",
                ["TeacherAssignments:RestrictedTestWorkspaceId"]=north.WorkspaceId.ToString()})));
        using var client=host.CreateClient();
        const string api="/api/v1/teacher/";const string access=api+"workspace-access/";
        async Task<string> SignIn(string slug,string email)
        {
            client.DefaultRequestHeaders.Authorization=null;
            var res=await LoginAsync(client,slug,email,Password);Assert.Equal(HttpStatusCode.OK,res.StatusCode);
            return (await res.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        }
        void Use(string token)=>client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
        var owner=await SignIn("material-north","material-north@example.invalid");
        var teacher=await SignIn("material-north","material-south@example.invalid");
        async Task Library(params string[] expected)
        {
            var response=await client.GetAsync(api+"materials");Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            var rows=(await response.Content.ReadFromJsonAsync<JsonElement[]>())!;
            Assert.Equal(expected.Order(),rows.Select(x=>x.GetProperty("title").GetString()).Order());
            foreach(var name in assets.Keys)
            {
                var download=await client.GetAsync(api+"files/"+assets[name].File+"/content");
                Assert.Equal(expected.Contains(name)?HttpStatusCode.OK:HttpStatusCode.NotFound,download.StatusCode);
                if(expected.Contains(name))Assert.Equal("synthetic "+name,await download.Content.ReadAsStringAsync());
            }
        }
        var grant=Guid.NewGuid();var share=Guid.NewGuid();
        Task<HttpResponseMessage> Share(Guid id,Guid material)=>client.PostAsJsonAsync(access+"material-shares",new{requestId=id,materialId=material});
        Use(teacher);await Library();
        Assert.Equal(HttpStatusCode.Forbidden,(await Share(share,assets["shared"].Material)).StatusCode);
        Use(owner);
        Assert.Equal(HttpStatusCode.Created,(await client.PostAsJsonAsync(access+"class-assignments",new{
            requestId=grant,teacherMembershipId=member,classKind="individual",classId=first})).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Share(Guid.NewGuid(),assets["foreign"].Material)).StatusCode);
        Assert.Equal(HttpStatusCode.Created,(await Share(share,assets["shared"].Material)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await Share(share,assets["shared"].Material)).StatusCode);
        Use(teacher);
        await Library("class","lesson","topic","shared");
        foreach(var (path,allowed) in new[]{("class-materials",assets["class"].Material),("lesson-materials",assets["lesson"].Material),
            ("topic-materials",assets["topic"].Material)})
        {
            var rows=(await client.GetFromJsonAsync<JsonElement[]>(api+path))!;
            Assert.Single(rows);Assert.Equal(allowed,rows[0].GetProperty("materialId").GetGuid());
        }
        var topics=(await client.GetFromJsonAsync<JsonElement[]>(api+"class-topics"))!;
        Assert.Single(topics);Assert.Equal(topic,topics[0].GetProperty("id").GetGuid());
        var recordings=(await client.GetFromJsonAsync<JsonElement[]>(api+"recordings"))!;
        Assert.Single(recordings);Assert.Equal(recording,recordings[0].GetProperty("id").GetGuid());
        Assert.Equal(HttpStatusCode.OK,(await client.GetAsync(api+"recordings/"+recording+"/source")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(api+"recordings/"+privateRecording+"/source")).StatusCode);
        // Shared read does not grant ownership. The now-reviewed rename route
        // returns the same 404 for a private/unowned resource as a missing ID.
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(api+"materials/"+assets["shared"].Material+"/rename",
            new{requestId=Guid.NewGuid(),expectedRevision=1,title="Forbidden rename"})).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(api+"class-representatives/individual/"+first)).StatusCode);
        Use(owner);
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(access+"class-assignments/"+grant+"/revoke",null)).StatusCode);
        Use(teacher);await Library("shared");
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(api+"recordings/"+recording+"/source")).StatusCode);
        Use(owner);
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(access+"material-shares/"+share+"/revoke",null)).StatusCode);
        Assert.Equal(HttpStatusCode.Gone,(await Share(share,assets["shared"].Material)).StatusCode);
        Use(teacher);await Library();
        Use(owner);await Library("class","lesson","topic","private","shared");
    }
}
