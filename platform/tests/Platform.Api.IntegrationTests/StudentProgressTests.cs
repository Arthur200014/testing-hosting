using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Mocks;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.TestAttempts;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudentProgressTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private static readonly TimeZoneInfo Moscow = TimeZoneInfo.FindSystemTimeZoneById("Europe/Moscow");

    [Fact]
    public async Task ProgressIsBoundedOwnPublishedHistoryWithRawZeroAndMissingScores()
    {
        await Reset();
        var now = DateTimeOffset.UtcNow;
        var completed = now.AddDays(-10);
        var day = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(completed, Moscow).DateTime);
        var from = day.AddDays(-1);
        var to = day.AddDays(1);
        string path = $"/api/v1/student/progress?from={from:yyyy-MM-dd}&to={to:yyyy-MM-dd}";

        Guid own, other, foreign, ownWorkspace, altProgram;
        Guid expectedLive, expectedTest, expectedMock, expectedSession, expectedTask, expectedHomework;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var hasher = scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            var north = Workspace("progress-north");
            var south = Workspace("progress-south");
            var first = Program(north, "EGE_MATH");
            var second = Program(north, "OGE_MATH");
            var third = Program(south, "EGE_MATH");
            var a = Membership(north, first, "A-CODE", "A", hasher);
            var b = Membership(north, first, "B-CODE", "B", hasher);
            var c = Membership(south, third, "C-CODE", "C", hasher);
            own = a.Id; other = b.Id; foreign = c.Id; ownWorkspace = north.Id; altProgram = second.Id;
            db.AddRange(a,b,c,second);
            await db.SaveChangesAsync();

            // Exactly one own zero and one missing count. Same-tenant and
            // foreign rows use the same test/variant names and day.
            var live = Live(a, "live-own", completed); expectedLive = live.Id;
            var hist = Test(a, "test-own", day, completed, secondProgram:null); expectedTest = hist.Id;
            var summary = Mock(a, "mock-own", day, completed); expectedMock = summary.Id;
            var session = Session(a, "session-own", "session-own-event", completed, "submitted");
            expectedSession = session.Id;
            session.PrimaryScore = null; session.ScorePercent = null; session.MaxPrimaryScore = null;
            var task = TaskResult(a, "mock-own", day, completed); expectedTask = task.Id;
            var hw = Homework(db, a, "own-work", completed, true); expectedHomework = hw.Id;
            db.AddRange(live,hist,summary,session,task,hw);
            db.AddRange(Live(b,"live-other",completed),Live(c,"live-foreign",completed),
                Test(b,"test-other",day,completed,null),Test(c,"test-foreign",day,completed,null),
                Test(a,"test-wrong-program",day,completed,second.Id),
                Mock(b,"mock-other",day,completed),Mock(c,"mock-foreign",day,completed),
                Session(b,"session-other","other-event",completed,"submitted"),
                Session(c,"session-foreign","foreign-event",completed,"submitted"),
                TaskResult(b,"mock-other",day,completed),TaskResult(c,"mock-foreign",day,completed),
                Homework(db,b,"other-work",completed,true),Homework(db,c,"foreign-work",completed,true),
                Live(a,"outside",completed.AddDays(-30)),
                Test(a,"outside-test",day.AddDays(-30),completed.AddDays(-30),null),
                Mock(a,"outside-mock",day.AddDays(-30),completed.AddDays(-30)),
                Session(a,"outside-session","outside-session-event",completed.AddDays(-30),"submitted"),
                Homework(db,a,"outside-work",completed.AddDays(-30),true),
                Homework(db,a,"ungraded-work",completed,false));

            // Unfinished session with populated score and even a submission
            // timestamp must never publish; contradictory summary and task
            // event are also suppressed. Orphan task event lacks final evidence.
            var unfinished = Session(a,"unfinished-session","unfinished-event",completed,"in_progress");
            db.AddRange(unfinished, Mock(a,"unfinished-event",day,completed),
                TaskResult(a,"unfinished-event",day,completed),
                TaskResult(a,"orphan-task",day,completed));
            await db.SaveChangesAsync();
        }

        using var anonymous = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized,(await anonymous.GetAsync(path)).StatusCode);
        using var teacher = WithToken(WrongRole("teacher"));
        using var representative = WithToken(WrongRole("representative"));
        Assert.Equal(HttpStatusCode.Forbidden,(await teacher.GetAsync(path)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await representative.GetAsync(path)).StatusCode);
        using var learner = await Login("progress-north","A-CODE",true);
        using var unbound = await Login("progress-north","A-CODE",false);
        Assert.Equal(HttpStatusCode.Unauthorized,(await unbound.GetAsync(path)).StatusCode);
        using var mismatch = WithToken(RewriteClaim(learner.DefaultRequestHeaders.Authorization!.Parameter!,
            "membership_id",other.ToString()));
        Assert.Equal(HttpStatusCode.Forbidden,(await mismatch.GetAsync(path)).StatusCode);


        using var response = await learner.GetAsync(path + $"&membershipId={other}&workspaceId={ownWorkspace}&programId={altProgram}&studentId={foreign}");
        Assert.Equal(HttpStatusCode.OK,response.StatusCode);
        Assert.True(response.Headers.CacheControl?.NoStore == true);
        var json = await response.Content.ReadAsStringAsync();
        Assert.DoesNotContain("private-answer",json,StringComparison.Ordinal);
        Assert.DoesNotContain("private-config",json,StringComparison.Ordinal);
        Assert.DoesNotContain("private-prompt",json,StringComparison.Ordinal);
        Assert.DoesNotContain("private-feedback",json,StringComparison.Ordinal);
        Assert.DoesNotContain("teacher-private-note",json,StringComparison.Ordinal);
        Assert.DoesNotContain("answersJson",json,StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("mockConfigJson",json,StringComparison.OrdinalIgnoreCase);
        using var body = JsonDocument.Parse(json);
        var result = body.RootElement;
        Assert.Equal("Europe/Moscow",result.GetProperty("timeZone").GetString());
        Assert.Equal(100,result.GetProperty("limitPerSource").GetInt32());
        Assert.Equal(from.ToString("yyyy-MM-dd"),result.GetProperty("from").GetString());
        Assert.Equal(to.ToString("yyyy-MM-dd"),result.GetProperty("toExclusive").GetString());

        JsonElement Single(string source, Guid id)
        {
            var item = result.GetProperty(source);
            Assert.False(item.GetProperty("hasMore").GetBoolean());
            var row = Assert.Single(item.GetProperty("items").EnumerateArray());
            Assert.Equal(id,row.GetProperty("id").GetGuid());
            return row;
        }
        var actualLive = Single("liveTests",expectedLive);
        Assert.Equal(0,actualLive.GetProperty("scorePercent").GetInt32());
        Assert.Equal(0,actualLive.GetProperty("rawScore").GetInt32());
        Assert.Equal(5,actualLive.GetProperty("maxScore").GetInt32());
        var actualTest = Single("historicalTests",expectedTest);
        Assert.Equal(0,actualTest.GetProperty("scorePercent").GetInt32());
        Assert.Equal(JsonValueKind.Null,actualTest.GetProperty("rawScore").ValueKind);
        Assert.Equal(JsonValueKind.Null,actualTest.GetProperty("maxScore").ValueKind);
        var actualMock = Single("mockResults",expectedMock);
        Assert.Equal(0,actualMock.GetProperty("rawScore").GetInt32());
        Assert.Equal(JsonValueKind.Null,actualMock.GetProperty("secondaryScore").ValueKind);
        var actualSession = Single("mockSessions",expectedSession);
        Assert.Equal(JsonValueKind.Null,actualSession.GetProperty("scorePercent").ValueKind);
        Assert.Equal(JsonValueKind.Null,actualSession.GetProperty("rawScore").ValueKind);
        var actualTask = Single("mockTasks",expectedTask);
        Assert.Equal(0,actualTask.GetProperty("rawScore").GetInt32());
        Assert.False(actualTask.GetProperty("isCorrect").GetBoolean());
        var actualHomework = Single("homework",expectedHomework);
        Assert.Equal(0,actualHomework.GetProperty("scorePercent").GetInt32());

        // Request bounds, invalid formats, exact exclusive edge.
        foreach (var invalid in new[]{"/api/v1/student/progress",
            $"/api/v1/student/progress?from={from:yyyy-MM-dd}&to={from:yyyy-MM-dd}",
            $"/api/v1/student/progress?from={from:yyyy-MM-dd}&to={from.AddDays(181):yyyy-MM-dd}",
            $"/api/v1/student/progress?from={from:yyyy-MM-dd}T00:00:00Z&to={to:yyyy-MM-dd}"})
            Assert.Equal(HttpStatusCode.BadRequest,(await learner.GetAsync(invalid)).StatusCode);
        using (var edge = await learner.GetAsync($"/api/v1/student/progress?from={from:yyyy-MM-dd}&to={day:yyyy-MM-dd}"))
        {
            var empty = await edge.Content.ReadFromJsonAsync<StudentProgressView>();
            Assert.NotNull(empty);
            Assert.All(new[]{empty.LiveTests,empty.HistoricalTests,empty.MockResults,empty.MockSessions,
                empty.MockTasks,empty.Homework}, source=>Assert.Empty(source.Items));
        }

        // Deterministic limit+1: same timestamp, stable ordering by row id.
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var membership = await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==own);
            db.TestAttempts.AddRange(Enumerable.Range(1,101).Select(n=>Live(membership,$"bulk-{n}",completed)));
            await db.SaveChangesAsync();
        }
        var page1 = (await learner.GetFromJsonAsync<StudentProgressView>(path))!;
        var page2 = (await learner.GetFromJsonAsync<StudentProgressView>(path))!;
        Assert.True(page1.LiveTests.HasMore);
        Assert.Equal(100,page1.LiveTests.Items.Count);
        Assert.Equal(page1.LiveTests.Items.Select(x=>x.Id),page2.LiveTests.Items.Select(x=>x.Id));
        Assert.False(page1.HistoricalTests.HasMore);

        // A persistent JWT must no longer disclose data after archive,
        // credential change or session revocation.
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.WorkspaceStudentMemberships.Where(m=>m.Id==own)
                .ExecuteUpdateAsync(setters=>setters.SetProperty(m=>m.IsActive,false));
        }
        Assert.Equal(HttpStatusCode.Forbidden,(await learner.GetAsync(path)).StatusCode);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.WorkspaceStudentMemberships.Where(m=>m.Id==own)
                .ExecuteUpdateAsync(setters=>setters.SetProperty(m=>m.IsActive,true));
            var membership = await db.WorkspaceStudentMemberships.SingleAsync(m=>m.Id==own);
            var priorHash = membership.CodeHash.ToArray();
            membership.CodeHash = Enumerable.Repeat((byte)0x3A,priorHash.Length).ToArray();
            await db.SaveChangesAsync();
            Assert.Equal(HttpStatusCode.Forbidden,(await learner.GetAsync(path)).StatusCode);
            membership.CodeHash = priorHash;
            await db.SaveChangesAsync();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."StudentBrowserSessions" SET "RevokedAt"={DateTimeOffset.UtcNow}
                WHERE "MembershipId"={own}
                """);
        }
        Assert.Equal(HttpStatusCode.Forbidden,(await learner.GetAsync(path)).StatusCode);
    }

    private async Task Reset()
    {
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        await db.Database.MigrateAsync();
        await db.Database.ExecuteSqlRawAsync(
            "TRUNCATE TABLE platform.\"WorkspaceStudentMemberships\", platform.\"WorkspaceMemberships\", " +
            "platform.\"Students\", platform.\"TeacherUsers\", platform.\"Workspaces\", platform.\"Programs\" CASCADE;");
    }

    private async Task<HttpClient> Login(string workspace,string code,bool persistent)
    {
        var client = factory.CreateClient();
        using var response = await client.PostAsJsonAsync("/api/v1/student-sessions",new{workspace,code,persistent});
        Assert.Equal(HttpStatusCode.OK,response.StatusCode);
        var session = await response.Content.ReadFromJsonAsync<StudentSessionResponse>();
        Assert.NotNull(session);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",session.AccessToken);
        return client;
    }

    private HttpClient WithToken(string token)
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",token);
        return client;
    }

    private static string RewriteClaim(string original,string type,string value)
    {
        var handler = new JwtSecurityTokenHandler();
        var token = handler.ReadJwtToken(original);
        var claims = token.Claims.Where(c=>c.Type!=type && c.Type!="iss" && c.Type!="aud" &&
            c.Type!="nbf" && c.Type!="exp").Append(new Claim(type,value));
        var credentials = new SigningCredentials(new SymmetricSecurityKey(Convert.FromBase64String(ApiFactory.SigningKey)),SecurityAlgorithms.HmacSha256);
        return handler.WriteToken(new JwtSecurityToken(ApiFactory.Issuer,ApiFactory.Audience,claims,
            DateTime.UtcNow.AddMinutes(-1),DateTime.UtcNow.AddMinutes(5),credentials));
    }

    private static string WrongRole(string role)
    {
        var credentials = new SigningCredentials(new SymmetricSecurityKey(Convert.FromBase64String(ApiFactory.SigningKey)),SecurityAlgorithms.HmacSha256);
        return new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(ApiFactory.Issuer,ApiFactory.Audience,
            [new Claim("role",role),new Claim("sub",Guid.NewGuid().ToString())],
            DateTime.UtcNow.AddMinutes(-1),DateTime.UtcNow.AddMinutes(5),credentials));
    }

    private static Workspace Workspace(string slug) => new(){Id=Guid.NewGuid(),Slug=slug};
    private static LearningProgram Program(Workspace workspace,string code) => new()
    {Id=Guid.NewGuid(),WorkspaceId=workspace.Id,Workspace=workspace,Code=code,DisplayName=code};
    private static WorkspaceStudentMembership Membership(Workspace workspace, LearningProgram program,string code,string name,IStudentCodeHasher hasher)
    {
        Assert.True(hasher.TryNormalizeWorkspace(workspace.Slug,out var normalizedWorkspace));
        Assert.True(hasher.TryNormalizeCode(code,out var normalizedCode));
        var student = new Student{Id=Guid.NewGuid(),DisplayName=name};
        return new(){Id=Guid.NewGuid(),WorkspaceId=workspace.Id,Workspace=workspace,ProgramId=program.Id,
            Program=program,StudentId=student.Id,Student=student,CodeHash=hasher.Hash(normalizedWorkspace,normalizedCode),
            Notes="teacher-private-note"};
    }
    private static TestAttempt Live(WorkspaceStudentMembership m,string evt,DateTimeOffset at) => new()
    {
        Id=Guid.NewGuid(),WorkspaceId=m.WorkspaceId,MembershipId=m.Id,StudentId=m.StudentId,ProgramId=m.ProgramId,
        EventId=evt,TestId="test-live",Topic="Live topic",TaskNumber=6,Correct=0,Total=5,Percent=0,
        StartedAt=at.AddMinutes(-2),CompletedAt=at,DurationSeconds=120,SchemaVersion="1.0",
        MoscowMonthKey=TimeZoneInfo.ConvertTime(at,Moscow).ToString("yyyy-MM"),CreatedAt=at
    };
    private static HistoricalTestResult Test(WorkspaceStudentMembership m,string evt,DateOnly date,DateTimeOffset at,Guid? secondProgram) => new()
    {
        Id=Guid.NewGuid(),WorkspaceId=m.WorkspaceId,MembershipId=m.Id,StudentId=m.StudentId,ProgramId=secondProgram??m.ProgramId,
        EventId=evt,TestId="test-history",TopicId="topic",TopicName="Topic",TaskNumber=6,TestDate=date,
        ScorePercent=0,DurationSeconds=0,ServerSubmittedAt=at,SchemaVersion="2"
    };
    private static HistoricalMockResult Mock(WorkspaceStudentMembership m,string evt,DateOnly date,DateTimeOffset at) => new()
    {
        Id=Guid.NewGuid(),WorkspaceId=m.WorkspaceId,MembershipId=m.Id,StudentId=m.StudentId,ProgramId=m.ProgramId,
        EventId=evt,MockId="mock-1",VariantName="Variant",MockDate=date,PrimaryScore=0,MaxPrimaryScore=10,
        ScorePercent=0,ServerSubmittedAt=at,SchemaVersion="2"
    };
    private static HistoricalMockSession Session(WorkspaceStudentMembership m,string id,string evt,DateTimeOffset at,string status) => new()
    {
        Id=Guid.NewGuid(),WorkspaceId=m.WorkspaceId,MembershipId=m.Id,StudentId=m.StudentId,ProgramId=m.ProgramId,
        SessionId=id,EventId=evt,MockId="mock-1",StartedAt=at.AddHours(-1),DeadlineAt=at.AddHours(1),SubmittedAt=at,
        Status=status,PrimaryScore=0,MaxPrimaryScore=10,ScorePercent=0,AnswersJson="{\"private-answer\":true}",
        MockConfigJson="{\"private-config\":true}",SchemaVersion="2"
    };
    private static HistoricalMockTaskResult TaskResult(WorkspaceStudentMembership m,string evt,DateOnly date,DateTimeOffset at) => new()
    {
        Id=Guid.NewGuid(),WorkspaceId=m.WorkspaceId,MembershipId=m.Id,StudentId=m.StudentId,ProgramId=m.ProgramId,
        EventId=evt,MockId="mock-1",MockDate=date,TaskNumber=6,TopicId="topic",TopicName="Topic",
        Answered=true,IsCorrect=false,EarnedPoints=0,MaxPoints=1,ServerSubmittedAt=at,SchemaVersion="2"
    };
    private static NativeHomeworkAssignment Homework(PlatformDbContext db,WorkspaceStudentMembership m,string name,DateTimeOffset at,bool graded)
    {
        var task = new NativeHomeworkTask{Id=Guid.NewGuid(),WorkspaceId=m.WorkspaceId,ProgramId=m.ProgramId,
            RequestId=Guid.NewGuid(),Title=name,Prompt="private-prompt",CreatedAt=at.AddDays(-2)};
        db.Add(task);
        return new(){Id=Guid.NewGuid(),WorkspaceId=m.WorkspaceId,MembershipId=m.Id,StudentId=m.StudentId,
            ProgramId=m.ProgramId,TaskId=task.Id,RequestId=Guid.NewGuid(),AssignedAt=at.AddDays(-2),DeadlineAt=at.AddDays(1),
            Answer="private-answer",SubmissionId=Guid.NewGuid(),SubmittedAt=at.AddHours(-1),
            ScorePercent=graded?0:null,GradeRequestId=graded?Guid.NewGuid():null,GradedAt=graded?at:null,
            TeacherFeedback=graded?"private-feedback":null};
    }
}
