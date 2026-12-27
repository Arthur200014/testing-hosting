using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeOrderedTableTests
{
    internal static JsonNode Manifest()=>JsonNode.Parse("""
        {"schemaVersion":1,"source":{"provider":"qa-table","snapshotId":"one"},"assets":[],"quarantine":[],"skills":[],
         "tasks":[
           {"sourceId":"fixed","exam":"ЕГЭ","subject":"Информатика","number":25,"topic":"QA cells","subtopic":"","memberships":[{"bankId":"qa","title":"QA"}],"statement":[{"type":"text","text":"Synthetic fixed ordered answer."}],"answer":{"kind":"ordered-table","spec":{"columns":2,"maxRows":4,"requiredRows":2},"acceptedTables":[[["SECRET-é","−9"],["34","5"]],[["ALT","8"],["35","6"]]]},"solutions":[{"blocks":[{"type":"text","text":"Synthetic solution."}]}]},
           {"sourceId":"variable","exam":"ЕГЭ","subject":"Информатика","number":25,"topic":"QA cells","subtopic":"","memberships":[{"bankId":"qa","title":"QA"}],"statement":[{"type":"text","text":"Synthetic variable answer."}],"answer":{"kind":"ordered-table","spec":{"columns":2,"maxRows":4},"acceptedTables":[[["A","B"]],[["C","D"],["E","F"]]]},"solutions":[{"blocks":[{"type":"text","text":"Synthetic solution."}]}]},
           {"sourceId":"scalar","exam":"ЕГЭ","subject":"Информатика","number":24,"topic":"QA scalar","subtopic":"","memberships":[{"bankId":"qa","title":"QA"}],"statement":[{"type":"text","text":"Synthetic scalar answer."}],"answer":{"kind":"exact","accepted":["6"]},"solutions":[{"blocks":[{"type":"text","text":"Synthetic solution."}]}]}
         ],"variants":[{"sourceId":"pinned","title":"QA pinned","exam":"ЕГЭ","subject":"Информатика","taskSourceIds":["fixed","scalar"]}]}
        """)!;
    internal static byte[] Archive(JsonNode manifest)
    {
        using var buffer=new MemoryStream();
        using(var archive=new ZipArchive(buffer,ZipArchiveMode.Create,true))
        {
            var entry=archive.CreateEntry("manifest.json");
            using var stream=entry.Open();
            stream.Write(Encoding.UTF8.GetBytes(manifest.ToJsonString()));
        }
        return buffer.ToArray();
    }
    [Fact]
    public async Task OrderedTableOwnerPlanValidatesManifestAndLegacyAnswerEncoding()
    {
        async Task<PracticeImportLoaded> Load(JsonNode manifest)
        {
            var dir=Directory.CreateTempSubdirectory("qa-table-plan-");
            try{return (await PracticeOwnerImportEndpoints.LoadZipAsync(Archive(manifest),dir.FullName,CancellationToken.None)).Content;}
            finally{dir.Delete(true);}
        }
        var original=Manifest();
        var plan=await Load(original);
        Assert.Equal(3,plan.Summary.Tasks);
        Assert.Equal(0,plan.Summary.Manual);
        Assert.Equal(0,plan.Summary.AssetBytes);
        Assert.Equal(new PracticeOrderedTableSpec(2,4,2),plan.Manifest.Tasks[0].Answer.Spec);
        Assert.Equal(new PracticeOrderedTableSpec(2,4),plan.Manifest.Tasks[1].Answer.Spec);
        var strict=new JsonSerializerOptions(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
        Assert.Equal("{\"kind\":\"exact\",\"accepted\":[\"6\"]}",JsonSerializer.Serialize(plan.Manifest.Tasks[2].Answer,strict));
        var optional=original.DeepClone();optional["tasks"]![1]!["answer"]!["spec"]!["requiredRows"]=null;
        Assert.Equal(new PracticeOrderedTableSpec(2,4),(await Load(optional)).Manifest.Tasks[1].Answer.Spec);
        async Task Reject(Action<JsonNode> edit)
        {
            var manifest=original.DeepClone();
            edit(manifest);
            var rejected=await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(manifest));
            Assert.Contains(rejected.Message,new[]{"PRACTICE_IMPORT_INVALID_TASK","PRACTICE_IMPORT_INVALID_JSON"});
        }
        JsonNode A(JsonNode manifest)=>manifest["tasks"]![0]!["answer"]!;
        await Reject(x=>A(x)["spec"]!["columns"]=0);
        await Reject(x=>A(x)["spec"]!["columns"]=9);
        await Reject(x=>A(x)["spec"]!["maxRows"]=51);
        await Reject(x=>A(x)["spec"]!["requiredRows"]=5);
        await Reject(x=>A(x)["spec"]!["secret"]="never public");
        await Reject(x=>A(x)["accepted"]=new JsonArray("legacy scalar"));
        await Reject(x=>A(x)["choices"]=new JsonArray());
        await Reject(x=>A(x)["acceptedTables"]=new JsonArray());
        await Reject(x=>A(x)["acceptedTables"]![0]![0]![0]="  ");
        await Reject(x=>A(x)["acceptedTables"]![0]![0]![0]="a\tb");
        await Reject(x=>A(x)["acceptedTables"]![0]![0]![0]="a\uFFFD");
        await Reject(x=>A(x)["acceptedTables"]![0]![0]![0]=new string('x',129));
        await Reject(x=>A(x)["acceptedTables"]![0]![0]=new JsonArray("only one"));
        await Reject(x=>A(x)["acceptedTables"]![0]![0]![0]=25);
        await Reject(x=>A(x)["acceptedTables"]![0]=new JsonArray(new JsonArray("one","pair")));
        await Reject(x=>A(x)["acceptedTables"]![1]=JsonNode.Parse("""[[" SECRET-é ","-9"],["34","5"]]"""));
        await Reject(x=>A(x)["acceptedTables"]=new JsonArray(Enumerable.Range(1,17).Select(i=>(JsonNode?)new JsonArray(new JsonArray(i.ToString(),"0"),new JsonArray("1","2"))).ToArray()));
        await Reject(x=>x["tasks"]![2]!["answer"]!["spec"]=JsonNode.Parse("""{"columns":1,"maxRows":1}"""));
        await Reject(x=>x["tasks"]![2]!["answer"]!["acceptedTables"]=JsonNode.Parse("""[[["6"]]]"""));
    }

    [Fact]
    public void OrderedTableBoundsNormalizationAndPairing()
    {
        var spec=new PracticeOrderedTableSpec(2,4);
        Assert.True(PracticeOrderedTable.TryNormalize(spec,[[" e\u0301 ","−9"],["34","5"],[""," "]],true,out var normalized));
        Assert.Equal(new[]{"é","-9"},normalized[0]);
        Assert.Equal(2,normalized.Length);
        string[][][] accepted=[[["é","-9"],["34","5"]]];
        Assert.True(PracticeOrderedTable.ValidAccepted(spec,accepted));
        Assert.True(PracticeOrderedTable.Matches(spec,accepted,normalized));
        Assert.False(PracticeOrderedTable.Matches(spec,accepted,[["34","5"],["é","-9"]]));
        Assert.False(PracticeOrderedTable.Matches(spec,accepted,[["é","5"],["34","-9"]]));
        Assert.False(PracticeOrderedTable.TryNormalize(spec,[["",""],["34","5"]],true,out _));
        Assert.False(PracticeOrderedTable.TryNormalize(spec,[["34",""]],true,out _));
        Assert.False(PracticeOrderedTable.TryNormalize(spec,[["34","5"],[" "]],true,out _));
        Assert.False(PracticeOrderedTable.TryNormalize(spec,[["34","5"],["",""]],false,out _));
        Assert.False(PracticeOrderedTable.TryNormalize(spec,[["\uD800","5"]],true,out _));
        Assert.True(PracticeOrderedTable.TryNormalize(spec,[["😀","5"]],true,out _));
        var large=new PracticeOrderedTableSpec(8,50);
        Assert.False(PracticeOrderedTable.TryNormalize(large,Enumerable.Range(0,8).Select(_=>Enumerable.Repeat(new string('x',128),8).ToArray()).ToArray(),true,out _));
        Assert.True(PracticeOrderedTable.TryNormalize(large,Enumerable.Range(0,50).Select(_=>Enumerable.Repeat("x",8).ToArray()).ToArray(),true,out _));
    }
}

