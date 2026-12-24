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
    public async Task InteractiveLessonsSpongeEightApprovedSeatsAndNoScoreWriter()
    {
        await ResetAsync(factory);
        const string slug="interactive-sponge";
        var owner=await SeedAsync(factory,slug,"interactive-sponge@example.invalid","owner");
        var ids=new Guid[9];for(var i=0;i<ids.Length;i++)ids[i]=await SeedStudentAsync(factory,owner.WorkspaceId,"Synthetic Sponge "+i,true);
        var group=Guid.NewGuid();var codes=Enumerable.Range(0,9).Select(i=>$"SPONGE-LEARNER-{i:D2}-2026").ToArray();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(slug,out var workspace));
            db.TeacherGroupClasses.Add(new TeacherGroupClass{Id=group,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),Title="Synthetic eight-seat group"});
            for(var i=0;i<ids.Length;i++){
                var member=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==ids[i]);
                Assert.True(hasher.TryNormalizeCode(codes[i],out var normalized));member.CodeHash=hasher.Hash(workspace,normalized);
                db.TeacherGroupEnrollments.Add(new TeacherGroupEnrollment{Id=Guid.NewGuid(),WorkspaceId=owner.WorkspaceId,GroupClassId=group,MembershipId=member.Id,StudentId=member.StudentId});
            }
            await db.SaveChangesAsync();
        }
        using var host=factory.WithWebHostBuilder(builder=>builder.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(new Dictionary<string,string?>{["InteractiveLessons:Enabled"]="true"})));
        using var client=host.CreateClient();
        var teacher=(await (await LoginAsync(client,slug,"interactive-sponge@example.invalid",Password)).Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        var tokens=new string[9];for(var i=0;i<9;i++)tokens[i]=(await (await client.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=slug,code=codes[i]})).Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken;
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher);
        const string api="/api/v1/teacher/interactive-lessons";
        const string material="ege9-spongebob-guide-current-v1";
        var catalog=await client.GetFromJsonAsync<JsonElement[]>(api+"/catalog");Assert.Equal("EGA/9/gaid.html",Assert.Single(catalog!,x=>x.GetProperty("id").GetString()==material).GetProperty("path").GetString());
        var room=Guid.NewGuid();var led=Guid.NewGuid();
        foreach(var (id,mode) in new[]{(room,"shared"),(led,"teacher-led")})
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=id,materialId=material,materialVersion=1,mode,classKind="group",classId=group,participantIds=ids.Take(8).ToArray()})).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=Guid.NewGuid(),materialId=material,materialVersion=1,mode="shared",classKind="group",classId=group,participantIds=ids})).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await client.PostAsJsonAsync(api+"/sessions",new{requestId=Guid.NewGuid(),materialId="ege-task16-finance-worksheets-v1",materialVersion=1,mode="shared",classKind="group",classId=group,participantIds=ids.Take(3).ToArray()})).StatusCode);
        await using var verify=host.Services.CreateAsyncScope();var store=verify.ServiceProvider.GetRequiredService<PlatformDbContext>();var attempts=await store.TestAttempts.CountAsync();
        using var t=await InteractiveConnect(host);using var outsider=await InteractiveConnect(host);
        async Task<JsonElement> Join(WebSocket s,string token,Guid id)=>(await RtCall(s,"Join",token,id)).GetProperty("result").GetProperty("session");
        async Task Reject(WebSocket s,string method,params object[] args)=>Assert.True((await RtCall(s,method,args)).TryGetProperty("error",out _));
        Assert.Equal(8,(await Join(t,teacher,room)).GetProperty("participantCount").GetInt32());await Reject(outsider,"Join",tokens[8],room);
        var sockets=new List<WebSocket>();var slots=new List<int>();var targets=new List<string>();
        object Ink(int rev,string stream,string target,object v)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=rev,stream,kind="ink",target,value=v};
        object Mark()=>new{epoch=0,rev=1,anchor="pad-korni",color="#e53935",width=6,done=false,points=new[]{new[]{10,20},new[]{30,40}}};
        object Clear(int rev,string stream)=>new{protocolVersion=1,operationId=Guid.NewGuid(),baseRevision=rev,stream,kind="object",target="sponge-guide:action",value=new{type="clearBoard"}};
        try
        {
            for(var i=0;i<8;i++){
                var sock=await InteractiveConnect(host);sockets.Add(sock);var joined=await Join(sock,tokens[i],room);var seat=joined.GetProperty("participantSlot").GetInt32();slots.Add(seat);Assert.Equal(8,joined.GetProperty("participantCount").GetInt32());
                var target=$"sponge-guide:stroke:{seat}:{Guid.NewGuid():D}";targets.Add(target);
                Assert.Equal(i+1,(await RtCall(sock,"Submit",Ink(i,"shared",target,Mark()))).GetProperty("result").GetProperty("revision").GetInt32());
                await Reject(sock,"Submit",Ink(i+1,"shared",$"sponge-guide:stroke:{seat%8+1}:{Guid.NewGuid():D}",Mark()));
                await Reject(sock,"Submit",Clear(i+1,"shared"));
            }
            Assert.Equal(Enumerable.Range(1,8).ToArray(),slots.Order().ToArray());
            Assert.Equal(8,(await RtCall(t,"Replay","shared",0)).GetProperty("result").GetProperty("events").GetArrayLength());
            var eighth=slots.IndexOf(8);var privateTarget=$"sponge-guide:stroke:8:{Guid.NewGuid():D}";
            Assert.Equal(1,(await RtCall(sockets[eighth],"Submit",Ink(0,"personal",privateTarget,Mark()))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Empty((await RtCall(sockets[(eighth+1)%8],"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
            Assert.Single((await RtCall(t,"Replay","student/"+ids[eighth].ToString("N"),0)).GetProperty("result").GetProperty("events").EnumerateArray());
            await Reject(t,"Submit",Ink(8,"shared",$"sponge-guide:stroke:9:{Guid.NewGuid():D}",new{epoch=0,rev=2,deleted=true}));
            Assert.Equal(9,(await RtCall(t,"Submit",Ink(8,"shared",targets[eighth],new{epoch=0,rev=2,deleted=true}))).GetProperty("result").GetProperty("revision").GetInt32());
            Assert.Equal(10,(await RtCall(t,"Submit",Clear(9,"shared"))).GetProperty("result").GetProperty("revision").GetInt32());
            using var restored=await InteractiveConnect(host);await Join(restored,tokens[eighth],room);
            Assert.Single((await RtCall(restored,"Replay","personal",0)).GetProperty("result").GetProperty("events").EnumerateArray());
            await Join(restored,tokens[eighth],led);await Reject(restored,"Submit",Ink(0,"shared",privateTarget,Mark()));
            Assert.Equal(1,(await RtCall(restored,"Submit",Ink(0,"personal",privateTarget,Mark()))).GetProperty("result").GetProperty("revision").GetInt32());
        }finally{foreach(var sock in sockets)sock.Dispose();}
        Assert.Equal(attempts,await store.TestAttempts.CountAsync());
    }
}
