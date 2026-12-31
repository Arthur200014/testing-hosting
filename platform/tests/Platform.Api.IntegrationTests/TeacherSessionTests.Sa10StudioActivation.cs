using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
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
    public async Task Sa10StudioLessonActivationUsesOneScheduledPointerAndPrivateEntitlements()
    {
        RequireHttpWriteTestDatabase();
        using var lifetime = new CancellationTokenSource(TimeSpan.FromMinutes(2)); var ct = lifetime.Token;
        await using(var scope=factory.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var tag=Guid.NewGuid().ToString("N")[..10];var north="studio-active-"+tag;var south="studio-remote-"+tag;
        var owner=await SeedAsync(factory,north,north+"@example.invalid","owner");
        await SeedAsync(factory,south,south+"@example.invalid","owner");
        var learners=new Guid[3];
        for(var i=0;i<learners.Length;i++)learners[i]=await SeedStudentAsync(factory,owner.WorkspaceId,"Activation "+i,true);
        var group=Guid.NewGuid();var lessonId=Guid.NewGuid();var otherLesson=Guid.NewGuid();
        var codes=learners.Select((id,i)=>(id,code:"ACTIVE-"+i+"-"+tag)).ToArray();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(north,out var slug));
            db.TeacherGroupClasses.Add(new TeacherGroupClass{Id=group,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),Title="Activation group"});
            Lesson Make(Guid id)=>new(){Id=id,WorkspaceId=owner.WorkspaceId,GroupClassId=group,LegacyLessonId="activation-"+id.ToString("N"),LessonAt=DateTimeOffset.UtcNow,CreatedAt=DateTimeOffset.UtcNow};
            var lesson=Make(lessonId);var second=Make(otherLesson);
            foreach(var (id,code) in codes)
            {
                var member=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==id,ct);
                Assert.True(hasher.TryNormalizeCode(code,out var normalized));member.CodeHash=hasher.Hash(slug,normalized);
                db.TeacherGroupEnrollments.Add(new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,GroupClassId=group,MembershipId=id,StudentId=member.StudentId});
                if(id!=learners[2])
                    foreach(var l in new[]{lesson,second})l.Participants.Add(new LessonParticipant{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,LessonId=l.Id,MembershipId=id,StudentId=member.StudentId,ProgramId=member.ProgramId,DurationMinutes=60,AttendanceStatus="Unknown",CreatedAt=DateTimeOffset.UtcNow});
            }
            db.Lessons.AddRange(lesson,second);await db.SaveChangesAsync(ct);
        }
        // Default configuration exercises the same routes as the shipped application.
        var enabled=factory;
        using var disabled=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(new Dictionary<string,string?>{["Studio:LessonActivationEnabled"]="false"})));
        using var teacher=enabled.CreateClient();using var foreign=enabled.CreateClient();using var explicitOff=disabled.CreateClient();
        using var pupil=enabled.CreateClient();using var peer=enabled.CreateClient();using var outsider=enabled.CreateClient();
        async Task LoginTeacher(HttpClient c,string slug){using var response=await LoginAsync(c,slug,slug+"@example.invalid",Password);response.EnsureSuccessStatusCode();c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);}
        async Task LoginStudent(HttpClient c,int n){using var response=await c.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=north,code=codes[n].code},ct);response.EnsureSuccessStatusCode();c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<StudentSessionResponse>(ct))!.AccessToken);}
        await LoginTeacher(teacher,north);await LoginTeacher(foreign,south);await LoginTeacher(explicitOff,north);
        await LoginStudent(pupil,0);await LoginStudent(peer,1);await LoginStudent(outsider,2);
        var teacherPath=$"/api/v1/teacher/lessons/{lessonId:D}/studio-active-material";
        var pupilPath=$"/api/v1/student/lessons/{lessonId:D}/studio-active-material";
        Assert.Equal(HttpStatusCode.NotFound,(await explicitOff.GetAsync(teacherPath,ct)).StatusCode);
        using var anonymous=enabled.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized,(await anonymous.GetAsync(teacherPath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,(await anonymous.PutAsJsonAsync(teacherPath,new{operationId=Guid.NewGuid(),expectedRevision=0,sessionId=(Guid?)null},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized,(await anonymous.GetAsync(pupilPath,ct)).StatusCode);
        var activationRoutes=enabled.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>()
            .Where(e=>e.RoutePattern.RawText?.Contains("studio-active-material",StringComparison.Ordinal)==true).ToArray();
        Assert.Equal(3,activationRoutes.Length);
        Assert.All(activationRoutes,e=>Assert.Contains(e.Metadata.GetOrderedMetadata<IAuthorizeData>(),a=>a.Policy==(e.RoutePattern.RawText!.Contains("/teacher/")?"teacher":"student")));

        Assert.Equal(HttpStatusCode.NotFound,(await foreign.GetAsync(teacherPath,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,(await outsider.GetAsync(pupilPath,ct)).StatusCode);
        async Task<JsonElement> Read(HttpClient client,string path)
        {
            using var response=await client.GetAsync(path,ct);response.EnsureSuccessStatusCode();
            Assert.True(response.Headers.CacheControl?.NoStore==true);
            return await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        }
        Assert.Equal(0,(await Read(pupil,pupilPath)).GetProperty("revision").GetInt32());
        var documentId=Guid.NewGuid();var documentPath=$"/api/v1/teacher/studio/lessons/{documentId:D}";
        var doc=new{schemaVersion=1,title="Activation",pages=new[]{new{id="p",blocks=new[]{new{id="t",type="theory",version=1,config=new{text="Example"}}}}}};
        Assert.Equal(HttpStatusCode.Created,(await teacher.PutAsJsonAsync(documentPath+"/draft",new{expectedRevision=0,document=doc},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await teacher.PostAsJsonAsync(documentPath+"/publish",new{expectedRevision=1},ct)).StatusCode);
        var room=Guid.NewGuid();var wrongRoom=Guid.NewGuid();
        string Session(Guid id)=>$"/api/v1/teacher/studio/sessions/{id:D}";
        var launch=new{studioLessonId=documentId,version=1,mode="teacher-led",classKind="group",classId=group,participantIds=new[]{learners[0]},lessonId};
        Assert.Equal(HttpStatusCode.OK,(await teacher.PutAsJsonAsync(Session(room),launch,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await teacher.PutAsJsonAsync(Session(wrongRoom),launch with{lessonId=otherLesson},ct)).StatusCode);
        var op=Guid.NewGuid();var command=new{operationId=op,expectedRevision=0,sessionId=(Guid?)room};
        Assert.Equal(HttpStatusCode.NotFound,(await teacher.PutAsJsonAsync(teacherPath,command with{sessionId=wrongRoom},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await pupil.PutAsJsonAsync(teacherPath,command,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await teacher.PutAsJsonAsync(teacherPath,command,ct)).StatusCode);
        Assert.Equal(room,(await Read(pupil,pupilPath)).GetProperty("sessionId").GetGuid());
        // Actual hosted SignalR admission + the existing PostgreSQL journal,
        // with no authored drawing block. Teacher and learner annotate a theory
        // mechanic; private ink is never visible to another participant.
        using var leader=await InteractiveConnect(enabled);using var learner=await InteractiveConnect(enabled);using var deniedWriter=await InteractiveConnect(disabled);
        Assert.True((await RtCall(leader,"Join",teacher.DefaultRequestHeaders.Authorization!.Parameter!,room)).TryGetProperty("result",out _));
        Assert.True((await RtCall(learner,"Join",pupil.DefaultRequestHeaders.Authorization!.Parameter!,room)).TryGetProperty("result",out _));
        Assert.True((await RtCall(deniedWriter,"Join",explicitOff.DefaultRequestHeaders.Authorization!.Parameter!,room)).TryGetProperty("result",out _));
        object Ink(int revision,string stream,Guid actor,int[][][] strokes)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream,kind="ink",target="studio:annotation:p0.b0:"+actor.ToString("N"),value=new{strokes}};
        int[][][] stroke=[[[0,0],[1000,600]]];
        var teacherInk=Ink(0,"shared",owner.MembershipId,stroke);
        Assert.Contains("INVALID_EVENT",(await RtCall(deniedWriter,"Submit",teacherInk)).GetProperty("error").GetString());
        Assert.Equal(1,(await RtCall(leader,"Submit",teacherInk)).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.Equal(1,(await RtCall(leader,"Submit",teacherInk)).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.Equal(1,(await RtCall(learner,"Replay","shared",0)).GetProperty("result").GetProperty("head").GetInt32());
        Assert.True((await RtCall(learner,"Submit",Ink(1,"shared",learners[0],stroke))).TryGetProperty("error",out _));
        Assert.True((await RtCall(learner,"Submit",Ink(0,"personal",owner.MembershipId,[]))).TryGetProperty("error",out _));
        Assert.Equal(1,(await RtCall(learner,"Submit",Ink(0,"personal",learners[0],stroke))).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.Equal(2,(await RtCall(learner,"Submit",Ink(1,"personal",learners[0],[]))).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.Equal(1,(await RtCall(leader,"Replay","shared",0)).GetProperty("result").GetProperty("head").GetInt32());
        Assert.True((await RtCall(leader,"Replay","student/"+learners[0].ToString("N"),0)).TryGetProperty("error",out _));

        var privatePeer=await Read(peer,pupilPath);Assert.Equal(1,privatePeer.GetProperty("revision").GetInt32());Assert.Equal(JsonValueKind.Null,privatePeer.GetProperty("sessionId").ValueKind);
        Assert.Equal(HttpStatusCode.OK,(await teacher.PutAsJsonAsync(teacherPath,command,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PutAsJsonAsync(teacherPath,command with{sessionId=(Guid?)null},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,(await teacher.PutAsJsonAsync(teacherPath,command with{operationId=Guid.NewGuid()},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await teacher.PutAsJsonAsync(teacherPath,new{operationId=Guid.NewGuid(),expectedRevision=1,sessionId=(Guid?)null},ct)).StatusCode);
        // Replay of an older already committed command cannot restore its material.
        Assert.Equal(HttpStatusCode.OK,(await teacher.PutAsJsonAsync(teacherPath,command,ct)).StatusCode);
        var board=await Read(pupil,pupilPath);Assert.Equal(2,board.GetProperty("revision").GetInt32());Assert.Equal(JsonValueKind.Null,board.GetProperty("sessionId").ValueKind);
        Assert.Equal(HttpStatusCode.OK,(await teacher.PutAsJsonAsync(teacherPath,new{operationId=Guid.NewGuid(),expectedRevision=2,sessionId=(Guid?)room},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await teacher.PutAsync(Session(room)+"/end",null,ct)).StatusCode);
        Assert.Equal(JsonValueKind.Null,(await Read(pupil,pupilPath)).GetProperty("sessionId").ValueKind);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            // Three actual activation/deactivation receipts must survive the
            // nonempty Down refusal (including exact actor, session, operation,
            // timestamp and revision) plus the unchanged EF migration ledger.
            await RequireActualStudioFixtureDatabase(db,ct);
            async Task<string[]> ActivationRows()=>await db.Database.SqlQuery<string>($"""
                SELECT to_jsonb(a)::text AS "Value" FROM platform."StudioLessonActivations" a
                WHERE workspace_id={owner.WorkspaceId} AND lesson_id={lessonId} ORDER BY revision
                """).ToArrayAsync(ct);
            var activationRowsBefore=await ActivationRows();Assert.Equal(3,activationRowsBefore.Length);
            async Task<string[]> LedgerRows()=>await db.Database.SqlQueryRaw<string>("""
                SELECT to_jsonb(h)::text AS "Value" FROM public."__EFMigrationsHistory" h ORDER BY "MigrationId"
                """).ToArrayAsync(ct);
            var activationLedgerBefore=await LedgerRows();
            Assert.Contains("20261231011000_StudioLessonActivations",await db.Database.GetAppliedMigrationsAsync(ct));
            await AssertStudioDownRefusesNonempty(db,new TestingHosting.Platform.Persistence.Migrations.StudioLessonActivations(),
                "Cannot remove lesson activation history",ct);
            Assert.Equal(activationRowsBefore,await ActivationRows());
            Assert.Equal(activationLedgerBefore,await LedgerRows());
            await db.TeacherGroupEnrollments.Where(x=>x.WorkspaceId==owner.WorkspaceId&&x.GroupClassId==group&&x.MembershipId==learners[0]).ExecuteUpdateAsync(x=>x.SetProperty(e=>e.IsApproved,false),ct);
        }
        Assert.Equal(HttpStatusCode.NotFound,(await pupil.GetAsync(pupilPath,ct)).StatusCode);
    }
}
