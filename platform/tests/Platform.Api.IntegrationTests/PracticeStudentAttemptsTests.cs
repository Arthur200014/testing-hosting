using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaStudentAttemptsSaveResumeFinishAndIsolation()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Explicit disposable database required.");
        using var lifetime=new CancellationTokenSource(TimeSpan.FromSeconds(90));var ct=lifetime.Token;
        await ResetAsync(factory);
        const string slug="qa-practice-attempts",code1="PRACTICE-ATTEMPT-ONE",code2="PRACTICE-ATTEMPT-TWO";
        var owner=await SeedAsync(factory,slug,"qa-attempts@example.invalid","owner");
        var foreignOwner=await SeedAsync(factory,"qa-attempts-other","qa-attempts-other@example.invalid","owner");
        var learnerId=await SeedStudentAsync(factory,owner.WorkspaceId,"Attempt learner one",true);
        var otherId=await SeedStudentAsync(factory,owner.WorkspaceId,"Attempt learner two",true);
        var exact=Guid.NewGuid();var manual=Guid.NewGuid();var table=Guid.NewGuid();var blank=Guid.NewGuid();var foreign=Guid.NewGuid();var variant=Guid.NewGuid();
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace(slug,out var normalWorkspace));
            foreach(var pair in new[]{(learnerId,code1),(otherId,code2)})
            {
                Assert.True(hasher.TryNormalizeCode(pair.Item2,out var normalized));
                (await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pair.Item1,ct)).CodeHash=hasher.Hash(normalWorkspace,normalized);
            }
            await db.SaveChangesAsync(ct);
            await using var tx=await db.Database.BeginTransactionAsync(ct);
            async Task SeedTask(Guid w,Guid id,int rev,string kind,string answer,string? spec=null)
            {
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision)
                    VALUES({w},{id},'qa-attempt',{id.ToString()},1)
                    ON CONFLICT(workspace_id,id) DO UPDATE SET latest_revision={rev}
                    """,ct);
                var statement="""[{"type":"text","text":"Synthetic QA"}]""";
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic,statement,answer_kind,answer_spec,content_digest)
                    VALUES({w},{id},{rev},'ЕГЭ','Математика',1,'QA attempts','',CAST({statement} AS jsonb),{kind},CAST({spec} AS jsonb),{new string('a',64)})
                    """,ct);
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions)
                    VALUES({w},{id},{rev},CAST({answer} AS jsonb),'[]'::jsonb)
                    """,ct);
            }
            await SeedTask(owner.WorkspaceId,exact,1,"exact","""{"kind":"exact","accepted":["0,5"]}""");
            await SeedTask(owner.WorkspaceId,exact,2,"exact","""{"kind":"exact","accepted":["SECRET-CURRENT"]}""");
            await SeedTask(owner.WorkspaceId,manual,1,"manual","""{"kind":"manual"}""");
            await SeedTask(owner.WorkspaceId,table,1,"ordered-table","""{"kind":"ordered-table","spec":{"columns":2,"maxRows":2,"requiredRows":1},"acceptedTables":[[["SECRET-TABLE","5"]]]}""","""{"columns":2,"maxRows":2,"requiredRows":1}""");
            await SeedTask(owner.WorkspaceId,blank,1,"exact","""{"kind":"exact","accepted":["SECRET-BLANK"]}""");
            await SeedTask(foreignOwner.WorkspaceId,foreign,1,"exact","""{"kind":"exact","accepted":["SECRET-FOREIGN"]}""");
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeVariants"(workspace_id,id,provider,source_id,title,exam,subject,minutes,request_digest,created_at)
                VALUES({owner.WorkspaceId},{variant},'qa-attempt','curated','Pinned attempt','ЕГЭ','Математика',30,{new string('a',64)},now())
                """,ct);
            var ids=new[]{exact,manual,table,blank};
            for(var i=0;i<ids.Length;i++)
                await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeVariantTasks"(workspace_id,variant_id,position,task_id,revision) VALUES({owner.WorkspaceId},{variant},{i+1},{ids[i]},1)""",ct);
            await tx.CommitAsync(ct);
        }

        const string route="/api/v1/student/practice/attempts";
        using var learner=factory.CreateClient();using var another=factory.CreateClient();using var teacher=factory.CreateClient();using var anon=factory.CreateClient();
        async Task SignIn(HttpClient client,string code)
        {
            using var response=await client.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=slug,code},ct);
            response.EnsureSuccessStatusCode();var session=(await response.Content.ReadFromJsonAsync<StudentSessionResponse>(ct))!;
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",session.AccessToken);
        }
        await SignIn(learner,code1);await SignIn(another,code2);
        using(var response=await LoginAsync(teacher,slug,"qa-attempts@example.invalid",Password))
        {response.EnsureSuccessStatusCode();teacher.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct))!.AccessToken);}
        async Task<JsonElement> Post(HttpClient client,string url,object body)
        {
            using var response=await client.PostAsJsonAsync(url,body,ct);
            Assert.True(response.IsSuccessStatusCode,$"POST {url}: {response.StatusCode} {await response.Content.ReadAsStringAsync(ct)}");
            return await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        }
        async Task Reject(HttpClient client,string url,object body,HttpStatusCode status)
        {using var r=await client.PostAsJsonAsync(url,body,ct);Assert.Equal(status,r.StatusCode);}
        async Task<JsonElement> Read(HttpClient client,string url)
        {
            using var r=await client.GetAsync(url,ct);r.EnsureSuccessStatusCode();return await r.Content.ReadFromJsonAsync<JsonElement>(ct);
        }
        var attempt=Guid.NewGuid();var path=route+"/"+attempt;
        var pins=new[]{exact,manual,table,blank}.Select(id=>new{id,revision=1}).ToArray();
        var start=new{id=attempt,title="Pinned attempt",minutes=30,variantId=variant,tasks=pins};
        var initial=await Post(learner,route,start);
        Assert.Equal(1,initial.GetProperty("version").GetInt32());
        Assert.Equal("in_progress",initial.GetProperty("status").GetString());
        Assert.Equal(1,initial.GetProperty("tasks")[0].GetProperty("revision").GetInt32());
        Assert.Equal(30,initial.GetProperty("minutes").GetInt32());
        Assert.Empty(initial.GetProperty("answers").EnumerateArray());
        Assert.Equal(attempt,(await Post(learner,route,start)).GetProperty("id").GetGuid());
        await Reject(learner,route,new{id=attempt,title="different",tasks=pins},HttpStatusCode.Conflict);
        await Reject(learner,route,new{id=Guid.NewGuid(),title="wrong pins",variantId=variant,tasks=pins.Reverse().ToArray()},HttpStatusCode.Conflict);
        await Reject(learner,route,new{id=Guid.NewGuid(),title="Foreign",tasks=new[]{new{id=foreign,revision=1}}},HttpStatusCode.NotFound);
        using(var response=await another.GetAsync(path,ct))Assert.Equal(HttpStatusCode.NotFound,response.StatusCode);
        await Reject(another,path+"/save",new{version=1,index=0,position=0,answer="0.5"},HttpStatusCode.NotFound);
        await Reject(another,path+"/finish",new{version=1},HttpStatusCode.NotFound);
        using(var response=await anon.GetAsync(route,ct))Assert.Equal(HttpStatusCode.Unauthorized,response.StatusCode);
        using(var response=await teacher.GetAsync(route,ct))Assert.Contains(response.StatusCode,new[]{HttpStatusCode.Forbidden,HttpStatusCode.Unauthorized});
        Assert.Equal(0,(await Read(another,route)).GetProperty("total").GetInt32());

        var wrong=new{version=1,index=0,position=0,answer="1",check=true};
        var v2=await Post(learner,path+"/save",wrong);
        Assert.False(v2.GetProperty("answers")[0].GetProperty("correct").GetBoolean());
        Assert.Equal(2,(await Post(learner,path+"/save",wrong)).GetProperty("version").GetInt32()); // exact retry
        await Reject(learner,path+"/save",new{version=1,index=0,position=0,answer="0.5"},HttpStatusCode.Conflict);
        var v3=await Post(learner,path+"/save",new{version=2,index=1,position=0,answer="0.5"});
        Assert.False(v3.GetProperty("answers")[0].GetProperty("checked").GetBoolean());
        Assert.Equal(1,v3.GetProperty("index").GetInt32());
        await Post(learner,path+"/save",new{version=3,index=2,position=1,answer="Моё решение\nстрока 2"});
        var v5=await Post(learner,path+"/save",new{version=4,index=3,position=2,rows=new[]{new[]{"","5"}}});
        Assert.Equal(3,v5.GetProperty("result").GetProperty("answered").GetInt32());
        Assert.False(v5.GetProperty("answers")[2].GetProperty("checked").GetBoolean());
        using var reopened=factory.CreateClient();await SignIn(reopened,code1);
        var restored=await Read(reopened,path);
        Assert.Equal(3,restored.GetProperty("index").GetInt32());Assert.Equal(5,restored.GetProperty("version").GetInt32());
        Assert.Equal("0.5",restored.GetProperty("answers")[0].GetProperty("answer").GetString());
        Assert.Equal("Моё решение\nстрока 2",restored.GetProperty("answers")[1].GetProperty("answer").GetString());
        Assert.Equal("5",restored.GetProperty("answers")[2].GetProperty("rows")[0][1].GetString());
        var completed=await Post(reopened,path+"/finish",new{version=5});
        Assert.Equal("completed",completed.GetProperty("status").GetString());Assert.Equal(6,completed.GetProperty("version").GetInt32());
        var result=completed.GetProperty("result");
        Assert.Equal(4,result.GetProperty("total").GetInt32());Assert.Equal(3,result.GetProperty("answered").GetInt32());
        Assert.Equal(1,result.GetProperty("correct").GetInt32());Assert.Equal(0,result.GetProperty("incorrect").GetInt32());
        Assert.Equal(1,result.GetProperty("manual").GetInt32());Assert.Equal(1,result.GetProperty("unchecked").GetInt32());
        Assert.Equal(completed.GetProperty("completedAt").GetDateTimeOffset(),(await Post(reopened,path+"/finish",new{version=5})).GetProperty("completedAt").GetDateTimeOffset());
        Assert.Equal(JsonValueKind.Null,completed.GetProperty("answers")[1].GetProperty("correct").ValueKind);
        await Reject(reopened,path+"/save",new{version=6,index=0},HttpStatusCode.Conflict);
        var history=await Read(reopened,route);
        Assert.Equal(1,history.GetProperty("total").GetInt32());var summary=history.GetProperty("items")[0];
        Assert.Equal("completed",summary.GetProperty("status").GetString());Assert.False(summary.TryGetProperty("answers",out _));
        foreach(var value in new[]{initial,restored,completed,history})
        {Assert.DoesNotContain("SECRET-",value.GetRawText(),StringComparison.Ordinal);Assert.DoesNotContain("\"accepted\"",value.GetRawText(),StringComparison.Ordinal);Assert.DoesNotContain("\"solutions\"",value.GetRawText(),StringComparison.Ordinal);}
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(0,await db.TestAttempts.CountAsync(ct));Assert.Equal(0,await db.NativeHomeworkAssignments.CountAsync(ct));Assert.Equal(0,await db.HomeworkAssignments.CountAsync(ct));Assert.Equal(0,await db.HomeworkSubmissions.CountAsync(ct));
            var purge=await PracticeOwnerBankMetadataEndpoints.ReadPurgeSnapshotAsync(db,owner.WorkspaceId,ct,true);
            Assert.False(purge.CanApply); // even an expanded owner bank purge protects existing attempts
        }
    }
}
