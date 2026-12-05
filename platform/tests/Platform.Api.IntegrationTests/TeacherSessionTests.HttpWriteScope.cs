using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.TestAttempts;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    private static void RequireHttpWriteTestDatabase()
    {
        var c=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
        Assert.Equal("platform_tests",c.Database);Assert.Equal("platform_tests",c.Username);
        Assert.Contains(c.Host,new[]{"test-db","localhost","127.0.0.1","::1"});
    }

    private static Guid SessionId(string jwt)=>Guid.Parse(new JwtSecurityTokenHandler().ReadJwtToken(jwt)
        .Claims.Single(c=>c.Type=="jti").Value);

    private static async Task<bool> WaitHttpBlocker(PlatformDbContext observer,int pid,string pattern,Task pending)
    {
        for(var i=0;i<200&&!pending.IsCompleted;i++)
        {
            if(await observer.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM pg_stat_activity a
                    WHERE a.wait_event_type='Lock' AND {pid}=ANY(pg_blocking_pids(a.pid))
                    AND a.query LIKE {pattern}) AS "Value"
                """).SingleAsync())return true;
            await Task.Delay(50);
        }
        return false;
    }

    private async Task RevokeBeforeHttpWrite(Guid session,bool student,Func<Task<HttpResponseMessage>> send,HttpStatusCode denied)
    {
        await using var b=factory.Services.CreateAsyncScope();
        await using var o=factory.Services.CreateAsyncScope();
        var blocker=b.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var observer=o.ServiceProvider.GetRequiredService<PlatformDbContext>();
        await using var tx=await blocker.Database.BeginTransactionAsync();
        var pid=await blocker.Database.SqlQueryRaw<int>("SELECT pg_backend_pid() AS \"Value\"").SingleAsync();
        // Simulate the real revoke UPDATE but hold its transaction until a
        // competing authenticated request actually reaches the session row.
        var now=DateTimeOffset.UtcNow;
        var count=student
            ?await blocker.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."StudentBrowserSessions" SET "RevokedAt"={now} WHERE "Id"={session} AND "RevokedAt" IS NULL
                """)
            :await blocker.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TeacherSessions" SET "RevokedAt"={now} WHERE "Id"={session} AND "RevokedAt" IS NULL
                """);
        Assert.Equal(1,count);
        var pending=send();
        var waiting=await WaitHttpBlocker(observer,pid,student?"%StudentBrowserSessions%":"%TeacherSessions%",pending);
        await tx.CommitAsync();
        using var response=await pending;
        Assert.True(waiting,"HTTP writer must wait for the real session row before committing");
        Assert.Equal(denied,response.StatusCode);
    }

    [Fact]
    public async Task RestrictedHttpTeacherWritesFenceLogoutAndRetainAuthorizedWrite()
    {
        RequireHttpWriteTestDatabase();
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"http-write-north","http-write-north@example.invalid","owner");
        var south=await SeedAsync(factory,"http-write-south","http-write-south@example.invalid","teacher");
        var pupil=await SeedStudentAsync(factory,north.WorkspaceId,"Synthetic HTTP pupil",true);
        var member=Guid.NewGuid();var cls=Guid.NewGuid();var task=Guid.NewGuid();var assignment=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=member,WorkspaceId=north.WorkspaceId,TeacherUserId=south.TeacherId,Role="teacher"});
            db.TeacherClasses.Add(new TeacherClass{Id=cls,WorkspaceId=north.WorkspaceId,RequestId=Guid.NewGuid(),StudentMembershipId=pupil,StudentId=m.StudentId,Title="Synthetic HTTP class"});
            db.NativeHomeworkTasks.Add(new NativeHomeworkTask{Id=task,WorkspaceId=north.WorkspaceId,ProgramId=m.ProgramId,RequestId=Guid.NewGuid(),Title="Synthetic",Prompt="Solve",CreatedAt=DateTimeOffset.UtcNow});
            db.NativeHomeworkAssignments.Add(new NativeHomeworkAssignment{Id=assignment,WorkspaceId=north.WorkspaceId,MembershipId=pupil,StudentId=m.StudentId,ProgramId=m.ProgramId,TaskId=task,RequestId=Guid.NewGuid(),IndividualClassId=cls,AssignedAt=DateTimeOffset.UtcNow.AddHours(-2),DeadlineAt=DateTimeOffset.UtcNow.AddHours(22),Answer="1",SubmittedAt=DateTimeOffset.UtcNow.AddHours(-1),SubmissionId=Guid.NewGuid()});
            await db.SaveChangesAsync();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({north.WorkspaceId},'restricted',1,{north.MembershipId},now())
                """);
        }
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(new Dictionary<string,string?>{
            ["TeacherAssignments:ShadowEnabled"]="false",["TeacherAssignments:RestrictedTestWorkspaceId"]=""})));
        using var ownerClient=host.CreateClient();
        using var login=(await LoginAsync(ownerClient,"http-write-north","http-write-north@example.invalid",Password));
        Assert.Equal(HttpStatusCode.OK,login.StatusCode);
        ownerClient.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken);
        const string api="/api/v1/teacher/";
        Assert.Equal(HttpStatusCode.Created,(await ownerClient.PostAsJsonAsync(api+"workspace-access/class-assignments",new{requestId=Guid.NewGuid(),teacherMembershipId=member,classKind="individual",classId=cls})).StatusCode);
        Assert.Equal(HttpStatusCode.Created,(await ownerClient.PostAsJsonAsync(api+"workspace-access/finance-grants",new{requestId=Guid.NewGuid(),teacherMembershipId=member,permission="finance.write"})).StatusCode);
        async Task<string> SignIn(HttpClient c)
        {
            c.DefaultRequestHeaders.Authorization=null;
            var res=await LoginAsync(c,"http-write-north","http-write-south@example.invalid",Password);
            Assert.Equal(HttpStatusCode.OK,res.StatusCode);
            var token=(await res.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
            return token;
        }
        using var teacher=host.CreateClient();
        object Topic(Guid id)=>new{requestId=id,classId=cls,classKind="individual",title="HTTP race topic",plan="Synthetic"};
        var deniedTopic=Guid.NewGuid();
        await RevokeBeforeHttpWrite(SessionId(await SignIn(teacher)),false,
            ()=>teacher.PostAsJsonAsync(api+"class-topics",Topic(deniedTopic)),HttpStatusCode.Conflict);
        // Serializable snapshot conflict is mapped to 409; a fresh retry is denied.
        Assert.Equal(HttpStatusCode.Forbidden,(await teacher.PostAsJsonAsync(api+"class-topics",Topic(deniedTopic))).StatusCode);
        await RevokeBeforeHttpWrite(SessionId(await SignIn(teacher)),false,
            ()=>teacher.PostAsJsonAsync(api+"homework/native/grades",new GradeNativeAnswerRequest(Guid.NewGuid(),assignment,80,"Synthetic")),HttpStatusCode.Forbidden);
        await RevokeBeforeHttpWrite(SessionId(await SignIn(teacher)),false,
            ()=>teacher.PatchAsJsonAsync(api+"finance/class-prices/individual/"+cls,new{expectedRevision=1,priceAmount=1200,priceCurrency="RUB",priceBasis="lesson"}),HttpStatusCode.Forbidden);
        var deniedUpload=Guid.NewGuid();
        await RevokeBeforeHttpWrite(SessionId(await SignIn(teacher)),false,
            ()=>teacher.PostAsync(api+"files/"+deniedUpload+"?fileName=synthetic.txt&title=Synthetic",new StringContent("synthetic")),HttpStatusCode.Forbidden);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.False(await db.TeacherFileAssets.AnyAsync(x=>x.RequestId==deniedUpload));
            Assert.Empty(await db.TeacherFileContents.ToListAsync());
            Assert.False(await db.TeacherClassTopics.AnyAsync(x=>x.RequestId==deniedTopic));
            Assert.Null((await db.NativeHomeworkAssignments.SingleAsync(x=>x.Id==assignment)).GradeRequestId);
            Assert.Null((await db.TeacherClasses.SingleAsync(x=>x.Id==cls)).PriceAmount);
        }
        // Opposite order: actual authorized writer holds session, logout via
        // genuine HTTP API must wait until the protected insert commits.
        var token=await SignIn(teacher);
        using var logout=host.CreateClient();
        logout.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
        var allowedTopic=Guid.NewGuid();
        await using(var b=factory.Services.CreateAsyncScope())
        await using(var o=factory.Services.CreateAsyncScope())
        {
            var blocker=b.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var observer=o.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await using var tx=await blocker.Database.BeginTransactionAsync();
            await blocker.Database.ExecuteSqlRawAsync("LOCK TABLE platform.\"TeacherClassTopics\" IN SHARE MODE");
            var pid=await blocker.Database.SqlQueryRaw<int>("SELECT pg_backend_pid() AS \"Value\"").SingleAsync();
            var write=teacher.PostAsJsonAsync(api+"class-topics",Topic(allowedTopic));
            int writer=0;
            for(var i=0;i<200&&!write.IsCompleted;i++)
            {
                writer=await observer.Database.SqlQuery<int>($"""
                    SELECT COALESCE((SELECT pid FROM pg_stat_activity a WHERE {pid}=ANY(pg_blocking_pids(a.pid))
                    AND a.query LIKE '%INSERT INTO platform."TeacherClassTopics"%' LIMIT 1),0) AS "Value"
                    """).SingleAsync();
                if(writer!=0)break;
                await Task.Delay(50);
            }
            Assert.NotEqual(0,writer);
            var ending=logout.PostAsync("/api/v1/teacher-sessions/logout",null);
            var waiting=await WaitHttpBlocker(observer,writer,"%TeacherSessions%",ending);
            await tx.CommitAsync();
            Assert.Equal(HttpStatusCode.Created,(await write).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent,(await ending).StatusCode);
            Assert.True(waiting,"Actual teacher logout must wait for authorized write");
            Assert.Equal(1,await observer.TeacherClassTopics.CountAsync(x=>x.RequestId==allowedTopic));
        }
        Assert.Equal(HttpStatusCode.Forbidden,(await teacher.PostAsJsonAsync(api+"class-topics",Topic(Guid.NewGuid()))).StatusCode);
    }

    [Fact]
    public async Task RestrictedHttpStudentWritesFenceBrowserLogoutAndKeepDirectClientCompatibility()
    {
        RequireHttpWriteTestDatabase();
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"http-pupil-north","http-pupil-north@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,north.WorkspaceId,"Synthetic submission pupil",true);
        const string code="HTTP-WRITE-PUPIL-2026";
        var task=Guid.NewGuid();var assignment=Guid.NewGuid();
        var cls=Guid.NewGuid();var group=Guid.NewGuid();
        var classCode=new string('A',64);var groupCode=new string('B',64);
        byte[] InvitationHash(string value)=>System.Security.Cryptography.SHA256.HashData(Convert.FromHexString(value));
        await SeedHomeworkAsync(factory,north.WorkspaceId,pupil);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var m=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil);
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace("http-pupil-north",out var slug));
            Assert.True(hasher.TryNormalizeCode(code,out var normalized));m.CodeHash=hasher.Hash(slug,normalized);
            db.TeacherClasses.Add(new TeacherClass
            {
                Id=cls,RequestId=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,StudentId=m.StudentId,
                StudentMembershipId=m.Id,Title="Synthetic invitation class",
                InvitationCodeHash=InvitationHash(classCode),InvitationStatus="pending",
                InvitationExpiresAt=DateTimeOffset.UtcNow.AddDays(1)
            });
            db.TeacherGroupClasses.Add(new TeacherGroupClass
            {
                Id=group,RequestId=Guid.NewGuid(),WorkspaceId=north.WorkspaceId,Title="Synthetic invitation group",
                InvitationCodeHash=InvitationHash(groupCode),InvitationStatus="pending",
                InvitationExpiresAt=DateTimeOffset.UtcNow.AddDays(1)
            });
            db.NativeHomeworkTasks.Add(new NativeHomeworkTask{Id=task,WorkspaceId=north.WorkspaceId,ProgramId=m.ProgramId,RequestId=Guid.NewGuid(),Title="Synthetic",Prompt="Solve",CreatedAt=DateTimeOffset.UtcNow});
            db.NativeHomeworkAssignments.Add(new NativeHomeworkAssignment{Id=assignment,WorkspaceId=north.WorkspaceId,MembershipId=pupil,StudentId=m.StudentId,ProgramId=m.ProgramId,TaskId=task,RequestId=Guid.NewGuid(),AssignedAt=DateTimeOffset.UtcNow.AddHours(-2),DeadlineAt=DateTimeOffset.UtcNow.AddHours(22)});
            await db.SaveChangesAsync();
        }
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(new Dictionary<string,string?>{
            ["TeacherAssignments:RestrictedTestWorkspaceId"]=north.WorkspaceId.ToString()})));
        using var client=host.CreateClient(new WebApplicationFactoryClientOptions{HandleCookies=false});
        async Task<string> SignIn(bool persistent)
        {
            client.DefaultRequestHeaders.Authorization=null;
            var res=await client.PostAsJsonAsync("/api/v1/student-sessions",new{workspace="http-pupil-north",code,persistent});
            Assert.Equal(HttpStatusCode.OK,res.StatusCode);
            var token=(await res.Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken;
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
            return token;
        }
        var now=DateTimeOffset.UtcNow.AddMinutes(-1);
        var testEvent="http-write-test";var homeworkEvent="http-write-homework";var submission=Guid.NewGuid();
        var testRequest=new TestAttemptRequest(testEvent,"synthetic-test","Algebra",1,1,1,100,now.AddSeconds(-30),now,30,"1");
        var homeworkRequest=new HomeworkSubmissionRequest("synthetic-hw",homeworkEvent,100,30,now,"2");
        var nativeRequest=new SubmitNativeAnswerRequest(submission,assignment,"42");
        await RevokeBeforeHttpWrite(SessionId(await SignIn(true)),true,()=>client.PostAsJsonAsync("/api/v1/test-attempts",testRequest),HttpStatusCode.Unauthorized);
        await RevokeBeforeHttpWrite(SessionId(await SignIn(true)),true,()=>client.PostAsJsonAsync("/api/v1/homework-submissions",homeworkRequest),HttpStatusCode.Unauthorized);
        await RevokeBeforeHttpWrite(SessionId(await SignIn(true)),true,()=>client.PostAsJsonAsync("/api/v1/homework/native/submissions",nativeRequest),HttpStatusCode.Unauthorized);
        await RevokeBeforeHttpWrite(SessionId(await SignIn(true)),true,()=>client.PostAsJsonAsync("/api/v1/student/classes/invitations/accept",new{code=classCode}),HttpStatusCode.Unauthorized);
        await RevokeBeforeHttpWrite(SessionId(await SignIn(true)),true,()=>client.PostAsJsonAsync("/api/v1/student/groups/invitations/accept",new{code=groupCode}),HttpStatusCode.Unauthorized);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.False(await db.TestAttempts.AnyAsync(x=>x.EventId==testEvent));
            Assert.False(await db.HomeworkSubmissions.AnyAsync(x=>x.EventId==homeworkEvent));
            Assert.Null((await db.NativeHomeworkAssignments.SingleAsync(x=>x.Id==assignment)).SubmissionId);
            Assert.Equal("pending",(await db.TeacherClasses.SingleAsync(x=>x.Id==cls)).InvitationStatus);
            Assert.Empty(await db.TeacherGroupEnrollments.Where(x=>x.GroupClassId==group).ToListAsync());
        }
        // Existing direct clients have no persisted session by design. Their
        // legitimate results and retries still use exact tenant/pupil identity.
        await SignIn(false);
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync("/api/v1/student/classes/invitations/accept",new{code=classCode})).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync("/api/v1/student/groups/invitations/accept",new{code=groupCode})).StatusCode);
        foreach(var (route,body) in new (string,object)[]{("/api/v1/test-attempts",testRequest),("/api/v1/homework-submissions",homeworkRequest),("/api/v1/homework/native/submissions",nativeRequest)})
        {
            Assert.Equal(HttpStatusCode.Created,(await client.PostAsJsonAsync(route,body)).StatusCode);
            Assert.Equal(HttpStatusCode.OK,(await client.PostAsJsonAsync(route,body)).StatusCode);
        }
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(1,await db.TestAttempts.CountAsync(x=>x.EventId==testEvent&&x.MembershipId==pupil&&x.WorkspaceId==north.WorkspaceId));
            Assert.Equal(1,await db.HomeworkSubmissions.CountAsync(x=>x.EventId==homeworkEvent&&x.MembershipId==pupil&&x.WorkspaceId==north.WorkspaceId));
            Assert.Equal(submission,(await db.NativeHomeworkAssignments.SingleAsync(x=>x.Id==assignment)).SubmissionId);
            Assert.Equal("accepted",(await db.TeacherClasses.SingleAsync(x=>x.Id==cls)).InvitationStatus);
            Assert.Single(await db.TeacherGroupEnrollments.Where(x=>x.GroupClassId==group&&x.MembershipId==pupil).ToListAsync());
        }
    }
}
