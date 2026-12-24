using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Net.WebSockets;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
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
    public async Task Sa10StudioRealtimeUsesOnePinnedJournalAndPrivateAssignmentsWithLegacyOff()
    {
        RequireHttpWriteTestDatabase();
        using var lifetime = new CancellationTokenSource(TimeSpan.FromMinutes(2));
        var ct = lifetime.Token;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.Database.MigrateAsync(ct);
        }
        var tag = Guid.NewGuid().ToString("N")[..10];
        var north = "studio-live-" + tag; var south = "studio-other-" + tag;
        var owner = await SeedAsync(factory, north, north + "@example.invalid", "owner");
        await SeedAsync(factory, south, south + "@example.invalid", "owner");
        var first = await SeedStudentAsync(factory, owner.WorkspaceId, "Live first " + tag, true);
        var second = await SeedStudentAsync(factory, owner.WorkspaceId, "Live second " + tag, true);
        var other = await SeedStudentAsync(factory, owner.WorkspaceId, "Live other " + tag, true);
        var group = Guid.NewGuid();
        var codes = new[] { (first, "STUDIO-A-" + tag), (second, "STUDIO-B-" + tag), (other, "STUDIO-C-" + tag) };
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var hasher = scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(north, out var slug));
            db.TeacherGroupClasses.Add(new TeacherGroupClass
            { Id = group, WorkspaceId = owner.WorkspaceId, RequestId = Guid.NewGuid(), Title = "Synthetic Studio room" });
            foreach (var (member, code) in codes)
            {
                var m = await db.WorkspaceStudentMemberships.SingleAsync(x => x.Id == member, ct);
                Assert.True(hasher.TryNormalizeCode(code, out var normalized));
                m.CodeHash = hasher.Hash(slug, normalized);
                // The third student belongs to the same group but is not selected.
                db.TeacherGroupEnrollments.Add(new TeacherGroupEnrollment
                { Id = Guid.NewGuid(), WorkspaceId = owner.WorkspaceId, GroupClassId = group, MembershipId = member, StudentId = m.StudentId });
            }
            await db.SaveChangesAsync(ct);
        }
        using var teacher = factory.CreateClient(); using var foreign = factory.CreateClient();
        using var pupil = factory.CreateClient(); using var peer = factory.CreateClient(); using var outsider = factory.CreateClient();
        var t = await TeacherToken(teacher, north); var foreignToken = await TeacherToken(foreign, south);
        var a = await StudentToken(pupil, codes[0].Item2); var b = await StudentToken(peer, codes[1].Item2);
        var outside = await StudentToken(outsider, codes[2].Item2);
        Assert.Equal(HttpStatusCode.NotFound, (await teacher.GetAsync("/api/v1/teacher/interactive-lessons/catalog", ct)).StatusCode);
        const string teacherSessions = "/api/v1/teacher/studio/sessions";
        const string studentSessions = "/api/v1/student/studio/sessions";
        var lesson = Guid.NewGuid(); var draft = $"/api/v1/teacher/studio/lessons/{lesson:D}";
        var doc1 = LiveDocument("Версия один", -2, 2, "old-page", 4);
        await Require(teacher.PutAsJsonAsync(draft + "/draft", new { expectedRevision = 0, document = doc1 }, ct), HttpStatusCode.Created);
        await Require(teacher.PostAsJsonAsync(draft + "/publish", new { expectedRevision = 1 }, ct), HttpStatusCode.OK);
        var room = Guid.NewGuid(); var roomPath = $"{teacherSessions}/{room:D}";
        var launch = new { studioLessonId = lesson, version = 1, mode = "teacher-led", classKind = "group", classId = group,
            participantIds = new[] { first, second } };
        var created = await Require(teacher.PutAsJsonAsync(roomPath, launch, ct), HttpStatusCode.OK);
        var retried = await Require(teacher.PutAsJsonAsync(roomPath, launch, ct), HttpStatusCode.OK);
        Assert.Equal(created.GetProperty("participantAssignments").GetRawText(), retried.GetProperty("participantAssignments").GetRawText());
        Assert.Equal(HttpStatusCode.Conflict, (await teacher.PutAsJsonAsync(roomPath, launch with { mode = "shared" }, ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await foreign.GetAsync(roomPath, ct)).StatusCode);

        var learnerPath = $"{studentSessions}/{room:D}";
        var own = await Require(pupil.GetAsync(learnerPath, ct), HttpStatusCode.OK);
        var theirs = await Require(peer.GetAsync(learnerPath, ct), HttpStatusCode.OK);
        var ownAssignment = own.GetProperty("assignmentId").GetGuid();
        var peerAssignment = theirs.GetProperty("assignmentId").GetGuid();
        Assert.NotEqual(ownAssignment, peerAssignment);
        Assert.Equal("active", own.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, own.GetProperty("endedAt").ValueKind);
        Assert.Equal(1, own.GetProperty("version").GetInt32());
        Assert.Equal("Версия один", own.GetProperty("document").GetProperty("title").GetString());
        Assert.DoesNotContain("rubric", own.GetRawText(), StringComparison.Ordinal);
        Assert.DoesNotContain("correctAnswer", own.GetRawText(), StringComparison.Ordinal);
        Assert.False(own.TryGetProperty("participantAssignments", out _));
        Assert.DoesNotContain("rubric", created.GetProperty("document").GetRawText(), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.NotFound, (await outsider.GetAsync(learnerPath, ct)).StatusCode);
        Assert.Single((await Require(pupil.GetAsync(studentSessions, ct), HttpStatusCode.OK)).EnumerateArray());
        Assert.Empty((await Require(outsider.GetAsync(studentSessions, ct), HttpStatusCode.OK)).EnumerateArray());
        Assert.Equal(HttpStatusCode.NotFound,(await peer.GetAsync($"/api/v1/student/studio/assignments/{ownAssignment:D}", ct)).StatusCode);

        await Require(teacher.PutAsJsonAsync(draft + "/draft", new { expectedRevision = 1, document = LiveDocument("Версия два", 0, 4, "new-page", 9) }, ct), HttpStatusCode.OK);
        await Require(teacher.PostAsJsonAsync(draft + "/publish", new { expectedRevision = 2 }, ct), HttpStatusCode.OK);
        var stillOld = await Require(pupil.GetAsync(learnerPath, ct), HttpStatusCode.OK);
        Assert.Equal(1, stillOld.GetProperty("version").GetInt32());
        Assert.Equal("Версия один", stillOld.GetProperty("document").GetProperty("title").GetString());

        using var leader = await InteractiveConnect(factory); using var pa = await InteractiveConnect(factory);
        using var pb = await InteractiveConnect(factory); using var invalid = await InteractiveConnect(factory);
        await Join(leader, t, room, 1); await Join(pa, a, room, 1); await Join(pb, b, room, 1);
        await Error(invalid, "Join", outside, room); await Error(invalid, "Join", foreignToken, room);
        object Event(int basis, string stream, string kind, string target, object value, Guid? op = null) =>
            new { protocolVersion = 1, operationId = op ?? Guid.NewGuid(), baseRevision = basis, stream, kind, target, value };
        var page = Event(0, "shared", "page", "studio:navigation", "old-page");
        Assert.Equal(1, await Submit(leader,page)); Assert.Equal(1, await Submit(leader,page));
        await Error(pa,"Submit",Event(1,"shared","page","studio:navigation","old-page"));
        await Error(leader,"Submit",Event(1,"shared","page","studio:navigation","new-page"));
        await Error(pa,"Submit",Event(1,"shared","object","studio:parameter:graph-a",new { value = 2 }));
        await Error(leader,"Submit",Event(1,"shared","object","studio:parameter:graph-a",new { value = 3 }));
        await Error(leader,"Submit",Event(1,"shared","object","studio:parameter:graph-a",new { value = .5 }));
        await Error(leader,"Submit",Event(1,"shared","object","studio:parameter:graph-a",new { value = 0, score = 1 }));
        await Error(pa,"Submit",Event(0,"personal","answer","question-a",4));
        Assert.Equal(2,await Submit(leader,Event(1,"shared","object","studio:parameter:graph-a",new { value = -2 })));
        Assert.Equal(1,await Submit(pa,Event(0,"personal","object","studio:parameter:graph-a",new { value = 1 })));
        var both = (await RtCall(pb,"Replay","shared",0)).GetProperty("result");
        Assert.Equal(2,both.GetProperty("head").GetInt32());
        Assert.Equal(-2,both.GetProperty("events")[1].GetProperty("value").GetProperty("value").GetInt32());
        Assert.Equal(0,(await RtCall(pb,"Replay","personal",0)).GetProperty("result").GetProperty("head").GetInt32());
        await Error(pb,"Replay","student/"+first.ToString("N"),0);
        await Error(leader,"Replay","student/"+first.ToString("N"),0);
        await Error(leader,"Replay","teacher",0);

        var scored = await Require(pupil.PostAsJsonAsync($"/api/v1/student/studio/assignments/{ownAssignment:D}/attempt", new
        { operationId = Guid.NewGuid(), expectedRevision = 0, submit = true, answers = new[] { new { blockId = "question-a", value = 4 } } }, ct), HttpStatusCode.OK);
        Assert.Equal(1,scored.GetProperty("points").GetInt32());
        Assert.Equal(2,(await RtCall(pb,"Replay","shared",0)).GetProperty("result").GetProperty("head").GetInt32());
        // New room explicitly uses v2 and another mode. Both can coexist without
        // old rubric or old graph parameter admission changing under reconnect.
        var room2 = Guid.NewGuid();
        await Require(teacher.PutAsJsonAsync($"{teacherSessions}/{room2:D}", launch with { version = 2, mode = "shared" }, ct), HttpStatusCode.OK);
        using var shared = await InteractiveConnect(factory); await Join(shared,a,room2,2);
        Assert.Equal(1,await Submit(shared,Event(0,"shared","object","studio:parameter:graph-a",new { value=3 })));
        await Error(shared,"Submit",Event(1,"shared","page","studio:navigation","new-page"));
        using var reconnect = await InteractiveConnect(factory); await Join(reconnect,a,room,1);
        Assert.Equal(1,(await RtCall(reconnect,"Replay","personal",0)).GetProperty("result").GetProperty("head").GetInt32());
        Assert.Equal(2,(await RtCall(reconnect,"Replay","shared",0)).GetProperty("result").GetProperty("head").GetInt32());
        using (var checkpointSender = await InteractiveConnect(factory))
        {
            await Join(checkpointSender,t,room,1);
            for(var i=3;i<=16;i++)
                Assert.Equal(i,await Submit(checkpointSender,Event(i-1,"shared","object","studio:parameter:graph-a",new { value=-2 })));
        }
        var checkpoint=(await RtCall(reconnect,"GetCheckpoint","shared")).GetProperty("result");
        Assert.Equal(16,checkpoint.GetProperty("revision").GetInt32());
        Assert.Equal(-2,checkpoint.GetProperty("events")[15].GetProperty("value").GetProperty("value").GetInt32());

        // Enabling the legacy opt-in after native writes does not expose the
        // native binding or entitlements through the old catalog/list endpoints.
        using (var legacy = factory.WithWebHostBuilder(x => x.ConfigureAppConfiguration((_,c) => c.AddInMemoryCollection(
            new Dictionary<string,string?> { ["InteractiveLessons:Enabled"] = "true" }))))
        using (var old = legacy.CreateClient())
        {
            old.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", t);
            var catalog = await Require(old.GetAsync("/api/v1/teacher/interactive-lessons/catalog",ct),HttpStatusCode.OK);
            Assert.Equal(15,catalog.GetArrayLength());
            var rows = await Require(old.GetAsync($"/api/v1/teacher/interactive-lessons/sessions?classKind=group&classId={group:D}",ct),HttpStatusCode.OK);
            Assert.Empty(rows.EnumerateArray());
            Assert.Equal(HttpStatusCode.NotFound,(await old.GetAsync($"/api/v1/teacher/interactive-lessons/sessions/{room:D}",ct)).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound,(await old.GetAsync($"/api/v1/teacher/interactive-lessons/sessions/{room:D}/participants",ct)).StatusCode);
            var legacyId=Guid.NewGuid();
            await Require(old.PostAsJsonAsync("/api/v1/teacher/interactive-lessons/sessions",new
                { requestId=legacyId,materialId="ege-task17-geometry-freehand-v2",materialVersion=1,mode="shared",classKind="group",classId=group },ct),HttpStatusCode.OK);
            Assert.Equal(HttpStatusCode.NotFound,(await old.PutAsync($"{teacherSessions}/{legacyId:D}/end",null,ct)).StatusCode);
            using var legacyDisabled=await InteractiveConnect(factory);
            await Error(legacyDisabled,"Join",t,legacyId);
        }
        // Save a private draft before the teacher closes the shared room.
        // Closing the room may not submit, erase or retarget that attempt.
        var peerPath = $"/api/v1/student/studio/assignments/{peerAssignment:D}";
        var draftAttempt = await Require(peer.PostAsJsonAsync(peerPath + "/attempt",new
            { operationId=Guid.NewGuid(), expectedRevision=0, submit=false,
              answers=new[] { new { blockId="question-a", value=3 } } },ct),HttpStatusCode.OK);
        Assert.Equal("draft",draftAttempt.GetProperty("status").GetString());
        var endPath=roomPath+"/end";
        Assert.Equal(HttpStatusCode.NotFound,(await foreign.PutAsync(endPath,null,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await peer.PutAsync(endPath,null,ct)).StatusCode);
        // Parallel retries close the binding once, with precisely the same
        // persisted receipt. Another live room is unaffected.
        var ends=await Task.WhenAll(Require(teacher.PutAsync(endPath,null,ct),HttpStatusCode.OK),
            Require(teacher.PutAsync(endPath,null,ct),HttpStatusCode.OK));
        Assert.Equal("ended",ends[0].GetProperty("status").GetString());
        Assert.Equal(room,ends[0].GetProperty("id").GetGuid());
        var endedAt=ends[0].GetProperty("endedAt").GetDateTimeOffset();
        Assert.Equal(endedAt,ends[1].GetProperty("endedAt").GetDateTimeOffset());
        var ended=await Require(teacher.GetAsync(roomPath,ct),HttpStatusCode.OK);
        Assert.Equal("ended",ended.GetProperty("status").GetString());
        Assert.Equal(endedAt,ended.GetProperty("endedAt").GetDateTimeOffset());
        var studentEnded=await Require(peer.GetAsync(learnerPath,ct),HttpStatusCode.OK);
        Assert.Equal("ended",studentEnded.GetProperty("status").GetString());
        Assert.Equal(peerAssignment,studentEnded.GetProperty("assignmentId").GetGuid());
        Assert.Equal(1,studentEnded.GetProperty("version").GetInt32());
        Assert.DoesNotContain("rubric",studentEnded.GetRawText(),StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.NotFound,(await outsider.GetAsync(learnerPath,ct)).StatusCode);
        var active=Assert.Single((await Require(peer.GetAsync(studentSessions,ct),HttpStatusCode.OK)).EnumerateArray());
        Assert.Equal(room2,active.GetProperty("id").GetGuid());
        Assert.Equal("active",active.GetProperty("status").GetString());
        var teacherRows=(await Require(teacher.GetAsync($"{teacherSessions}?classKind=group&classId={group:D}",ct),HttpStatusCode.OK)).EnumerateArray().ToArray();
        Assert.Equal(2,teacherRows.Length);
        Assert.Equal(room2,teacherRows[0].GetProperty("id").GetGuid());
        Assert.Equal("ended",teacherRows[1].GetProperty("status").GetString());
        Assert.Equal(endedAt,teacherRows[1].GetProperty("endedAt").GetDateTimeOffset());
        // Retrying the launch command must never reopen a closed room.
        var stillEnded=await Require(teacher.PutAsJsonAsync(roomPath,launch,ct),HttpStatusCode.OK);
        Assert.Equal("ended",stillEnded.GetProperty("status").GetString());
        Assert.Equal(ended.GetProperty("participantAssignments").GetRawText(),stillEnded.GetProperty("participantAssignments").GetRawText());
        async Task EndedError(WebSocket s,string method,params object[] args) =>
            Assert.Contains("ROOM_ENDED",(await RtCall(s,method,args)).GetProperty("error").GetString());
        await EndedError(pb,"Replay","shared",0);
        await EndedError(reconnect,"GetCheckpoint","shared");
        await EndedError(leader,"Submit",Event(16,"shared","page","studio:navigation","old-page"));
        using (var endedReconnect=await InteractiveConnect(factory))
        {
            await EndedError(endedReconnect,"Join",b,room);
            Assert.Contains("ACCESS_DENIED",(await RtCall(endedReconnect,"Join",outside,room)).GetProperty("error").GetString());
        }
        var retained=await Require(peer.GetAsync(peerPath,ct),HttpStatusCode.OK);
        Assert.Equal(draftAttempt.GetProperty("id").GetGuid(),retained.GetProperty("attempt").GetProperty("id").GetGuid());
        Assert.Equal(1,retained.GetProperty("attempt").GetProperty("revision").GetInt32());
        var final=await Require(peer.PostAsJsonAsync(peerPath+"/attempt",new
            { operationId=Guid.NewGuid(),expectedRevision=1,submit=true,answers=new[] { new { blockId="question-a",value=4 } } },ct),HttpStatusCode.OK);
        Assert.Equal(1,final.GetProperty("points").GetInt32());
        Assert.Equal(draftAttempt.GetProperty("id").GetGuid(),final.GetProperty("id").GetGuid());
        var firstStillSubmitted=await Require(pupil.GetAsync($"/api/v1/student/studio/assignments/{ownAssignment:D}",ct),HttpStatusCode.OK);
        Assert.Equal(scored.GetProperty("id").GetGuid(),firstStillSubmitted.GetProperty("attempt").GetProperty("id").GetGuid());
        Assert.Equal("submitted",firstStillSubmitted.GetProperty("attempt").GetProperty("status").GetString());
        using var activePeer=await InteractiveConnect(factory); await Join(activePeer,b,room2,2);
        Assert.Equal(1,(await RtCall(activePeer,"Replay","shared",0)).GetProperty("result").GetProperty("head").GetInt32());

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(2, await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."StudioInteractiveSessionRecipients"
                WHERE workspace_id={owner.WorkspaceId} AND session_id={room}
                """).SingleAsync(ct));
            Assert.Equal(16,await db.Database.SqlQuery<int>($"""
                SELECT revision AS "Value" FROM platform."InteractiveStreams"
                WHERE workspace_id={owner.WorkspaceId} AND session_id={room} AND stream='shared'
                """).SingleAsync(ct));
            await db.TeacherGroupEnrollments.Where(x => x.WorkspaceId == owner.WorkspaceId && x.GroupClassId == group && x.MembershipId == first)
                .ExecuteUpdateAsync(x => x.SetProperty(e => e.IsApproved, false), ct);
        }
        await Error(shared,"Replay","shared",0);
        Assert.Equal(HttpStatusCode.NotFound,(await pupil.GetAsync(learnerPath,ct)).StatusCode);
        Assert.Equal(1,(await RtCall(activePeer,"Replay","shared",0)).GetProperty("result").GetProperty("head").GetInt32());

        async Task<string> TeacherToken(HttpClient client,string slug)
        {
            using var response = await LoginAsync(client,slug,slug+"@example.invalid",Password);
            response.EnsureSuccessStatusCode();
            var token = (await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken;
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",token);
            return token;
        }
        async Task<string> StudentToken(HttpClient client,string code)
        {
            using var response = await client.PostAsJsonAsync("/api/v1/student-sessions",new { workspace=north,code },ct);
            response.EnsureSuccessStatusCode();
            var token = (await response.Content.ReadFromJsonAsync<StudentSessionResponse>(ct))!.AccessToken;
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",token);
            return token;
        }
        static async Task<JsonElement> Require(Task<HttpResponseMessage> task,HttpStatusCode status)
        {
            using var response = await task; Assert.Equal(status,response.StatusCode);
            return await response.Content.ReadFromJsonAsync<JsonElement>();
        }
        async Task Join(WebSocket s,string token,Guid session,int version)
        {
            var joined = (await RtCall(s,"Join",token,session)).GetProperty("result").GetProperty("session");
            Assert.Equal("studio:"+lesson.ToString("N"),joined.GetProperty("materialId").GetString());
            Assert.Equal(version,joined.GetProperty("materialVersion").GetInt32());
        }
        static async Task Error(WebSocket s,string method,params object[] args) => Assert.True((await RtCall(s,method,args)).TryGetProperty("error",out _));
        static async Task<int> Submit(WebSocket s,object e) => (await RtCall(s,"Submit",e)).GetProperty("result").GetProperty("revision").GetInt32();
    }

    private static JsonElement LiveDocument(string title,int min,int max,string pageId,int answer) => JsonSerializer.SerializeToElement(new
    {
        schemaVersion=1,title,pages=new[]{new { id=pageId,blocks=new object[]
        {
            new { id="theory-a",type="theory",version=1,config=new { text="Сравним графики." } },
            new { id="graph-a",type="graph",version=1,config=new { label="График",points=new[]{new{x=-1,y=-1},new{x=1,y=1}},
                parameter=new { label="a",min,max,step=1,initial=0 } } },
            new { id="question-a",type="numeric-question",version=1,config=new { prompt="Введите ответ." },rubric=new { correctAnswer=answer,tolerance=0 } }
        }}}
    });
}
