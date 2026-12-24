using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    // Actual production HTTP registration with real scoped synthetic
    // credentials. No video room, egress fixture, consent collection, storage
    // or recording provider is started. Separate synthetic protocol tests
    // cover the future-safe consent ledger only.
    [Fact]
    public async Task Sa13RecordingCapabilityIsAuthoritativelyUnavailableWithoutAnyConsentOrMediaWrite()
    {
        var connection=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")
            ?? throw new InvalidOperationException("Disposable SA13 fixture database is required."));
        bool loopback=connection.Host is "127.0.0.1" or "localhost" or "::1";
        bool compose=connection.Host=="test-db"&&connection.Database=="platform_tests"&&connection.Username=="platform_tests";
        if((!loopback||connection.Database?.Contains("test",StringComparison.OrdinalIgnoreCase)!=true)&&!compose)
            throw new InvalidOperationException("SA13 recording capability test requires an isolated loopback or Compose fixture database.");
        using var lifetime=new CancellationTokenSource(TimeSpan.FromSeconds(90));var ct=lifetime.Token;
        await using(var scope=factory.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        using var host=factory.WithWebHostBuilder(builder=>builder.ConfigureAppConfiguration((_,config)=>
            config.AddInMemoryCollection(new Dictionary<string,string?>{["TeacherAssignments:ShadowEnabled"]="true"})));
        using var owner=host.CreateClient();using var foreign=host.CreateClient();using var staff=host.CreateClient();
        using var student=host.CreateClient();using var outsider=host.CreateClient();using var anonymous=host.CreateClient();
        // Production must never register the synthetic provider in DI.
        Assert.Null(host.Services.GetService<IRecordingFixtureProvider>());
        var tag=Guid.NewGuid().ToString("N")[..10];var slug="sa13-recording-cap-"+tag;var other="sa13-recording-other-"+tag;
        var (workspace,_)=await QuickTeacher(owner,slug);await QuickTeacher(foreign,other);
        Guid Claim(HttpClient c,string claim)=>Guid.Parse(new JwtSecurityTokenHandler().ReadJwtToken(
            c.DefaultRequestHeaders.Authorization!.Parameter!).Claims.Single(x=>x.Type==claim).Value);
        var ownerMembership=Claim(owner,"membership_id");var otherTeacher=Claim(foreign,"sub");var staffMembership=Guid.NewGuid();
        using var classResponse=await owner.PostAsJsonAsync("/api/v1/teacher/groups",
            new TeacherCreateGroupRequest(Guid.NewGuid(),"SA13 isolated group",Capacity:4,AutoApproveInvites:true),ct);
        Assert.Equal(HttpStatusCode.Created,classResponse.StatusCode);
        var classId=(await classResponse.Content.ReadFromJsonAsync<TeacherGroupClassView>(ct))!.Id;
        var invite=await QuickIssue(owner,$"/api/v1/teacher/groups/{classId:D}/invitation");
        async Task<Guid> Register(HttpClient c,string label)
        {
            using var joined=await c.PostAsJsonAsync(Quick+"register",new StudentSignupRequest(invite,label,label,Password,true),ct);
            Assert.Equal(HttpStatusCode.OK,joined.StatusCode);
            Assert.Equal("approved",(await joined.Content.ReadFromJsonAsync<JsonElement>(ct)).GetProperty("status").GetString());
            using var signed=await c.PostAsJsonAsync(LoginPath,new StudentLoginRequest(label,Password,true),ct);
            Assert.Equal(HttpStatusCode.OK,signed.StatusCode);
            var active=(await signed.Content.ReadFromJsonAsync<StudentSessionResponse>(ct))!;
            var jwt=new JwtSecurityTokenHandler().ReadJwtToken(active.AccessToken);
            Assert.Contains(jwt.Claims,x=>x.Type=="credential_stamp"&&x.Value.Length==64);
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",active.AccessToken);
            return Guid.Parse(Assert.Single(jwt.Claims,x=>x.Type=="membership_id").Value);
        }
        var attending=await Register(student,"recording-pupil-"+tag);await Register(outsider,"recording-other-pupil-"+tag);
        await SeedHistoryAsync(factory,workspace,[attending]);
        Guid lessonId;
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var lesson=await db.Lessons.SingleAsync(l=>l.WorkspaceId==workspace,ct);
            lessonId=lesson.Id;lesson.GroupClassId=classId;
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=staffMembership,WorkspaceId=workspace,TeacherUserId=otherTeacher,Role="teacher"});
            await db.SaveChangesAsync(ct);
            Assert.Equal(2,await db.TeacherGroupEnrollments.CountAsync(x=>x.GroupClassId==classId&&x.IsApproved,ct));
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({workspace},'restricted',1,{ownerMembership},now())
                """,ct);
        }
        using(var signed=await LoginAsync(staff,slug,other+"@example.invalid",Password))
        {
            Assert.Equal(HttpStatusCode.OK,signed.StatusCode);
            staff.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                (await signed.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);
        }
        string teacherPath=$"/api/v1/teacher/lessons/{lessonId:D}/recording-capability";
        string studentPath=$"/api/v1/lessons/{lessonId:D}/recording-capability";
        async Task Unavailable(HttpClient c,string path)
        {
            using var response=await c.GetAsync(path,ct);Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore==true);
            var result=await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:ct);
            Assert.Equal(4,result.EnumerateObject().Count());Assert.False(result.GetProperty("available").GetBoolean());
            Assert.Equal("recording_provider_unavailable",result.GetProperty("reason").GetString());
            Assert.Equal("unavailable",result.GetProperty("state").GetString());
            Assert.Equal("recording-consent-v1",result.GetProperty("policyVersion").GetString());
        }
        async Task NoNewRecords()
        {
            await using var scope=factory.Services.CreateAsyncScope();
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."RecordingConsentSessions" WHERE workspace_id={workspace}""").SingleAsync(ct));
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."RecordingConsentParticipants" WHERE workspace_id={workspace}""").SingleAsync(ct));
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."RecordingConsentEvents" WHERE workspace_id={workspace}""").SingleAsync(ct));
            Assert.Equal(0,await db.LessonRecordings.CountAsync(x=>x.WorkspaceId==workspace,ct));
        }
        await NoNewRecords();
        await Unavailable(owner,teacherPath);await Unavailable(student,studentPath);
        using(var denied=await anonymous.GetAsync(teacherPath,ct))Assert.Equal(HttpStatusCode.Unauthorized,denied.StatusCode);
        using(var denied=await student.GetAsync(teacherPath,ct))Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);
        using(var denied=await owner.GetAsync(studentPath,ct))Assert.Equal(HttpStatusCode.Forbidden,denied.StatusCode);
        using(var denied=await foreign.GetAsync(teacherPath,ct))Assert.Equal(HttpStatusCode.NotFound,denied.StatusCode);
        using(var denied=await outsider.GetAsync(studentPath,ct))Assert.Equal(HttpStatusCode.NotFound,denied.StatusCode);
        using(var denied=await staff.GetAsync(teacherPath,ct))Assert.Equal(HttpStatusCode.NotFound,denied.StatusCode);
        const string grantPath="/api/v1/teacher/workspace-access/class-assignments";var grant=Guid.NewGuid();
        using(var allowed=await owner.PostAsJsonAsync(grantPath,new{requestId=grant,teacherMembershipId=staffMembership,classKind="group",classId},ct))
            Assert.Equal(HttpStatusCode.Created,allowed.StatusCode);
        await Unavailable(staff,teacherPath);
        using(var revoke=await owner.PostAsync(grantPath+"/"+grant+"/revoke",null,ct))Assert.Equal(HttpStatusCode.NoContent,revoke.StatusCode);
        using(var denied=await staff.GetAsync(teacherPath,ct))Assert.Equal(HttpStatusCode.NotFound,denied.StatusCode);
        // No endpoint may collect consent or start a provider when unavailable.
        // Real GET-only capability rejects writes; unregistered prospective
        // paths never produce state. The existing external-link library is
        // intentionally NOT invoked with any write operation.
        using(var denied=await owner.PostAsJsonAsync(teacherPath,new{record=true,operationId=Guid.NewGuid()},ct))
            Assert.Equal(HttpStatusCode.MethodNotAllowed,denied.StatusCode);
        using(var denied=await student.PostAsJsonAsync(studentPath,new{consent=true,operationId=Guid.NewGuid()},ct))
            Assert.Equal(HttpStatusCode.MethodNotAllowed,denied.StatusCode);
        foreach(var path in new[]{$"/api/v1/teacher/lessons/{lessonId:D}/recording-consent",$"/api/v1/teacher/lessons/{lessonId:D}/recording/start"})
        {
            using var denied=await owner.PostAsJsonAsync(path,new{operationId=Guid.NewGuid()},ct);
            Assert.Equal(HttpStatusCode.NotFound,denied.StatusCode);
        }
        using(var denied=await student.PostAsJsonAsync($"/api/v1/lessons/{lessonId:D}/recording-consent",new{decision="accept",operationId=Guid.NewGuid()},ct))
            Assert.Equal(HttpStatusCode.NotFound,denied.StatusCode);
        // Historical completed lesson can observe the same unavailable status;
        // it does not gain a recording or enrollment side effect.
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var lesson=await db.Lessons.SingleAsync(l=>l.Id==lessonId,ct);
            lesson.CompletedAt=DateTimeOffset.UtcNow;await db.SaveChangesAsync(ct);
        }
        await Unavailable(owner,teacherPath);await Unavailable(student,studentPath);
        using(var list=await owner.GetAsync("/api/v1/teacher/recordings",ct))
        {Assert.Equal(HttpStatusCode.OK,list.StatusCode);Assert.Empty((await list.Content.ReadFromJsonAsync<JsonElement>(ct)).EnumerateArray());}
        using(var list=await student.GetAsync("/api/v1/recordings",ct))
        {Assert.Equal(HttpStatusCode.OK,list.StatusCode);Assert.Empty((await list.Content.ReadFromJsonAsync<JsonElement>(ct)).EnumerateArray());}
        await NoNewRecords();
    }
}
