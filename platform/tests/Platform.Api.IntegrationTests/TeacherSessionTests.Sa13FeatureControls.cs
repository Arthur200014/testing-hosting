using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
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
    [Fact]
    public async Task Sa13OwnerFeatureControlsCancelPendingFenceWorkersAndPreserveReceipts()
    {
        RequireHttpWriteTestDatabase();using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(2));var ct=lifetime.Token;
        await using(var migrate=factory.Services.CreateAsyncScope())
            await migrate.ServiceProvider.GetRequiredService<PlatformDbContext>().Database.MigrateAsync(ct);
        var f=await Sa11SeedQueue(5,true,ct);
        var other=await Sa11SeedQueue(1,false,ct);
        await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var actor=new StudioTeacher(f.Workspace,f.Owner,true);
        var secondActor=new StudioTeacher(other.Workspace,other.Owner,true);
        var owner=await db.WorkspaceMemberships.Where(m=>m.Id==f.Owner).Select(m=>new{m.TeacherUserId,m.TeacherUser.Email,m.Workspace.Slug}).SingleAsync(ct);
        var staff=await db.WorkspaceMemberships.Where(m=>m.Id==f.Staff).Select(m=>new{m.TeacherUser.Email,m.Workspace.Slug}).SingleAsync(ct);
        var foreign=await db.WorkspaceMemberships.Where(m=>m.Id==other.Owner).Select(m=>new{m.TeacherUserId,m.TeacherUser.Email,m.Workspace.Slug}).SingleAsync(ct);
        using var ownerHttp=factory.CreateClient();using var staffHttp=factory.CreateClient();using var otherHttp=factory.CreateClient();
        const string path="/api/v1/teacher/workspace-access/feature-controls";
        Assert.Equal(HttpStatusCode.Unauthorized,(await ownerHttp.GetAsync(path,ct)).StatusCode);
        async Task Sign(HttpClient c,string slug,string email)
        {
            using var response=await LoginAsync(c,slug,email,Password);response.EnsureSuccessStatusCode();
            c.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",
                (await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);
        }
        await Sign(ownerHttp,owner.Slug,owner.Email);await Sign(staffHttp,staff.Slug,staff.Email);await Sign(otherHttp,foreign.Slug,foreign.Email);
        static async Task<JsonElement> Get(HttpClient c,string url,CancellationToken token)
        {
            using var response=await c.GetAsync(url,token);response.EnsureSuccessStatusCode();
            Assert.True(response.Headers.CacheControl!.NoStore);return await response.Content.ReadFromJsonAsync<JsonElement>(token);
        }
        var initial=await Get(ownerHttp,path,ct);
        Assert.Equal(0,initial.GetProperty("revision").GetInt32());Assert.True(initial.GetProperty("homeworkEnabled").GetBoolean());
        Assert.True(initial.GetProperty("studioEnabled").GetBoolean());Assert.Empty(initial.GetProperty("recent").EnumerateArray());
        var op=Guid.NewGuid();var pause=new{operationId=op,expectedRevision=0,homeworkEnabled=false,studioEnabled=true};
        Assert.Equal(HttpStatusCode.Forbidden,(await staffHttp.GetAsync(path,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden,(await staffHttp.PatchAsJsonAsync(path,pause,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await ownerHttp.GetAsync(path+"?workspace="+other.Workspace,ct)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await ownerHttp.PatchAsJsonAsync(path,new{operationId=op,expectedRevision=0,homeworkEnabled=false},ct)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,(await ownerHttp.PatchAsJsonAsync(path,new{operationId=op,expectedRevision=0,homeworkEnabled=false,studioEnabled=true,workspaceId=other.Workspace},ct)).StatusCode);
        await using var data=NpgsqlDataSource.Create(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")!);
        var queue=new PostgresBackgroundJobQueue(data,BackgroundQueueSchema.Ai);
        var aOp=Guid.NewGuid();var a=await Sa11Enqueue(data,f,0,aOp,ct);Assert.Equal(202,a.Status);
        var aLease=Assert.IsType<BackgroundJobLease>(await queue.ClaimAsync(f.Workspace,[AiGatewayContract.Kind],TimeSpan.FromSeconds(30),ct));
        var aWork=(await AiGradeQueue.LoadWorkAsync(data,aLease,a.RequestId!.Value,ct))!.Work!;
        var aResult=AiGatewayContract.Evaluate(aWork);
        var b=await Sa11Enqueue(data,f,1,Guid.NewGuid(),ct);Assert.Equal(202,b.Status);
        var sOp=Guid.NewGuid();var studio=await Sa12Enqueue(data,actor,owner.TeacherUserId,sOp,Sa12Spec,ct);Assert.Equal(202,studio.Status);
        var untouched=await Sa12Enqueue(data,secondActor,foreign.TeacherUserId,Guid.NewGuid(),Sa12Spec,ct);Assert.Equal(202,untouched.Status);
        async Task<JsonElement> Change(Guid operation,int expected,bool homework,bool studioEnabled,HttpStatusCode status=HttpStatusCode.OK)
        {
            using var response=await ownerHttp.PatchAsJsonAsync(path,new{operationId=operation,expectedRevision=expected,homeworkEnabled=homework,studioEnabled},ct);
            Assert.Equal(status,response.StatusCode);return await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        }
        var first=await Change(op,0,false,true);
        Assert.Equal(1,first.GetProperty("revision").GetInt32());Assert.False(first.GetProperty("homeworkEnabled").GetBoolean());
        Assert.Equal(f.Owner,first.GetProperty("changedBy").GetGuid());
        var event1=Assert.Single(first.GetProperty("recent").EnumerateArray());
        Assert.Equal(2,event1.GetProperty("cancelledHomework").GetInt32());Assert.Equal(0,event1.GetProperty("cancelledStudio").GetInt32());
        Assert.Equal(1,(await Change(op,0,false,true)).GetProperty("revision").GetInt32());
        await Change(op,0,true,false,HttpStatusCode.Conflict);await Change(Guid.NewGuid(),0,true,true,HttpStatusCode.Conflict);
        Assert.Equal(503,(await Sa11Enqueue(data,f,2,Guid.NewGuid(),ct)).Status);
        Assert.Equal(a.RequestId,(await Sa11Enqueue(data,f,0,aOp,ct)).RequestId);
        Assert.Equal("cancelled",(await AiGradeQueue.ReadAsync(db,f.Workspace,f.Assignments[0].Id,f.Assignments[0].SubmissionId!.Value,a.RequestId.Value,ct))!.State);
        Assert.Equal("cancelled",(await AiGradeQueue.ReadAsync(db,f.Workspace,f.Assignments[1].Id,f.Assignments[1].SubmissionId!.Value,b.RequestId!.Value,ct))!.State);
        Assert.Equal("queued",(await AiStudioGenerationQueue.ReadAsync(db,actor,studio.RequestId!.Value,ct))!.State);
        Assert.Equal("queued",(await AiStudioGenerationQueue.ReadAsync(db,secondActor,untouched.RequestId!.Value,ct))!.State);
        Assert.Equal(0,(await Get(otherHttp,path,ct)).GetProperty("revision").GetInt32());
        // Re-enable does not resurrect the old lease/operation, even if a
        // previously running evaluator returns after the pause AND resume.
        Assert.Equal(2,(await Change(Guid.NewGuid(),1,true,true)).GetProperty("revision").GetInt32());
        Assert.False(await AiGradeQueue.CommitResultAsync(data,aLease,a.RequestId.Value,aResult,ct));
        Assert.False(await queue.CompleteAsync(aLease,ct));
        var studioLease=Assert.IsType<BackgroundJobLease>(await queue.ClaimAsync(f.Workspace,[AiStudioGenerationContract.Kind],TimeSpan.FromSeconds(30),ct));
        var studioWork=(await AiStudioGenerationQueue.LoadWorkAsync(data,studioLease,studio.RequestId.Value,ct))!.Input!;
        var candidate=await new FixtureAiStudioWorker().GenerateAsync(studioWork.Canonical,ct);
        var second=await Change(Guid.NewGuid(),2,true,false);
        Assert.Equal(3,second.GetProperty("revision").GetInt32());Assert.Equal(1,second.GetProperty("recent")[0].GetProperty("cancelledStudio").GetInt32());
        Assert.Equal(503,(await Sa12Enqueue(data,actor,owner.TeacherUserId,Guid.NewGuid(),Sa12Spec,ct)).Status);
        Assert.Equal(studio.RequestId,(await Sa12Enqueue(data,actor,owner.TeacherUserId,sOp,Sa12Spec,ct)).RequestId);
        Assert.Equal("cancelled",(await AiStudioGenerationQueue.ReadAsync(db,actor,studio.RequestId.Value,ct))!.State);
        Assert.Equal(4,(await Change(Guid.NewGuid(),3,true,true)).GetProperty("revision").GetInt32());
        Assert.False(await AiStudioGenerationQueue.CommitResultAsync(data,studioLease,studio.RequestId.Value,candidate,ct));
        var ready=await Sa12Enqueue(data,actor,owner.TeacherUserId,Guid.NewGuid(),Sa12Spec,ct);Assert.Equal(202,ready.Status);
        var readyLease=Assert.IsType<BackgroundJobLease>(await queue.ClaimAsync(f.Workspace,[AiStudioGenerationContract.Kind],TimeSpan.FromSeconds(30),ct));
        var input=(await AiStudioGenerationQueue.LoadWorkAsync(data,readyLease,ready.RequestId!.Value,ct))!.Input!;
        var result=await new FixtureAiStudioWorker().GenerateAsync(input.Canonical,ct);
        Assert.True(await AiStudioGenerationQueue.CommitResultAsync(data,readyLease,ready.RequestId.Value,result,ct));
        // Crash-window result committed; pause must never destroy it or turn
        // the successful artifact into a cancelled request before queue ACK.
        var last=await Change(Guid.NewGuid(),4,true,false);
        Assert.Equal(0,last.GetProperty("recent")[0].GetProperty("cancelledStudio").GetInt32());
        Assert.Equal("ready",(await AiStudioGenerationQueue.ReadAsync(db,actor,ready.RequestId.Value,ct))!.State);
        Assert.True(await queue.CompleteAsync(readyLease,ct));
        var newNumeric=await Sa11Enqueue(data,f,2,Guid.NewGuid(),ct);Assert.Equal(202,newNumeric.Status);
        var newLease=Assert.IsType<BackgroundJobLease>(await queue.ClaimAsync(f.Workspace,[AiGatewayContract.Kind],TimeSpan.FromSeconds(30),ct));
        var newWork=(await AiGradeQueue.LoadWorkAsync(data,newLease,newNumeric.RequestId!.Value,ct))!.Work!;
        Assert.True(await AiGradeQueue.CommitResultAsync(data,newLease,newNumeric.RequestId.Value,AiGatewayContract.Evaluate(newWork),ct));
        Assert.True(await queue.CompleteAsync(newLease,ct));
        Assert.Equal(5,await db.Database.SqlQuery<int>($"""
            SELECT accepted_count AS "Value" FROM tas_background_sa11.daily_budgets WHERE workspace_id={f.Workspace}
            """).SingleAsync(ct));
        Assert.Equal(1,await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM tas_background_sa11.results WHERE workspace_id={f.Workspace}
            """).SingleAsync(ct));
        Assert.Equal(1,await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM tas_background_sa11.studio_results WHERE workspace_id={f.Workspace}
            """).SingleAsync(ct));
        Assert.Equal(0,await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."StudioLessons" WHERE workspace_id={f.Workspace}
            """).SingleAsync(ct));
        Assert.False(await db.NativeHomeworkAssignments.AnyAsync(x=>x.WorkspaceId==f.Workspace&&x.GradeRequestId!=null,ct));
        // Same competing revision: exactly one owner mutation commits, one
        // conflicts; the other tenant and historical receipts remain unchanged.
        var writes=await Task.WhenAll(ownerHttp.PatchAsJsonAsync(path,new{operationId=Guid.NewGuid(),expectedRevision=5,homeworkEnabled=false,studioEnabled=true},ct),
            ownerHttp.PatchAsJsonAsync(path,new{operationId=Guid.NewGuid(),expectedRevision=5,homeworkEnabled=false,studioEnabled=false},ct));
        Assert.Single(writes,r=>r.StatusCode==HttpStatusCode.OK);Assert.Single(writes,r=>r.StatusCode==HttpStatusCode.Conflict);
        var final=await Get(ownerHttp,path,ct);Assert.Equal(6,final.GetProperty("revision").GetInt32());Assert.Equal(6,final.GetProperty("recent").GetArrayLength());
        Assert.Equal(6,(await Change(op,0,false,true)).GetProperty("revision").GetInt32());
        Assert.Equal("ready",(await AiGradeQueue.ReadAsync(db,f.Workspace,f.Assignments[2].Id,f.Assignments[2].SubmissionId!.Value,newNumeric.RequestId.Value,ct))!.State);
        Assert.Equal(0,(await Get(otherHttp,path,ct)).GetProperty("revision").GetInt32());
        var same=Guid.NewGuid();var unchanged=final.GetProperty("studioEnabled").GetBoolean();
        Assert.Equal(7,(await Change(same,6,false,unchanged)).GetProperty("revision").GetInt32());
        Assert.Equal(7,(await Change(same,6,false,unchanged)).GetProperty("revision").GetInt32());
        await Change(same,6,false,!unchanged,HttpStatusCode.Conflict);
        var tamper=await Assert.ThrowsAsync<PostgresException>(()=>db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."WorkspaceAiFeatureRevisions" SET homework_enabled=true WHERE workspace_id={f.Workspace} AND revision=1
            """,ct));
        Assert.Equal("P0001",tamper.SqlState);
    }
}
