using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Routing;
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
    public async Task RestrictedCredentialBoundariesRejectCrossUseOfRealCredentials()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"credential-north","credential-north@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"Synthetic credential pupil",true);
        var classId=Guid.NewGuid();
        const string pupilCode="CREDENTIAL-PUPIL-2026";
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace("credential-north",out var slug));
            Assert.True(hasher.TryNormalizeCode(pupilCode,out var normalized));
            member.CodeHash=hasher.Hash(slug,normalized);
            db.TeacherClasses.Add(new TeacherClass{Id=classId,WorkspaceId=owner.WorkspaceId,
                StudentMembershipId=pupil,StudentId=member.StudentId,Title="Synthetic credential class",RequestId=Guid.NewGuid()});
            await db.SaveChangesAsync();
        }
        using var host=SignalRHost();
        using var client=host.CreateClient(new WebApplicationFactoryClientOptions{
            HandleCookies=false,BaseAddress=new Uri("https://localhost")});
        using var login=await client.PostAsJsonAsync("/api/v1/teacher-sessions",new TeacherLoginRequest(
            "credential-north","credential-north@example.invalid",Password,Persistent:true));
        Assert.Equal(HttpStatusCode.OK,login.StatusCode);
        var jwt=(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        var teacherCookieHeader=login.Headers.GetValues("Set-Cookie").Single();
        Assert.Contains("secure",teacherCookieHeader,StringComparison.OrdinalIgnoreCase);
        Assert.Contains("httponly",teacherCookieHeader,StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict",teacherCookieHeader,StringComparison.OrdinalIgnoreCase);
        var teacherCookie=teacherCookieHeader.Split(';')[0].Split('=',2)[1];
        using var pupilLogin=await client.PostAsJsonAsync("/api/v1/student-sessions",
            new{workspace="credential-north",code=pupilCode,persistent=true});
        Assert.Equal(HttpStatusCode.OK,pupilLogin.StatusCode);
        var pupilJwt=(await pupilLogin.Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken;
        var pupilCookie=pupilLogin.Headers.GetValues("Set-Cookie").Single().Split(';')[0].Split('=',2)[1];

        string RandomKey()=>Guid.NewGuid().ToString("N")+Guid.NewGuid().ToString("N");
        var invitationCode=RandomKey();
        var representativeKey=RandomKey();
        var invitation=Guid.NewGuid();
        client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",jwt);
        using var issued=await client.PostAsJsonAsync("/api/v1/teacher/class-representatives/individual/"+classId,
            new{requestId=invitation,membershipId=pupil,name="Synthetic representative",code=invitationCode});
        Assert.Equal(HttpStatusCode.Created,issued.StatusCode);
        using var permitResponse=await client.PostAsync("/api/v1/teacher/board-prototype/classes/individual/"+classId+"/permit",null);
        Assert.Equal(HttpStatusCode.OK,permitResponse.StatusCode);
        var permit=(await permitResponse.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString()!;
        client.DefaultRequestHeaders.Authorization=null;
        using var accepted=await client.PostAsJsonAsync("/api/v1/representative/accept",new{code=invitationCode,sessionKey=representativeKey});
        Assert.Equal(HttpStatusCode.NoContent,accepted.StatusCode);

        async Task ExpectBearer(string path,string token,HttpStatusCode expected)
        {
            using var request=new HttpRequestMessage(HttpMethod.Get,path);
            request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token);
            using var response=await client.SendAsync(request);
            Assert.True(response.StatusCode==expected,$"{path}: expected {expected}, got {response.StatusCode}");
        }
        async Task ExpectCookie(string role,string token,HttpStatusCode expected)
        {
            using var request=new HttpRequestMessage(HttpMethod.Get,$"/api/v1/{role}-sessions/current");
            request.Headers.Add("Cookie",$"tas_{role}_session={token}");
            using var response=await client.SendAsync(request);
            Assert.True(response.StatusCode==expected,$"{role} restore: expected {expected}, got {response.StatusCode}");
        }
        async Task ExpectPermit(string token,HttpStatusCode expected)
        {
            using var response=await client.PostAsJsonAsync("/api/v1/board-prototype/access",new{token});
            Assert.Equal(expected,response.StatusCode);
        }
        const string teacherMe="/api/v1/teacher/me",studentWork="/api/v1/homework/native/assignments",representative="/api/v1/representative/session";
        await ExpectBearer(teacherMe,jwt,HttpStatusCode.OK);
        await ExpectBearer(studentWork,pupilJwt,HttpStatusCode.OK);
        await ExpectBearer(teacherMe,pupilJwt,HttpStatusCode.Forbidden);
        await ExpectBearer(studentWork,jwt,HttpStatusCode.Forbidden);
        await ExpectCookie("teacher",teacherCookie,HttpStatusCode.OK);
        await ExpectCookie("student",pupilCookie,HttpStatusCode.OK);
        await ExpectBearer(representative,representativeKey,HttpStatusCode.OK);
        await ExpectPermit(permit,HttpStatusCode.NoContent);

        foreach(var wrong in new[]{teacherCookie,pupilCookie,representativeKey,invitationCode,permit})
        {
            await ExpectBearer(teacherMe,wrong,HttpStatusCode.Unauthorized);
            await ExpectBearer(studentWork,wrong,HttpStatusCode.Unauthorized);
        }
        foreach(var wrong in new[]{jwt,pupilJwt,pupilCookie,representativeKey,invitationCode,permit})
            await ExpectCookie("teacher",wrong,HttpStatusCode.NoContent);
        foreach(var wrong in new[]{jwt,pupilJwt,teacherCookie,representativeKey,invitationCode,permit})
            await ExpectCookie("student",wrong,HttpStatusCode.NoContent);
        foreach(var wrong in new[]{jwt,pupilJwt,teacherCookie,pupilCookie,invitationCode,permit})
            await ExpectBearer(representative,wrong,HttpStatusCode.Unauthorized);
        foreach(var wrong in new[]{jwt,pupilJwt,teacherCookie,pupilCookie,invitationCode,representativeKey})
            await ExpectPermit(wrong,HttpStatusCode.NotFound);

        // Negative probes did not revoke or consume another credential.
        await ExpectCookie("teacher",teacherCookie,HttpStatusCode.OK);
        await ExpectCookie("student",pupilCookie,HttpStatusCode.OK);
        await ExpectBearer(representative,representativeKey,HttpStatusCode.OK);
        await ExpectPermit(permit,HttpStatusCode.NoContent);
    }

    [Fact]
    public async Task RestrictedCredentialBoundariesHostedPrefixAndOrigins()
    {
        using var baseHost=SignalRHost();
        using var host=baseHost.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["BoardSignalR:HostedContractTest"]="true",
                ["BoardPrototype:HostedOrigin"]="http://127.0.0.1:18081",
                ["InteractiveLessons:Enabled"]="true"})));
        const string origin="http://127.0.0.1:18081";
        using var client=host.CreateClient(new WebApplicationFactoryClientOptions{BaseAddress=new Uri(origin),HandleCookies=false});
        var endpoints=host.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>().ToArray();
        string PathOf(RouteEndpoint endpoint)=>"/"+(endpoint.RoutePattern.RawText??"").Trim('/');
        var boardEndpoints=endpoints.Where(e=>PathOf(e).StartsWith("/board-pilot/api/v1/",StringComparison.Ordinal)).ToArray();
        Assert.NotEmpty(boardEndpoints);
        Assert.DoesNotContain(endpoints,e=>PathOf(e).StartsWith("/api/v1/teacher/board-prototype",StringComparison.Ordinal));
        Assert.DoesNotContain(endpoints,e=>PathOf(e).StartsWith("/api/v1/student/board-prototype",StringComparison.Ordinal));
        Assert.DoesNotContain(endpoints,e=>PathOf(e).StartsWith("/hubs/board-rt01",StringComparison.Ordinal));
        Assert.Contains(endpoints,e=>PathOf(e)=="/board-pilot/hubs/board/negotiate");
        Assert.Contains(endpoints,e=>PathOf(e)=="/board-pilot/cabinet/{**asset}");
        Assert.Contains(endpoints,e=>PathOf(e)=="/board-pilot/board/{**asset}");
        foreach(var endpoint in boardEndpoints)
        {
            var path=PathOf(endpoint);
            var role=path.StartsWith("/board-pilot/api/v1/teacher/",StringComparison.Ordinal)?"teacher":"student";
            Assert.Contains(endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>(),a=>a.Policy==role);
            Assert.Null(endpoint.Metadata.GetMetadata<IAllowAnonymous>());
            var url=Regex.Replace(path,@"\{([^}]+)\}",m=>m.Groups[1].Value.EndsWith(":guid",StringComparison.Ordinal)
                ?Guid.NewGuid().ToString():"individual");
            foreach(var method in endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()!.HttpMethods)
            {
                using var request=new HttpRequestMessage(new HttpMethod(method),url);
                using var response=await client.SendAsync(request);
                Assert.True(response.StatusCode==HttpStatusCode.Unauthorized,$"{method} {path}: {response.StatusCode}");
            }
        }
        foreach(var path in new[]{"/board-pilot/cabinet/package.json","/board-pilot/cabinet/secret.env",
            "/board-pilot/board/package.json","/board-pilot/board/private.env",
            "/board-pilot/board/node_modules/package.json","/board-pilot/socket.io/?EIO=4&transport=polling"})
        {
            using var response=await client.GetAsync(path);
            Assert.Equal(HttpStatusCode.NotFound,response.StatusCode);
        }
        using var oldAccess=await client.PostAsJsonAsync("/api/v1/board-prototype/access",new{token="invalid"});
        Assert.Equal(HttpStatusCode.NotFound,oldAccess.StatusCode);
        async Task ExpectOrigin(string path,string? header,HttpStatusCode expected,string? hostHeader=null)
        {
            using var request=new HttpRequestMessage(HttpMethod.Post,path+"?negotiateVersion=1");
            if(header is not null)request.Headers.Add("Origin",header);
            if(hostHeader is not null)request.Headers.Host=hostHeader;
            using var response=await client.SendAsync(request);
            Assert.True(response.StatusCode==expected,$"{path}: expected {expected}, got {response.StatusCode}");
        }
        const string boardHub="/board-pilot/hubs/board/negotiate",interactiveHub="/hubs/interactives/negotiate";
        foreach(var invalid in new string?[]{null,"https://foreign.invalid",origin+".invalid"})
            await ExpectOrigin(boardHub,invalid,HttpStatusCode.Forbidden);
        await ExpectOrigin(boardHub,origin,HttpStatusCode.OK);
        await ExpectOrigin(boardHub,origin,HttpStatusCode.NotFound,"foreign.invalid");
        foreach(var invalid in new string?[]{null,"https://foreign.invalid"})
            await ExpectOrigin(interactiveHub,invalid,HttpStatusCode.Forbidden);
        await ExpectOrigin(interactiveHub,"https://tests.invalid",HttpStatusCode.OK);
        // Negotiation has no room data; the existing hub E2E proves Join/replay/write authorization.
    }
}
