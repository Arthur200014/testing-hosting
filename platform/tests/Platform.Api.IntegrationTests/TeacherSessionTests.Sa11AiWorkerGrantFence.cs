using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Npgsql;
using TestingHosting.Platform.AI;
using TestingHosting.Platform.BackgroundJobs;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    // Real API enqueue and grant revoke, real PostgreSQL queue/handler/receipt.
    // Provider is an isolated deterministic fixture held at its result barrier,
    // not a paid call or an arbitrary model. No production or real pupil data.
    [Fact]
    public async Task Sa11AiWorkerCurrentGrantFencesBeforeDispatchAndAfterChildResult()
    {
        var connection=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")
            ?? throw new InvalidOperationException("Disposable SA11 test database is required."));
        var loopback=connection.Host is "127.0.0.1" or "localhost" or "::1";
        var compose=connection.Host=="test-db"&&connection.Database=="platform_tests"&&connection.Username=="platform_tests";
        if ((!loopback||connection.Database?.Contains("test",StringComparison.OrdinalIgnoreCase)!=true)&&!compose)
            throw new InvalidOperationException("SA11 grant test requires the isolated loopback or Compose fixture database.");
        using var lifetime=new CancellationTokenSource(TimeSpan.FromSeconds(75));
        var ct=lifetime.Token;
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.Database.MigrateAsync(ct);
            Assert.Empty(await db.Database.GetPendingMigrationsAsync(ct));
        }
        var suffix=Guid.NewGuid().ToString("N")[..10];
        var slug="ai-grant-"+suffix;var ownerEmail=slug+"@example.invalid";
        var staffSlug="ai-staff-"+suffix;var staffEmail=staffSlug+"@example.invalid";
        var owner=await SeedAsync(factory,slug,ownerEmail,"owner");
        var staffIdentity=await SeedAsync(factory,staffSlug,staffEmail,"owner");
        var staffMembership=Guid.NewGuid();var taskId=Guid.NewGuid();
        var pupils=new Guid[3];var classes=new Guid[3];var assignments=new Guid[3];var grants=new Guid[3];var submissions=new Guid[3];var operations=new Guid[3];
        for(int i=0;i<3;i++)
        {
            pupils[i]=await SeedStudentAsync(factory,owner.WorkspaceId,"AI fence synthetic "+suffix+" "+i,true);
            classes[i]=Guid.NewGuid();assignments[i]=Guid.NewGuid();grants[i]=Guid.NewGuid();submissions[i]=Guid.NewGuid();operations[i]=Guid.NewGuid();
        }
        var otherPupil=await SeedStudentAsync(factory,staffIdentity.WorkspaceId,"AI fence independent tenant "+suffix,true);
        var otherTask=Guid.NewGuid();var otherAssignment=Guid.NewGuid();var otherClass=Guid.NewGuid();var otherSubmission=Guid.NewGuid();
        Guid programId,otherProgram;
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var members=await db.WorkspaceStudentMemberships.Where(m=>pupils.Contains(m.Id)).ToDictionaryAsync(m=>m.Id,ct);
            programId=members[pupils[0]].ProgramId;
            db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=staffMembership,WorkspaceId=owner.WorkspaceId,TeacherUserId=staffIdentity.TeacherId,Role="teacher"});
            var now=DateTimeOffset.UtcNow;
            db.NativeHomeworkTasks.Add(new NativeHomeworkTask{Id=taskId,WorkspaceId=owner.WorkspaceId,ProgramId=programId,
                RequestId=Guid.NewGuid(),Title="SA11 synthetic numeric",Prompt="Введите 1/2.",CreatedAt=now});
            for(int i=0;i<3;i++)
            {
                var member=members[pupils[i]];Assert.Equal(programId,member.ProgramId);
                db.TeacherClasses.Add(new TeacherClass{Id=classes[i],WorkspaceId=owner.WorkspaceId,RequestId=Guid.NewGuid(),
                    StudentMembershipId=member.Id,StudentId=member.StudentId,Title="SA11 grant fixture "+i});
                db.NativeHomeworkAssignments.Add(new NativeHomeworkAssignment{Id=assignments[i],WorkspaceId=owner.WorkspaceId,
                    ProgramId=programId,TaskId=taskId,MembershipId=member.Id,StudentId=member.StudentId,RequestId=Guid.NewGuid(),
                    IndividualClassId=classes[i],AssignedAt=now.AddMinutes(-1),DeadlineAt=now.AddDays(1),Answer="0,5",SubmissionId=submissions[i],SubmittedAt=now});
            }
            var other=await db.WorkspaceStudentMemberships.SingleAsync(m=>m.Id==otherPupil,ct);otherProgram=other.ProgramId;
            db.NativeHomeworkTasks.Add(new NativeHomeworkTask{Id=otherTask,WorkspaceId=staffIdentity.WorkspaceId,ProgramId=otherProgram,
                RequestId=Guid.NewGuid(),Title="SA11 independent tenant numeric",Prompt="Введите 1/2.",CreatedAt=now});
            db.TeacherClasses.Add(new TeacherClass{Id=otherClass,WorkspaceId=staffIdentity.WorkspaceId,RequestId=Guid.NewGuid(),
                StudentMembershipId=other.Id,StudentId=other.StudentId,Title="SA11 independent tenant"});
            db.NativeHomeworkAssignments.Add(new NativeHomeworkAssignment{Id=otherAssignment,WorkspaceId=staffIdentity.WorkspaceId,
                ProgramId=otherProgram,TaskId=otherTask,MembershipId=other.Id,StudentId=other.StudentId,RequestId=Guid.NewGuid(),
                IndividualClassId=otherClass,AssignedAt=now.AddMinutes(-1),DeadlineAt=now.AddDays(1),Answer="1/2",SubmissionId=otherSubmission,SubmittedAt=now});
            await db.SaveChangesAsync(ct);
        }
        // Stop only the automatic AI coordinator in this isolated HTTP host.
        // Drive the exact production queue + job handler explicitly to place
        // revocations on either side of the dispatch/result boundary.
        using var host=factory.WithWebHostBuilder(builder=>builder
            .ConfigureAppConfiguration((_,config)=>config.AddInMemoryCollection(new Dictionary<string,string?>
            { ["AiGateway:LocalEnabled"]="true",["TeacherAssignments:ShadowEnabled"]="true" }))
            .ConfigureTestServices(services=>{
                var coordinator=services.Single(d=>d.ServiceType==typeof(IHostedService)&&d.ImplementationType==typeof(AiQueueCoordinator));
                services.Remove(coordinator);
            }));
        using var ownerHttp=host.CreateClient();using var staffHttp=host.CreateClient();using var otherHttp=host.CreateClient();
        Assert.Empty(host.Services.GetServices<IHostedService>().OfType<AiQueueCoordinator>());
        async Task<TeacherLoginResponse> SignIn(HttpClient c,string email,string? workspace=null)
        {
            using var response=await LoginAsync(c,workspace??slug,email,Password);Assert.Equal(HttpStatusCode.OK,response.StatusCode);
            var value=(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(cancellationToken:ct))!;
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",value.AccessToken);return value;
        }
        await SignIn(ownerHttp,ownerEmail);await SignIn(staffHttp,staffEmail);await SignIn(otherHttp,staffEmail,staffSlug);
        const string api="/api/v1/teacher/homework/native/";
        const string grantPath="/api/v1/teacher/workspace-access/class-assignments";
        string Assignment(int i)=>api+"assignments/"+assignments[i].ToString("D");
        using(var published=await ownerHttp.PostAsJsonAsync(api+"tasks/"+taskId+"/rubrics",new{
            requestId=Guid.NewGuid(),expectedVersion=0,rubric=new {schemaVersion=1,kind="numeric",expectedAnswer="1/2",tolerance="0"}},ct))
        {
            Assert.Equal(HttpStatusCode.Created,published.StatusCode);
            Assert.Equal(1,(await published.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:ct)).GetProperty("version").GetInt32());
        }
        using(var published=await otherHttp.PostAsJsonAsync(api+"tasks/"+otherTask+"/rubrics",new{
            requestId=Guid.NewGuid(),expectedVersion=0,rubric=new {schemaVersion=1,kind="numeric",expectedAnswer="1/2",tolerance="0"}},ct))
            Assert.Equal(HttpStatusCode.Created,published.StatusCode);
        // All three immutable assignment pins are ordinary synthetic rows;
        // canonical publication above provides the actual server rubric digest.
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            foreach(var id in assignments)
                Assert.Equal(1,await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."NativeHomeworkAssignmentRubrics"(workspace_id,assignment_id,task_id,program_id,rubric_version)
                    VALUES ({owner.WorkspaceId},{id},{taskId},{programId},1)
                    """,ct));
            Assert.Equal(1,await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."NativeHomeworkAssignmentRubrics"(workspace_id,assignment_id,task_id,program_id,rubric_version)
                VALUES ({staffIdentity.WorkspaceId},{otherAssignment},{otherTask},{otherProgram},1)
                """,ct));
        }
        for(int i=0;i<3;i++)
        {
            using var granted=await ownerHttp.PostAsJsonAsync(grantPath,new {requestId=grants[i],teacherMembershipId=staffMembership,classKind="individual",classId=classes[i]},ct);
            Assert.Equal(HttpStatusCode.Created,granted.StatusCode);
            using var visible=await staffHttp.GetAsync(Assignment(i)+"/review",ct);Assert.Equal(HttpStatusCode.OK,visible.StatusCode);
        }
        async Task<Guid> Enqueue(int i)
        {
            using var response=await staffHttp.PostAsJsonAsync(Assignment(i)+"/evaluation",new {operationId=operations[i]},ct);
            Assert.Equal(HttpStatusCode.Accepted,response.StatusCode);
            return (await response.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:ct)).GetProperty("requestId").GetGuid();
        }
        async Task Revoke(int i)
        {
            using var response=await ownerHttp.PostAsync(grantPath+"/"+grants[i]+"/revoke",null,ct);
            Assert.Equal(HttpStatusCode.NoContent,response.StatusCode);
            using var denied=await staffHttp.GetAsync(Assignment(i)+"/review",ct);Assert.Equal(HttpStatusCode.NotFound,denied.StatusCode);
        }
        async Task VerifyNoResult(int i,Guid request)
        {
            using var read=await ownerHttp.GetAsync(Assignment(i)+"/review",ct);Assert.Equal(HttpStatusCode.OK,read.StatusCode);
            var view=await read.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:ct);
            var job=view.GetProperty("request");Assert.Equal(request,job.GetProperty("id").GetGuid());
            Assert.Equal("failed",job.GetProperty("state").GetString());Assert.Equal(JsonValueKind.Null,job.GetProperty("evidence").ValueKind);
            Assert.Equal(JsonValueKind.Null,view.GetProperty("decision").ValueKind);
            await using var scope=factory.Services.CreateAsyncScope();
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var row=await db.NativeHomeworkAssignments.AsNoTracking().SingleAsync(a=>a.Id==assignments[i],ct);
            Assert.Null(row.ScorePercent);Assert.Null(row.GradeRequestId);Assert.Null(row.GradedAt);Assert.Null(row.TeacherFeedback);
            Assert.Equal("0,5",row.Answer);Assert.Equal(submissions[i],row.SubmissionId);
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM tas_background_sa11.results
                WHERE workspace_id={owner.WorkspaceId} AND request_id={request}
                """).SingleAsync(ct));
        }
        connection.IncludeErrorDetail=false;connection.MaxPoolSize=4;
        await using var data=NpgsqlDataSource.Create(connection.ConnectionString);
        var queue=new PostgresBackgroundJobQueue(data,BackgroundQueueSchema.Ai);
        BackgroundJobRunner Runner(IAiLocalWorker worker)=>new(queue,[new AiJobHandler(data,worker)],TimeProvider.System,
            new(TimeSpan.FromSeconds(12),TimeSpan.FromSeconds(3),TimeSpan.FromMilliseconds(20)));

        // 1. Grant revoked after durable enqueue, before claim/dispatch.
        var before=await Enqueue(0);await Revoke(0);
        var count=new Sa11GatedWorker(false);var deniedRunner=Runner(count);
        var deniedOutcome=await deniedRunner.RunOneAsync(owner.WorkspaceId,ct);
        Assert.Equal(BackgroundJobRunOutcome.DeadLettered,deniedOutcome);
        Assert.Equal(0,count.Calls);await VerifyNoResult(0,before);

        // 2. Grant revoked while the already calculated local child result is
        // held before returning to the handler. Revocation must complete while
        // the child is held; an attempt to hold class locks across evaluation
        // would deadlock this bounded barrier. Commit must recheck the grant.
        var inflight=await Enqueue(1);var gate=new Sa11GatedWorker(true);var liveRunner=Runner(gate);
        var running=liveRunner.RunOneAsync(owner.WorkspaceId,ct);
        try
        {
            await gate.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5),ct);Assert.Equal(1,gate.Calls);
            await Revoke(1).WaitAsync(TimeSpan.FromSeconds(5),ct);
        }
        finally {gate.Release.TrySetResult(true);}
        var after=await running.WaitAsync(TimeSpan.FromSeconds(10),ct);
        Assert.Equal(BackgroundJobRunOutcome.DeadLettered,after);Assert.Equal(1,gate.Calls);await VerifyNoResult(1,inflight);

        // 3. Active grant control: actual local proposal succeeds while official
        // grade remains null. Old revoked resources cannot block unrelated work.
        var control=await Enqueue(2);var active=new Sa11GatedWorker(false);
        Assert.Equal(BackgroundJobRunOutcome.Succeeded,await Runner(active).RunOneAsync(owner.WorkspaceId,ct));
        Assert.Equal(1,active.Calls);
        using(var read=await staffHttp.GetAsync(Assignment(2)+"/review",ct))
        {
            Assert.Equal(HttpStatusCode.OK,read.StatusCode);var view=await read.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:ct);
            Assert.Equal("evaluated",view.GetProperty("status").GetString());
            var job=view.GetProperty("request");Assert.Equal(control,job.GetProperty("id").GetGuid());
            Assert.Equal("ready",job.GetProperty("state").GetString());Assert.Equal(100,job.GetProperty("evidence").GetProperty("suggestedScorePercent").GetInt32());
        }
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(0,await db.NativeHomeworkAssignments.CountAsync(a=>assignments.Contains(a.Id)&&a.ScorePercent!=null,ct));
        }
        // Existing same-snapshot retries need not reserve quota again, but an
        // operation already bound to another assignment must conflict even
        // when this assignment already has evidence/request history.
        async Task<(int Requests,int Jobs,int Results,int Accepted)> Counts()
        {
            await using var q=data.CreateCommand("""
                SELECT (SELECT count(*)::int FROM tas_background_sa11.requests WHERE workspace_id=@w),
                  (SELECT count(*)::int FROM tas_background_sa11.jobs WHERE workspace_id=@w),
                  (SELECT count(*)::int FROM tas_background_sa11.results WHERE workspace_id=@w),
                  (SELECT coalesce(sum(accepted_count),0)::int FROM tas_background_sa11.daily_budgets WHERE workspace_id=@w)
                """);
            q.Parameters.AddWithValue("w",owner.WorkspaceId);
            await using var reader=await q.ExecuteReaderAsync(ct);Assert.True(await reader.ReadAsync(ct));
            return (reader.GetInt32(0),reader.GetInt32(1),reader.GetInt32(2),reader.GetInt32(3));
        }
        var counts=await Counts();Assert.Equal((3,3,1,3),counts);
        foreach(var operation in new[]{operations[0],Guid.NewGuid()})
        {
            using var replay=await ownerHttp.PostAsJsonAsync(Assignment(0)+"/evaluation",new {operationId=operation},ct);
            Assert.Equal(HttpStatusCode.OK,replay.StatusCode);
            Assert.Equal(before,(await replay.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:ct)).GetProperty("requestId").GetGuid());
        }
        using(var conflict=await ownerHttp.PostAsJsonAsync(Assignment(0)+"/evaluation",new {operationId=operations[1]},ct))
        {
            Assert.Equal(HttpStatusCode.Conflict,conflict.StatusCode);
            Assert.Equal("evaluation_conflict",(await conflict.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:ct)).GetProperty("code").GetString());
        }
        Assert.Equal(counts,await Counts());
        // Idempotency lives in a workspace, not a global operation namespace.
        // The second teacher is owner there but was assigned staff in the first.
        var otherPath=api+"assignments/"+otherAssignment;
        using(var independent=await otherHttp.PostAsJsonAsync(otherPath+"/evaluation",new {operationId=operations[0]},ct))
        {
            Assert.Equal(HttpStatusCode.Accepted,independent.StatusCode);
            var otherRequest=(await independent.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:ct)).GetProperty("requestId").GetGuid();
            Assert.NotEqual(before,otherRequest);
        }
        var independentWorker=new Sa11GatedWorker(false);
        Assert.Equal(BackgroundJobRunOutcome.Succeeded,await Runner(independentWorker).RunOneAsync(staffIdentity.WorkspaceId,ct));
        Assert.Equal(1,independentWorker.Calls);Assert.Equal(counts,await Counts());
        using(var otherReview=await otherHttp.GetAsync(otherPath+"/review",ct))
        {
            Assert.Equal(HttpStatusCode.OK,otherReview.StatusCode);
            Assert.Equal("evaluated",(await otherReview.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:ct)).GetProperty("status").GetString());
        }
        using(var foreignRead=await ownerHttp.GetAsync(otherPath+"/review",ct))Assert.Equal(HttpStatusCode.NotFound,foreignRead.StatusCode);

        // Deliberate synthetic storage corruption (not a product write path):
        // the input/rubric hashes remain original, but plausible-looking wrong
        // evidence is inserted into the receipt. Read/grade must revalidate
        // exact deterministic semantics, never merely accept a plausible shape.
        var corrupted=JsonSerializer.Serialize(new NumericHomeworkEvidence("numeric-v1","mismatch","1/2",0,"outside_tolerance"),AiGatewayContract.Wire);
        await using(var q=data.CreateCommand("""
            UPDATE tas_background_sa11.results SET evidence=CAST(@evidence AS jsonb)
            WHERE workspace_id=@w AND request_id=@request
            """))
        {
            q.Parameters.AddWithValue("w",owner.WorkspaceId);q.Parameters.AddWithValue("request",control);q.Parameters.AddWithValue("evidence",corrupted);
            Assert.Equal(1,await q.ExecuteNonQueryAsync(ct));
        }
        using(var badRead=await staffHttp.GetAsync(Assignment(2)+"/review",ct))
        {
            Assert.True(badRead.StatusCode is HttpStatusCode.OK or HttpStatusCode.ServiceUnavailable);
            if(badRead.IsSuccessStatusCode)
            {
                var view=await badRead.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:ct);
                Assert.NotEqual("evaluated",view.GetProperty("status").GetString());
                var job=view.GetProperty("request");
                if(job.ValueKind!=JsonValueKind.Null)
                {Assert.NotEqual("ready",job.GetProperty("state").GetString());Assert.Equal(JsonValueKind.Null,job.GetProperty("evidence").ValueKind);}
            }
        }
        using(var invalidGrade=await staffHttp.PostAsJsonAsync(api+"grades",new {requestId=Guid.NewGuid(),assignmentId=assignments[2],scorePercent=0,
            feedback="Synthetic invalid receipt",evaluationId=control,decision="accepted"},ct))
        {
            Assert.Equal(HttpStatusCode.Conflict,invalidGrade.StatusCode);
            // Existing NativeWrite returns ProblemDetails for grade conflicts.
            var problem=await invalidGrade.Content.ReadFromJsonAsync<JsonElement>(cancellationToken:ct);
            Assert.Equal(409,problem.GetProperty("status").GetInt32());
            Assert.Equal("{ code = evaluation_not_ready }",problem.GetProperty("title").GetString());
        }
        Assert.Equal(counts,await Counts());
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(0,await db.NativeHomeworkAssignments.CountAsync(a=>assignments.Contains(a.Id)&&a.ScorePercent!=null,ct));
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."NativeHomeworkReviewDecisions" WHERE workspace_id={owner.WorkspaceId}
                """).SingleAsync(ct));
        }
        // The authorized owner can still explicitly use the original manual
        // grade writer for a revoked staff assignment; the AI result is absent.
        using(var grade=await ownerHttp.PostAsJsonAsync(api+"grades",new {requestId=Guid.NewGuid(),assignmentId=assignments[0],scorePercent=61,feedback="Synthetic manual grade"},ct))
            Assert.Equal(HttpStatusCode.Created,grade.StatusCode);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(61,await db.NativeHomeworkAssignments.Where(a=>a.Id==assignments[0]).Select(a=>a.ScorePercent).SingleAsync(ct));
            Assert.Equal(1,await db.NativeHomeworkAssignments.CountAsync(a=>assignments.Contains(a.Id)&&a.ScorePercent!=null,ct));
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."NativeHomeworkReviewDecisions"
                WHERE workspace_id={owner.WorkspaceId} AND assignment_id={assignments[0]}
                """).SingleAsync(ct));
        }
    }

    private sealed class Sa11GatedWorker(bool hold):IAiLocalWorker
    {
        private int calls;
        internal int Calls=>Volatile.Read(ref calls);
        internal TaskCompletionSource<bool> Entered { get; }=new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal TaskCompletionSource<bool> Release { get; }=new(TaskCreationOptions.RunContinuationsAsynchronously);
        public async Task<AiNumericResult> EvaluateAsync(AiNumericWork work,CancellationToken ct)
        {
            Interlocked.Increment(ref calls);var result=AiGatewayContract.Evaluate(work);Entered.TrySetResult(true);
            if(hold)await Release.Task.WaitAsync(ct);
            ct.ThrowIfCancellationRequested();return result;
        }
    }
}
