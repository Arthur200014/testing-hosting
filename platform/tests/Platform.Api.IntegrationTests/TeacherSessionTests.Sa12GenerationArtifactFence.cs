using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Npgsql;
using TestingHosting.Platform.AI;
using TestingHosting.Platform.BackgroundJobs;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    // Actual scoped API + durable queue + production local template/validator
    // and materialization. Explicitly corrupted synthetic receipt simulates
    // storage corruption, not an external provider or production write.
    [Fact]
    public async Task Sa12GenerationCorruptOrRevokedReceiptCannotMaterializeOrChangePriorAttempt()
    {
        var connection=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")
            ?? throw new InvalidOperationException("Disposable SA12 test database is required."));
        bool loopback=connection.Host is "127.0.0.1" or "localhost" or "::1";
        bool compose=connection.Host=="test-db"&&connection.Database=="platform_tests"&&connection.Username=="platform_tests";
        if((!loopback||connection.Database?.Contains("test",StringComparison.OrdinalIgnoreCase)!=true)&&!compose)
            throw new InvalidOperationException("SA12 artifact fence test requires an isolated loopback or Compose fixture database.");
        using var lifetime=new CancellationTokenSource(TimeSpan.FromSeconds(90));var ct=lifetime.Token;
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();await db.Database.MigrateAsync(ct);
            Assert.Empty(await db.Database.GetPendingMigrationsAsync(ct));
        }
        var tag=Guid.NewGuid().ToString("N")[..10];var slug="sa12-artifact-"+tag;var outside="sa12-artifact-other-"+tag;
        var owner=await SeedAsync(factory,slug,slug+"@example.invalid","owner");
        var foreign=await SeedAsync(factory,outside,outside+"@example.invalid","owner");
        var staffMember=Guid.NewGuid();var pupilId=await SeedStudentAsync(factory,owner.WorkspaceId,"SA12 prior synthetic pupil "+tag,true);
        var classId=Guid.NewGuid();var code="SA12-P-"+tag;
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(slug,out var normalizedSlug));Assert.True(hasher.TryNormalizeCode(code,out var normalizedCode));
            var pupil=await db.WorkspaceStudentMemberships.SingleAsync(m=>m.Id==pupilId,ct);pupil.CodeHash=hasher.Hash(normalizedSlug,normalizedCode);
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=staffMember,WorkspaceId=owner.WorkspaceId,TeacherUserId=foreign.TeacherId,Role="teacher"});
            db.TeacherClasses.Add(new TeacherClass{Id=classId,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),StudentMembershipId=pupil.Id,StudentId=pupil.StudentId,Title="SA12 prior synthetic class"});
            await db.SaveChangesAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({owner.WorkspaceId},'restricted',1,{owner.MembershipId},now())
                """,ct);
        }
        // Only this synthetic host's coordinator is removed. Real queue runner
        // is driven once per request below so cancellation and corruption have
        // exact boundaries, independent of scheduler speed.
        using var host=factory.WithWebHostBuilder(builder=>builder
            .ConfigureAppConfiguration((_,config)=>config.AddInMemoryCollection(new Dictionary<string,string?>{["AiGateway:LocalEnabled"]="true",["TeacherAssignments:ShadowEnabled"]="true"}))
            .ConfigureTestServices(services=>{
                var descriptor=services.Single(s=>s.ServiceType==typeof(IHostedService)&&s.ImplementationType==typeof(AiQueueCoordinator));
                services.Remove(descriptor);
            }));
        using var teacher=host.CreateClient();using var staff=host.CreateClient();using var other=host.CreateClient();using var pupilHttp=host.CreateClient();
        async Task SignTeacher(HttpClient c,string workspace,string email)
        {
            using var response=await LoginAsync(c,workspace,email,Password);Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);
        }
        await SignTeacher(teacher,slug,slug+"@example.invalid");await SignTeacher(staff,slug,outside+"@example.invalid");await SignTeacher(other,outside,outside+"@example.invalid");
        using(var response=await pupilHttp.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=slug,code},ct))
        {
            Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            pupilHttp.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<StudentSessionResponse>(ct))!.AccessToken);
        }
        async Task<JsonElement> Require(Task<HttpResponseMessage> request,HttpStatusCode status)
        {
            using var response=await request;Assert.Equal(status,response.StatusCode);
            return await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:ct);
        }
        const string lessons="/api/v1/teacher/studio/lessons",generations="/api/v1/teacher/studio/generations",assignments="/api/v1/teacher/studio/assignments",pupilAssignments="/api/v1/student/studio/assignments";
        var oldLesson=Guid.NewGuid();var oldAssignment=Guid.NewGuid();
        var oldDocument=new{schemaVersion=1,title="Existing synthetic V1",pages=new[]{new{id="p",blocks=new[]{
            new{id="q",type="numeric-question",version=1,config=new{prompt="What is 2 + 2?"},rubric=new{correctAnswer=4,tolerance=0}}}}}};
        await Require(teacher.PutAsJsonAsync(lessons+"/"+oldLesson+"/draft",new{expectedRevision=0,document=oldDocument},ct),HttpStatusCode.Created);
        await Require(teacher.PostAsJsonAsync(lessons+"/"+oldLesson+"/publish",new{expectedRevision=1},ct),HttpStatusCode.OK);
        await Require(teacher.PutAsJsonAsync(assignments+"/"+oldAssignment,new{studioLessonId=oldLesson,version=1,classKind="individual",classId,recipientMembershipId=pupilId},ct),HttpStatusCode.Created);
        var oldAttempt=await Require(pupilHttp.PostAsJsonAsync(pupilAssignments+"/"+oldAssignment+"/attempt",new{operationId=Guid.NewGuid(),expectedRevision=0,answers=new[]{new{blockId="q",value=4}},submit=true},ct),HttpStatusCode.OK);
        Assert.Equal("submitted",oldAttempt.GetProperty("status").GetString());Assert.Equal(1,oldAttempt.GetProperty("points").GetInt32());
        var before=await Require(pupilHttp.GetAsync(pupilAssignments+"/"+oldAssignment,ct),HttpStatusCode.OK);
        string beforeDigest=StudioDocument.CanonicalJson(before);

        // Exactly the actual generation handler and local pure generator,
        // with no external process or spend in this HTTP-focused fixture.
        connection.IncludeErrorDetail=false;connection.MaxPoolSize=4;
        await using var data=NpgsqlDataSource.Create(connection.ConnectionString);
        var queue=new PostgresBackgroundJobQueue(data,BackgroundQueueSchema.Ai);
        var runner=new BackgroundJobRunner(queue,[new AiStudioGenerationHandler(data,new FixtureAiStudioWorker())],TimeProvider.System,
            new(TimeSpan.FromSeconds(12),TimeSpan.FromSeconds(3),TimeSpan.FromMilliseconds(20)));
        async Task<Guid> Enqueue(HttpClient c,string title)
        {
            var spec=new{schemaVersion=1,template="right-triangle",title,options=new{width=3,height=5}};
            var receipt=await Require(c.PostAsJsonAsync(generations,new{operationId=Guid.NewGuid(),spec},ct),HttpStatusCode.Accepted);
            return receipt.GetProperty("requestId").GetGuid();
        }
        async Task<JsonElement> Ready(HttpClient c,Guid id)
        {
            Assert.Equal(BackgroundJobRunOutcome.Succeeded,await runner.RunOneAsync(owner.WorkspaceId,ct));
            var view=await Require(c.GetAsync(generations+"/"+id,ct),HttpStatusCode.OK);
            Assert.Equal("ready",view.GetProperty("state").GetString());Assert.Equal(JsonValueKind.Null,view.GetProperty("originLessonId").ValueKind);
            var document=view.GetProperty("document");
            var numeric=document.GetProperty("pages")[0].GetProperty("blocks").EnumerateArray().Single(x=>x.GetProperty("type").GetString()=="numeric-question");
            Assert.Equal(7.5,numeric.GetProperty("rubric").GetProperty("correctAnswer").GetDouble());
            return view;
        }
        async Task<(int Lessons,int Versions,int Origins,int Assignments,int Attempts,int Rooms)> Counts()
        {
            await using var scope=factory.Services.CreateAsyncScope();
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var w=owner.WorkspaceId;
            return (await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."StudioLessons" WHERE workspace_id={w}""").SingleAsync(ct),
                await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."StudioLessonVersions" WHERE workspace_id={w}""").SingleAsync(ct),
                await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."StudioGenerationOrigins" WHERE workspace_id={w}""").SingleAsync(ct),
                await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."StudioAssignments" WHERE workspace_id={w}""").SingleAsync(ct),
                await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."StudioAttempts" WHERE workspace_id={w}""").SingleAsync(ct),
                await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."StudioInteractiveSessionBindings" WHERE workspace_id={w}""").SingleAsync(ct));
        }
        Assert.Equal((1,1,0,1,1,0),await Counts());

        // Valid mathematical receipt; inject wrong answer with a recomputed
        // plausible digest into this disposable test DB only. Plain Studio
        // schema accepts it, but generation-specific validation must not.
        var corrupted=await Enqueue(teacher,"SA12 corrupt candidate");var ready=await Ready(teacher,corrupted);
        var node=JsonNode.Parse(ready.GetProperty("document").GetRawText())!;
        var question=node["pages"]![0]!["blocks"]!.AsArray().Single(x=>x!["type"]!.GetValue<string>()=="numeric-question")!;
        question["rubric"]!["correctAnswer"]=75;
        var wrong=JsonSerializer.SerializeToElement(node);
        Assert.Empty(StudioDocument.Validate(wrong));
        var canonical=StudioDocument.CanonicalJson(wrong);var digest=Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(canonical)));
        Assert.NotEqual(ready.GetProperty("documentSha256").GetString(),digest);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(1,await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE tas_background_sa11.studio_results SET document={canonical},output_sha256={digest}
                WHERE workspace_id={owner.WorkspaceId} AND request_id={corrupted}
                """,ct));
        }
        var invalid=await Require(teacher.GetAsync(generations+"/"+corrupted,ct),HttpStatusCode.OK);
        Assert.Equal("failed",invalid.GetProperty("state").GetString());Assert.Equal(JsonValueKind.Null,invalid.GetProperty("document").ValueKind);
        Assert.Equal(JsonValueKind.Null,invalid.GetProperty("originLessonId").ValueKind);
        var impossibleDraft=Guid.NewGuid();
        var denied=await Require(teacher.PutAsJsonAsync(generations+"/"+corrupted+"/draft",new{lessonId=impossibleDraft},ct),HttpStatusCode.Conflict);
        Assert.Equal("generation_not_ready",denied.GetProperty("code").GetString());
        using(var nonexistent=await teacher.GetAsync(lessons+"/"+impossibleDraft,ct))Assert.Equal(HttpStatusCode.NotFound,nonexistent.StatusCode);
        using(var foreignRead=await other.GetAsync(generations+"/"+corrupted,ct))Assert.Equal(HttpStatusCode.NotFound,foreignRead.StatusCode);
        using(var learnerRead=await pupilHttp.GetAsync(generations+"/"+corrupted,ct))Assert.Equal(HttpStatusCode.Forbidden,learnerRead.StatusCode);
        Assert.Equal((1,1,0,1,1,0),await Counts());

        // Ready result from an ordinary teacher must not become an owner
        // draft after the original author's actual workspace membership is
        // revoked. Existing old result remains available to its legitimate
        // pupil, unrelated to generation actor's entitlement.
        var authorReceipt=await Enqueue(staff,"SA12 revoked author candidate");await Ready(staff,authorReceipt);
        using(var revoke=await teacher.PostAsync("/api/v1/teacher/workspace-access/members/"+staffMember+"/revoke",null,ct))
            Assert.Equal(HttpStatusCode.NoContent,revoke.StatusCode);
        var cannotClaim=await Require(teacher.PutAsJsonAsync(generations+"/"+authorReceipt+"/draft",new{lessonId=Guid.NewGuid()},ct),HttpStatusCode.Conflict);
        Assert.Equal("generation_author_unavailable",cannotClaim.GetProperty("code").GetString());
        using(var revoked=await staff.PutAsJsonAsync(generations+"/"+authorReceipt+"/draft",new{lessonId=Guid.NewGuid()},ct))
            Assert.Contains(revoked.StatusCode,new[]{HttpStatusCode.Unauthorized,HttpStatusCode.Forbidden,HttpStatusCode.NotFound});
        Assert.Equal((1,1,0,1,1,0),await Counts());

        // Cancel before claim: no result or materialization; no reuse of prior
        // ready receipt and no automatic new publication.
        var cancelled=await Enqueue(teacher,"SA12 canceled candidate");
        var cancel=await Require(teacher.PostAsync(generations+"/"+cancelled+"/cancel",null,ct),HttpStatusCode.OK);
        Assert.Equal(cancelled,cancel.GetProperty("id").GetGuid());Assert.Equal("cancelled",cancel.GetProperty("state").GetString());
        Assert.Equal(BackgroundJobRunOutcome.Idle,await runner.RunOneAsync(owner.WorkspaceId,ct));
        var canceledView=await Require(teacher.GetAsync(generations+"/"+cancelled,ct),HttpStatusCode.OK);
        Assert.Equal("cancelled",canceledView.GetProperty("state").GetString());Assert.Equal(JsonValueKind.Null,canceledView.GetProperty("document").ValueKind);
        var canceledDraft=await Require(teacher.PutAsJsonAsync(generations+"/"+cancelled+"/draft",new{lessonId=Guid.NewGuid()},ct),HttpStatusCode.Conflict);
        Assert.Equal("generation_not_ready",canceledDraft.GetProperty("code").GetString());
        var history=await Require(teacher.GetAsync(generations,ct),HttpStatusCode.OK);
        Assert.Equal(3,history.GetProperty("items").GetArrayLength());
        Assert.All(history.GetProperty("items").EnumerateArray(),r=>Assert.Equal(JsonValueKind.Null,r.GetProperty("document").ValueKind));
        Assert.Equal((1,1,0,1,1,0),await Counts());
        var after=await Require(pupilHttp.GetAsync(pupilAssignments+"/"+oldAssignment,ct),HttpStatusCode.OK);
        Assert.Equal(beforeDigest,StudioDocument.CanonicalJson(after));
        Assert.Equal(1,after.GetProperty("version").GetInt32());
    }

}
