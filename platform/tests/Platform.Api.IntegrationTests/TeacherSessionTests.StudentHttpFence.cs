using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Theory]
    [InlineData("native")]
    [InlineData("imported")]
    [InlineData("test")]
    public async Task RestrictedStudentHttpWriteCannotCommitAfterBrowserLogout(string kind)
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"student-http-race","student-http-race@example.invalid","owner");
        var memberId=await SeedStudentAsync(factory,owner.WorkspaceId,"Synthetic browser pupil",true);
        var nativeId=Guid.NewGuid();var importedId=Guid.NewGuid();var operation=Guid.NewGuid();
        var now=DateTimeOffset.UtcNow;
        const string code="SYNTHETIC-STUDENT-HTTP";
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==memberId);
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace("student-http-race",out var slug));
            Assert.True(hasher.TryNormalizeCode(code,out var normalized));
            member.CodeHash=hasher.Hash(slug,normalized);
            var task=Guid.NewGuid();
            db.NativeHomeworkTasks.Add(new NativeHomeworkTask{Id=task,WorkspaceId=owner.WorkspaceId,ProgramId=member.ProgramId,
                RequestId=Guid.NewGuid(),Title="Synthetic native",Prompt="Solve",CreatedAt=now});
            db.NativeHomeworkAssignments.Add(new NativeHomeworkAssignment{Id=nativeId,WorkspaceId=owner.WorkspaceId,
                ProgramId=member.ProgramId,MembershipId=memberId,StudentId=member.StudentId,TaskId=task,
                RequestId=Guid.NewGuid(),AssignedAt=now,DeadlineAt=now.AddDays(1)});
            db.HomeworkAssignments.Add(new HomeworkAssignment{Id=importedId,WorkspaceId=owner.WorkspaceId,
                ProgramId=member.ProgramId,MembershipId=memberId,StudentId=member.StudentId,AssignmentRecordId="synthetic-row",
                HomeworkId="synthetic-homework",Name="Synthetic imported",Url="https://example.invalid/homework",
                TaskNumber=1,AssignedAt=now,DeadlineAt=now.AddDays(1),Status="assigned",SchemaVersion="synthetic"});
            await db.SaveChangesAsync();
        }
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["TeacherAssignments:RestrictedTestWorkspaceId"]=owner.WorkspaceId.ToString()})));
        var options=new WebApplicationFactoryClientOptions{HandleCookies=false};
        using var writer=host.CreateClient(options);using var logout=host.CreateClient(options);using var other=host.CreateClient(options);
        async Task<string> SignIn(HttpClient c)
        {
            var login=await c.PostAsJsonAsync("/api/v1/student-sessions",new{workspace="student-http-race",code,persistent=true});
            Assert.Equal(HttpStatusCode.OK,login.StatusCode);
            var token=(await login.Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken;
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);
            return login.Headers.GetValues("Set-Cookie").Single().Split(';')[0];
        }
        var cookie=await SignIn(writer);await SignIn(other);
        logout.DefaultRequestHeaders.Add("Cookie",cookie);
        logout.DefaultRequestHeaders.Add("Sec-Fetch-Site","same-origin");
        var (lockSql,pattern)=kind switch
        {
            "native"=>("LOCK TABLE platform.\"NativeHomeworkAssignments\" IN SHARE MODE","%UPDATE platform.\"NativeHomeworkAssignments\"%"),
            "imported"=>("LOCK TABLE platform.\"HomeworkSubmissions\" IN SHARE MODE","%INSERT INTO platform.\"HomeworkSubmissions\"%"),
            "test"=>("LOCK TABLE platform.\"TestAttempts\" IN SHARE MODE","%INSERT INTO platform.\"TestAttempts\"%"),
            _=>throw new ArgumentOutOfRangeException(nameof(kind))
        };
        Task<HttpResponseMessage> Write()=>kind switch
        {
            "native"=>writer.PostAsJsonAsync("/api/v1/homework/native/submissions",new{assignmentId=nativeId,submissionId=operation,answer="Synthetic answer"}),
            "imported"=>writer.PostAsJsonAsync("/api/v1/homework-submissions",new{assignmentId="synthetic-homework",eventId=operation.ToString("N"),scorePercent=80,durationSeconds=60,completedAt=now,schemaVersion="synthetic"}),
            "test"=>writer.PostAsJsonAsync("/api/v1/test-attempts",new{eventId=operation.ToString("N"),testId="synthetic-test",topic="Synthetic",taskNumber=1,correct=4,total=5,percent=80,startedAt=now.AddSeconds(-60),completedAt=now,durationSeconds=60,schemaVersion="synthetic"}),
            _=>throw new ArgumentOutOfRangeException(nameof(kind))
        };
        await using var blockerScope=factory.Services.CreateAsyncScope();await using var observerScope=factory.Services.CreateAsyncScope();
        var blocker=blockerScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var observer=observerScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        await using var tx=await blocker.Database.BeginTransactionAsync();
        await blocker.Database.ExecuteSqlRawAsync(lockSql);
        var pid=await blocker.Database.SqlQueryRaw<int>("SELECT pg_backend_pid() AS \"Value\"").SingleAsync();
        var pending=Write();int writerPid=0;
        for(var i=0;i<160&&!pending.IsCompleted;i++)
        {
            var pids=await observer.Database.SqlQuery<int>($"""
                SELECT a.pid AS "Value" FROM pg_stat_activity a
                WHERE {pid}=ANY(pg_blocking_pids(a.pid)) AND a.query LIKE {pattern}
                """).ToListAsync();
            if(pids.Count>0){writerPid=Assert.Single(pids);break;}
            await Task.Delay(50);
        }
        Assert.NotEqual(0,writerPid);
        var logoutTask=logout.PostAsync("/api/v1/student-sessions/logout",null);
        bool logoutWaits=false;
        for(var i=0;i<160&&!logoutTask.IsCompleted;i++)
        {
            logoutWaits=await observer.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM pg_stat_activity a
                WHERE {writerPid}=ANY(pg_blocking_pids(a.pid)) AND a.query LIKE '%UPDATE platform."StudentBrowserSessions"%') AS "Value"
                """).SingleAsync();
            if(logoutWaits)break;
            await Task.Delay(50);
        }
        Assert.True(logoutWaits||logoutTask.IsCompleted,"Expected logout to commit or wait for exact authorized writer");
        if(!logoutWaits)Assert.Equal(HttpStatusCode.NoContent,(await logoutTask).StatusCode);
        await tx.CommitAsync();
        var reply=await pending;
        Assert.Equal(HttpStatusCode.NoContent,(await logoutTask).StatusCode);
        // Durable rows must match the order proven by actual lock observation.
        // On the unfenced implementation logout wins, but data still persists.
        switch(kind)
        {
            case "native":
                var saved=await observer.NativeHomeworkAssignments.AsNoTracking().SingleAsync(x=>x.Id==nativeId);
                Assert.Equal(logoutWaits?operation:(Guid?)null,saved.SubmissionId);
                Assert.Equal(logoutWaits?"Synthetic answer":null,saved.Answer);
                break;
            case "imported":
                Assert.Equal(logoutWaits?1:0,await observer.HomeworkSubmissions.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId&&x.EventId==operation.ToString("N")));
                var assignment=await observer.HomeworkAssignments.AsNoTracking().SingleAsync(x=>x.Id==importedId);
                Assert.Equal(logoutWaits?80:(int?)null,assignment.ScorePercent);
                break;
            case "test":
                Assert.Equal(logoutWaits?1:0,await observer.TestAttempts.CountAsync(x=>x.WorkspaceId==owner.WorkspaceId&&x.EventId==operation.ToString("N")));
                break;
        }
        if(logoutWaits)Assert.Equal(HttpStatusCode.Created,reply.StatusCode);
        else Assert.Contains(reply.StatusCode,new[]{HttpStatusCode.Unauthorized,HttpStatusCode.Forbidden});
        Assert.Equal(HttpStatusCode.Forbidden,(await writer.GetAsync("/api/v1/homework/native/assignments")).StatusCode);
        Assert.Equal(HttpStatusCode.OK,(await other.GetAsync("/api/v1/homework/native/assignments")).StatusCode);
    }
}
