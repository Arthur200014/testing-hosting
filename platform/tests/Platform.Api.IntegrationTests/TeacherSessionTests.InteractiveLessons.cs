using System.Diagnostics;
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
    public async Task InteractiveLessonsOffByDefault()
    {
        using var c=factory.CreateClient();
        Assert.Equal(HttpStatusCode.NotFound,(await c.GetAsync("/api/v1/teacher/interactive-lessons/catalog")).StatusCode);
        // The native Studio feature uses the same origin-checked transport;
        // legacy material admission stays independently disabled. A bare/no-origin
        // negotiation must remain forbidden (native scope is tested separately).
        Assert.Equal(HttpStatusCode.Forbidden,(await c.PostAsync("/hubs/interactives/negotiate?negotiateVersion=1",null)).StatusCode);
    }

    [Fact]
    public async Task InteractiveLessonsRealSessionsDurablePrivateStreamsAndModes()
    {
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"interactive-north","interactive-north@example.invalid","owner");
        await SeedAsync(factory,"interactive-south","interactive-south@example.invalid","owner");
        var first=await SeedStudentAsync(factory,north.WorkspaceId,"Interactive first",true);
        var second=await SeedStudentAsync(factory,north.WorkspaceId,"Interactive second",true);
        var outsider=await SeedStudentAsync(factory,north.WorkspaceId,"Interactive outsider",true);
        var group=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace("interactive-north",out var slug));
            db.TeacherGroupClasses.Add(new TeacherGroupClass{Id=group,WorkspaceId=north.WorkspaceId,RequestId=Guid.NewGuid(),Title="Synthetic pair"});
            foreach(var (id,code) in new[]{(first,"INTERACTIVE-FIRST-2026"),(second,"INTERACTIVE-SECOND-2026"),(outsider,"INTERACTIVE-OUTSIDER-2026")})
            {
                var member=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==id);
                Assert.True(hasher.TryNormalizeCode(code,out var normalized));member.CodeHash=hasher.Hash(slug,normalized);
                if(id!=outsider)db.TeacherGroupEnrollments.Add(new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,GroupClassId=group,MembershipId=id,StudentId=member.StudentId});
            }
            await db.SaveChangesAsync();
        }
        using var host=factory.WithWebHostBuilder(builder=>builder.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(new Dictionary<string,string?>{["InteractiveLessons:Enabled"]="true"})));
        using var client=host.CreateClient();
        var teacher=(await (await LoginAsync(client,"interactive-north","interactive-north@example.invalid",Password)).Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        var foreign=(await (await LoginAsync(client,"interactive-south","interactive-south@example.invalid",Password)).Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        async Task<string> Student(string code)=>(await (await client.PostAsJsonAsync("/api/v1/student-sessions",new{workspace="interactive-north",code})).Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken;
        var a=await Student("INTERACTIVE-FIRST-2026");var b=await Student("INTERACTIVE-SECOND-2026");var non=await Student("INTERACTIVE-OUTSIDER-2026");
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        const string api="/api/v1/teacher/interactive-lessons";
        var catalog=await client.GetFromJsonAsync<JsonElement[]>(api+"/catalog");Assert.Equal(17,catalog!.Length);Assert.All(catalog,x=>Assert.True(x.GetProperty("launchReady").GetBoolean()));
        async Task<Guid> Create(string mode)
        {
            var id=Guid.NewGuid();
            var request=new{requestId=id,materialId="ege-task17-geometry-freehand-v2",materialVersion=1,mode,classKind="group",classId=group};
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",request)).StatusCode);
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",request)).StatusCode);
            Assert.Equal(HttpStatusCode.Conflict,(await client.PostAsJsonAsync(api+"/sessions",new{request.requestId,request.materialId,request.materialVersion,mode="personal",request.classKind,request.classId})).StatusCode);
            return id;
        }
        var shared=await Create("shared");var led=await Create("teacher-led");
        // Third mode has a distinct durable session, not a shared room with hidden controls.
        var personal=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=personal,materialId="ege-task14-stereo-mini-v1",materialVersion=1,mode="personal",classKind="group",classId=group,participantIds=new[]{first}})).StatusCode);
        var roster=await client.GetFromJsonAsync<JsonElement[]>(api+"/sessions/"+personal+"/participants");
        Assert.Single(roster!);
        Assert.Equal(first,roster![0].GetProperty("membershipId").GetGuid());
        Assert.Equal(1,roster[0].GetProperty("slot").GetInt32());
        Assert.Equal("Interactive first",roster[0].GetProperty("displayName").GetString());
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",foreign);
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(api+"/sessions/"+personal+"/participants")).StatusCode);
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",a);
        Assert.Equal(HttpStatusCode.Forbidden,(await client.GetAsync(api+"/sessions/"+personal+"/participants")).StatusCode);
        // An explicitly assigned personal lesson is not discoverable by another member of the same class.
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",b);
        var studentApi="/api/v1/student/interactive-lessons/sessions";
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(studentApi+"/"+personal)).StatusCode);
        var assigned=await client.GetFromJsonAsync<JsonElement[]>(studentApi+"?classKind=group&classId="+group);
        Assert.Equal(2,assigned!.Length);
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",a);
        Assert.Equal(HttpStatusCode.OK,(await client.GetAsync(studentApi+"/"+personal)).StatusCode);
        var firstAssigned=await client.GetFromJsonAsync<JsonElement[]>(studentApi+"?classKind=group&classId="+group);
        Assert.Equal(3,firstAssigned!.Length);

        using var t=await InteractiveConnect(host);using var p1=await InteractiveConnect(host);using var p2=await InteractiveConnect(host);using var denied=await InteractiveConnect(host);
        async Task<JsonElement> Join(WebSocket s,string token,Guid id)
        {
            var result=(await RtCall(s,"Join",token,id)).GetProperty("result");
            Assert.Equal(1,result.GetProperty("protocolVersion").GetInt32());
            return result.GetProperty("session");
        }
        async Task Error(WebSocket s,string method,params object[] args)=>Assert.True((await RtCall(s,method,args)).TryGetProperty("error",out _));
        const string tasksId = "ege-task17-planimetry-tasks-v1";
        var workbook = Assert.Single(catalog, item => item.GetProperty("id").GetString() == tasksId);
        Assert.Equal("EGA/17/tasks.html",workbook.GetProperty("path").GetString());
        var workbookId=Guid.NewGuid();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=workbookId,materialId=tasksId,materialVersion=1,mode="shared",classKind="group",classId=group})).StatusCode);
        using (var author=await InteractiveConnect(host))
        using (var learner=await InteractiveConnect(host))
        {
            await Join(author,teacher,workbookId);
            await Join(learner,a,workbookId);
            var sheet=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=0,stream="shared",kind="page",target="planimetry:navigation",value="sheet:157"};
            await Error(learner,"Submit",sheet);
            Assert.Equal(1,(await RtCall(author,"Submit",sheet)).GetProperty("result").GetProperty("revision").GetInt32());
            await Error(author,"Submit",sheet with {operationId=Guid.NewGuid(),baseRevision=1,value="sheet:158"});
            await Error(author,"Submit",new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=1,stream="shared",kind="reveal",target="solution",value=true});
            var ink=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=1,stream="shared",kind="ink",target="stroke:"+Guid.NewGuid(),value=new{surface="p157",rev=1}};
            Assert.Equal(2,(await RtCall(learner,"Submit",ink)).GetProperty("result").GetProperty("revision").GetInt32());
            var events=(await RtCall(author,"Replay","shared",0)).GetProperty("result").GetProperty("events");
            Assert.Equal(2,events.GetArrayLength());
            Assert.Equal("sheet:157",events[0].GetProperty("value").GetString());
            Assert.Equal(ink.target,events[1].GetProperty("target").GetString());
        }
        const string trigId = "ege13-trig-diary-shared-guide-v1";
        var trigMaterial=Assert.Single(catalog,item=>item.GetProperty("id").GetString()==trigId);
        Assert.Equal("EGA/6/триг-теория.html",trigMaterial.GetProperty("path").GetString());
        var trig=Guid.NewGuid();var trigLed=Guid.NewGuid();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        foreach(var (id,mode) in new[]{(trig,"shared"),(trigLed,"teacher-led")})
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=id,materialId=trigId,materialVersion=1,mode,classKind="group",classId=group,participantIds=new[]{first,second}})).StatusCode);
        await using(var scope=host.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var before=await db.TestAttempts.CountAsync();
            using var tt=await InteractiveConnect(host);using var ta=await InteractiveConnect(host);using var tb=await InteractiveConnect(host);using var outsiderSocket=await InteractiveConnect(host);
            await Join(tt,teacher,trig);var aSlot=(await Join(ta,a,trig)).GetProperty("participantSlot").GetInt32();
            var bSlot=(await Join(tb,b,trig)).GetProperty("participantSlot").GetInt32();
            Assert.Equal(new[]{1,2},new[]{aSlot,bSlot}.Order().ToArray());
            await Error(outsiderSocket,"Join",non,trig);await Error(outsiderSocket,"Join",foreign,trig);
            object Act(string stream,int revision,object value,Guid? op=null)=>new{protocolVersion=1,operationId=op??Guid.NewGuid(),baseRevision=revision,stream,kind="object",target="trig:action",value};
            var start=Act("shared",0,new{type="startLevel",level=5});
            Assert.Equal(1,(await RtCall(tt,"Submit",start)).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(1,(await RtCall(tt,"Submit",start)).GetProperty("result").GetProperty("revision").GetInt32());
            await Error(ta,"Submit",Act("shared",1,new{type="startLevel",level=6}));
            await Error(ta,"Submit",Act("shared",1,new{type="clearBoard"}));
            await Error(ta,"Submit",Act("shared",1,new{type="angles",values=new[]{"<svg/>"}}));
            Assert.Equal(2,(await RtCall(ta,"Submit",Act("shared",1,new{type="axis",axis="Y"}))).GetProperty("result").GetProperty("revision").GetInt32());
            var target=$"trig:stroke:{aSlot}:{Guid.NewGuid():D}";
            object Ink(string stream,int revision,string id,object value)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream,kind="ink",target=id,value};
            var stroke=new{epoch=0,rev=1,color="#b0392b",width=6,done=false,points=new[]{new[]{10,20},new[]{30,40}}};
            await Error(tb,"Submit",Ink("shared",2,target,stroke)); // peer cannot rewrite another seat's stroke
            Assert.Equal(3,(await RtCall(ta,"Submit",Ink("shared",2,target,stroke))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(4,(await RtCall(ta,"Submit",Ink("shared",3,target,stroke with {rev=2,done=true}))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(1,(await RtCall(tb,"Submit",Act("personal",0,new{type="startLevel",level=4}))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Empty((await RtCall(ta,"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
            await Error(ta,"Replay","student/"+second.ToString("N"),0);
            using var rejoin=await InteractiveConnect(host);await Join(rejoin,a,trig);
            var events=(await RtCall(rejoin,"Replay","shared",0)).GetProperty("result").GetProperty("events");
            Assert.Equal(4,events.GetArrayLength());Assert.True(events[3].GetProperty("value").GetProperty("done").GetBoolean());
            Assert.Equal(5,(await RtCall(tt,"Submit",Ink("shared",4,target,new{epoch=0,rev=3,deleted=true}))).GetProperty("result").GetProperty("revision").GetInt32());
            await Join(ta,a,trigLed);await Join(tt,teacher,trigLed);
            await Error(ta,"Submit",Act("shared",0,new{type="startLevel",level=1}));
            Assert.Equal(1,(await RtCall(tt,"Submit",Act("shared",0,new{type="startLevel",level=1}))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(1,(await RtCall(ta,"Submit",Act("personal",0,new{type="startLevel",level=3}))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(before,await db.TestAttempts.CountAsync()); // ungraded: never writes general results
        }
        const string mudId="ege07-mud-academy-trig-any-angle-guide";
        Assert.Equal("EGA/7/привидение.html",Assert.Single(catalog,x=>x.GetProperty("id").GetString()==mudId).GetProperty("path").GetString());
        var mud=Guid.NewGuid();var mudLed=Guid.NewGuid();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        foreach(var (id,mode) in new[]{(mud,"shared"),(mudLed,"teacher-led")})
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=id,materialId=mudId,materialVersion=1,mode,classKind="group",classId=group,participantIds=new[]{first,second}})).StatusCode);
        await using(var scope=host.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var before=await db.TestAttempts.CountAsync();
            using var mt=await InteractiveConnect(host);using var ma=await InteractiveConnect(host);using var mb=await InteractiveConnect(host);
            await Join(mt,teacher,mud);var aSlot=(await Join(ma,a,mud)).GetProperty("participantSlot").GetInt32();await Join(mb,b,mud);
            object Patch(string stream,int revision,object patch)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream,kind="object",target="mud-trig:action",value=new{type="patch",patch}};
            Assert.Equal(1,(await RtCall(mt,"Submit",Patch("shared",0,new{journeyStarted=true}))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(2,(await RtCall(ma,"Submit",Patch("shared",1,new{s1=new{angle=-315}}))).GetProperty("result").GetProperty("revision").GetInt32());
            await Error(ma,"Submit",Patch("shared",2,new{s1=new{angle=721}}));await Error(ma,"Submit",Patch("shared",2,new{score=100}));
            var id=$"mud-trig:stroke:{aSlot}:{Guid.NewGuid():D}";
            var ink=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=2,stream="shared",kind="ink",target=id,value=new{epoch=0,rev=1,anchor="station3",color="#b0392b",width=6,done=false,points=new[]{new[]{10,20},new[]{30,40}}}};
            await Error(mb,"Submit",ink);Assert.Equal(3,(await RtCall(ma,"Submit",ink)).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(1,(await RtCall(mb,"Submit",Patch("personal",0,new{s4=new{gate="odd",touched=true}}))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Empty((await RtCall(ma,"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
            var sharedReplay=(await RtCall(mb,"Replay","shared",0)).GetProperty("result").GetProperty("events");Assert.Equal(3,sharedReplay.GetArrayLength());Assert.Equal("station3",sharedReplay[2].GetProperty("value").GetProperty("anchor").GetString());
            await Join(mt,teacher,mudLed);await Join(ma,a,mudLed);
            await Error(ma,"Submit",Patch("shared",0,new{s1=new{angle=150}}));
            Assert.Equal(1,(await RtCall(ma,"Submit",Patch("personal",0,new{s2=new{step=3}}))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(before,await db.TestAttempts.CountAsync());
        }
        const string logId="ege06-log-academy-shrek-guide";
        Assert.Equal("EGA/7/лог-теория.html",Assert.Single(catalog,x=>x.GetProperty("id").GetString()==logId).GetProperty("path").GetString());
        var logRoom=Guid.NewGuid();var logLed=Guid.NewGuid();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        foreach(var (id,mode) in new[]{(logRoom,"shared"),(logLed,"teacher-led")})
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=id,materialId=logId,materialVersion=1,mode,classKind="group",classId=group,participantIds=new[]{first,second}})).StatusCode);
        await using(var scope=host.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var before=await db.TestAttempts.CountAsync();
            using var lt=await InteractiveConnect(host);using var la=await InteractiveConnect(host);using var lb=await InteractiveConnect(host);
            await Join(lt,teacher,logRoom);var lSlot=(await Join(la,a,logRoom)).GetProperty("participantSlot").GetInt32();await Join(lb,b,logRoom);
            object Patch(string stream,int revision,object patch)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream,kind="object",target="log-theory:action",value=new{type="patch",patch}};
            Assert.Equal(1,(await RtCall(lt,"Submit",Patch("shared",0,new{s1=new{a=5,n=3},done=new[]{"s1"}}))).GetProperty("result").GetProperty("revision").GetInt32());
            var tiles=new[]{"2-5","7-9","3-2","5-7"};
            await Error(la,"Submit",Patch("shared",1,new{s6=new{order=tiles,placed=new[]{new[]{2,5}}}}));
            Assert.Equal(2,(await RtCall(la,"Submit",Patch("shared",1,new{s6=new{order=tiles,placed=new[]{new[]{3,2}}}}))).GetProperty("result").GetProperty("revision").GetInt32());
            await Error(la,"Submit",Patch("shared",2,new{s7=new{solved=new[]{0},hintKind="unregistered text",question=0,tip=(int?)null,reset=false}}));
            var stroke=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=2,stream="shared",kind="ink",target=$"log-theory:stroke:{lSlot}:{Guid.NewGuid():D}",value=new{epoch=0,rev=1,anchor="s7",color="#b0392b",width=6,done=false,points=new[]{new[]{10,20},new[]{30,40}}}};
            await Error(lb,"Submit",stroke);Assert.Equal(3,(await RtCall(la,"Submit",stroke)).GetProperty("result").GetProperty("revision").GetInt32());
            var solved=new{s7=new{solved=new[]{0},hintKind="correct",question=0,tip=(int?)null,reset=false}};
            Assert.Equal(1,(await RtCall(lb,"Submit",Patch("personal",0,solved))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Empty((await RtCall(la,"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
            Assert.Equal(3,(await RtCall(lb,"Replay","shared",0)).GetProperty("result").GetProperty("events").GetArrayLength());
            await Join(lt,teacher,logLed);await Join(la,a,logLed);await Error(la,"Submit",Patch("shared",0,solved));
            Assert.Equal(1,(await RtCall(la,"Submit",Patch("personal",0,solved))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(before,await db.TestAttempts.CountAsync());
        }
        const string algebraId="ege9-algebra-bikini-bottom-guide-v2";
        Assert.Equal("EGA/9/алгебра.html",Assert.Single(catalog,x=>x.GetProperty("id").GetString()==algebraId).GetProperty("path").GetString());
        var algebra=Guid.NewGuid();var algebraLed=Guid.NewGuid();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        foreach(var (id,mode) in new[]{(algebra,"shared"),(algebraLed,"teacher-led")})
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=id,materialId=algebraId,materialVersion=1,mode,classKind="group",classId=group,participantIds=new[]{first,second}})).StatusCode);
        await using(var scope=host.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var before=await db.TestAttempts.CountAsync();
            using var at=await InteractiveConnect(host);using var aa=await InteractiveConnect(host);using var ab=await InteractiveConnect(host);
            await Join(at,teacher,algebra);var seat=(await Join(aa,a,algebra)).GetProperty("participantSlot").GetInt32();await Join(ab,b,algebra);
            var ui=new{screen="station",stationId="brackets",mode="self",demoStep=0,xrayIndex=0,bossIndex=0,bossStep=0,firstMoveIndex=0,firstMoveStep=0,practiceIndex=0,seed=123456789,count=15,choice=(object?)null,transferSolved=false};
            object Act(string stream,int revision,object state)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream,kind="object",target="algebra-guide:action",value=new{type="ui",ui=state}};
            Assert.Equal(1,(await RtCall(at,"Submit",Act("shared",0,ui))).GetProperty("result").GetProperty("revision").GetInt32());
            await Error(aa,"Submit",Act("shared",1,ui with {seed=0}));await Error(aa,"Submit",Act("shared",1,ui with {choice=new{scope="practice",option=0,message="<svg/>"}}));
            var choice=ui with {choice=new{scope="practice",option=2}};Assert.Equal(2,(await RtCall(aa,"Submit",Act("shared",1,choice))).GetProperty("result").GetProperty("revision").GetInt32());
            var stroke=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=2,stream="shared",kind="ink",target=$"algebra-guide:stroke:{seat}:{Guid.NewGuid():D}",value=new{epoch=1,rev=1,anchor="document",color="#b0392b",width=6,done=false,points=new[]{new[]{10,20},new[]{30,40}}}};
            await Error(ab,"Submit",stroke);Assert.Equal(3,(await RtCall(aa,"Submit",stroke)).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(1,(await RtCall(ab,"Submit",Act("personal",0,ui with {seed=55}))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Empty((await RtCall(aa,"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
            var algebraReplay=(await RtCall(ab,"Replay","shared",0)).GetProperty("result").GetProperty("events");Assert.Equal(3,algebraReplay.GetArrayLength());Assert.Equal(123456789,algebraReplay[0].GetProperty("value").GetProperty("ui").GetProperty("seed").GetInt32());Assert.Equal(2,algebraReplay[1].GetProperty("value").GetProperty("ui").GetProperty("choice").GetProperty("option").GetInt32());
            await Join(at,teacher,algebraLed);await Join(aa,a,algebraLed);await Error(aa,"Submit",Act("shared",0,ui));Assert.Equal(1,(await RtCall(aa,"Submit",Act("personal",0,ui))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(before,await db.TestAttempts.CountAsync());
        }
        const string prob5Id="ege05-probability-minion-guide-v3";
        Assert.Equal("EGA/5/gaid.html",Assert.Single(catalog,x=>x.GetProperty("id").GetString()==prob5Id).GetProperty("path").GetString());
        var probRoom=Guid.NewGuid();var probGuided=Guid.NewGuid();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        foreach(var (id,mode) in new[]{(probRoom,"shared"),(probGuided,"teacher-led")})
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=id,materialId=prob5Id,materialVersion=1,mode,classKind="group",classId=group,participantIds=new[]{first,second}})).StatusCode);
        await using(var scope=host.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var before=await db.TestAttempts.CountAsync();
            using var pt=await InteractiveConnect(host);using var pa=await InteractiveConnect(host);using var pb=await InteractiveConnect(host);
            await Join(pt,teacher,probRoom);var pSlot=(await Join(pa,a,probRoom)).GetProperty("participantSlot").GetInt32();await Join(pb,b,probRoom);
            object Act(string stream,int revision,object value)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream,kind="object",target="probability5:action",value};
            var recipe=new{kind="p05-02",mode="two",seeds=new[]{0,234},revealed=new[]{false,false},visStep=new[]{0,0}};
            var chapter=new{type="chapter",chapter="p1",value=recipe};
            Assert.Equal(1,(await RtCall(pt,"Submit",Act("shared",0,chapter))).GetProperty("result").GetProperty("revision").GetInt32());
            await Error(pa,"Submit",Act("shared",1,new{type="pull",chapter="p1",ratio=500}));
            Assert.Equal(2,(await RtCall(pt,"Submit",Act("shared",1,new{type="pull",chapter="p1",ratio=500}))).GetProperty("result").GetProperty("revision").GetInt32());
            await Error(pa,"Submit",Act("shared",2,new{type="chapter",chapter="p1",value=new{recipe.kind,recipe.mode,recipe.seeds,recipe.revealed,recipe.visStep,answer="private"}}));
            var stroke=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=2,stream="shared",kind="ink",target=$"probability5:stroke:{pSlot}:{Guid.NewGuid():D}",value=new{epoch=0,rev=1,anchor="prob5-grid-p1",color="#b0392b",width=6,done=false,points=new[]{new[]{10,20},new[]{30,40}}}};
            await Error(pb,"Submit",stroke);Assert.Equal(3,(await RtCall(pa,"Submit",stroke)).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(1,(await RtCall(pb,"Submit",Act("personal",0,chapter))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Empty((await RtCall(pa,"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
            Assert.Equal(3,(await RtCall(pb,"Replay","shared",0)).GetProperty("result").GetProperty("events").GetArrayLength());
            await Join(pt,teacher,probGuided);await Join(pa,a,probGuided);await Error(pa,"Submit",Act("shared",0,chapter));
            Assert.Equal(1,(await RtCall(pa,"Submit",Act("personal",0,chapter))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(before,await db.TestAttempts.CountAsync());
        }
        const string minecraftId="ege10-minecraft-guide-v15-stable-ui-systems";
        Assert.Equal("EGA/10/gaid.html",Assert.Single(catalog,x=>x.GetProperty("id").GetString()==minecraftId).GetProperty("path").GetString());
        var minecraftShared=Guid.NewGuid();var minecraftLed=Guid.NewGuid();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        foreach(var (id,mode) in new[]{(minecraftShared,"shared"),(minecraftLed,"teacher-led")})
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=id,materialId=minecraftId,materialVersion=1,mode,classKind="group",classId=group,participantIds=new[]{first,second}})).StatusCode);
        await using(var minecraftScope=host.Services.CreateAsyncScope())
        {
            var minecraftDb=minecraftScope.ServiceProvider.GetRequiredService<PlatformDbContext>();var minecraftBefore=await minecraftDb.TestAttempts.CountAsync();
            using var mcTeacherSocket=await InteractiveConnect(host);using var mcLearnerA=await InteractiveConnect(host);using var mcLearnerB=await InteractiveConnect(host);using var mcDenied=await InteractiveConnect(host);
            await Join(mcTeacherSocket,teacher,minecraftShared);var minecraftSeat=(await Join(mcLearnerA,a,minecraftShared)).GetProperty("participantSlot").GetInt32();await Join(mcLearnerB,b,minecraftShared);
            await Error(mcDenied,"Join",foreign,minecraftShared);await Error(mcDenied,"Join",non,minecraftShared);
            object MinecraftAction(string stream,int revision,object value)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream,kind="object",target="minecraft-guide:action",value};
            var minecraftPrice=new{type="set",id=52,value=12};var minecraftPercent=new{type="set",id=53,value=24};
            Assert.Equal(1,(await RtCall(mcTeacherSocket,"Submit",MinecraftAction("shared",0,minecraftPrice))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(2,(await RtCall(mcLearnerA,"Submit",MinecraftAction("shared",1,minecraftPercent))).GetProperty("result").GetProperty("revision").GetInt32());
            await Error(mcLearnerA,"Submit",MinecraftAction("shared",2,new{type="set",id=52,value=37}));
            await Error(mcLearnerA,"Submit",MinecraftAction("shared",2,new{type="set",id=52,value=12,selector="#private"}));
            await Error(mcLearnerA,"Submit",MinecraftAction("shared",2,new{type="clearBoard"}));
            var minecraftPull=new{type="pull",anchor="p4",y=500,viewportY=220};
            await Error(mcLearnerA,"Submit",MinecraftAction("shared",2,minecraftPull));
            Assert.Equal(3,(await RtCall(mcTeacherSocket,"Submit",MinecraftAction("shared",2,minecraftPull))).GetProperty("result").GetProperty("revision").GetInt32());
            var minecraftStroke=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=3,stream="shared",kind="ink",target=$"minecraft-guide:stroke:{minecraftSeat}:{Guid.NewGuid():D}",value=new{epoch=0,rev=1,anchor="pad-p1",color="#b0392b",width=6,done=true,points=new[]{new[]{10,20},new[]{30,40}}}};
            await Error(mcLearnerB,"Submit",minecraftStroke);Assert.Equal(4,(await RtCall(mcLearnerA,"Submit",minecraftStroke)).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(1,(await RtCall(mcLearnerB,"Submit",MinecraftAction("personal",0,minecraftPrice with {value=10}))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Empty((await RtCall(mcLearnerA,"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
            await Error(mcLearnerA,"Replay","student/"+second.ToString("N"),0);
            using var mcRestoredSocket=await InteractiveConnect(host);await Join(mcRestoredSocket,b,minecraftShared);
            var minecraftReplay=(await RtCall(mcRestoredSocket,"Replay","shared",0)).GetProperty("result").GetProperty("events");Assert.Equal(4,minecraftReplay.GetArrayLength());
            Assert.Equal(52,minecraftReplay[0].GetProperty("value").GetProperty("id").GetInt32());Assert.Equal(12,minecraftReplay[0].GetProperty("value").GetProperty("value").GetInt32());
            Assert.Equal("p4",minecraftReplay[2].GetProperty("value").GetProperty("anchor").GetString());Assert.Equal(minecraftStroke.target,minecraftReplay[3].GetProperty("target").GetString());
            var minecraftPersonal=(await RtCall(mcRestoredSocket,"Replay","personal",0)).GetProperty("result").GetProperty("events");Assert.Single(minecraftPersonal.EnumerateArray());Assert.Equal(10,minecraftPersonal[0].GetProperty("value").GetProperty("value").GetInt32());
            await Join(mcTeacherSocket,teacher,minecraftLed);await Join(mcLearnerA,a,minecraftLed);await Error(mcLearnerA,"Submit",MinecraftAction("shared",0,minecraftPrice));Assert.Equal(1,(await RtCall(mcLearnerA,"Submit",MinecraftAction("personal",0,minecraftPrice))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(minecraftBefore,await minecraftDb.TestAttempts.CountAsync());
        }
        const string equationsId="ege13-guide-corporation-equations-v9";
        Assert.Equal("EGA/13/gaid.html",Assert.Single(catalog,x=>x.GetProperty("id").GetString()==equationsId).GetProperty("path").GetString());
        var eq=Guid.NewGuid();var eqLed=Guid.NewGuid();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        foreach(var (id,mode) in new[]{(eq,"shared"),(eqLed,"teacher-led")})
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=id,materialId=equationsId,materialVersion=1,mode,classKind="group",classId=group,participantIds=new[]{first,second}})).StatusCode);
        await using(var scope=host.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var before=await db.TestAttempts.CountAsync();
            using var et=await InteractiveConnect(host);using var ea=await InteractiveConnect(host);using var eb=await InteractiveConnect(host);
            await Join(et,teacher,eq);var seat=(await Join(ea,a,eq)).GetProperty("participantSlot").GetInt32();await Join(eb,b,eq);
            object EqAction(string stream,int revision,object value)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream,kind="object",target="equations-guide:action",value};
            object EqPatch(string stream,int revision,object patch)=>EqAction(stream,revision,new{type="patch",patch});
            Assert.Equal(1,(await RtCall(et,"Submit",EqPatch("shared",0,new{angleRange=135}))).GetProperty("result").GetProperty("revision").GetInt32());
            await Error(ea,"Submit",EqPatch("shared",1,new{angleRange=136}));await Error(ea,"Submit",EqPatch("shared",1,new{score=100}));
            var practice=new Dictionary<string,object>{["p1"]=new{seed=(long?)null,cards=new[]{new{index=3,open=true,shown=2},new{index=1,open=false,shown=0},new{index=2,open=false,shown=0}}}};
            Assert.Equal(2,(await RtCall(ea,"Submit",EqPatch("shared",1,new{practice}))).GetProperty("result").GetProperty("revision").GetInt32());
            var pull=new{type="scroll",sectionId="p1",sectionRatio=10,pageRatio=650};await Error(ea,"Submit",EqAction("shared",2,pull));
            Assert.Equal(3,(await RtCall(et,"Submit",EqAction("shared",2,pull))).GetProperty("result").GetProperty("revision").GetInt32());
            var stroke=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=3,stream="shared",kind="ink",target=$"equations-guide:stroke:{seat}:{Guid.NewGuid():D}",value=new{epoch=1,rev=1,anchor="page-document",color="#b0392b",width=6,done=true,points=new[]{new[]{10,1800},new[]{30,1850}}}};
            await Error(eb,"Submit",stroke);Assert.Equal(4,(await RtCall(ea,"Submit",stroke)).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(1,(await RtCall(eb,"Submit",EqPatch("personal",0,new{angleRange=315}))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Empty((await RtCall(ea,"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
            var equationsReplay=(await RtCall(eb,"Replay","shared",0)).GetProperty("result").GetProperty("events");Assert.Equal(4,equationsReplay.GetArrayLength());Assert.Equal(135,equationsReplay[0].GetProperty("value").GetProperty("patch").GetProperty("angleRange").GetInt32());Assert.Equal(1800,equationsReplay[3].GetProperty("value").GetProperty("points")[0][1].GetInt32());
            await Join(et,teacher,eqLed);await Join(ea,a,eqLed);await Error(ea,"Submit",EqPatch("shared",0,new{angleRange=90}));Assert.Equal(1,(await RtCall(ea,"Submit",EqPatch("personal",0,new{angleRange=90}))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(before,await db.TestAttempts.CountAsync());
        }
        const string swampId="ege07-swamp-guide-shrek-scroll-v3";
        Assert.Equal("EGA/7/gaid.html",Assert.Single(catalog,x=>x.GetProperty("id").GetString()==swampId).GetProperty("path").GetString());
        var swampRoom=Guid.NewGuid();var swampGuided=Guid.NewGuid();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        foreach(var (id,mode) in new[]{(swampRoom,"shared"),(swampGuided,"teacher-led")})
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=id,materialId=swampId,materialVersion=1,mode,classKind="group",classId=group,participantIds=new[]{first,second}})).StatusCode);
        await using(var scope=host.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var before=await db.TestAttempts.CountAsync();
            using var swT=await InteractiveConnect(host);using var swA=await InteractiveConnect(host);using var swB=await InteractiveConnect(host);
            await Join(swT,teacher,swampRoom);var swSlot=(await Join(swA,a,swampRoom)).GetProperty("participantSlot").GetInt32();await Join(swB,b,swampRoom);
            object SwAct(string stream,int revision,object value)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream,kind="object",target="swamp7:action",value};
            var pair=new{type="pair",topic="powers",kind=1,seeds=new[]{23,24}};
            Assert.Equal(1,(await RtCall(swT,"Submit",SwAct("shared",0,pair))).GetProperty("result").GetProperty("revision").GetInt32());
            var reveal=new{type="solution",slot="powers-a",kind=1,seed=23,count=2};
            await Error(swA,"Submit",SwAct("shared",1,reveal));
            Assert.Equal(2,(await RtCall(swT,"Submit",SwAct("shared",1,reveal))).GetProperty("result").GetProperty("revision").GetInt32());
            await Error(swA,"Submit",SwAct("shared",2,new{type="slot",slot="powers-a",kind=1,seed=37,answer="private"}));
            Assert.Equal(3,(await RtCall(swA,"Submit",SwAct("shared",2,new{type="slot",slot="powers-a",kind=1,seed=37}))).GetProperty("result").GetProperty("revision").GetInt32());
            var swInk=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=3,stream="shared",kind="ink",target=$"swamp7:stroke:{swSlot}:{Guid.NewGuid():D}",value=new{epoch=0,rev=1,anchor="practice-powers",color="#b0392b",width=6,done=false,points=new[]{new[]{10,20},new[]{30,40}}}};
            await Error(swB,"Submit",swInk);Assert.Equal(4,(await RtCall(swA,"Submit",swInk)).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(1,(await RtCall(swB,"Submit",SwAct("personal",0,pair))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Empty((await RtCall(swA,"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
            Assert.Equal(4,(await RtCall(swB,"Replay","shared",0)).GetProperty("result").GetProperty("events").GetArrayLength());
            await Join(swT,teacher,swampGuided);await Join(swA,a,swampGuided);await Error(swA,"Submit",SwAct("shared",0,pair));
            Assert.Equal(1,(await RtCall(swA,"Submit",SwAct("personal",0,pair))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(before,await db.TestAttempts.CountAsync());
        }
        const string derivativeId="ege-task12-derivatives-guide-v1";
        Assert.Equal("EGA/12/gaid.html",Assert.Single(catalog,x=>x.GetProperty("id").GetString()==derivativeId).GetProperty("path").GetString());
        var derivativeRoom=Guid.NewGuid();var derivativeLed=Guid.NewGuid();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        foreach(var (id,mode) in new[]{(derivativeRoom,"shared"),(derivativeLed,"teacher-led")})
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=id,materialId=derivativeId,materialVersion=1,mode,classKind="group",classId=group,participantIds=new[]{first,second}})).StatusCode);
        await using(var scope=host.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var before=await db.TestAttempts.CountAsync();
            using var dT=await InteractiveConnect(host);using var dA=await InteractiveConnect(host);using var dB=await InteractiveConnect(host);
            await Join(dT,teacher,derivativeRoom);var dSlot=(await Join(dA,a,derivativeRoom)).GetProperty("participantSlot").GetInt32();await Join(dB,b,derivativeRoom);
            object DAct(string stream,int revision,object value)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream,kind="object",target="derivative12:action",value};
            var step=new{type="step",proto="proto7",step=2};
            Assert.Equal(1,(await RtCall(dT,"Submit",DAct("shared",0,step))).GetProperty("result").GetProperty("revision").GetInt32());
            var focus=new{type="focus",anchor="p3",ratio=100};await Error(dA,"Submit",DAct("shared",1,focus));
            Assert.Equal(2,(await RtCall(dT,"Submit",DAct("shared",1,focus))).GetProperty("result").GetProperty("revision").GetInt32());
            await Error(dA,"Submit",DAct("shared",2,new{type="note",text="PRIVATE_NOTE_SYNTHETIC_12"}));
            Assert.Equal(3,(await RtCall(dA,"Submit",DAct("shared",2,new{type="flip",index=15,open=true}))).GetProperty("result").GetProperty("revision").GetInt32());
            foreach(var anchor in new[]{"notes","pad","notepad"})await Error(dA,"Submit",new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=3,stream="shared",kind="ink",target=$"derivative12:stroke:{dSlot}:{Guid.NewGuid():D}",value=new{epoch=0,rev=1,anchor,color="#b0392b",width=6,done=false,points=new[]{new[]{10,20}}}});
            var dInk=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=3,stream="shared",kind="ink",target=$"derivative12:stroke:{dSlot}:{Guid.NewGuid():D}",value=new{epoch=0,rev=1,anchor="proto7",color="#b0392b",width=6,done=false,points=new[]{new[]{10,20},new[]{30,40}}}};
            await Error(dB,"Submit",dInk);Assert.Equal(4,(await RtCall(dA,"Submit",dInk)).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(1,(await RtCall(dB,"Submit",DAct("personal",0,step))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Empty((await RtCall(dA,"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
            Assert.Equal(4,(await RtCall(dB,"Replay","shared",0)).GetProperty("result").GetProperty("events").GetArrayLength());
            await Join(dT,teacher,derivativeLed);await Join(dA,a,derivativeLed);await Error(dA,"Submit",DAct("shared",0,step));
            Assert.Equal(1,(await RtCall(dA,"Submit",DAct("personal",0,step))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(before,await db.TestAttempts.CountAsync());
        }
        const string vector2Id="ege-task02-vector-worksheets-v1";
        Assert.Equal("EGA/2/prototip.html",Assert.Single(catalog,x=>x.GetProperty("id").GetString()==vector2Id).GetProperty("path").GetString());
        var v2Room=Guid.NewGuid();var v2Led=Guid.NewGuid();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        foreach(var (id,mode) in new[]{(v2Room,"shared"),(v2Led,"teacher-led")})
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=id,materialId=vector2Id,materialVersion=1,mode,classKind="group",classId=group,participantIds=new[]{first,second}})).StatusCode);
        await using(var scope=host.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var before=await db.TestAttempts.CountAsync();
            using var v2Teacher=await InteractiveConnect(host);using var v2A=await InteractiveConnect(host);using var v2B=await InteractiveConnect(host);
            await Join(v2Teacher,teacher,v2Room);var v2Slot=(await Join(v2A,a,v2Room)).GetProperty("participantSlot").GetInt32();await Join(v2B,b,v2Room);
            object V2Act(string stream,int revision,object value)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream,kind="object",target="vector2:action",value};
            await Error(v2Teacher,"Submit",V2Act("shared",0,new{type="view",prototype=4,sheet=1})); // Reserved generic protocol key.
            var vectorView=new{type="view",prototypeIndex=4,sheet=1};
            Assert.Equal(1,(await RtCall(v2Teacher,"Submit",V2Act("shared",0,vectorView))).GetProperty("result").GetProperty("revision").GetInt32());
            var vectorFocus=new{type="focus",anchor="p4-s1-t5",ratio=100};await Error(v2A,"Submit",V2Act("shared",1,vectorFocus));
            Assert.Equal(2,(await RtCall(v2Teacher,"Submit",V2Act("shared",1,vectorFocus))).GetProperty("result").GetProperty("revision").GetInt32());
            await Error(v2A,"Submit",V2Act("shared",2,new{type="view",prototypeIndex=4,sheet=1,score=100}));
            await Error(v2A,"Submit",new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=2,stream="shared",kind="ink",target=$"vector2:stroke:{v2Slot}:{Guid.NewGuid():D}",value=new{epoch=0,rev=1,anchor="p4-s1",color="#b0392b",width=6,done=false,points=new[]{new[]{10,20}}}});
            var v2Ink=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=2,stream="shared",kind="ink",target=$"vector2:stroke:{v2Slot}:{Guid.NewGuid():D}",value=new{epoch=0,rev=1,anchor="p4-s1-t5",color="#b0392b",width=6,done=false,points=new[]{new[]{10,20},new[]{30,40}}}};
            await Error(v2B,"Submit",v2Ink);Assert.Equal(3,(await RtCall(v2A,"Submit",v2Ink)).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(1,(await RtCall(v2B,"Submit",V2Act("personal",0,vectorView))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Empty((await RtCall(v2A,"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
            Assert.Equal(3,(await RtCall(v2B,"Replay","shared",0)).GetProperty("result").GetProperty("events").GetArrayLength());
            await Join(v2Teacher,teacher,v2Led);await Join(v2A,a,v2Led);await Error(v2A,"Submit",V2Act("shared",0,vectorView));
            Assert.Equal(1,(await RtCall(v2A,"Submit",V2Act("personal",0,vectorView))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(before,await db.TestAttempts.CountAsync());
        }
        const string finance16Id="ege-task16-finance-worksheets-v1";
        Assert.Equal("EGA/16/prot.html",Assert.Single(catalog,x=>x.GetProperty("id").GetString()==finance16Id).GetProperty("path").GetString());
        var f16Room=Guid.NewGuid();var f16Led=Guid.NewGuid();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        foreach(var (id,mode) in new[]{(f16Room,"shared"),(f16Led,"teacher-led")})
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=id,materialId=finance16Id,materialVersion=1,mode,classKind="group",classId=group,participantIds=new[]{first,second}})).StatusCode);
        await using(var scope=host.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var before=await db.TestAttempts.CountAsync();
            using var f16Teacher=await InteractiveConnect(host);using var f16A=await InteractiveConnect(host);using var f16B=await InteractiveConnect(host);
            await Join(f16Teacher,teacher,f16Room);var f16Slot=(await Join(f16A,a,f16Room)).GetProperty("participantSlot").GetInt32();await Join(f16B,b,f16Room);
            object F16Act(string stream,int revision,object value)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream,kind="object",target="finance16:action",value};
            var financeView=new{type="view",sheet=11};
            Assert.Equal(1,(await RtCall(f16Teacher,"Submit",F16Act("shared",0,financeView))).GetProperty("result").GetProperty("revision").GetInt32());
            var financeFocus=new{type="focus",anchor="s11-t5",ratio=100};await Error(f16A,"Submit",F16Act("shared",1,financeFocus));
            Assert.Equal(2,(await RtCall(f16Teacher,"Submit",F16Act("shared",1,financeFocus))).GetProperty("result").GetProperty("revision").GetInt32());
            await Error(f16A,"Submit",F16Act("shared",2,new{type="solution",html="private"}));
            await Error(f16A,"Submit",new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=2,stream="shared",kind="ink",target=$"finance16:stroke:{f16Slot}:{Guid.NewGuid():D}",value=new{epoch=0,rev=1,anchor="s11",color="#b0392b",width=6,done=false,points=new[]{new[]{10,20}}}});
            var f16Ink=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=2,stream="shared",kind="ink",target=$"finance16:stroke:{f16Slot}:{Guid.NewGuid():D}",value=new{epoch=0,rev=1,anchor="s11-t5",color="#b0392b",width=6,done=false,points=new[]{new[]{10,20},new[]{30,40}}}};
            await Error(f16B,"Submit",f16Ink);Assert.Equal(3,(await RtCall(f16A,"Submit",f16Ink)).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(1,(await RtCall(f16B,"Submit",F16Act("personal",0,financeView))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Empty((await RtCall(f16A,"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
            Assert.Equal(3,(await RtCall(f16B,"Replay","shared",0)).GetProperty("result").GetProperty("events").GetArrayLength());
            await Join(f16Teacher,teacher,f16Led);await Join(f16A,a,f16Led);await Error(f16A,"Submit",F16Act("shared",0,financeView));
            Assert.Equal(1,(await RtCall(f16A,"Submit",F16Act("personal",0,financeView))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(before,await db.TestAttempts.CountAsync());
        }
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",a);
        const string sim16Id="ege16-simpsons-guide-v5-realbank";
        Assert.Equal("EGA/16/gaid.html",Assert.Single(catalog,x=>x.GetProperty("id").GetString()==sim16Id).GetProperty("path").GetString());
        var sim16Room=Guid.NewGuid();var sim16Led=Guid.NewGuid();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        foreach(var (id,mode) in new[]{(sim16Room,"shared"),(sim16Led,"teacher-led")})
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=id,materialId=sim16Id,materialVersion=1,mode,classKind="group",classId=group,participantIds=new[]{first,second}})).StatusCode);
        await using(var scope=host.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var before=await db.TestAttempts.CountAsync();
            using var sim16T=await InteractiveConnect(host);using var sim16A=await InteractiveConnect(host);using var sim16B=await InteractiveConnect(host);
            await Join(sim16T,teacher,sim16Room);var sim16Slot=(await Join(sim16A,a,sim16Room)).GetProperty("participantSlot").GetInt32();await Join(sim16B,b,sim16Room);
            object S16Act(string stream,int revision,object value)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream,kind="object",target="simpsons16:action",value};
            var simNumber=new{type="number",field="pBase",units=800125};
            Assert.Equal(1,(await RtCall(sim16T,"Submit",S16Act("shared",0,simNumber))).GetProperty("result").GetProperty("revision").GetInt32());
            var simFocus=new{type="focus",anchor="skill-percent",ratio=100};await Error(sim16A,"Submit",S16Act("shared",1,simFocus));
            Assert.Equal(2,(await RtCall(sim16T,"Submit",S16Act("shared",1,simFocus))).GetProperty("result").GetProperty("revision").GetInt32());
            await Error(sim16A,"Submit",S16Act("shared",2,new{type="answer",text="private"}));
            await Error(sim16A,"Submit",S16Act("shared",2,new{type="number",field="n",units=100001}));
            var simInk=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=2,stream="shared",kind="ink",target=$"simpsons16:stroke:{sim16Slot}:{Guid.NewGuid():D}",value=new{epoch=0,rev=1,anchor="skill-system",color="#b0392b",width=6,done=false,points=new[]{new[]{10,20},new[]{30,40}}}};
            await Error(sim16B,"Submit",simInk);Assert.Equal(3,(await RtCall(sim16A,"Submit",simInk)).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(1,(await RtCall(sim16B,"Submit",S16Act("personal",0,new{type="number",field="pBase",units=777000}))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Empty((await RtCall(sim16A,"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
            Assert.Equal(3,(await RtCall(sim16B,"Replay","shared",0)).GetProperty("result").GetProperty("events").GetArrayLength());
            await Join(sim16T,teacher,sim16Led);await Join(sim16A,a,sim16Led);await Error(sim16A,"Submit",S16Act("shared",0,simNumber));
            Assert.Equal(1,(await RtCall(sim16A,"Submit",S16Act("personal",0,simNumber))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(before,await db.TestAttempts.CountAsync());
        }
        var teacherJoin=await Join(t,teacher,shared);
        var firstJoin=await Join(p1,a,shared);
        var secondJoin=await Join(p2,b,shared);
        Assert.Equal(2,teacherJoin.GetProperty("participantCount").GetInt32());
        Assert.Equal(0,teacherJoin.GetProperty("participantSlot").GetInt32());
        var firstSlot=firstJoin.GetProperty("participantSlot").GetInt32();
        var secondSlot=secondJoin.GetProperty("participantSlot").GetInt32();
        Assert.Equal(new[]{1,2},new[]{firstSlot,secondSlot}.Order().ToArray());
        await Error(denied,"Join",foreign,shared);await Error(denied,"Join",non,shared);await Error(denied,"Join","invalid",shared);
        using var wrongMaterial=await InteractiveConnect(host);await Join(wrongMaterial,a,personal);
        var unsupportedAttemptRound=Guid.NewGuid();
        await Error(wrongMaterial,"Submit",new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=0,stream="personal",kind="object",
            target="planimetry:attempt:"+unsupportedAttemptRound.ToString("D")+":1",
            value=new{roundId=unsupportedAttemptRound,nonce=1,cardId=0,selected=1}});
        var op=Guid.NewGuid();
        var page=new{protocolVersion=1,operationId=op,baseRevision=0,stream="shared",kind="page",target="page",value="page-1"};
        Assert.Equal(1,(await RtCall(t,"Submit",page)).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.Equal(1,(await RtCall(t,"Submit",page)).GetProperty("result").GetProperty("revision").GetInt32());
        await Error(t,"Submit",new{page.protocolVersion,page.operationId,page.baseRevision,page.stream,page.kind,page.target,value="page-2"});
        await Error(p1,"Submit",page);
        var answer=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=0,stream="personal",kind="answer",target="question-1",value="private answer"};
        Assert.Equal(1,(await RtCall(p1,"Submit",answer)).GetProperty("result").GetProperty("revision").GetInt32());
        await Error(p1,"Submit",new{answer.protocolVersion,answer.operationId,answer.baseRevision,stream="shared",answer.kind,answer.target,answer.value});
        await Error(p2,"Replay","student/"+first.ToString("N"),0);
        Assert.Empty((await RtCall(p2,"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
        var inspected=(await RtCall(t,"Replay","student/"+first.ToString("N"),0)).GetProperty("result");
        Assert.Equal("private answer",inspected.GetProperty("events")[0].GetProperty("value").GetString());
        var hint=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=0,stream="teacher",kind="hint",target="question-1",value="teacher note"};
        Assert.Equal(1,(await RtCall(t,"Submit",hint)).GetProperty("result").GetProperty("revision").GetInt32());
        await Error(p1,"Replay","teacher",0);
        var obj=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=1,stream="shared",kind="object",target="point-a",value=new{x=2,y=3}};
        Assert.Equal(2,(await RtCall(p1,"Submit",obj)).GetProperty("result").GetProperty("revision").GetInt32());
        await Error(p2,"Submit",obj);
        await Error(p1,"Submit",new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=2,stream="shared",kind="object",target="stereo:work:1A",value=new{selected="private"}});
        await Error(p1,"Submit",new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=2,stream="shared",kind="object",target="planimetry:quiz:1:1",value=new{selected="private"}});
        await Error(p1,"Submit",new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=2,stream="shared",kind="object",target="stereo:method",value=new{selected="private"}});
        await Error(p1,"Submit",new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=2,stream="shared",kind="object",target="planimetry:selfcheck:1",value=new{selected="private"}});
        using var fresh=await InteractiveConnect(host);
        Assert.Equal(secondSlot,(await Join(fresh,b,shared)).GetProperty("participantSlot").GetInt32());
        var replay=(await RtCall(fresh,"Replay","shared",0)).GetProperty("result");
        Assert.Equal(2,replay.GetProperty("head").GetInt32());Assert.Equal(2,replay.GetProperty("events").GetArrayLength());
        // Synthetic idle-poll profile: one and three authorized streams at the
        // SDK's default 300 ms cadence. Measure real PostgreSQL-backed Replay
        // round trips; do not assert machine-specific latency thresholds.
        async Task<(int Count,double P50Ms,double P95Ms,double CallsPerSecond)> Profile(string[] streams)
        {
            const int cycles=8;
            var samples=new List<double>();
            var elapsed=Stopwatch.StartNew();
            for(var cycle=0;cycle<cycles;cycle++)
            {
                foreach(var stream in streams)
                {
                    var call=Stopwatch.StartNew();
                    var page=await RtCall(t,"Replay",stream,0);
                    call.Stop();
                    Assert.True(page.GetProperty("result").GetProperty("head").GetInt32()>=0);
                    samples.Add(call.Elapsed.TotalMilliseconds);
                }
                if(cycle+1<cycles)await Task.Delay(300);
            }
            elapsed.Stop();
            var ordered=samples.Order().ToArray();
            double Percentile(double p)=>ordered[Math.Clamp((int)Math.Ceiling(p*ordered.Length)-1,0,ordered.Length-1)];
            return(samples.Count,Percentile(.50),Percentile(.95),streams.Length*(cycles-1)/elapsed.Elapsed.TotalSeconds);
        }
        var oneStreamProfile=await Profile(new[]{"shared"});
        var threeStreamProfile=await Profile(new[]{"shared","student/"+first.ToString("N"),"student/"+second.ToString("N")});
        Assert.Equal(8,oneStreamProfile.Count);Assert.Equal(24,threeStreamProfile.Count);
        Console.WriteLine($"INTERACTIVE_IDLE_POLL_PROFILE intervalMs=300 oneStream calls={oneStreamProfile.Count} callsPerSecond={oneStreamProfile.CallsPerSecond:F2} p50Ms={oneStreamProfile.P50Ms:F2} p95Ms={oneStreamProfile.P95Ms:F2}; threeStreams calls={threeStreamProfile.Count} callsPerSecond={threeStreamProfile.CallsPerSecond:F2} p50Ms={threeStreamProfile.P50Ms:F2} p95Ms={threeStreamProfile.P95Ms:F2}");
        var kitchenRound=Guid.NewGuid();
        var presentation=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=2,stream="shared",kind="object",
            target="planimetry:game-public",value=new{roundId=kitchenRound,nonce=1,cardId=0,turn=firstSlot,open=true,
                selected=(int?)null,attempted=Array.Empty<int>(),first=Array.Empty<int>(),mistakes=Array.Empty<int>()}};
        Assert.Equal(3,(await RtCall(t,"Submit",presentation)).GetProperty("result").GetProperty("revision").GetInt32());
        var privateAttempt=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=1,stream="personal",kind="object",
            target="planimetry:attempt:"+kitchenRound.ToString("D")+":1",value=new{roundId=kitchenRound,nonce=1,cardId=0,selected=2}};
        await Error(p2,"Submit",new{privateAttempt.protocolVersion,privateAttempt.operationId,baseRevision=0,privateAttempt.stream,privateAttempt.kind,privateAttempt.target,privateAttempt.value});
        Assert.Equal(2,(await RtCall(p1,"Submit",privateAttempt)).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.Equal(2,(await RtCall(p1,"Submit",privateAttempt)).GetProperty("result").GetProperty("revision").GetInt32());
        await Error(p1,"Submit",new{privateAttempt.protocolVersion,operationId=Guid.NewGuid(),baseRevision=2,privateAttempt.stream,privateAttempt.kind,privateAttempt.target,privateAttempt.value});
        Assert.Empty((await RtCall(p2,"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
        // Formula material: a closed round is projected once, not written to
        // the general test table; accepted attempts cannot reopen it.
        var formula=Guid.NewGuid();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=formula,materialId="ege-task17-planimetry-kitchen-v1",materialVersion=1,mode="shared",classKind="group",classId=group})).StatusCode);
        using var ft=await InteractiveConnect(host);using var fa=await InteractiveConnect(host);using var fb=await InteractiveConnect(host);
        await Join(ft,teacher,formula);var fslot=(await Join(fa,a,formula)).GetProperty("participantSlot").GetInt32();await Join(fb,b,formula);
        var fr=Guid.NewGuid();
        const int lastFormulaCardId=163;
        object Public(int revision,int nonce,int? card,bool finished,int[] order)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream="shared",kind="object",target="planimetry:game-public",
            value=new{roundId=fr,nonce,cardId=card,turn=fslot,open=true,finished,order,selected=(int?)null,attempted=Array.Empty<int>(),first=Array.Empty<int>(),mistakes=Array.Empty<int>()}};
        object Attempt(int revision,int nonce,int selected)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream="personal",kind="object",target="planimetry:attempt:"+fr.ToString("D")+":"+nonce,
            value=new{roundId=fr,nonce,cardId=lastFormulaCardId,selected}};
        var malformedPublic=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=0,stream="shared",kind="object",target="planimetry:game-public",
            value=new{roundId=fr,nonce=1,cardId=0,turn=fslot,open=true,finished=false,order=new[]{0,1,2,3},selected=1,attempted=Array.Empty<int>(),first=Array.Empty<int>(),mistakes=Array.Empty<int>()}};
        await Error(ft,"Submit",malformedPublic);
        var studentPublic=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=0,stream="shared",kind="object",target="planimetry:game-public",
            value=new{roundId=fr,nonce=1,cardId=0,turn=fslot,open=true,finished=false,order=new[]{0,1,2,3},selected=(int?)null,attempted=Array.Empty<int>(),first=Array.Empty<int>(),mistakes=Array.Empty<int>()}};
        await Error(fa,"Submit",studentPublic);
        var teacherPrivateGame=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=0,stream="shared",kind="object",target="planimetry:game",value=new{roundId=fr}};
        await Error(ft,"Submit",teacherPrivateGame);
        await Error(ft,"Submit",Public(0,1,lastFormulaCardId+1,false,[0,1,2,3]));
        Assert.Equal(1,(await RtCall(ft,"Submit",Public(0,1,lastFormulaCardId,false,[0,1,2,3]))).GetProperty("result").GetProperty("revision").GetInt32());
        await Error(ft,"Submit",Public(1,1,lastFormulaCardId,false,[1,0,2,3]));
        await Error(fb,"Submit",Attempt(0,1,1));
        var wrong=Attempt(0,1,1);
        Assert.Equal(1,(await RtCall(fa,"Submit",wrong)).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.Equal(1,(await RtCall(fa,"Submit",wrong)).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.Equal(2,(await RtCall(ft,"Submit",Public(1,2,lastFormulaCardId,false,[0,1,2,3]))).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.Equal(2,(await RtCall(fa,"Submit",Attempt(1,2,0))).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.Equal(3,(await RtCall(ft,"Submit",Public(2,2,null,true,[]))).GetProperty("result").GetProperty("revision").GetInt32());
        await Error(ft,"Submit",Public(3,3,0,false,[0,1,2,3]));
        await Error(fa,"Submit",Attempt(2,2,0));
        using var practiceContract=ReadTeacherContract();
        var practiceSchema=practiceContract.RootElement.GetProperty("paths").GetProperty(api+"/practice-results").GetProperty("get").GetProperty("responses").GetProperty("200").GetProperty("content").GetProperty("application/json").GetProperty("schema");
        var practiceDefinitions=practiceContract.RootElement.GetProperty("components").GetProperty("schemas");
        var feed=await client.GetFromJsonAsync<JsonElement>(api+"/practice-results");
        AssertContractValue(feed,practiceSchema,practiceDefinitions);
        Assert.True(feed.GetProperty("enabled").GetBoolean());
        var history=Assert.Single(feed.GetProperty("rows").EnumerateArray());
        Assert.Equal(formula,history.GetProperty("sessionId").GetGuid());
        Assert.Equal(first,history.GetProperty("membershipId").GetGuid());
        Assert.Equal(fr,history.GetProperty("roundId").GetGuid());
        Assert.Equal(0,history.GetProperty("percent").GetInt32());
        Assert.Equal(2,history.GetProperty("attemptCount").GetInt32());
        Assert.True(history.GetProperty("sessionCreatedAt").TryGetDateTime(out _));
        var repeat=await client.GetFromJsonAsync<JsonElement>(api+"/practice-results");
        Assert.Single(repeat.GetProperty("rows").EnumerateArray());
        var personalFormula=Guid.NewGuid();
        var personalRound=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=personalFormula,
            materialId="ege-task17-planimetry-kitchen-v1",materialVersion=1,mode="personal",classKind="group",classId=group,participantIds=new[]{first}})).StatusCode);
        using var personalFormulaSocket=await InteractiveConnect(host);await Join(personalFormulaSocket,a,personalFormula);
        var personalGame=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=0,stream="personal",kind="object",
            target="planimetry:game",value=new{roundId=personalRound,cardId=(int?)null,selected=(int?)null,order=Array.Empty<int>()}};
        Assert.Equal(1,(await RtCall(personalFormulaSocket,"Submit",personalGame)).GetProperty("result").GetProperty("revision").GetInt32());
        object PersonalCard(int id,int revision=1)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=revision,stream="personal",kind="object",
            target="planimetry:game",value=new{roundId=personalRound,cardId=id,selected=0,order=new[]{0,1,2,3}}};
        await Error(personalFormulaSocket,"Submit",PersonalCard(lastFormulaCardId+1));
        Assert.Equal(2,(await RtCall(personalFormulaSocket,"Submit",PersonalCard(lastFormulaCardId))).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.Equal(3,(await RtCall(personalFormulaSocket,"Submit",PersonalCard(0,2))).GetProperty("result").GetProperty("revision").GetInt32());
        var summary=await client.GetFromJsonAsync<JsonElement[]>(api+"/sessions/"+formula+"/formula-results");
        var score=Assert.Single(summary!);Assert.Equal(first,score.GetProperty("membershipId").GetGuid());
        Assert.Equal(2,score.GetProperty("attemptCount").GetInt32());Assert.Equal(1,score.GetProperty("answeredCount").GetInt32());
        Assert.Equal(0,score.GetProperty("correctCount").GetInt32());Assert.Equal(1,score.GetProperty("completedCount").GetInt32());Assert.Equal(0,score.GetProperty("percent").GetInt32());
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",b);
        Assert.Empty((await client.GetFromJsonAsync<JsonElement[]>(studentApi+"/"+formula+"/formula-results"))!);
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",foreign);
        Assert.Equal(HttpStatusCode.NotFound,(await client.GetAsync(api+"/sessions/"+formula+"/formula-results")).StatusCode);
        var foreignFeed=await client.GetFromJsonAsync<JsonElement>(api+"/practice-results");
        AssertContractValue(foreignFeed,practiceSchema,practiceDefinitions);
        Assert.Empty(foreignFeed.GetProperty("rows").EnumerateArray());
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",a);
        await Join(p1,a,led);await Error(p1,"Submit",obj);
        await Error(p2,"Join",b,personal);
        var personalJoin=await Join(p1,a,personal);
        Assert.Equal(1,personalJoin.GetProperty("participantSlot").GetInt32());
        Assert.Equal(1,personalJoin.GetProperty("participantCount").GetInt32());
        await Error(p1,"Submit",obj);await Error(p1,"Replay","shared",0);
        Assert.Equal(1,(await RtCall(p1,"Submit",answer)).GetProperty("result").GetProperty("revision").GetInt32());
        var batch=new[]{
            new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=1,stream="personal",kind="answer",target="question-2",value="second"},
            new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=2,stream="personal",kind="answer",target="question-3",value="third"}
        };
        var batchResult=(await RtCall(p1,"SubmitBatch",(object)batch)).GetProperty("result");
        Assert.Equal(new[]{2,3},batchResult.GetProperty("acks").EnumerateArray().Select(x=>x.GetProperty("revision").GetInt32()).ToArray());
        var retryBatch=(await RtCall(p1,"SubmitBatch",(object)batch)).GetProperty("result");
        Assert.Equal(new[]{2,3},retryBatch.GetProperty("acks").EnumerateArray().Select(x=>x.GetProperty("revision").GetInt32()).ToArray());
        Assert.Equal(3,(await RtCall(p1,"Replay","personal",0)).GetProperty("result").GetProperty("head").GetInt32());
        using var checkpointClient=await InteractiveConnect(host);await Join(checkpointClient,a,personal);
        for(var start=3;start<18;start+=5)
        {
            var writes=Enumerable.Range(start,5).Select(i=>new {protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=i,stream="personal",
                kind="answer",target="checkpoint-"+i,value="synthetic"}).ToArray();
            var reply=(await RtCall(checkpointClient,"SubmitBatch",(object)writes)).GetProperty("result");
            Assert.Equal(5,reply.GetProperty("acks").GetArrayLength());
        }
        var snapshot=(await RtCall(checkpointClient,"GetCheckpoint","personal")).GetProperty("result");
        Assert.Equal(18,snapshot.GetProperty("revision").GetInt32());
        Assert.Equal(Enumerable.Range(1,18).ToArray(),snapshot.GetProperty("events").EnumerateArray().Select(x=>x.GetProperty("revision").GetInt32()).ToArray());
        Assert.Equal(19,(await RtCall(checkpointClient,"Submit",new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=18,stream="personal",kind="answer",target="tail",value="synthetic"}))
            .GetProperty("result").GetProperty("revision").GetInt32());
        var tail=(await RtCall(checkpointClient,"Replay","personal",18)).GetProperty("result");
        Assert.Equal("tail",tail.GetProperty("events")[0].GetProperty("target").GetString());
        Assert.Equal(18,(await RtCall(checkpointClient,"GetCheckpoint","personal")).GetProperty("result").GetProperty("revision").GetInt32());
        await Error(checkpointClient,"GetCheckpoint","student/"+second.ToString("N"));
        // Synthetic isolated seed crosses the previous logical ceiling without
        // thousands of rate-limited network calls; the subsequent real hub
        // append must atomically archive the old prefix.
        var personalStream="student/"+first.ToString("N");
        await using(var archiveScope=factory.Services.CreateAsyncScope())
        {
            var db=archiveScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."InteractiveEvents"(workspace_id,session_id,stream,revision,actor,operation_id,kind,target,value,base_revision)
                SELECT {north.WorkspaceId},{personal},{personalStream},i,{first},gen_random_uuid(),'answer','seed-'||i,'"synthetic"'::jsonb,i-1
                FROM generate_series(20,4096) AS i;
                """);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."InteractiveStreams" SET revision=4096,bytes=bytes+4077*267
                WHERE workspace_id={north.WorkspaceId} AND session_id={personal} AND stream={personalStream}
                """);
        }
        using var archiveClient=await InteractiveConnect(host);await Join(archiveClient,a,personal);
        var longWrite=new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=4096,stream="personal",kind="answer",target="long-tail",value="synthetic"};
        Assert.Equal(4097,(await RtCall(archiveClient,"Submit",longWrite)).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.Equal(1,(await RtCall(archiveClient,"Submit",answer)).GetProperty("result").GetProperty("revision").GetInt32());
        var archivedBoundary=(await RtCall(archiveClient,"Replay","personal",3580)).GetProperty("result");
        Assert.Equal(4097,archivedBoundary.GetProperty("head").GetInt32());
        Assert.Equal(Enumerable.Range(3581,32).ToArray(),archivedBoundary.GetProperty("events").EnumerateArray().Select(x=>x.GetProperty("revision").GetInt32()).ToArray());
        var freshCheckpoint=(await RtCall(archiveClient,"GetCheckpoint","personal")).GetProperty("result");
        Assert.Equal(512,freshCheckpoint.GetProperty("revision").GetInt32());
        Assert.Equal(512,freshCheckpoint.GetProperty("events").GetArrayLength());
        await Join(t,teacher,personal);
        // A teacher may inspect the assigned student, not a different member
        // of the same class, an outsider, or a fabricated membership.
        Assert.Equal("private answer",(await RtCall(t,"Replay","student/"+first.ToString("N"),0))
            .GetProperty("result").GetProperty("events")[0].GetProperty("value").GetString());
        await Error(t,"Replay","student/"+second.ToString("N"),0);
        await Error(t,"Replay","student/"+outsider.ToString("N"),0);
        await Error(t,"Replay","student/"+Guid.NewGuid().ToString("N"),0);
        Assert.Equal(0,(await RtCall(t,"Replay","shared",0)).GetProperty("result").GetProperty("head").GetInt32());
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            (await db.TeacherGroupEnrollments.SingleAsync(x=>x.MembershipId==first&&x.GroupClassId==group)).IsApproved=false;
            await db.SaveChangesAsync();
        }
        await Error(p1,"Replay","personal",0);
    }

    private static async Task<WebSocket> InteractiveConnect(WebApplicationFactory<Program> host)
    {
        using var ct=new CancellationTokenSource(TimeSpan.FromSeconds(15));
        var client=host.Server.CreateWebSocketClient();
        client.ConfigureRequest=request=>request.Headers["Origin"]="https://tests.invalid";
        var socket=await client.ConnectAsync(new Uri("ws://localhost/hubs/interactives"),ct.Token);
        await RtSend(socket,new{protocol="json",version=1},ct.Token);
        Assert.False((await RtRead(socket,ct.Token)).TryGetProperty("error",out _));
        return socket;
    }
}
