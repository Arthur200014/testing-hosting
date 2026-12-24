using System.Data;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.AI;
using TestingHosting.Platform.BackgroundJobs;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    private const string Sa12Spec="""{"schemaVersion":1,"template":"parameter-level","title":"SA12 synthetic roots","options":{"levels":[-1,0,2]}}""";
    private static async Task<AiStudioEnqueue> Sa12Enqueue(NpgsqlDataSource data,StudioTeacher actor,Guid user,
        Guid operation,string spec,CancellationToken ct,bool commit=true)
    {
        await using var c=await data.OpenConnectionAsync(ct);
        await using var tx=await c.BeginTransactionAsync(IsolationLevel.ReadCommitted,ct);
        var result=await AiStudioGenerationQueue.EnqueueInTransactionAsync(tx,actor,user,operation,Encoding.UTF8.GetBytes(spec),ct);
        if(commit&&(result.Status is 200 or 202))await tx.CommitAsync(ct);
        return result;
    }
    private static async Task<bool> Sa12Cancel(NpgsqlDataSource data,StudioTeacher actor,Guid id,CancellationToken ct)
    {
        await using var c=await data.OpenConnectionAsync(ct);await using var tx=await c.BeginTransactionAsync(ct);
        var result=await AiStudioGenerationQueue.CancelInTransactionAsync(tx,actor,id,ct);
        if(result)await tx.CommitAsync(ct);return result;
    }

    [Fact]
    public async Task Sa12GenerationGatewaySharedQuotaImmutableLeaseAndReceipt()
    {
        RequireHttpWriteTestDatabase();using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(2));var ct=lifetime.Token;
        await using(var migrate=factory.Services.CreateAsyncScope())
            await migrate.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var fixture=await Sa11SeedQueue(4,false,ct);
        await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var ownerUser=await db.WorkspaceMemberships.Where(m=>m.WorkspaceId==fixture.Workspace&&m.Id==fixture.Owner)
            .Select(m=>m.TeacherUserId).SingleAsync(ct);
        var actor=new StudioTeacher(fixture.Workspace,fixture.Owner,true);
        await using var data=NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")!);
        var op=Guid.NewGuid();var w=actor.Workspace;
        Assert.Equal(202,(await Sa12Enqueue(data,actor,ownerUser,op,Sa12Spec,ct,commit:false)).Status);
        Assert.Equal(0,await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM tas_background_sa11.studio_requests WHERE workspace_id={w}
            """).SingleAsync(ct));
        Assert.Equal(0,await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM tas_background_sa11.daily_budgets WHERE workspace_id={w}
            """).SingleAsync(ct));
        var first=await Sa12Enqueue(data,actor,ownerUser,op,Sa12Spec,ct);
        Assert.Equal(202,first.Status);var id=first.RequestId!.Value;
        Assert.Equal(new AiStudioEnqueue(200,id,null),await Sa12Enqueue(data,actor,ownerUser,op,
            """{ "title":"SA12 synthetic roots", "options":{"levels":[-1,0,2]}, "template":"parameter-level", "schemaVersion":1 }""",ct));
        Assert.Equal(409,(await Sa12Enqueue(data,actor,ownerUser,op,Sa12Spec.Replace("-1,0,2","0,2"),ct)).Status);
        Assert.Equal(400,(await Sa12Enqueue(data,actor,ownerUser,Guid.NewGuid(),Sa12Spec.Replace("parameter-level","custom-js"),ct)).Status);
        Assert.Equal(429,(await Sa12Enqueue(data,actor,ownerUser,Guid.NewGuid(),Sa12Spec,ct)).Status);
        Assert.Null(await AiStudioGenerationQueue.ReadAsync(db,new(Guid.NewGuid(),Guid.NewGuid(),true),id,ct));
        Assert.Null(await AiStudioGenerationQueue.ReadAsync(db,new(w,Guid.NewGuid(),false),id,ct));
        Assert.False(await Sa12Cancel(data,new(w,Guid.NewGuid(),false),id,ct));
        Assert.Equal("queued",(await AiStudioGenerationQueue.ReadAsync(db,actor,id,ct))!.State);
        var numeric=new List<AiGradeEnqueue>();for(int i=0;i<3;i++)
        {var pending=await Sa11Enqueue(data,fixture,i,Guid.NewGuid(),ct);Assert.Equal(202,pending.Status);numeric.Add(pending);}
        Assert.Equal(429,(await Sa11Enqueue(data,fixture,3,Guid.NewGuid(),ct)).Status);
        for(int i=0;i<numeric.Count;i++)Assert.True(await Sa11Cancel(data,fixture,i,numeric[i].RequestId!.Value,ct));
        Assert.Equal(4,await db.Database.SqlQuery<int>($"""
            SELECT accepted_count AS "Value" FROM tas_background_sa11.daily_budgets WHERE workspace_id={w}
            """).SingleAsync(ct));
        var queue=new PostgresBackgroundJobQueue(data,BackgroundQueueSchema.Ai);var kind=AiStudioGenerationContract.Kind;
        var leases=await Task.WhenAll(queue.ClaimAsync(w,[kind],TimeSpan.FromSeconds(15),ct),queue.ClaimAsync(w,[kind,AiGatewayContract.Kind],TimeSpan.FromSeconds(15),ct));
        var lease=Assert.Single(leases.OfType<BackgroundJobLease>());
        var input=(await AiStudioGenerationQueue.LoadWorkAsync(data,lease,id,ct))!.Input!;
        var candidate=await new FixtureAiStudioWorker().GenerateAsync(input.Canonical,ct);
        Assert.NotNull(AiStudioGenerationContract.VerifiedDocument(input,candidate));
        var canonical=StudioDocument.CanonicalJson(candidate.Document);
        var changed=canonical.Replace("SA12 synthetic roots","Different synthetic roots",StringComparison.Ordinal);
        using var altered=JsonDocument.Parse(changed);
        var bad=candidate with {Document=altered.RootElement.Clone(),DocumentSha256=AiStudioGenerationContract.Hash(changed)};
        Assert.False(await AiStudioGenerationQueue.CommitResultAsync(data,lease,id,bad,ct));
        Assert.True(await AiStudioGenerationQueue.CommitResultAsync(data,lease,id,candidate,ct));
        Assert.False(await Sa12Cancel(data,actor,id,ct));
        Assert.True(await AiStudioGenerationQueue.CommitResultAsync(data,lease,id,candidate,ct));
        var ready=(await AiStudioGenerationQueue.ReadAsync(db,actor,id,ct))!;
        Assert.Equal("ready",ready.State);Assert.Equal(candidate.DocumentSha256,ready.DocumentSha256);Assert.NotNull(ready.Document);
        Assert.Null(Assert.Single(await AiStudioGenerationQueue.ListAsync(db,actor,0,ct)).Document);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE tas_background_sa11.jobs SET lease_expires_at='2000-01-01'::timestamptz WHERE workspace_id={w} AND job_id={lease.JobId}
            """,ct);
        Assert.False(await AiStudioGenerationQueue.CommitResultAsync(data,lease,id,candidate,ct));
        var next=Assert.IsType<BackgroundJobLease>(await queue.ClaimAsync(w,[kind],TimeSpan.FromSeconds(15),ct));
        Assert.Equal(lease.JobId,next.JobId);Assert.Equal(lease.Generation+1,next.Generation);
        var blocked=new Sa12CountingWorker();
        Assert.Equal(BackgroundJobHandlerResult.Succeeded,await new AiStudioGenerationHandler(data,blocked).ExecuteAsync(next,ct));
        Assert.Equal(0,blocked.Calls);Assert.True(await queue.CompleteAsync(next,ct));
        Assert.Equal(1,await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM tas_background_sa11.studio_results WHERE workspace_id={w}
              AND cost_micros=0 AND input_tokens=0 AND output_tokens=0
            """).SingleAsync(ct));
        Assert.Equal(0,await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."StudioLessons" WHERE workspace_id={w}
            """).SingleAsync(ct));
        Assert.False(await db.NativeHomeworkAssignments.AnyAsync(a=>a.WorkspaceId==w&&a.GradeRequestId!=null,ct));
    }

    [Fact]
    public async Task Sa12GenerationGatewayRevocationDuringWorkAndDailyLimits()
    {
        RequireHttpWriteTestDatabase();using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(2));var ct=lifetime.Token;
        await using(var migrate=factory.Services.CreateAsyncScope())
            await migrate.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var tag=Guid.NewGuid().ToString("N")[..10];
        var original=await SeedAsync(factory,"sa12-revoke-"+tag,"sa12-revoke-"+tag+"@example.invalid","owner");
        var outsider=await SeedAsync(factory,"sa12-staff-"+tag,"sa12-staff-"+tag+"@example.invalid","owner");
        var quota=await SeedAsync(factory,"sa12-quota-"+tag,"sa12-quota-"+tag+"@example.invalid","owner");
        var staff=new StudioTeacher(original.WorkspaceId,Guid.NewGuid(),false);
        var owner=new StudioTeacher(original.WorkspaceId,original.MembershipId,true);
        var limit=new StudioTeacher(quota.WorkspaceId,quota.MembershipId,true);
        await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        db.WorkspaceMemberships.Add(new WorkspaceMembership{Id=staff.Membership,WorkspaceId=staff.Workspace,
            TeacherUserId=outsider.TeacherId,Role="teacher"});await db.SaveChangesAsync(ct);
        await using var data=NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")!);
        var queue=new PostgresBackgroundJobQueue(data,BackgroundQueueSchema.Ai);var kind=AiStudioGenerationContract.Kind;
        var first=await Sa12Enqueue(data,staff,outsider.TeacherId,Guid.NewGuid(),Sa12Spec,ct);Assert.Equal(202,first.Status);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."WorkspaceMemberships" SET "IsActive"=false WHERE "WorkspaceId"={staff.Workspace} AND "Id"={staff.Membership}
            """,ct);
        var revoked=Assert.IsType<BackgroundJobLease>(await queue.ClaimAsync(staff.Workspace,[kind],TimeSpan.FromSeconds(15),ct));
        var blocked=new Sa12CountingWorker();
        Assert.Equal(BackgroundJobHandlerResult.Failed,await new AiStudioGenerationHandler(data,blocked).ExecuteAsync(revoked,ct));
        Assert.Equal(0,blocked.Calls);Assert.True(await queue.FailAsync(revoked,ct));
        var mid=await Sa12Enqueue(data,owner,original.TeacherId,Guid.NewGuid(),Sa12Spec,ct);Assert.Equal(202,mid.Status);
        var lease=Assert.IsType<BackgroundJobLease>(await queue.ClaimAsync(owner.Workspace,[kind],TimeSpan.FromSeconds(15),ct));
        var work=(await AiStudioGenerationQueue.LoadWorkAsync(data,lease,mid.RequestId!.Value,ct))!.Input!;
        var candidate=await new FixtureAiStudioWorker().GenerateAsync(work.Canonical,ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."TeacherUsers" SET "IsActive"=false WHERE "Id"={original.TeacherId}
            """,ct);
        Assert.False(await AiStudioGenerationQueue.CommitResultAsync(data,lease,mid.RequestId.Value,candidate,ct));
        Assert.True(await queue.FailAsync(lease,ct));
        Assert.Equal(0,await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM tas_background_sa11.studio_results WHERE workspace_id={owner.Workspace}
            """).SingleAsync(ct));
        for(int i=0;i<10;i++)
        {
            var r=await Sa12Enqueue(data,limit,quota.TeacherId,Guid.NewGuid(),Sa12Spec,ct);Assert.Equal(202,r.Status);
            Assert.True(await Sa12Cancel(data,limit,r.RequestId!.Value,ct));
            Assert.True(await Sa12Cancel(data,limit,r.RequestId.Value,ct));
        }
        Assert.Equal(429,(await Sa12Enqueue(data,limit,quota.TeacherId,Guid.NewGuid(),Sa12Spec,ct)).Status);
        Assert.Equal(10,await db.Database.SqlQuery<int>($"""
            SELECT accepted_count AS "Value" FROM tas_background_sa11.daily_budgets WHERE workspace_id={limit.Workspace}
            """).SingleAsync(ct));
    }
    private sealed class Sa12CountingWorker:IAiStudioWorker
    {
        public int Calls;
        public Task<StudioGeneratedCandidate> GenerateAsync(string work,CancellationToken ct)
        {Calls++;throw new InvalidOperationException("Unexpected duplicate or revoked generation.");}
    }
}
