using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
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
    public async Task PracticeQaExactScalarAlternativesKeepImmutablePinsAndRejectFalseNegatives()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Explicit disposable database required.");
        using var lifetime=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=lifetime.Token;
        await ResetAsync(factory);
        const string slug="qa-exact-alternatives",email="qa-exact-alternatives@example.invalid",code="EXACT-QA-ONE";
        const string provider="qa-exact-alternatives",exam="ЕГЭ (базовый уровень)",subject="Математика";
        var owner=await SeedAsync(factory,slug,email,"owner");
        var student=await SeedStudentAsync(factory,owner.WorkspaceId,"Exact QA learner",true);
        await using var scope=factory.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
        var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
        Assert.True(hasher.TryNormalizeWorkspace(slug,out var normalWorkspace));
        Assert.True(hasher.TryNormalizeCode(code,out var normalizedCode));
        (await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==student,ct)).CodeHash=hasher.Hash(normalWorkspace,normalizedCode);
        await db.SaveChangesAsync(ct);

        // Synthetic integer intervals: enumerate every even number mathematically,
        // never infer missing keys from a source example answer. Two and eight are
        // the observed minimum and maximum cardinalities of the affected family.
        static string[] Legal(int count)=>Enumerable.Range(1240,2*count-1).Where(n=>n%2==0)
            .Select(n=>n.ToString(System.Globalization.CultureInfo.InvariantCulture)).ToArray();
        static JsonNode TaskDefinition(int count,bool complete)=>JsonSerializer.SerializeToNode(new{
            sourceId="task-"+count,exam="ЕГЭ (базовый уровень)",subject="Математика",number=19,topic="QA integers",subtopic="QA even interval",
            memberships=new[]{new{bankId="qa-exact",title="QA"}},
            statement=new[]{new{type="text",text=$"Укажите какое-нибудь одно чётное целое число от 1240 до {1240+2*(count-1)} включительно."}},
            answer=new{kind="exact",accepted=complete?Legal(count):Legal(count).Take(1).ToArray()},
            solutions=new[]{new{blocks=new[]{new{type="text",text="QA solution: include both bounds and all intervening even integers."}}}}
        })!;
        JsonNode Package(string snapshot,bool complete,bool pins)=>JsonSerializer.SerializeToNode(new{
            schemaVersion=1,source=new{provider,snapshotId=snapshot},assets=Array.Empty<object>(),skills=Array.Empty<object>(),
            tasks=new[]{TaskDefinition(2,complete),TaskDefinition(8,complete)},
            variants=pins?new object[]{new{sourceId="pinned",title="QA pinned",exam,subject,taskSourceIds=new[]{"task-2","task-8"}}}:Array.Empty<object>()
        })!;
        async Task<PracticeImportLoaded> Load(JsonNode manifest)
        {
            var dir=Directory.CreateTempSubdirectory("qa-exact-alternatives-");
            try{return (await PracticeOwnerImportEndpoints.LoadZipAsync(PracticeOrderedTableTests.Archive(manifest),dir.FullName,ct)).Content;}
            finally{dir.Delete(true);}
        }
        async Task<PracticeImportResult> Apply(JsonNode manifest)=>await PracticeImport.ApplyAsync(db,store,owner.WorkspaceId,await Load(manifest),0,ct);
        // Test actual import validation capacity independently of the synthetic
        // tasks applied below; no 100-answer artificial task is published.
        var capacity=Package("capacity",true,false);
        JsonArray Values(int count)=>new(Enumerable.Range(1,count).Select(n=>(JsonNode?)JsonValue.Create(n.ToString(System.Globalization.CultureInfo.InvariantCulture))).ToArray());
        capacity["tasks"]![0]!["answer"]!["accepted"]=Values(100);
        Assert.Equal(100,(await Load(capacity)).Manifest.Tasks[0].Answer.Accepted!.Length);
        capacity["tasks"]![0]!["answer"]!["accepted"]=Values(101);
        Assert.Equal("PRACTICE_IMPORT_INVALID_TASK",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(capacity))).Message);
        capacity["tasks"]![0]!["answer"]!["accepted"]=new JsonArray("1240","1240");
        Assert.Equal("PRACTICE_IMPORT_INVALID_TASK",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(capacity))).Message);

        var initial=Package("single-key",false,true);
        Assert.Equal(2,(await Apply(initial)).Tasks);
        var corrected=Package("complete-keys",true,false);
        Assert.False((await Apply(corrected)).AlreadyCommitted);
        Assert.True((await Apply(corrected)).AlreadyCommitted);
        var ids=new[]{2,8}.ToDictionary(n=>n,n=>PracticeImport.StableId(owner.WorkspaceId,provider,"task","task-"+n));
        var pin=PracticeImport.StableId(owner.WorkspaceId,provider,"variant","pinned");
        foreach(var id in ids.Values)
        {
            Assert.Equal(2,await db.Database.SqlQuery<int>($"""SELECT latest_revision AS "Value" FROM platform."PracticeTasks" WHERE workspace_id={owner.WorkspaceId} AND id={id}""").SingleAsync(ct));
            Assert.Equal(2,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTaskRevisions" WHERE workspace_id={owner.WorkspaceId} AND task_id={id}""").SingleAsync(ct));
        }
        Assert.Equal(2,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTasks" WHERE workspace_id={owner.WorkspaceId} AND provider={provider}""").SingleAsync(ct));

        using var teacher=factory.CreateClient();using var learner=factory.CreateClient();
        using(var response=await LoginAsync(teacher,slug,email,Password))
        {
            response.EnsureSuccessStatusCode();var session=Assert.IsType<TeacherLoginResponse>(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct));
            teacher.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",session.AccessToken);
        }
        using(var response=await learner.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=slug,code},ct))
        {
            response.EnsureSuccessStatusCode();var session=Assert.IsType<StudentSessionResponse>(await response.Content.ReadFromJsonAsync<StudentSessionResponse>(ct));
            learner.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",session.AccessToken);
        }
        async Task<JsonElement> Get(HttpClient client,string path)
        {
            using var response=await client.GetAsync(path,ct);response.EnsureSuccessStatusCode();return await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        }
        static void NoLeak(JsonElement value)
        {
            Assert.DoesNotContain("\"accepted\"",value.GetRawText(),StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("\"solutions\"",value.GetRawText(),StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("QA solution:",value.GetRawText(),StringComparison.Ordinal);
        }
        foreach(var (client,path) in new[]{(teacher,"/api/v1/teacher/practice"),(learner,"/api/v1/student/practice")})
        {
            NoLeak(await Get(client,path+"/tasks"));
            var pinned=await Get(client,path+"/variants/"+pin);NoLeak(pinned);
            var pinnedTasks=pinned.GetProperty("tasks").EnumerateArray().ToArray();Assert.Equal(2,pinnedTasks.Length);
            Assert.Equal(ids.Values.Order().ToArray(),pinnedTasks.Select(t=>t.GetProperty("id").GetGuid()).Order().ToArray());
            Assert.All(pinnedTasks,t=>Assert.Equal(1,t.GetProperty("revision").GetInt32()));
            foreach(var (count,id) in ids)
            {
                var expected=Legal(count);Assert.Equal(count,expected.Length);
                var detail=await Get(client,path+"/tasks/"+id);NoLeak(detail);Assert.Equal(2,detail.GetProperty("revision").GetInt32());
                async Task Check(int revision,string answer,bool correct)
                {
                    using var response=await client.PostAsJsonAsync(path+"/tasks/"+id+"/check",new{revision,answer},ct);
                    Assert.Equal(HttpStatusCode.OK,response.StatusCode);var result=await response.Content.ReadFromJsonAsync<JsonElement>(ct);
                    NoLeak(result);Assert.Equal("exact",result.GetProperty("kind").GetString());Assert.Equal(correct,result.GetProperty("correct").GetBoolean());
                }
                await Check(1,expected[0],true);await Check(1,expected[1],false);
                foreach(var value in expected)await Check(2,value,true);
                await Check(2,"1239",false);await Check(2,string.Join(" / ",expected),false);
                var old=await Get(client,path+"/tasks/"+id+"/solution?revision=1");
                Assert.Equal(new[]{expected[0]},old.GetProperty("answer").GetProperty("accepted").Deserialize<string[]>());
                var current=await Get(client,path+"/tasks/"+id+"/solution?revision=2");
                Assert.Equal(expected,current.GetProperty("answer").GetProperty("accepted").Deserialize<string[]>());
                Assert.Contains("QA solution:",current.GetRawText(),StringComparison.Ordinal);
            }
        }
        Assert.Equal(0,await db.TestAttempts.CountAsync(ct));
        Assert.Equal(0,await db.NativeHomeworkAssignments.CountAsync(ct));
        Assert.Equal(0,await db.HomeworkAssignments.CountAsync(ct));
        Assert.Equal(0,await db.HomeworkSubmissions.CountAsync(ct));
        Assert.Equal(0,await db.HistoricalTestResults.CountAsync(ct));
        Assert.Equal(0,await db.HistoricalMockResults.CountAsync(ct));
        Assert.Equal(0,await db.HistoricalMockTaskResults.CountAsync(ct));
    }
}
