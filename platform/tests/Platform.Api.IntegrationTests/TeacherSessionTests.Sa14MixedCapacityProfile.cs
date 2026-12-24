using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.AI;
using TestingHosting.Platform.BackgroundJobs;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.IntegrationTests;

// A deliberately small pilot-shaped sample, not a production load or a
// throughput/SLO promise. Same fixture, clients, endpoints and sampling for
// baseline and mixed phases. TestServer excludes real WAN/TLS/media RTP.
public sealed partial class TeacherSessionTests
{
    private sealed record Sa14Tenant(Sa11QueueFixture Work,Guid TeacherUser,string Slug,string Email,Guid[] Pupils,Guid[] Lessons,Guid[] Materials);
    private sealed record Sa14Sample(string Operation,double Milliseconds,int Bytes);
    private sealed record Sa14DbSample(int Connections,int Active,int LockWaits,long WorkingSet);
    private const int Sa14ClientsPerTenant=4;
    private const int Sa14Iterations=5;

    private async Task<Sa14Tenant> Sa14SeedCapacityTenant(CancellationToken ct)
    {
        var f=await Sa11SeedQueue(3,false,ct);var pupilIds=new List<Guid>{f.Pupil};
        for(int i=1;i<6;i++)pupilIds.Add(await SeedStudentAsync(factory,f.Workspace,"Synthetic profile pupil "+i,true));
        await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var owner=await db.WorkspaceMemberships.Where(m=>m.WorkspaceId==f.Workspace&&m.Id==f.Owner)
            .Select(m=>m.TeacherUserId).SingleAsync(ct);
        var slug=await db.Workspaces.Where(w=>w.Id==f.Workspace).Select(w=>w.Slug).SingleAsync(ct);
        var email=await db.TeacherUsers.Where(u=>u.Id==owner).Select(u=>u.Email).SingleAsync(ct);
        var lessons=new List<Guid>();var materials=new List<Guid>();var now=DateTimeOffset.UtcNow;
        foreach(var pupilId in pupilIds)
        {
            var member=await db.WorkspaceStudentMemberships.SingleAsync(x=>x.WorkspaceId==f.Workspace&&x.Id==pupilId,ct);
            var group=Guid.NewGuid();var lessonId=Guid.NewGuid();lessons.Add(lessonId);
            db.TeacherClasses.Add(new TeacherClass{Id=group,WorkspaceId=f.Workspace,RequestId=Guid.NewGuid(),
                StudentMembershipId=pupilId,StudentId=member.StudentId,Title="Synthetic profile class"});
            db.Lessons.Add(new Lesson{Id=lessonId,WorkspaceId=f.Workspace,IndividualClassId=group,
                LegacyLessonId="synthetic-profile-"+lessonId.ToString("N"),LessonAt=now,CreatedAt=now});
            db.LessonParticipants.Add(new LessonParticipant{Id=Guid.NewGuid(),WorkspaceId=f.Workspace,LessonId=lessonId,
                MembershipId=member.Id,StudentId=member.StudentId,ProgramId=member.ProgramId,DurationMinutes=60,
                AttendanceStatus="scheduled",CreatedAt=now});
        }
        for(int i=0;i<12;i++)
        {
            var id=Guid.NewGuid();materials.Add(id);
            // Metadata only; .invalid is never resolved or fetched.
            db.TeacherMaterials.Add(new TeacherMaterial{Id=id,WorkspaceId=f.Workspace,Title="Synthetic reference "+i,
                Url="https://example.invalid/fixture/"+i,CreatedAt=now.AddMinutes(i)});
        }
        await db.SaveChangesAsync(ct);
        return new(f,owner,slug,email,pupilIds.ToArray(),lessons.ToArray(),materials.ToArray());
    }

