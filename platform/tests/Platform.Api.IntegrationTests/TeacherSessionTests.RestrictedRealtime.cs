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
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;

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
        var outsider=await SeedStudentAsync(factory,north.WorkspaceId,"Unassigned pupil",true);
        const string pupilCode="RT-SCOPE-PUPIL-2026";
        Guid member=Guid.NewGuid(),first=Guid.NewGuid(),other=Guid.NewGuid(),lesson=Guid.NewGuid(),
            otherLesson=Guid.NewGuid(),unlinked=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace("rt-scope-north",out var slug));
            Assert.True(hasher.TryNormalizeCode(pupilCode,out var code));
            m.CodeHash=hasher.Hash(slug,code);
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
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({north.WorkspaceId},'restricted',1,{north.MembershipId},now())
                """);
        }
        using var host=SignalRHost().WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["InteractiveLessons:Enabled"]="true"})));
        using var client=host.CreateClient();
        async Task<string> SignIn(string slug,string email)
        {
            client.DefaultRequestHeaders.Authorization=null;
            var res=await LoginAsync(client,slug,email,Password);
            Assert.Equal(HttpStatusCode.OK,res.StatusCode);
            var login=(await res.Content.ReadFromJsonAsync<TeacherLoginResponse>())!;
            Assert.Equal(slug=="rt-scope-north" && email=="rt-scope-south@example.invalid",login.RestrictedPilot);
            return login.AccessToken;
        }
        void Use(string token)=>client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
        var owner=await SignIn("rt-scope-north","rt-scope-north@example.invalid");
        var teacher=await SignIn("rt-scope-north","rt-scope-south@example.invalid");
        var legacy=await SignIn("rt-scope-south","rt-scope-south@example.invalid");
        client.DefaultRequestHeaders.Authorization=null;
        var studentLogin=await client.PostAsJsonAsync("/api/v1/student-sessions",new{workspace="rt-scope-north",code=pupilCode});
        Assert.Equal(HttpStatusCode.OK,studentLogin.StatusCode);
        var student=(await studentLogin.Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken;
        const string board="/api/v1/teacher/board-prototype/";
        const string studentBoard="/api/v1/student/board-prototype/";
        var personal=Guid.NewGuid();var linked=Guid.NewGuid();var privateBoard=Guid.NewGuid();
        Task<HttpResponseMessage> SaveBoard(Guid id,Guid? cls=null,Guid? lessonId=null)=>
            client.PutAsJsonAsync(board+"boards/"+id,new{title="Synthetic board",individualClassId=cls,lessonId});
        Task<HttpResponseMessage> Share(Guid id,Guid target,string role="viewer")=>
            client.PutAsJsonAsync(board+"boards/"+id+"/members/"+target,new{role});
        const string interactive="/api/v1/teacher/interactive-lessons/";
        const string grants="/api/v1/teacher/workspace-access/class-assignments";
        Task<HttpResponseMessage> ClassPermit(Guid id)=>client.PostAsync(board+"classes/individual/"+id+"/permit",null);
        Task<HttpResponseMessage> LessonPermit(Guid id)=>client.PostAsync(board+"lessons/"+id+"/permit",null);
        Task<HttpResponseMessage> CreateSession(Guid cls,Guid request)=>client.PostAsJsonAsync(interactive+"sessions",new{
            requestId=request,materialId="ege-task17-geometry-freehand-v2",materialVersion=1,
            mode="personal",classKind="individual",classId=cls,participantIds=new[]{pupil}});
        Use(owner);
        Assert.Equal(HttpStatusCode.OK,(await SaveBoard(privateBoard,other)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,(await Share(privateBoard,pupil)).StatusCode);
        var otherSession=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.OK,(await CreateSession(other,otherSession)).StatusCode);
        Use(teacher);
        Assert.Empty((await client.GetFromJsonAsync<JsonElement[]>(board+"classes"))!);
        Assert.Equal(HttpStatusCode.OK,(await SaveBoard(personal)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await SaveBoard(linked,first)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await SaveBoard(privateBoard)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Share(personal,pupil)).StatusCode);
        Assert.Single((await client.GetFromJsonAsync<JsonElement[]>(board+"boards"))!);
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
        Assert.Equal(HttpStatusCode.OK,(await SaveBoard(linked,first,lesson)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await SaveBoard(Guid.NewGuid(),other)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await SaveBoard(linked)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await Share(linked,outsider)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent,(await Share(linked,pupil)).StatusCode);
        Assert.Single((await client.GetFromJsonAsync<JsonElement[]>(board+"boards/"+linked+"/members"))!);
        var independentReply=await client.PostAsync(board+"boards/"+linked+"/permit",null);
        Assert.Equal(HttpStatusCode.OK,independentReply.StatusCode);
        var independentPermit=(await independentReply.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString()!;
        Use(student);
        Assert.Equal(2,(await client.GetFromJsonAsync<JsonElement[]>(studentBoard+"boards"))!.Length);
        var studentReply=await client.PostAsync(studentBoard+"boards/"+linked+"/permit",null);
        Assert.Equal(HttpStatusCode.OK,studentReply.StatusCode);
        var studentPermit=(await studentReply.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString()!;
        using var sharedSocket=await RtConnect(host);
        Assert.True((await RtCall(sharedSocket,"Join",studentPermit)).TryGetProperty("result",out _));
        Assert.True((await RtCall(sharedSocket,"Replay",0)).TryGetProperty("result",out _));
        Use(teacher);
        using var independentSocket=await RtConnect(host);
        Assert.True((await RtCall(independentSocket,"Join",independentPermit)).TryGetProperty("result",out _));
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
        // RT-01 is disposable but must not be an alternate unguarded writer
        // inside the restricted test workspace. Real row-lock ordering proof.
        var seedOp=Guid.NewGuid();
        var seed=(await RtCall(boardSocket,"Submit",new{protocolVersion=1,operationId=seedOp,ciphertext=new byte[32],iv=new byte[12]})).GetProperty("result");
        Assert.Equal(1,seed.GetProperty("revision").GetInt32());
        var raceOp=Guid.NewGuid();
        var roomWorkspace=north.WorkspaceId.ToString("N");var roomBoard="class-individual-"+first.ToString("N");
        await using(var blockerScope=factory.Services.CreateAsyncScope())
        await using(var observerScope=factory.Services.CreateAsyncScope())
        {
            var blocker=blockerScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var observer=observerScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await using var tx=await blocker.Database.BeginTransactionAsync();
            await blocker.Database.ExecuteSqlInterpolatedAsync($"""
                SELECT revision FROM tas_board_rt01_test.heads
                WHERE workspace={roomWorkspace} AND board={roomBoard} FOR UPDATE
                """);
            var pid=await blocker.Database.SqlQueryRaw<int>("SELECT pg_backend_pid() AS \"Value\"").SingleAsync();
            var pending=RtCall(boardSocket,"Submit",new{protocolVersion=1,operationId=raceOp,ciphertext=new byte[32],iv=new byte[12]});
            var observed=false;
            for(var i=0;i<160&&!pending.IsCompleted;i++)
            {
                observed=await observer.Database.SqlQuery<bool>($"""
                    SELECT EXISTS(SELECT 1 FROM pg_stat_activity a
                    WHERE {pid}=ANY(pg_blocking_pids(a.pid)) AND a.query LIKE '%tas_board_rt01_test.heads%') AS "Value"
                    """).SingleAsync();
                if(observed)break;
                await Task.Delay(50);
            }
            Use(owner);
            Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync(grants+"/"+grant+"/revoke",null)).StatusCode);
            await tx.CommitAsync();
            var reply=await pending;
            Assert.True(observed,"Expected blocked RT-01 append before revoke");
            Assert.Contains("ACCESS_DENIED",reply.GetProperty("error").GetString()!);
            Assert.Equal(1,await observer.Database.SqlQuery<int>($"""
                SELECT revision AS "Value" FROM tas_board_rt01_test.heads
                WHERE workspace={roomWorkspace} AND board={roomBoard}
                """).SingleAsync());
            Assert.False(await observer.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM tas_board_rt01_test.frames WHERE workspace={roomWorkspace}
                AND board={roomBoard} AND operation={raceOp}) AS "Value"
                """).SingleAsync());
        }
        Use(teacher);
        Assert.Equal(HttpStatusCode.NotFound,(await ClassPermit(first)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await LessonPermit(lesson)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync("/api/v1/board-prototype/access",new{token=permit})).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(interactive+"sessions/"+session)).StatusCode);
        Assert.True((await RtCall(boardSocket,"Replay",0)).TryGetProperty("error",out _));
        Assert.True((await RtCall(interactiveSocket,"Replay","shared",0)).TryGetProperty("error",out _));
        Assert.Single((await client.GetFromJsonAsync<JsonElement[]>(board+"boards"))!);
        Assert.Equal(HttpStatusCode.NotFound,(await SaveBoard(linked)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsync(board+"boards/"+linked+"/permit",null)).StatusCode);
        Assert.True((await RtCall(independentSocket,"Replay",0)).TryGetProperty("error",out _));
        Use(student);
        Assert.Single((await client.GetFromJsonAsync<JsonElement[]>(studentBoard+"boards"))!);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsync(studentBoard+"boards/"+linked+"/permit",null)).StatusCode);
        Assert.True((await RtCall(sharedSocket,"Replay",0)).TryGetProperty("error",out _));
        Use(owner);
        Assert.Equal(HttpStatusCode.Created,(await client.PostAsJsonAsync(grants,new{
            requestId=Guid.NewGuid(),teacherMembershipId=member,classKind="individual",classId=first})).StatusCode);
        Use(student);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsync(studentBoard+"boards/"+linked+"/permit",null)).StatusCode);
        Use(teacher);
        Assert.Equal(HttpStatusCode.NoContent,(await Share(linked,pupil)).StatusCode);
        Use(student);
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsync(studentBoard+"boards/"+linked+"/permit",null)).StatusCode);
        Assert.True((await RtCall(sharedSocket,"Replay",0)).TryGetProperty("error",out _));
        Use(owner);
        Assert.Equal(HttpStatusCode.OK,(await ClassPermit(first)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.GetAsync(interactive+"sessions/"+session)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.GetAsync("/api/v1/teacher/lessons")).StatusCode);
    }
}