public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaOrderedTableImportedRevisionPublicShapeAndChecks()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Explicit disposable database required.");
        using var lifetime=new CancellationTokenSource(TimeSpan.FromSeconds(110));
        var ct=lifetime.Token;
        await ResetAsync(factory);
        const string slug="qa-table-north",email="qa-table-north@example.invalid",code="TABLE-QA-ONE";
        var north=await SeedAsync(factory,slug,email,"owner");
        var south=await SeedAsync(factory,"qa-table-south","qa-table-south@example.invalid","owner");
        var student=await SeedStudentAsync(factory,north.WorkspaceId,"Table QA learner",true);
        await using var scope=factory.Services.CreateAsyncScope();
        var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
        var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
        Assert.True(hasher.TryNormalizeWorkspace(slug,out var normalWorkspace));
        Assert.True(hasher.TryNormalizeCode(code,out var normalizedCode));
        (await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==student,ct)).CodeHash=hasher.Hash(normalWorkspace,normalizedCode);
        await db.SaveChangesAsync(ct);
        Assert.Contains("20261227030000_PracticeOrderedTableAnswers",await db.Database.GetAppliedMigrationsAsync(ct));
        async Task<PracticeImportResult> Apply(JsonNode manifest)
        {
            var dir=Directory.CreateTempSubdirectory("qa-table-apply-");
            try
            {
                var loaded=await PracticeOwnerImportEndpoints.LoadZipAsync(PracticeOrderedTableTests.Archive(manifest),dir.FullName,ct);
                return await PracticeImport.ApplyAsync(db,store,north.WorkspaceId,loaded.Content,0,ct);
            }
            finally{dir.Delete(true);}
        }
        var initial=PracticeOrderedTableTests.Manifest();
        Assert.Equal(3,(await Apply(initial)).Tasks);
        Assert.True((await Apply(initial)).AlreadyCommitted);
        Guid Task(string id)=>PracticeImport.StableId(north.WorkspaceId,"qa-table","task",id);
        var fixedId=Task("fixed");var variableId=Task("variable");var scalarId=Task("scalar");
        var pinId=PracticeImport.StableId(north.WorkspaceId,"qa-table","variant","pinned");
        // New database constraints reject private/malformed shape and any shape on scalar.
        async Task RejectDatabase(Guid id,string spec)
        {
            var error=await Assert.ThrowsAsync<PostgresException>(()=>db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."PracticeTaskRevisions" SET answer_spec=CAST({spec} AS jsonb)
                WHERE workspace_id={north.WorkspaceId} AND task_id={id} AND revision=1
                """,ct));
            Assert.Equal(PostgresErrorCodes.CheckViolation,error.SqlState);
        }
        await RejectDatabase(fixedId,"{}");
        await RejectDatabase(fixedId,"{\"columns\":2,\"maxRows\":4,\"requiredRows\":5}");
        await RejectDatabase(fixedId,"{\"columns\":2,\"maxRows\":4,\"acceptedTables\":[[[\"LEAK\"]]]}");
        await RejectDatabase(scalarId,"{\"columns\":2,\"maxRows\":4}");
        var changed=initial.DeepClone();changed["source"]!["snapshotId"]="two";changed["variants"]=new JsonArray();
        changed["tasks"]![0]!["answer"]!["acceptedTables"]![0]![0]![0]="REVISED";
        Assert.False((await Apply(changed)).AlreadyCommitted);
        async Task<int> Revision(Guid id)=>await db.Database.SqlQuery<int>($"""
            SELECT latest_revision AS "Value" FROM platform."PracticeTasks" WHERE workspace_id={north.WorkspaceId} AND id={id}
            """).SingleAsync(ct);
        Assert.Equal(2,await Revision(fixedId));
        Assert.Equal(1,await Revision(variableId));
        Assert.Equal(1,await Revision(scalarId));
        using var teacher=factory.CreateClient();using var learner=factory.CreateClient();using var foreign=factory.CreateClient();using var anonymous=factory.CreateClient();
        async Task Teach(HttpClient client,string workspace,string login)
        {
            using var reply=await LoginAsync(client,workspace,login,Password);
            reply.EnsureSuccessStatusCode();
            var session=Assert.IsType<TeacherLoginResponse>(await reply.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct));
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",session.AccessToken);
        }
        await Teach(teacher,slug,email);await Teach(foreign,"qa-table-south","qa-table-south@example.invalid");
        using(var reply=await learner.PostAsJsonAsync("/api/v1/student-sessions",new{workspace=slug,code},ct))
        {
            reply.EnsureSuccessStatusCode();
            var session=Assert.IsType<StudentSessionResponse>(await reply.Content.ReadFromJsonAsync<StudentSessionResponse>(ct));
            learner.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",session.AccessToken);
        }
        const string teacherBase="/api/v1/teacher/practice",studentBase="/api/v1/student/practice";
        static void NoLeak(JsonElement value)
        {
            var raw=value.GetRawText();
            Assert.DoesNotContain("acceptedTables",raw,StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("SECRET",raw,StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("REVISED",raw,StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("\"solutions\"",raw,StringComparison.OrdinalIgnoreCase);
        }
        async Task<JsonElement> Get(HttpClient client,string path)
        {
            using var response=await client.GetAsync(path,ct);response.EnsureSuccessStatusCode();return await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        }
        foreach(var (client,path) in new[]{(teacher,teacherBase),(learner,studentBase)})
        {
            var list=await Get(client,path+"/tasks");NoLeak(list);
            var detail=await Get(client,path+"/tasks/"+fixedId+"?revision=1");NoLeak(detail);
            Assert.Equal("ordered-table",detail.GetProperty("answerKind").GetString());
            var spec=detail.GetProperty("answerSpec");
            Assert.Equal(2,spec.GetProperty("columns").GetInt32());Assert.Equal(4,spec.GetProperty("maxRows").GetInt32());Assert.Equal(2,spec.GetProperty("requiredRows").GetInt32());
            Assert.Equal(3,spec.EnumerateObject().Count());
            var variable=await Get(client,path+"/tasks/"+variableId);NoLeak(variable);
            Assert.False(variable.GetProperty("answerSpec").TryGetProperty("requiredRows",out _));
            var scalar=await Get(client,path+"/tasks/"+scalarId);Assert.Equal(JsonValueKind.Null,scalar.GetProperty("answerSpec").ValueKind);
            var pinned=await Get(client,path+"/variants/"+pinId);NoLeak(pinned);
            Assert.Equal(1,pinned.GetProperty("tasks")[0].GetProperty("revision").GetInt32());
            var reveal=await Get(client,path+"/tasks/"+fixedId+"/solution?revision=1");
            Assert.Equal("SECRET-é",reveal.GetProperty("answer").GetProperty("acceptedTables")[0][0][0].GetString());
            var latestReveal=await Get(client,path+"/tasks/"+fixedId+"/solution?revision=2");
            Assert.Equal("REVISED",latestReveal.GetProperty("answer").GetProperty("acceptedTables")[0][0][0].GetString());
            async Task Check(Guid id,object input,HttpStatusCode status,bool? expected=null)
            {
                using var response=await client.PostAsJsonAsync(path+"/tasks/"+id+"/check",input,ct);
                Assert.Equal(status,response.StatusCode);
                var result=await response.Content.ReadFromJsonAsync<JsonElement>(ct);NoLeak(result);
                if(status==HttpStatusCode.OK)Assert.Equal(expected,result.GetProperty("correct").GetBoolean());
                else Assert.Equal("invalid_request",result.GetProperty("code").GetString());
            }
            await Check(fixedId,new{revision=1,rows=new[]{new[]{" SECRET-e\u0301 ","-9"},new[]{"34","5"},new[]{""," "}}},HttpStatusCode.OK,true);
            await Check(fixedId,new{revision=1,rows=new[]{new[]{"ALT","8"},new[]{"35","6"}}},HttpStatusCode.OK,true);
            await Check(fixedId,new{revision=1,rows=new[]{new[]{"34","5"},new[]{"SECRET-é","-9"}}},HttpStatusCode.OK,false);
            await Check(fixedId,new{revision=1,rows=new[]{new[]{"SECRET-é","5"},new[]{"34","-9"}}},HttpStatusCode.OK,false);
            await Check(fixedId,new{revision=2,rows=new[]{new[]{"SECRET-é","-9"},new[]{"34","5"}}},HttpStatusCode.OK,false);
            await Check(fixedId,new{revision=2,rows=new[]{new[]{"REVISED","-9"},new[]{"34","5"}}},HttpStatusCode.OK,true);
            await Check(variableId,new{revision=1,rows=new[]{new[]{"A","B"},new[]{"",""}}},HttpStatusCode.OK,true);
            await Check(variableId,new{revision=1,rows=new[]{new[]{"A","B"},new[]{"E","F"}}},HttpStatusCode.OK,false);
            await Check(variableId,new{revision=1,rows=new[]{new[]{"A","B"},new[]{"",""},new[]{"E","F"}}},HttpStatusCode.BadRequest);
            await Check(fixedId,new{revision=1,rows=new[]{new[]{"ALT","8"}}},HttpStatusCode.BadRequest);
            await Check(fixedId,new{revision=1,rows=new[]{new[]{"ALT","8"},new[]{"35",""}}},HttpStatusCode.BadRequest);
            await Check(fixedId,new{revision=1,rows=new[]{new[]{"ALT","8"},new[]{"35"}}},HttpStatusCode.BadRequest);
            await Check(fixedId,new{revision=1,rows=new[]{new[]{"ALT","8"},new[]{"35","6"},new[]{""}}},HttpStatusCode.BadRequest);
            await Check(fixedId,new{revision=1,rows=new[]{new[]{"ALT","8"},new[]{"35","6"},new[]{"",""},new[]{"",""},new[]{"",""}}},HttpStatusCode.BadRequest);
            await Check(fixedId,new{revision=1,rows=new[]{new[]{1,2}}},HttpStatusCode.BadRequest);
            await Check(fixedId,new{revision=1,rows=new[]{new[]{new string('x',129),"8"},new[]{"35","6"}}},HttpStatusCode.BadRequest);
            await Check(fixedId,new{revision=1,rows=new[]{new[]{"a\tb","8"},new[]{"35","6"}}},HttpStatusCode.BadRequest);
            await Check(fixedId,new{revision=1,answer="[[]]"},HttpStatusCode.BadRequest);
            await Check(fixedId,new{revision=1,answer=(string?)null,rows=new[]{new[]{"ALT","8"},new[]{"35","6"}}},HttpStatusCode.BadRequest);
            await Check(fixedId,new{revision=1,answer="x",rows=new[]{new[]{"ALT","8"},new[]{"35","6"}}},HttpStatusCode.BadRequest);
            await Check(fixedId,new{revision=1,rows=(object?)null},HttpStatusCode.BadRequest);
            await Check(fixedId,new{revision=1},HttpStatusCode.BadRequest);
            await Check(scalarId,new{revision=1,answer="6"},HttpStatusCode.OK,true);
            await Check(scalarId,new{revision=1,rows=new[]{new[]{"6"}}},HttpStatusCode.BadRequest);
        }
        foreach(var route in new[]{"/tasks/"+fixedId,"/tasks/"+fixedId+"/solution?revision=1"})
        {
            using var anonymousReply=await anonymous.GetAsync(teacherBase+route,ct);Assert.Equal(HttpStatusCode.Unauthorized,anonymousReply.StatusCode);
            using var foreignReply=await foreign.GetAsync(teacherBase+route,ct);Assert.Equal(HttpStatusCode.NotFound,foreignReply.StatusCode);
        }
        using(var foreignCheck=await foreign.PostAsJsonAsync(teacherBase+"/tasks/"+fixedId+"/check",new{revision=1,rows=new[]{new[]{"ALT","8"},new[]{"35","6"}}},ct))
            Assert.Equal(HttpStatusCode.NotFound,foreignCheck.StatusCode);
        using(var wrongRole=await learner.GetAsync(teacherBase+"/tasks/"+fixedId+"/solution?revision=1",ct))
            Assert.Contains(wrongRole.StatusCode,new[]{HttpStatusCode.Unauthorized,HttpStatusCode.Forbidden});
        // Optional locally authorized source archives exercise the exact owner ZIP
        // validation and relational writer, using the same disposable workspace and
        // real HTTP reader/check/reveal for both roles. CI runs all synthetic tests
        // without these private, untracked data files.
        if(Environment.GetEnvironmentVariable("TAS_PRACTICE_TABLE_QA_ZIPS") is {Length:>0} privateFixtures)
        {
            foreach(var fixture in privateFixtures.Split(Path.PathSeparator,StringSplitOptions.RemoveEmptyEntries))
            {
                var dir=Directory.CreateTempSubdirectory("qa-table-private-source-");
                try
                {
                    var bytes=await File.ReadAllBytesAsync(fixture,ct);
                    var plan=await PracticeOwnerImportEndpoints.LoadZipAsync(bytes,dir.FullName,ct);
                    Assert.True(plan.Content.Summary.Tasks>0);
                    Assert.Equal(0,plan.Content.Summary.Quarantined);
                    Assert.Equal(0,plan.Content.Summary.Manual);
                    Assert.Equal(0,plan.Content.Summary.WithoutSolutions);
                    Assert.All(plan.Content.Manifest.Tasks,task=>Assert.Equal(PracticeOrderedTable.Kind,task.Answer.Kind));
                    Assert.False((await PracticeImport.ApplyAsync(db,store,north.WorkspaceId,plan.Content,0,ct)).AlreadyCommitted);
                    Assert.True((await PracticeImport.ApplyAsync(db,store,north.WorkspaceId,plan.Content,0,ct)).AlreadyCommitted);
                    foreach(var task in plan.Content.Manifest.Tasks)
                    {
                        var id=PracticeImport.StableId(north.WorkspaceId,plan.Content.Manifest.Source.Provider,"task",task.SourceId);
                        var expected=task.Answer.AcceptedTables!;
                        var correct=expected[0];
                        var wrong=correct.Select(row=>row.ToArray()).ToArray();wrong[0][0]+="x";
                        var reordered=correct.Reverse().Select(row=>row.ToArray()).ToArray();
                        foreach(var (client,path) in new[]{(teacher,teacherBase),(learner,studentBase)})
                        {
                            var taskDetail=await Get(client,path+"/tasks/"+id+"?revision=1");NoLeak(taskDetail);
                            Assert.Equal(PracticeOrderedTable.Kind,taskDetail.GetProperty("answerKind").GetString());
                            Assert.Equal(task.Answer.Spec,taskDetail.GetProperty("answerSpec").Deserialize<PracticeOrderedTableSpec>(PracticeEndpoints.JsonOptions));
                            var solution=await Get(client,path+"/tasks/"+id+"/solution?revision=1");
                            Assert.Equal(JsonSerializer.Serialize(expected),JsonSerializer.Serialize(solution.GetProperty("answer").GetProperty("acceptedTables").Deserialize<string[][][]>()));
                            async Task Verify(string[][] rows,bool isCorrect)
                            {
                                using var response=await client.PostAsJsonAsync(path+"/tasks/"+id+"/check",new{revision=1,rows},ct);
                                response.EnsureSuccessStatusCode();var checkedResult=await response.Content.ReadFromJsonAsync<JsonElement>(ct);
                                NoLeak(checkedResult);Assert.Equal(isCorrect,checkedResult.GetProperty("correct").GetBoolean());
                            }
                            await Verify(correct,true);
                            await Verify(wrong,false);
                            Assert.True(PracticeOrderedTable.TryNormalize(task.Answer.Spec,reordered,false,out var canonicalReordered));
                            await Verify(reordered,PracticeOrderedTable.Matches(task.Answer.Spec!,expected,canonicalReordered));
                        }
                    }
                    Console.WriteLine($"PRIVATE_TABLE_QA archive={plan.ArchiveDigest} tasks={plan.Content.Summary.Tasks} alternatives={plan.Content.Manifest.Tasks.Sum(t=>t.Answer.AcceptedTables!.Length)} rows={plan.Content.Manifest.Tasks.Sum(t=>t.Answer.AcceptedTables!.Sum(x=>x.Length))} roles=2 checks_per_task_role=3");
                }
                finally{dir.Delete(true);}
            }
        }
        Assert.Equal(0,await db.TestAttempts.CountAsync(ct));
        Assert.Equal(0,await db.HomeworkSubmissions.CountAsync(ct));
        Assert.Equal(0,await db.HistoricalMockTaskResults.CountAsync(ct));
    }
}