    [Fact]
    public async Task Sa14BoundedMixedApiQueueAndMediaControlProfile()
    {
        RequireHttpWriteTestDatabase();using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(3));var ct=lifetime.Token;
        await using(var migrate=factory.Services.CreateAsyncScope())
            await migrate.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var tenants=new[]{await Sa14SeedCapacityTenant(ct),await Sa14SeedCapacityTenant(ct)};
        var rootConnection=Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")!;
        var configured=new NpgsqlConnectionStringBuilder(rootConnection);
        var workerConnection=new NpgsqlConnectionStringBuilder(rootConnection)
        {MinPoolSize=0,MaxPoolSize=2,Pooling=true,Timeout=3,CommandTimeout=5,ApplicationName="tas-sa14-profile-ai"};
        await using var workerData=NpgsqlDataSource.Create(workerConnection.ConnectionString);
        var monitorConnection=new NpgsqlConnectionStringBuilder(rootConnection){Pooling=false,Timeout=3,CommandTimeout=3,
            ApplicationName="tas-sa14-profile-monitor"};
        var clients=new List<(HttpClient Client,Sa14Tenant Tenant)>();
        try
        {
            foreach(var tenant in tenants)
            {
                using var loginClient=factory.CreateClient();using var login=await LoginAsync(loginClient,tenant.Slug,tenant.Email,Password);
                login.EnsureSuccessStatusCode();var token=(await login.Content.ReadFromJsonAsync<TeacherLoginResponse>(cancellationToken:ct))!.AccessToken;
                for(int i=0;i<Sa14ClientsPerTenant;i++)
                {var c=factory.CreateClient();c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",token);clients.Add((c,tenant));}
            }
            var from=Uri.EscapeDataString(DateTimeOffset.UtcNow.AddDays(-1).ToString("O"));
            var to=Uri.EscapeDataString(DateTimeOffset.UtcNow.AddDays(1).ToString("O"));
            async Task<Sa14Sample> Read(HttpClient client,Sa14Tenant tenant,int operation)
            {
                (string name,string path)=operation switch
                {
                    0=>("dashboard-students","/api/v1/teacher/students?summary=dashboard"),
                    1=>("calendar-range","/api/v1/teacher/lessons?from="+from+"&to="+to),
                    2=>("library-page","/api/v1/teacher/materials?pageSize=6"),
                    _=>("media-control-capability",$"/api/v1/teacher/lessons/{tenant.Lessons[0]:D}/recording-capability")
                };
                var started=Stopwatch.GetTimestamp();using var response=await client.GetAsync(path,ct);
                var bytes=await response.Content.ReadAsByteArrayAsync(ct);var took=Stopwatch.GetElapsedTime(started).TotalMilliseconds;
                Assert.Equal(HttpStatusCode.OK,response.StatusCode);using var json=JsonDocument.Parse(bytes);
                var root=json.RootElement;
                if(operation==0)Assert.Equal(tenant.Pupils.Order(),root.EnumerateArray().Select(p=>p.GetProperty("membershipId").GetGuid()).Order());
                else if(operation==1)Assert.Equal(tenant.Lessons.Order(),root.EnumerateArray().Select(p=>p.GetProperty("id").GetGuid()).Order());
                else if(operation==2)
                {
                    var page=root.GetProperty("items").EnumerateArray().Select(p=>p.GetProperty("id").GetGuid()).ToArray();
                    Assert.Equal(6,page.Length);Assert.Equal(6,page.Distinct().Count());Assert.All(page,id=>Assert.Contains(id,tenant.Materials));
                }
                else
                {
                    Assert.False(root.GetProperty("available").GetBoolean());
                    Assert.Equal("recording_provider_unavailable",root.GetProperty("reason").GetString());
                }
                return new(name,took,bytes.Length);
            }
            // Warm route compilation/auth and synthetic data before timing.
            foreach(var (client,tenant) in clients.Where((_,index)=>index%Sa14ClientsPerTenant==0))
                for(int op=0;op<4;op++)await Read(client,tenant,op);

            var jobs=new List<(Sa14Tenant Tenant,Guid Studio)>();
            async Task<object> Phase(string name,bool mixed)
            {
                var samples=new ConcurrentBag<Sa14Sample>();var workers=new ConcurrentBag<double>();var dbSamples=new ConcurrentBag<Sa14DbSample>();
                using var samplerStop=CancellationTokenSource.CreateLinkedTokenSource(ct);
                using var process=Process.GetCurrentProcess();
                var monitorReady=new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
                async Task Monitor()
                {
                    await using var c=new NpgsqlConnection(monitorConnection.ConnectionString);await c.OpenAsync(ct);
                    try
                    {
                        while(!samplerStop.IsCancellationRequested)
                        {
                            await using var q=new NpgsqlCommand("""
                                SELECT count(*)::int,(count(*) FILTER(WHERE state='active'))::int,
                                  (count(*) FILTER(WHERE wait_event_type='Lock'))::int
                                FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend'
                                """,c);
                            await using var rows=await q.ExecuteReaderAsync(ct);
                            if(await rows.ReadAsync(ct)){process.Refresh();dbSamples.Add(new(rows.GetInt32(0),rows.GetInt32(1),rows.GetInt32(2),process.WorkingSet64));monitorReady.TrySetResult();}
                            await rows.DisposeAsync();await Task.Delay(30,samplerStop.Token);
                        }
                    }
                    catch(OperationCanceledException) when(samplerStop.IsCancellationRequested){}
                }
                var monitoring=Monitor();
                // Wait for one real sample before constructing/releasing the
                // load, so a fast phase cannot outrun monitor startup.
                await (await Task.WhenAny(monitorReady.Task,monitoring).WaitAsync(ct));
                Assert.True(monitorReady.Task.IsCompletedSuccessfully);
                var start=new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
                var httpStarted=new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
                var tasks=clients.Select(async item=>{
                    await start.Task.WaitAsync(ct);httpStarted.TrySetResult();
                    for(int i=0;i<Sa14Iterations;i++)for(int op=0;op<4;op++)samples.Add(await Read(item.Client,item.Tenant,(op+i)%4));
                }).ToList();
                if(mixed)
                {
                    // One coordinator equivalent (same two-slot data source,
                    // sequential child dispatch; fixture evaluator omits process launch).
                    tasks.Add(Task.Run(async()=>{
                        await start.Task.WaitAsync(ct);await httpStarted.Task.WaitAsync(ct);
                        var queue=new PostgresBackgroundJobQueue(workerData,BackgroundQueueSchema.Ai);
                        var runner=new BackgroundJobRunner(queue,[new AiJobHandler(workerData,new FixtureAiLocalWorker()),
                            new AiStudioGenerationHandler(workerData,new FixtureAiStudioWorker())],TimeProvider.System,
                            new(TimeSpan.FromSeconds(12),TimeSpan.FromSeconds(3),TimeSpan.FromMilliseconds(300)));
                        for(int i=0;i<3;i++)foreach(var tenant in tenants)
                        {
                            var tick=Stopwatch.GetTimestamp();Assert.Equal(BackgroundJobRunOutcome.Succeeded,await runner.RunOneAsync(tenant.Work.Workspace,ct));
                            workers.Add(Stopwatch.GetElapsedTime(tick).TotalMilliseconds);
                        }
                    },ct));
                }
                // Time workload only, not monitor connection establishment or shutdown.
                var cpuBefore=process.TotalProcessorTime;var tick=Stopwatch.GetTimestamp();start.SetResult();
                double elapsed,cpuMs;
                try
                {
                    await Task.WhenAll(tasks);elapsed=Stopwatch.GetElapsedTime(tick).TotalMilliseconds;
                    cpuMs=(process.TotalProcessorTime-cpuBefore).TotalMilliseconds;
                }
                finally{await samplerStop.CancelAsync();await monitoring;}
                Assert.Equal(clients.Count*Sa14Iterations*4,samples.Count);Assert.NotEmpty(dbSamples);
                Assert.Equal(mixed?6:0,workers.Count);
                var grouped=samples.GroupBy(s=>s.Operation).OrderBy(g=>g.Key).Select(g=>new{operation=g.Key,
                    timing=Sa14Distribution(g.Select(s=>s.Milliseconds)),responseBytes=g.Sum(s=>s.Bytes)}).ToArray();
                return new{name,httpReads=samples.Count,errors=0,elapsedMs=elapsed,groups=grouped,workers=Sa14Distribution(workers),
                    postgres=new{samples=dbSamples.Count,maxConnections=dbSamples.Max(x=>x.Connections),maxActive=dbSamples.Max(x=>x.Active),maxLockWaits=dbSamples.Max(x=>x.LockWaits)},
                    process=new{cpuMs,maxWorkingSetBytes=dbSamples.Max(x=>x.WorkingSet)}};
            }
            var baseline=await Phase("api-only",false);
            foreach(var tenant in tenants)
            {
                foreach(var i in new[]{0,1})Assert.Equal(202,(await Sa11Enqueue(workerData,tenant.Work,i,Guid.NewGuid(),ct)).Status);
                var actor=new StudioTeacher(tenant.Work.Workspace,tenant.Work.Owner,true);
                var generated=await Sa12Enqueue(workerData,actor,tenant.TeacherUser,Guid.NewGuid(),Sa12Spec,ct);
                Assert.Equal(202,generated.Status);jobs.Add((tenant,generated.RequestId!.Value));
            }
            var concurrent=await Phase("api-plus-local-queue",true);
            // Verify every confirmed receipt and no official grade/publication
            // changes. All cross-tenant scope checks happened per HTTP read.
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            foreach(var job in jobs)
            {
                var w=job.Tenant.Work.Workspace;
                Assert.Equal(2,await db.Database.SqlQuery<int>($"""
                    SELECT count(*)::int AS "Value" FROM tas_background_sa11.results WHERE workspace_id={w} AND cost_micros=0
                    """).SingleAsync(ct));
                Assert.Equal(1,await db.Database.SqlQuery<int>($"""
                    SELECT count(*)::int AS "Value" FROM tas_background_sa11.studio_results WHERE workspace_id={w} AND cost_micros=0
                    """).SingleAsync(ct));
                Assert.False(await db.NativeHomeworkAssignments.AnyAsync(a=>a.WorkspaceId==w&&a.GradeRequestId!=null,ct));
                Assert.Equal("ready",(await AiStudioGenerationQueue.ReadAsync(db,new(w,job.Tenant.Work.Owner,true),job.Studio,ct))!.State);
                Assert.Equal(3,await db.Database.SqlQuery<int>($"""
                    SELECT count(*)::int AS "Value" FROM tas_background_sa11.jobs WHERE workspace_id={w} AND state='succeeded'
                    """).SingleAsync(ct));
            }
            Console.WriteLine("SA14_MIXED_PROFILE "+JsonSerializer.Serialize(new{fixture="disposable TestServer + real PostgreSQL, 2 tenants, 6 pupils/6 lessons/12 material references each",
                concurrentClients=clients.Count,distinctTeacherIdentities=2,iterationsPerClient=Sa14Iterations,
                apiFixturePoolMax=configured.MaxPoolSize,workerFixturePoolMax=workerConnection.MaxPoolSize,monitorConnections=1,
                baseline,concurrent,confirmedNumericReceipts=4,confirmedStudioReceipts=2,officialGradeWrites=0,mediaRtpMeasured=false,
                note="milliseconds in-process HTTP; local deterministic fixture provider excludes child startup; DB counts include monitor/idle pools; CPU/RSS testhost; no production inference, actual media or provider spend"}));
        }
        finally{foreach(var (client,_) in clients)client.Dispose();}
    }
    private static object Sa14Distribution(IEnumerable<double> observations)
    {
        var sorted=observations.Order().ToArray();double? P(double fraction)=>sorted.Length==0?null:sorted[(int)Math.Ceiling(sorted.Length*fraction)-1];
        return new{samples=sorted.Length,p50Ms=P(.50),p95Ms=P(.95),p99Ms=P(.99),maximumMs=P(1)};
    }
}
