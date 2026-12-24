using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using TestingHosting.Platform.AI;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa13WorkspaceUsageReturnsOnlyCurrentOwnerLedgerTotalsAndEffectiveCapabilities()
    {
        RequireHttpWriteTestDatabase();
        using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(2));var ct=lifetime.Token;
        await using(var scope=factory.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var tag=Guid.NewGuid().ToString("N")[..10];var slug="usage-"+tag;var outside="usage-outside-"+tag;
        var owner=await SeedAsync(factory,slug,slug+"@example.invalid","owner");
        var foreign=await SeedAsync(factory,outside,outside+"@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"PRIVATE_PUPIL_"+tag,true);
        var staffMember=Guid.NewGuid();var classId=Guid.NewGuid();Guid program,studentId;
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil,ct);
            program=member.ProgramId;studentId=member.StudentId;
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=staffMember,WorkspaceId=owner.WorkspaceId,
                TeacherUserId=foreign.TeacherId,Role="teacher"});
            db.TeacherClasses.Add(new TeacherClass{Id=classId,WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),
                StudentMembershipId=pupil,StudentId=studentId,Title="PRIVATE_CLASS_"+tag});
            await db.SaveChangesAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({owner.WorkspaceId},'restricted',1,{owner.MembershipId},now())
                """,ct);
        }
        // Local capability can be enabled in IntegrationTests; pause the test
        // host's asynchronous coordinator so the seeded pending jobs remain
        // deterministically observable. No actual generation/provider cost.
        using var host=factory.WithWebHostBuilder(b=>b.ConfigureAppConfiguration((_,c)=>c.AddInMemoryCollection(
            new Dictionary<string,string?>{["AiGateway:LocalEnabled"]="true",["TeacherAssignments:ShadowEnabled"]="true"}))
            .ConfigureTestServices(services=>{
                var coordinator=services.Single(s=>s.ServiceType==typeof(IHostedService)&&s.ImplementationType==typeof(AiQueueCoordinator));
                services.Remove(coordinator);
            }));
        using var own=host.CreateClient();using var staff=host.CreateClient();using var other=host.CreateClient();using var anonymous=host.CreateClient();
        async Task Login(HttpClient client,string workspace,string email)
        {
            using var response=await LoginAsync(client,workspace,email,Password);response.EnsureSuccessStatusCode();
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);
        }
        await Login(own,slug,slug+"@example.invalid");
        await Login(staff,slug,outside+"@example.invalid");
        await Login(other,outside,outside+"@example.invalid");
        const string usage="/api/v1/teacher/workspace-access/usage";
        Assert.Equal(HttpStatusCode.Unauthorized,(await anonymous.GetAsync(usage,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await staff.GetAsync(usage,ct)).StatusCode);

        async Task<JsonElement> Require(Task<HttpResponseMessage> task,HttpStatusCode status)
        {
            using var response=await task;Assert.Equal(status,response.StatusCode);
            return await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        }
        // Exercise the existing native homework and Studio draft writers, so
        // their scoped FK identities are real and no fabricated assignment
        // joins or hidden result assertions are needed.
        const string hw="/api/v1/teacher/homework/native/";
        var task=(await Require(own.PostAsJsonAsync(hw+"tasks",new CreateNativeTaskRequest(Guid.NewGuid(),program,
            "PRIVATE_TASK_"+tag,"Show your work"),ct),HttpStatusCode.Created)).GetProperty("id").GetGuid();
        var assignment=(await Require(own.PostAsJsonAsync(hw+"context-assignments",
            new AssignNativeTaskRequest(Guid.NewGuid(),task,[pupil],24,IndividualClassId:classId),ct),HttpStatusCode.Created))[0].GetGuid();
        var lesson=Guid.NewGuid();
        var doc=new {schemaVersion=1,title="PRIVATE_LESSON_"+tag,pages=new[]{new{id="p",blocks=new[]{
            new{id="b",type="theory",version=1,config=new{text="Private content"}}}}}};
        await Require(own.PutAsJsonAsync($"/api/v1/teacher/studio/lessons/{lesson:D}/draft",
            new {expectedRevision=0,document=doc},ct),HttpStatusCode.Created);
        var fileA=Guid.NewGuid();var fileB=Guid.NewGuid();
        async Task Upload(Guid operation,byte[] content,string name)
        {
            using var response=await own.PostAsync($"/api/v1/teacher/files/{operation:D}?fileName={name}&title={name}",new ByteArrayContent(content),ct);
            Assert.Equal(HttpStatusCode.Created,response.StatusCode);
        }
        await Upload(fileA,[65,66,67,68,69],"privateA.txt");
        await Upload(fileB,[65,66,67,68,69,70,71],"privateB.txt");

        // Seed exact usage states in the disposable DB. Reservations include
        // retained "removed" and uncertain "uploading" bytes, per actual quota
        // writer. The overview must not expose their source IDs, names or data.
        var now=TimeProvider.System.GetUtcNow();var digest=new string('a',64);var emptyPayload="{}";
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.TeacherFileAssets.Where(x=>x.WorkspaceId==owner.WorkspaceId&&x.RequestId==fileB)
                .ExecuteUpdateAsync(set=>set.SetProperty(x=>x.DeletedAt,now),ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."NativeHomeworkSubmissionAttachments"
                    (workspace_id,assignment_id,id,membership_id,student_id,program_id,file_name,content_type,size_bytes,
                     sha256,state,created_at,removed_at)
                VALUES ({owner.WorkspaceId},{assignment},{Guid.NewGuid()},{pupil},{studentId},{program},'PRIVATE_REMOVED.pdf','application/pdf',
                    123,{digest},'removed',{now},{now}),
                    ({owner.WorkspaceId},{assignment},{Guid.NewGuid()},{pupil},{studentId},{program},'PRIVATE_PENDING.pdf','application/pdf',
                    456,{digest},'uploading',{now},NULL)
                """,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO tas_background_sa11.daily_budgets(workspace_id,day_utc,accepted_count,generation_count)
                VALUES ({owner.WorkspaceId},(clock_timestamp() AT TIME ZONE 'UTC')::date,7,2),
                       ({owner.WorkspaceId},(clock_timestamp() AT TIME ZONE 'UTC')::date-1,31,9),
                       ({foreign.WorkspaceId},(clock_timestamp() AT TIME ZONE 'UTC')::date,13,3)
                """,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO tas_background_sa11.jobs (workspace_id,job_id,kind,idempotency_key,payload,max_attempts,state,finished_at)
                VALUES ({owner.WorkspaceId},{Guid.NewGuid()},'sa11.homework.grade.v1','usage-grade-1',CAST({emptyPayload} AS jsonb),3,'queued',NULL),
                    ({owner.WorkspaceId},{Guid.NewGuid()},'sa11.homework.grade.v1','usage-grade-2',CAST({emptyPayload} AS jsonb),3,'queued',NULL),
                    ({owner.WorkspaceId},{Guid.NewGuid()},'sa12.studio.generate.v1','usage-generation',CAST({emptyPayload} AS jsonb),3,'queued',NULL),
                    ({owner.WorkspaceId},{Guid.NewGuid()},'sa12.studio.generate.v1','usage-cancelled',CAST({emptyPayload} AS jsonb),3,'cancelled',clock_timestamp()),
                    ({foreign.WorkspaceId},{Guid.NewGuid()},'sa11.homework.grade.v1','foreign-job',CAST({emptyPayload} AS jsonb),3,'queued',NULL)
                """,ct);
        }

        async Task<JsonElement> View(HttpClient c,CancellationToken? requestToken=null)
        {
            var token=requestToken??ct;
            using var response=await c.GetAsync(usage,token);response.EnsureSuccessStatusCode();Assert.True(response.Headers.CacheControl?.NoStore==true);
            var view=await response.Content.ReadFromJsonAsync<JsonElement>(token);var text=view.GetRawText();
            foreach(var privateText in new[]{tag,owner.WorkspaceId.ToString(),pupil.ToString(),assignment.ToString(),lesson.ToString(),digest,
                "PRIVATE_", "privateA.txt", "privateB.txt"})
                Assert.DoesNotContain(privateText,text,StringComparison.OrdinalIgnoreCase);
            return view;
        }
        JsonElement actual;
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            using var deadline=CancellationTokenSource.CreateLinkedTokenSource(ct);
            deadline.CancelAfter(TimeSpan.FromSeconds(10));
            await using var fence=await db.Database.BeginTransactionAsync(deadline.Token);
            // The aggregate GET must complete before a concurrent shared read releases.
            await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock_shared(8175201964312)",deadline.Token);
            actual=await View(own,deadline.Token);
            await fence.CommitAsync(deadline.Token);
        }
        var ai=actual.GetProperty("ai");var studio=actual.GetProperty("studio");var storage=actual.GetProperty("storage");
        Assert.True(ai.GetProperty("available").GetBoolean());Assert.Equal("local-deterministic",ai.GetProperty("provider").GetString());
        Assert.Equal(7,ai.GetProperty("acceptedToday").GetInt32());Assert.Equal(2,ai.GetProperty("generationToday").GetInt32());
        Assert.Equal(3,ai.GetProperty("outstanding").GetInt32());Assert.Equal(1,ai.GetProperty("generationOutstanding").GetInt32());
        Assert.Equal(50,ai.GetProperty("dailyLimit").GetInt32());Assert.Equal(10,ai.GetProperty("generationDailyLimit").GetInt32());
        Assert.Equal(4,ai.GetProperty("outstandingLimit").GetInt32());Assert.Equal(1,ai.GetProperty("generationOutstandingLimit").GetInt32());
        Assert.Equal(0,ai.GetProperty("reservedTokens").GetInt64());Assert.Equal(0,ai.GetProperty("reservedCostMicros").GetInt64());
        Assert.Equal(1,studio.GetProperty("lessonCount").GetInt32());Assert.Equal(100,studio.GetProperty("lessonLimit").GetInt32());
        Assert.Equal(40,studio.GetProperty("versionsPerLesson").GetInt32());
        Assert.Equal(5,storage.GetProperty("libraryBytes").GetInt64());Assert.Equal(579,storage.GetProperty("homeworkReservedBytes").GetInt64());
        Assert.Equal(584,storage.GetProperty("combinedBytes").GetInt64());Assert.Equal(104857600,storage.GetProperty("combinedLimitBytes").GetInt64());
        Assert.Equal(52428800,storage.GetProperty("homeworkLimitBytes").GetInt64());Assert.Equal(5242880,storage.GetProperty("maxFileBytes").GetInt32());
        Assert.Equal(2,storage.GetProperty("homeworkReservations").GetInt32());Assert.Equal(200,storage.GetProperty("homeworkReservationLimit").GetInt32());
        var features=actual.GetProperty("features");
        Assert.True(features.GetProperty("localHomeworkEvaluation").GetBoolean());Assert.True(features.GetProperty("localLessonGeneration").GetBoolean());
        Assert.False(features.GetProperty("externalAi").GetBoolean());Assert.False(features.GetProperty("externalReminders").GetBoolean());
        Assert.False(features.GetProperty("saasBillingEnabled").GetBoolean());Assert.False(features.GetProperty("recordingAvailable").GetBoolean());
        Assert.False(features.GetProperty("libraryDirectS3").GetBoolean());Assert.False(features.GetProperty("homeworkAttachments").GetBoolean());
        var isolated=await View(other);Assert.Equal(13,isolated.GetProperty("ai").GetProperty("acceptedToday").GetInt32());
        Assert.Equal(0,isolated.GetProperty("studio").GetProperty("lessonCount").GetInt32());
        Assert.Equal(0,isolated.GetProperty("storage").GetProperty("combinedBytes").GetInt64());
        // Usage is read-only. Repeated reads do not charge quota or write
        // acknowledgment/audit/grade/S3/plan entries.
        var again=await View(own);
        Assert.Equal(ai.GetRawText(),again.GetProperty("ai").GetRawText());
        Assert.Equal(storage.GetRawText(),again.GetProperty("storage").GetRawText());
        // Actual audited owner policy pause affects effective availability and
        // queued counts, not daily admission usage or resource counts.
        using var pause=await own.PatchAsJsonAsync("/api/v1/teacher/workspace-access/feature-controls",
            new{operationId=Guid.NewGuid(),expectedRevision=0,homeworkEnabled=false,studioEnabled=true},ct);
        pause.EnsureSuccessStatusCode();
        var paused=await View(own);Assert.False(paused.GetProperty("features").GetProperty("localHomeworkEvaluation").GetBoolean());
        Assert.True(paused.GetProperty("features").GetProperty("localLessonGeneration").GetBoolean());
        Assert.Equal(1,paused.GetProperty("ai").GetProperty("outstanding").GetInt32());
        Assert.Equal(7,paused.GetProperty("ai").GetProperty("acceptedToday").GetInt32());
        Assert.Equal(storage.GetRawText(),paused.GetProperty("storage").GetRawText());
    }
}
