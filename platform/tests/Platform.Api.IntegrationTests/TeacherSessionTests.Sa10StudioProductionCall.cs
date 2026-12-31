using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.VideoConferencing;
using TestingHosting.Platform.InteractiveLessons;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    // TestServer stays IntegrationTests (no production startup / TLS probes).
    // Only the request-time production gate sees the synthetic environment;
    // all data and bearer sessions use the guarded disposable database.
    private sealed class StudioProductionRequestEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Production;
        public string ApplicationName { get; set; } = "StudioProductionFixture";
        public string ContentRootPath { get; set; } = "";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private sealed class StudioGateOnlyLane(Guid[] allowlist) : ILessonVideoPreviewLane
    {
        public bool Allows(Guid workspaceId) => allowlist.Contains(workspaceId);
        public Uri? ObservedCabinetOrigin => new("https://arthur200014-testing-hosting-8c4e.twc1.net");
        public Uri ClientOrigin => throw new InvalidOperationException("No media provider in Studio activation fixture");
        public IPreviewCallStore Store => throw new InvalidOperationException("No media store in Studio activation fixture");
        public IVideoProvider Provider => throw new InvalidOperationException("No media provider in Studio activation fixture");
        public IScopedVideoJoinProvider JoinProvider => throw new InvalidOperationException("No media provider in Studio activation fixture");
        public Task<bool> IsStoreReadyAsync(CancellationToken ct) => throw new InvalidOperationException("No media store in Studio activation fixture");
        public Task<bool> IsProviderReadyAsync(CancellationToken ct) => throw new InvalidOperationException("No media provider in Studio activation fixture");
        public Task<bool> HasRoomAsync(string room, CancellationToken ct) => throw new InvalidOperationException("No media provider in Studio activation fixture");
    }

    [Fact]
    public async Task Sa10StudioProductionCallActivationAndAnnotationRejectRevokedScheduledEntitlements()
    {
        RequireHttpWriteTestDatabase();
        using var lifetime = new CancellationTokenSource(TimeSpan.FromMinutes(2)); var ct = lifetime.Token;
        await using(var scope=factory.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var tag=Guid.NewGuid().ToString("N")[..10];
        var north="studio-call-"+tag; var south="studio-call-foreign-"+tag;
        var owner=await SeedAsync(factory,north,north+"@example.invalid","owner");
        var foreignOwner=await SeedAsync(factory,south,south+"@example.invalid","owner");
        var learners=new Guid[3];
        for(var i=0;i<learners.Length;i++)learners[i]=await SeedStudentAsync(factory,owner.WorkspaceId,"Studio call "+i,true);
        var group=Guid.NewGuid();var lessonId=Guid.NewGuid();var otherLesson=Guid.NewGuid();
        var codes=learners.Select((id,i)=>(id,code:"CALL-"+i+"-"+tag)).ToArray();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(north,out var slug));
            db.TeacherGroupClasses.Add(new TeacherGroupClass{Id=group,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),Title="Studio call fixture"});
            Lesson Make(Guid id)=>new(){Id=id,WorkspaceId=owner.WorkspaceId,GroupClassId=group,LegacyLessonId="studio-call-"+id.ToString("N"),LessonAt=DateTimeOffset.UtcNow,CreatedAt=DateTimeOffset.UtcNow};
            var lesson=Make(lessonId);var second=Make(otherLesson);
            foreach(var (id,code) in codes)
            {
                var member=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==id,ct);
                Assert.True(hasher.TryNormalizeCode(code,out var normalized));member.CodeHash=hasher.Hash(slug,normalized);
                db.TeacherGroupEnrollments.Add(new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,GroupClassId=group,MembershipId=id,StudentId=member.StudentId});
                // Third learner remains in this class, but is never scheduled.
                if(id!=learners[2])
                    foreach(var l in new[]{lesson,second})l.Participants.Add(new LessonParticipant{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,LessonId=l.Id,MembershipId=id,StudentId=member.StudentId,ProgramId=member.ProgramId,DurationMinutes=60,AttendanceStatus="Unknown",CreatedAt=DateTimeOffset.UtcNow});
            }
            db.Lessons.AddRange(lesson,second);await db.SaveChangesAsync(ct);
        }
        const string origin="https://arthur200014-testing-hosting-8c4e.twc1.net";
        Guid[] allowlist=[owner.WorkspaceId,foreignOwner.WorkspaceId];
        var values=new Dictionary<string,string?>{
            ["Studio:LessonActivationEnabled"]="true",["Studio:ScheduledCallCompositionEnabled"]="true",
            ["ReactCabinet:TeacherEnabled"]="true",["ReactCabinet:StudentEnabled"]="true",
            ["VideoCallPreview:Enabled"]="true",["VideoCallPreview:ProductionEnabled"]="true",
            ["VideoCallPreview:OrdinaryCloseEnabled"]="true",["VideoCallPreview:ObservedProviderDeploymentId"]=Guid.NewGuid().ToString("D"),
            ["VideoCallPreview:CabinetOrigin"]=origin,["VideoCallPreview:WorkspaceAllowlist"]=string.Join(",",allowlist),
            ["VideoCallPreview:LiveKitHost"]="media.tests.invalid",["VideoCallPreview:LiveKitApiKey"]="synthetic-only",["VideoCallPreview:LiveKitApiSecret"]=new string('x',32),
            // Never used: the fake lane throws on every media/store operation.
            ["VideoCallPreview:StoreConnectionString"]="Host=media-db.tests.invalid;Database=synthetic;Username=fixture;Password=synthetic;Ssl Mode=VerifyFull",
            ["BoardPrototype:Enabled"]="true",["BoardPrototype:HostedPilot"]="true",["BoardPrototype:HostedOrigin"]=origin,
            ["BoardPrototype:SigningKey"]=Convert.ToBase64String(Enumerable.Repeat((byte)0x79,32).ToArray()),
            ["BoardPrototype:SceneRootKey"]=Convert.ToBase64String(Enumerable.Repeat((byte)0x6b,32).ToArray()),
            ["Cors:AllowedOrigins:0"]="https://tests.invalid",["Cors:AllowedOrigins:1"]=origin};
        WebApplicationFactory<Program> Host(bool hasLane,bool omitNorth=false)=>factory.WithWebHostBuilder(b=>b
            .ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(omitNorth
                ? new Dictionary<string,string?>(values){["VideoCallPreview:WorkspaceAllowlist"]=foreignOwner.WorkspaceId.ToString()}
                : values))
            .ConfigureTestServices(services=>{
                services.RemoveAll<IHostEnvironment>();
                services.AddSingleton<IHostEnvironment>(new StudioProductionRequestEnvironment());
                services.RemoveAll<ILessonVideoPreviewLane>();
                if(hasLane)services.AddSingleton<ILessonVideoPreviewLane>(new StudioGateOnlyLane(allowlist));
            }));
        using var admitted=Host(true);using var missingLane=Host(false);using var outsideAllowlist=Host(true,true);
        var opts=new WebApplicationFactoryClientOptions{BaseAddress=new Uri(origin),AllowAutoRedirect=false};
        using var teacher=admitted.CreateClient(opts);using var pupil=admitted.CreateClient(opts);
        using var peer=admitted.CreateClient(opts);using var outsider=admitted.CreateClient(opts);
        using var foreign=admitted.CreateClient(opts);using var notAllowed=outsideAllowlist.CreateClient(opts);
        using var anonymous=admitted.CreateClient(opts);using var absent=missingLane.CreateClient(opts);
        Assert.Equal("IntegrationTests",admitted.Services.GetRequiredService<IWebHostEnvironment>().EnvironmentName);
        Assert.True(admitted.Services.GetRequiredService<IHostEnvironment>().IsProduction());
        Assert.NotNull(admitted.Services.GetService<ILessonVideoPreviewLane>());
        Assert.Null(missingLane.Services.GetService<ILessonVideoPreviewLane>());
        Assert.True(admitted.Services.GetRequiredService<InteractiveJournal>().StudioAnnotationsEnabled(owner.WorkspaceId));
        Assert.False(missingLane.Services.GetRequiredService<InteractiveJournal>().StudioAnnotationsEnabled(owner.WorkspaceId));
        Assert.False(outsideAllowlist.Services.GetRequiredService<InteractiveJournal>().StudioAnnotationsEnabled(owner.WorkspaceId));
        async Task LoginTeacher(HttpClient c,string slug){using var response=await c.PostAsJsonAsync("/api/v1/teacher-sessions",new{workspace=slug,email=slug+"@example.invalid",password=Password,persistent=true},ct);response.EnsureSuccessStatusCode();c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);}
        async Task LoginStudent(HttpClient c,int n){using var response=await c.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=north,code=codes[n].code,persistent=true},ct);response.EnsureSuccessStatusCode();c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<StudentSessionResponse>(ct))!.AccessToken);}
        await LoginTeacher(teacher,north);await LoginTeacher(foreign,south);
        await LoginStudent(pupil,0);await LoginStudent(peer,1);await LoginStudent(outsider,2);
        absent.DefaultRequestHeaders.Authorization=teacher.DefaultRequestHeaders.Authorization;
        notAllowed.DefaultRequestHeaders.Authorization=teacher.DefaultRequestHeaders.Authorization;
        var teacherPath=$"/api/v1/teacher/lessons/{lessonId:D}/studio-active-material";
        var pupilPath=$"/api/v1/student/lessons/{lessonId:D}/studio-active-material";
        Assert.Equal(HttpStatusCode.Unauthorized,(await anonymous.GetAsync(teacherPath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await pupil.GetAsync(teacherPath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await teacher.GetAsync(pupilPath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await foreign.GetAsync(teacherPath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await notAllowed.GetAsync(teacherPath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await outsider.GetAsync(pupilPath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await absent.GetAsync(teacherPath,ct)).StatusCode);
        using(var wrongHost=admitted.CreateClient(new(){BaseAddress=new Uri("https://tests.invalid"),AllowAutoRedirect=false}))
        {
            wrongHost.DefaultRequestHeaders.Authorization=teacher.DefaultRequestHeaders.Authorization;
            Assert.Equal(HttpStatusCode.NotFound,(await wrongHost.GetAsync(teacherPath,ct)).StatusCode);
        }
        using(var insecure=admitted.CreateClient(new(){BaseAddress=new Uri(origin.Replace("https:","http:")),AllowAutoRedirect=false}))
        {
            insecure.DefaultRequestHeaders.Authorization=teacher.DefaultRequestHeaders.Authorization;
            Assert.Equal(HttpStatusCode.NotFound,(await insecure.GetAsync(teacherPath,ct)).StatusCode);
        }
        async Task<JsonElement> Read(HttpClient client,string path)
        {
            using var response=await client.GetAsync(path,ct);response.EnsureSuccessStatusCode();
            Assert.True(response.Headers.CacheControl?.NoStore==true);return await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        }
        Assert.Equal(0,(await Read(pupil,pupilPath)).GetProperty("revision").GetInt32());
        var documentId=Guid.NewGuid();var documentPath=$"/api/v1/teacher/studio/lessons/{documentId:D}";
        var doc=new{schemaVersion=1,title="Studio call synthetic",pages=new[]{new{id="p",blocks=new[]{new{id="t",type="theory",version=1,config=new{text="Example"}}}}}};
        Assert.Equal(HttpStatusCode.Created,(await teacher.PutAsJsonAsync(documentPath+"/draft",new{expectedRevision=0,document=doc},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await teacher.PostAsJsonAsync(documentPath+"/publish",new{expectedRevision=1},ct)).StatusCode);
        var assignment=Guid.NewGuid();
        var ownAssignment=$"/api/v1/student/studio/assignments/{assignment:D}";
        Assert.Equal(HttpStatusCode.Created,(await teacher.PutAsJsonAsync($"/api/v1/teacher/studio/assignments/{assignment:D}",
            new{studioLessonId=documentId,version=1,classKind="group",classId=group,recipientMembershipId=learners[0],lessonId},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await pupil.GetAsync(ownAssignment,ct)).StatusCode);
        var room=Guid.NewGuid();var wrongRoom=Guid.NewGuid();var standalone=Guid.NewGuid();var peerRoom=Guid.NewGuid();
        string Session(Guid id)=>$"/api/v1/teacher/studio/sessions/{id:D}";
        var launch=new{studioLessonId=documentId,version=1,mode="teacher-led",classKind="group",classId=group,participantIds=new[]{learners[0]},lessonId=(Guid?)lessonId};
        Assert.Equal(HttpStatusCode.OK,(await teacher.PutAsJsonAsync(Session(room),launch,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await teacher.PutAsJsonAsync(Session(wrongRoom),launch with{lessonId=otherLesson},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await teacher.PutAsJsonAsync(Session(standalone),launch with{lessonId=(Guid?)null},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await teacher.PutAsJsonAsync(Session(peerRoom),launch with{participantIds=new[]{learners[1]}},ct)).StatusCode);
        var command=new{operationId=Guid.NewGuid(),expectedRevision=0,sessionId=(Guid?)room};
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.PutAsJsonAsync(teacherPath,command with{sessionId=wrongRoom},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.PutAsJsonAsync(teacherPath,command with{sessionId=standalone},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await pupil.PutAsJsonAsync(teacherPath,command,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await absent.PutAsJsonAsync(teacherPath,command,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await teacher.PutAsJsonAsync(teacherPath,command,ct)).StatusCode);
        Assert.Equal(room,(await Read(pupil,pupilPath)).GetProperty("sessionId").GetGuid());
        Assert.Equal(JsonValueKind.Null,(await Read(peer,pupilPath)).GetProperty("sessionId").ValueKind);

        // A live hub must still fence annotation-only writes after the scheduled
        // roster changes; class membership and Studio recipient are deliberately intact.
        using var leader=await InteractiveConnect(admitted);using var learner=await InteractiveConnect(admitted);
        using var blocked=await InteractiveConnect(missingLane);using var standaloneSocket=await InteractiveConnect(admitted);
        using var peerLeader=await InteractiveConnect(admitted);using var peerLearner=await InteractiveConnect(admitted);
        var teacherToken=teacher.DefaultRequestHeaders.Authorization!.Parameter!;var pupilToken=pupil.DefaultRequestHeaders.Authorization!.Parameter!;
        Assert.True((await RtCall(leader,"Join",teacherToken,room)).TryGetProperty("result",out _));
        Assert.True((await RtCall(learner,"Join",pupilToken,room)).TryGetProperty("result",out _));
        Assert.True((await RtCall(blocked,"Join",teacherToken,room)).TryGetProperty("result",out _));
        Assert.True((await RtCall(standaloneSocket,"Join",teacherToken,standalone)).TryGetProperty("result",out _));
        var peerToken=peer.DefaultRequestHeaders.Authorization!.Parameter!;
        Assert.True((await RtCall(peerLeader,"Join",teacherToken,peerRoom)).TryGetProperty("result",out _));
        Assert.True((await RtCall(peerLearner,"Join",peerToken,peerRoom)).TryGetProperty("result",out _));
        object Ink(int revision,string stream,Guid actor)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream,kind="ink",target="studio:annotation:p0.b0:"+actor.ToString("N"),value=new{strokes=new int[][][]{[[0,0],[1000,600]]}}};
        Assert.True((await RtCall(blocked,"Submit",Ink(0,"shared",owner.MembershipId))).TryGetProperty("error",out _));
        Assert.True((await RtCall(standaloneSocket,"Submit",Ink(0,"shared",owner.MembershipId))).TryGetProperty("error",out _));
        object Navigation(int revision)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream="shared",kind="page",target="studio:navigation",value="p"};
        Assert.Equal(1,(await RtCall(standaloneSocket,"Submit",Navigation(0))).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.Equal(1,(await RtCall(peerLeader,"Submit",Ink(0,"shared",owner.MembershipId))).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.Equal(1,(await RtCall(peerLearner,"Replay","shared",0)).GetProperty("result").GetProperty("head").GetInt32());
        Assert.Equal(1,(await RtCall(leader,"Submit",Ink(0,"shared",owner.MembershipId))).GetProperty("result").GetProperty("revision").GetInt32());
        var accepted=Ink(0,"personal",learners[0]);
        Assert.Equal(1,(await RtCall(learner,"Submit",accepted)).GetProperty("result").GetProperty("revision").GetInt32());
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(1,await db.LessonParticipants.Where(x=>x.WorkspaceId==owner.WorkspaceId&&x.LessonId==lessonId&&x.MembershipId==learners[0]).ExecuteDeleteAsync(ct));
        }
        Assert.Equal(HttpStatusCode.NotFound,(await pupil.GetAsync(pupilPath,ct)).StatusCode);
        Assert.True((await RtCall(learner,"Submit",Ink(1,"personal",learners[0]))).TryGetProperty("error",out _));
        Assert.True((await RtCall(learner,"Submit",accepted)).TryGetProperty("error",out _));
        Assert.True((await RtCall(learner,"Replay","shared",0)).TryGetProperty("error",out _));
        Assert.True((await RtCall(learner,"GetCheckpoint","shared")).TryGetProperty("error",out _));
        using(var reconnect=await InteractiveConnect(admitted))
            Assert.True((await RtCall(reconnect,"Join",pupilToken,room)).TryGetProperty("error",out _));
        // Revoking scheduled live entitlement must not revoke separately
        // assigned private work or alter the pinned document.
        Assert.Equal(HttpStatusCode.OK,(await pupil.GetAsync(ownAssignment,ct)).StatusCode);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(1,await db.Lessons.Where(x=>x.WorkspaceId==owner.WorkspaceId&&x.Id==lessonId).ExecuteUpdateAsync(x=>x.SetProperty(e=>e.CompletedAt,DateTimeOffset.UtcNow),ct));
        }
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.GetAsync(teacherPath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.PutAsJsonAsync(teacherPath,new{operationId=Guid.NewGuid(),expectedRevision=1,sessionId=(Guid?)null},ct)).StatusCode);
        Assert.True((await RtCall(leader,"Submit",Ink(1,"shared",owner.MembershipId))).TryGetProperty("error",out _));
        Assert.Equal(HttpStatusCode.NotFound,(await peer.GetAsync(pupilPath,ct)).StatusCode);
        Assert.True((await RtCall(peerLearner,"Replay","shared",0)).TryGetProperty("error",out _));
        Assert.True((await RtCall(peerLearner,"GetCheckpoint","shared")).TryGetProperty("error",out _));
        using(var afterCompletion=await InteractiveConnect(admitted))
            Assert.True((await RtCall(afterCompletion,"Join",peerToken,peerRoom)).TryGetProperty("error",out _));
        Assert.Equal(2,(await RtCall(standaloneSocket,"Submit",Navigation(1))).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.Equal(2,(await RtCall(standaloneSocket,"Replay","shared",0)).GetProperty("result").GetProperty("head").GetInt32());
        Assert.Equal(HttpStatusCode.OK,(await pupil.GetAsync(ownAssignment,ct)).StatusCode);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var history=await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"InteractiveEventHistory\" WHERE workspace_id={owner.WorkspaceId} AND session_id={room}").SingleAsync(ct);
            Assert.Equal(2,history);
        }
    }
}
