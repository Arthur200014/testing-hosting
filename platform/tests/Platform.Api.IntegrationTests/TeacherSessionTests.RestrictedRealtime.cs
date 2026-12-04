using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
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
    public async Task RestrictedRealtimePilotUsesAssignedClassAndRevokesExistingBoardPermitAndHub()
    {
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"rt-scope-north","rt-scope-north@example.invalid","owner");
        var south=await SeedAsync(factory,"rt-scope-south","rt-scope-south@example.invalid","teacher");
        var pupil=await SeedStudentAsync(factory,north.WorkspaceId,"Realtime scope pupil",true);
        Guid member=Guid.NewGuid(),first=Guid.NewGuid(),other=Guid.NewGuid(),lesson=Guid.NewGuid(),
            otherLesson=Guid.NewGuid(),unlinked=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=member,WorkspaceId=north.WorkspaceId,
                TeacherUserId=south.TeacherId,Role="teacher"});
            db.TeacherClasses.AddRange(new[]{first,other}.Select(id=>new TeacherClass{Id=id,WorkspaceId=north.WorkspaceId,
                StudentMembershipId=pupil,StudentId=m.StudentId,Title="Synthetic realtime class",RequestId=Guid.NewGuid()}));
            Lesson MakeLesson(Guid id,Guid? cls)=>new(){Id=id,WorkspaceId=north.WorkspaceId,IndividualClassId=cls,
                LegacyLessonId="synthetic-"+id.ToString("N"),LessonAt=DateTimeOffset.UtcNow,CreatedAt=DateTimeOffset.UtcNow,
                Participants=[new LessonParticipant{Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,LessonId=id,
                    MembershipId=pupil,StudentId=m.StudentId,ProgramId=m.ProgramId,DurationMinutes=60,
                    AttendanceStatus="Unknown",CreatedAt=DateTimeOffset.UtcNow}]};
            db.Lessons.AddRange(MakeLesson(lesson,first),MakeLesson(otherLesson,other),MakeLesson(unlinked,null));
            await db.SaveChangesAsync();
        }
        using var host=SignalRHost().WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["TeacherAssignments:ShadowEnabled"]="true",
                ["TeacherAssignments:RestrictedTestWorkspaceId"]=north.WorkspaceId.ToString(),
                ["InteractiveLessons:Enabled"]="true"})));
        using var client=host.CreateClient();
        async Task<string> SignIn(string slug,string email)
        {
            client.DefaultRequestHeaders.Authorization=null;
            var res=await LoginAsync(client,slug,email,Password);
            Assert.Equal(HttpStatusCode.OK,res.StatusCode);
            return (await res.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        }
        void Use(string token)=>client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
        var owner=await SignIn("rt-scope-north","rt-scope-north@example.invalid");
        var teacher=await SignIn("rt-scope-north","rt-scope-south@example.invalid");
        var legacy=await SignIn("rt-scope-south","rt-scope-south@example.invalid");
        const string board="/api/v1/teacher/board-prototype/";
        const string interactive="/api/v1/teacher/interactive-lessons/";
        const string grants="/api/v1/teacher/workspace-access/class-assignments";
        Task<HttpResponseMessage> ClassPermit(Guid id)=>client.PostAsync(board+"classes/individual/"+id+"/permit",null);
        Task<HttpResponseMessage> LessonPermit(Guid id)=>client.PostAsync(board+"lessons/"+id+"/permit",null);
        Task<HttpResponseMessage> CreateSession(Guid cls,Guid request)=>client.PostAsJsonAsync(interactive+"sessions",new{
            requestId=request,materialId="ege-task17-geometry-freehand-v2",materialVersion=1,
            mode="personal",classKind="individual",classId=cls,participantIds=new[]{pupil}});
        Use(owner);
        var otherSession=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.OK,(await CreateSession(other,otherSession)).StatusCode);
        Use(teacher);
        Assert.Empty((await client.GetFromJsonAsync<JsonElement[]>(board+"classes"))!);
        Assert.Equal(HttpStatusCode.NotFound,(await ClassPermit(first)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await LessonPermit(unlinked)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await CreateSession(first,Guid.NewGuid())).StatusCode);
        // Uncovered legacy teacher endpoints cannot bypass the isolated pilot.
        foreach(var path in new[]{"/api/v1/teacher/tuition-invoices",interactive+"practice-results"})
            Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(path)).StatusCode);
        foreach(var path in new[]{"/api/v1/teacher/lessons","/api/v1/teacher/students","/api/v1/teacher/homework/native/assignments"})
            Assert.Empty((await client.GetFromJsonAsync<JsonElement[]>(path))!);
        Use(legacy);
        Assert.Equal(HttpStatusCode.OK,(await client.GetAsync("/api/v1/teacher/lessons")).StatusCode);
        Use(owner);
        var grant=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.Created,(await client.PostAsJsonAsync(grants,new{
            requestId=grant,teacherMembershipId=member,classKind="individual",classId=first})).StatusCode);
        Use(teacher);
        var classes=(await client.GetFromJsonAsync<JsonElement[]>(board+"classes"))!;
        Assert.Single(classes);Assert.Equal(first,classes[0].GetProperty("id").GetGuid());
        Assert.Equal(HttpStatusCode.NotFound,(await ClassPermit(other)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await LessonPermit(lesson)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await LessonPermit(otherLesson)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await LessonPermit(unlinked)).StatusCode);
        var response=await ClassPermit(first);
        Assert.Equal(HttpStatusCode.OK,response.StatusCode);
        var permit=(await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString()!;
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsJsonAsync("/api/v1/board-prototype/access",new{token=permit})).StatusCode);
        var session=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.OK,(await CreateSession(first,session)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(interactive+"sessions/"+otherSession)).StatusCode);
        using var boardSocket=await RtConnect(host);
        using var interactiveSocket=await InteractiveConnect(host);
        Assert.True((await RtCall(boardSocket,"Join",permit)).TryGetProperty("result",out _));
        Assert.True((await RtCall(boardSocket,"Replay",0)).TryGetProperty("result",out _));
        Assert.True((await RtCall(interactiveSocket,"Join",teacher,session)).TryGetProperty("result",out _));
        Assert.True((await RtCall(interactiveSocket,"Replay","shared",0)).TryGetProperty("result",out _));
        Use(owner);
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(grants+"/"+grant+"/revoke",null)).StatusCode);
        Use(teacher);
        Assert.Equal(HttpStatusCode.NotFound,(await ClassPermit(first)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await LessonPermit(lesson)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync("/api/v1/board-prototype/access",new{token=permit})).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(interactive+"sessions/"+session)).StatusCode);
        Assert.True((await RtCall(boardSocket,"Replay",0)).TryGetProperty("error",out _));
        Assert.True((await RtCall(interactiveSocket,"Replay","shared",0)).TryGetProperty("error",out _));
        Use(owner);
        Assert.Equal(HttpStatusCode.OK,(await ClassPermit(first)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.GetAsync(interactive+"sessions/"+session)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.GetAsync("/api/v1/teacher/lessons")).StatusCode);
    }
}
