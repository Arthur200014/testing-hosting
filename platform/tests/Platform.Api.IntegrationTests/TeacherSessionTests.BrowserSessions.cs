using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Configuration;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task BrowserTeacherSessionRestoresWithoutPasswordAndLogoutRevokesSavedCookie()
    {
        await ResetAsync(factory);
        var owner = await SeedAsync(factory, "persistent-owner", "persistent@example.invalid", "owner");
        using var client = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies=false });
        var login = await client.PostAsJsonAsync("/api/v1/teacher-sessions", new TeacherLoginRequest(
            "persistent-owner", "persistent@example.invalid", Password, Persistent:true));
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        var session = (await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!;
        var cookie = login.Headers.GetValues("Set-Cookie").Single();
        Assert.Contains("httponly", cookie.ToLowerInvariant());
        Assert.Contains("samesite=strict", cookie.ToLowerInvariant());
        Assert.Contains("expires=", cookie.ToLowerInvariant());
        Assert.True(session.ExpiresAt < DateTimeOffset.UtcNow.AddHours(1));
        var saved = cookie.Split(';')[0];
        client.DefaultRequestHeaders.Add("Cookie", saved);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/v1/teacher/me")).StatusCode);
        var restored = await client.GetAsync("/api/v1/teacher-sessions/current");
        Assert.Equal(HttpStatusCode.OK, restored.StatusCode);
        Assert.Equal("no-store", restored.Headers.CacheControl!.ToString());
        var reopened = (await restored.Content.ReadFromJsonAsync<TeacherLoginResponse>())!;
        Assert.Equal(session.TeacherId, reopened.TeacherId);
        Assert.Equal(session.WorkspaceId, reopened.WorkspaceId);
        client.DefaultRequestHeaders.Remove("Cookie");
        client.DefaultRequestHeaders.Add("Cookie", saved[..^8] + "tampered");
        Assert.Equal(HttpStatusCode.NoContent, (await client.GetAsync("/api/v1/teacher-sessions/current")).StatusCode);
        client.DefaultRequestHeaders.Remove("Cookie");
        client.DefaultRequestHeaders.Add("Cookie", saved);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", reopened.AccessToken);
        Assert.Equal(HttpStatusCode.NoContent, (await client.PostAsync("/api/v1/teacher-sessions/logout", null)).StatusCode);
        client.DefaultRequestHeaders.Authorization = null;
        Assert.Equal(HttpStatusCode.NoContent, (await client.GetAsync("/api/v1/teacher-sessions/current")).StatusCode);
    }

    [Fact]
    public async Task BrowserStudentSessionRestoresAndRejectsRotatedCode()
    {
        await ResetAsync(factory);
        var owner = await SeedAsync(factory, "persistent-pupil", "persistent-pupil@example.invalid", "owner");
        await SeedStudentAsync(factory, owner.WorkspaceId, "Seed program", true);
        using var client = factory.CreateClient(new WebApplicationFactoryClientOptions {HandleCookies=false});
        var login = await LoginAsync(client, "persistent-pupil", "persistent-pupil@example.invalid", Password);
        var teacher = (await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!;
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", teacher.AccessToken);
        Guid program;
        await using (var scope = factory.Services.CreateAsyncScope())
            program = await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Programs.Where(x => x.WorkspaceId == owner.WorkspaceId).Select(x => x.Id).FirstAsync();
        var created = await client.PostAsJsonAsync("/api/v1/teacher/students", new {requestId=Guid.NewGuid(),programId=program,studentName="Persistent browser pupil"});
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var pupil = await created.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        client.DefaultRequestHeaders.Authorization = null;
        var exchange = await client.PostAsJsonAsync("/api/v1/student-sessions", new {workspace="persistent-pupil",code=pupil.GetProperty("inviteCode").GetString(),persistent=true});
        Assert.Equal(HttpStatusCode.OK, exchange.StatusCode);
        var cookie = exchange.Headers.GetValues("Set-Cookie").Single().Split(';')[0];
        client.DefaultRequestHeaders.Add("Cookie", cookie);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/student-sessions/current")).StatusCode);
        client.DefaultRequestHeaders.Add("Sec-Fetch-Site", "same-origin");
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync("/api/v1/student-sessions/logout",null)).StatusCode);
        client.DefaultRequestHeaders.Remove("Sec-Fetch-Site");
        Assert.Equal(HttpStatusCode.NoContent, (await client.GetAsync("/api/v1/student-sessions/current")).StatusCode);
        var renewed = await client.PostAsJsonAsync("/api/v1/student-sessions", new {workspace="persistent-pupil",code=pupil.GetProperty("inviteCode").GetString(),persistent=true});
        Assert.Equal(HttpStatusCode.OK, renewed.StatusCode);
        client.DefaultRequestHeaders.Remove("Cookie");
        client.DefaultRequestHeaders.Add("Cookie", renewed.Headers.GetValues("Set-Cookie").Single().Split(';')[0]);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/student-sessions/current")).StatusCode);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var membership = await db.WorkspaceStudentMemberships.SingleAsync(x => x.Id == pupil.GetProperty("membershipId").GetGuid());
            membership.CodeHash = System.Security.Cryptography.SHA256.HashData(Guid.NewGuid().ToByteArray());
            await db.SaveChangesAsync();
        }
        Assert.Equal(HttpStatusCode.NoContent, (await client.GetAsync("/api/v1/student-sessions/current")).StatusCode);
    }
    [Fact]
    public async Task BrowserStudentBoundAccessRevokesHttpBoardAndInteractiveWithoutBreakingOtherSessions()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"bound-pupil","bound-pupil@example.invalid","owner");
        var memberId=await SeedStudentAsync(factory,owner.WorkspaceId,"Bound synthetic pupil",true);
        var classId=Guid.NewGuid();
        const string code="BOUND-PUPIL-2026";
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==memberId);
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace("bound-pupil",out var slug));
            Assert.True(hasher.TryNormalizeCode(code,out var normalized));
            member.CodeHash=hasher.Hash(slug,normalized);
            db.TeacherClasses.Add(new TestingHosting.Platform.Classes.TeacherClass {
                Id=classId,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),StudentMembershipId=memberId,
                StudentId=member.StudentId,Title="Bound class"
            });
            await db.SaveChangesAsync();
        }
        using var host=BoardHost("IntegrationTests","").WithWebHostBuilder(builder=>
            builder.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(new Dictionary<string,string?>{
                ["InteractiveLessons:Enabled"]="true"
            })));
        using var client=host.CreateClient(new WebApplicationFactoryClientOptions{HandleCookies=false});
        var login=await LoginAsync(client,"bound-pupil","bound-pupil@example.invalid",Password);
        Assert.Equal(HttpStatusCode.OK,login.StatusCode);
        var teacher=(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!;
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",teacher.AccessToken);
        var sessionId=Guid.NewGuid();
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync("/api/v1/teacher/interactive-lessons/sessions",new{
            requestId=sessionId,materialId="ege-task17-planimetry-kitchen-v1",materialVersion=1,
            mode="personal",classKind="individual",classId,participantIds=new[]{memberId}
        })).StatusCode);
        client.DefaultRequestHeaders.Authorization=null;
        async Task<(string Token,string Cookie)> SignIn(bool persistent)
        {
            var response=await client.PostAsJsonAsync("/api/v1/student-sessions",new{workspace="bound-pupil",code,persistent});
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            var token=(await response.Content.ReadFromJsonAsync<TestingHosting.Platform.StudentSessions.StudentSessionResponse>())!.AccessToken;
            return (token,persistent?response.Headers.GetValues("Set-Cookie").Single().Split(';')[0]:"");
        }
        var first=await SignIn(true);
        var second=await SignIn(true);
        var direct=await SignIn(false);
        void Use(string token)=>client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
        const string homework="/api/v1/homework/native/assignments";
        async Task Expect(string token,HttpStatusCode status)
        {
            Use(token);
            Assert.Equal(status,(await client.GetAsync(homework)).StatusCode);
        }
        await Expect(first.Token,HttpStatusCode.OK);
        await Expect(second.Token,HttpStatusCode.OK);
        await Expect(direct.Token,HttpStatusCode.OK);
        Use(first.Token);
        var permitResponse=await client.PostAsync("/api/v1/student/board-prototype/classes/individual/"+classId+"/permit",null);
        Assert.Equal(HttpStatusCode.OK,permitResponse.StatusCode);
        var permit=(await permitResponse.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("token").GetString();
        var access="/api/v1/board-prototype/access";
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsJsonAsync(access,new{token=permit})).StatusCode);
        using var socket=await InteractiveConnect(host);
        Assert.True((await RtCall(socket,"Join",first.Token,sessionId)).TryGetProperty("result",out _));
        Assert.True((await RtCall(socket,"Replay","personal",0)).TryGetProperty("result",out _));
        client.DefaultRequestHeaders.Add("Cookie",first.Cookie);
        var restore=await client.GetAsync("/api/v1/student-sessions/current");
        Assert.Equal(HttpStatusCode.OK,restore.StatusCode);
        var renewed=(await restore.Content.ReadFromJsonAsync<TestingHosting.Platform.StudentSessions.StudentSessionResponse>())!.AccessToken;
        await Expect(renewed,HttpStatusCode.OK);
        client.DefaultRequestHeaders.Add("Sec-Fetch-Site", "same-origin");
        Assert.Equal(HttpStatusCode.NoContent,(await client.PostAsync("/api/v1/student-sessions/logout",null)).StatusCode);
        client.DefaultRequestHeaders.Remove("Sec-Fetch-Site");
        Assert.Equal(HttpStatusCode.NoContent,(await client.GetAsync("/api/v1/student-sessions/current")).StatusCode);
        client.DefaultRequestHeaders.Remove("Cookie");
        await Expect(first.Token,HttpStatusCode.Forbidden);
        await Expect(renewed,HttpStatusCode.Forbidden);
        Assert.Equal(HttpStatusCode.NotFound,(await client.PostAsJsonAsync(access,new{token=permit})).StatusCode);
        Assert.True((await RtCall(socket,"Replay","personal",0)).TryGetProperty("error",out _));
        await Expect(second.Token,HttpStatusCode.OK);
        await Expect(direct.Token,HttpStatusCode.OK);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==memberId);
            member.CodeHash=System.Security.Cryptography.SHA256.HashData(Guid.NewGuid().ToByteArray());
            await db.SaveChangesAsync();
        }
        await Expect(second.Token,HttpStatusCode.Forbidden);
        client.DefaultRequestHeaders.Add("Cookie",second.Cookie);
        Assert.Equal(HttpStatusCode.NoContent,(await client.GetAsync("/api/v1/student-sessions/current")).StatusCode);
    }

    [Fact]
    public async Task BrowserStudentCookieLogoutRequiresSameOriginAndPreservesDeniedSessions()
    {
        await ResetAsync(factory);
        var owner = await SeedAsync(factory,"csrf-pupil","csrf-pupil@example.invalid","owner");
        var pupil = await SeedStudentAsync(factory,owner.WorkspaceId,"Synthetic CSRF pupil",true);
        const string code = "CSRF-PUPIL-2026";
        await using(var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member = await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
            var hasher = scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace("csrf-pupil",out var slug));
            Assert.True(hasher.TryNormalizeCode(code,out var normalized));
            member.CodeHash = hasher.Hash(slug,normalized);
            await db.SaveChangesAsync();
        }

        using var host = factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["Cors:AllowedOrigins:0"]="https://localhost"})));
        using var tls = host.CreateClient(new WebApplicationFactoryClientOptions{
            HandleCookies=false,BaseAddress=new Uri("https://localhost")});
        using var proxy = host.CreateClient(new WebApplicationFactoryClientOptions{
            HandleCookies=false,BaseAddress=new Uri("http://localhost")});

        async Task<(string Cookie,string Token)> Login()
        {
            using var response = await tls.PostAsJsonAsync("/api/v1/student-sessions",
                new{workspace="csrf-pupil",code,persistent=true});
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            return (response.Headers.GetValues("Set-Cookie").Single().Split(';')[0],
                (await response.Content.ReadFromJsonAsync<TestingHosting.Platform.StudentSessions.StudentSessionResponse>())!.AccessToken);
        }
        async Task AssertSession((string Cookie,string Token) session,bool active)
        {
            using var restore = new HttpRequestMessage(HttpMethod.Get,"/api/v1/student-sessions/current");
            restore.Headers.Add("Cookie",session.Cookie);
            using var restored = await tls.SendAsync(restore);
            Assert.Equal(active?HttpStatusCode.OK:HttpStatusCode.NoContent,restored.StatusCode);
            using var request = new HttpRequestMessage(HttpMethod.Get,"/api/v1/homework/native/assignments");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer",session.Token);
            using var response = await tls.SendAsync(request);
            Assert.Equal(active?HttpStatusCode.OK:HttpStatusCode.Forbidden,response.StatusCode);
        }
        async Task Logout(HttpClient client,string cookie,string[]? origins,string[]? sites,HttpStatusCode expected,bool forwarded=false)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post,"/api/v1/student-sessions/logout");
            request.Headers.Add("Cookie",cookie);
            if(origins is not null) Assert.True(request.Headers.TryAddWithoutValidation("Origin",origins));
            if(sites is not null) Assert.True(request.Headers.TryAddWithoutValidation("Sec-Fetch-Site",sites));
            if(forwarded)
            {
                request.Headers.Add("X-Forwarded-Host","foreign.invalid");
                request.Headers.Add("X-Forwarded-Proto","https");
            }
            using var response = await client.SendAsync(request);
            Assert.Equal(expected,response.StatusCode);
            Assert.Equal(expected==HttpStatusCode.NoContent,response.Headers.Contains("Set-Cookie"));
        }

        var first = await Login();
        var other = await Login();
        // Denied cross-site, same-site sibling, opaque, malformed, missing,
        // conflicting and spoofed proxy headers must not invalidate either credential.
        var probes = new (string[]? Origins,string[]? Sites,bool Forwarded)[]
        {
            (["https://foreign.invalid"],["cross-site"],false),
            (["https://sibling.localhost"],["same-site"],false),
            (["https://sibling.localhost"],null,false),
            (["https://localhost"],["same-site"],false),
            (["null"],["same-origin"],false),
            (["https://localhost/path"],["same-origin"],false),
            (["http://localhost"],["same-origin"],false),
            (["https://localhost:444"],["same-origin"],false),
            (["https://localhost","https://foreign.invalid"],["same-origin"],false),
            (["https://localhost"],["same-origin","cross-site"],false),
            (null,null,false),
            (null,["none"],false),
            (["https://foreign.invalid"],["same-origin"],true)
        };
        foreach(var probe in probes)
        {
            await Logout(tls,first.Cookie,probe.Origins,probe.Sites,HttpStatusCode.Forbidden,probe.Forwarded);
            await AssertSession(first,true);
        }
        await Logout(proxy,first.Cookie,["https://foreign.invalid"],["same-origin"],HttpStatusCode.Forbidden,true);
        await AssertSession(first,true);

        // A genuine external HTTPS origin is compatible with TLS termination.
        await Logout(proxy,first.Cookie,["https://localhost"],["same-origin"],HttpStatusCode.NoContent);
        await AssertSession(first,false);
        await AssertSession(other,true);

        // Origin-only clients and same-origin Fetch Metadata-only clients remain usable.
        await Logout(tls,other.Cookie,["https://localhost"],null,HttpStatusCode.NoContent);
        await AssertSession(other,false);
        var third = await Login();
        await Logout(tls,third.Cookie,null,["same-origin"],HttpStatusCode.NoContent);
        await AssertSession(third,false);
    }


}
