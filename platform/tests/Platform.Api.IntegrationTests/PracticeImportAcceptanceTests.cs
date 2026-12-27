using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaImporterIdempotenceSnapshotConflictRevisionAndAtomicPins()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed()) throw new InvalidOperationException("Explicit disposable database required.");
        var connection=new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
        if(connection.Host!="127.0.0.1"||connection.Port!=15432||connection.Database!="platform_tests"||connection.Username!="platform_tests") throw new InvalidOperationException("QA disposable database only.");
        using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=cts.Token;
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"qa-import-north","qa-import-north@example.invalid","owner");
        var south=await SeedAsync(factory,"qa-import-south","qa-import-south@example.invalid","owner");
        var root=Path.Combine(Path.GetTempPath(),"tas-qa-import-"+Guid.NewGuid().ToString("N"));Directory.CreateDirectory(root);
        try{
            var json=JsonNode.Parse(""" 
            {"schemaVersion":1,"source":{"provider":"qa-fixture","snapshotId":"one"},"assets":[],"quarantine":[],"tasks":[{"sourceId":"task-one","exam":"ЕГЭ","subject":"Математика","number":6,"topic":"Уравнения","subtopic":"Линейные","memberships":[{"bankId":"qa-bank","title":"QA Bank","sourceRef":"A"},{"bankId":"qa-bank","title":"QA Bank","sourceRef":"B"}],"statement":[{"type":"math","latex":"x+11=17"}],"answer":{"kind":"exact","accepted":["6"]},"solutions":[{"title":"Разбор","blocks":[{"type":"math","latex":"x=6"}]}]}],"variants":[{"sourceId":"variant-one","title":"QA Variant","exam":"ЕГЭ","subject":"Математика","taskSourceIds":["task-one"],"bankId":"qa-bank"}],"skills":[{"sourceId":"skill-one","title":"QA Skill","exam":"ЕГЭ","subject":"Математика","category":"Алгебра","taskSourceIds":["task-one"],"theory":[{"type":"text","text":"Synthetic explanation"}]}]}
            """)!;
            async Task<PracticeImportLoaded> Load(JsonNode node){var path=Path.Combine(root,"manifest.json");await File.WriteAllTextAsync(path,node.ToJsonString(),ct);return await PracticeImport.LoadAsync(path,ct);}
            await using var scope=factory.Services.CreateAsyncScope();
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
            var first=await Load(json);
            Assert.Equal(1,first.Summary.Tasks);
            var outcome=await PracticeImport.ApplyAsync(db,store,north.WorkspaceId,first,0,ct);Assert.False(outcome.AlreadyCommitted);
            Assert.True((await PracticeImport.ApplyAsync(db,store,north.WorkspaceId,first,0,ct)).AlreadyCommitted);
            var tid=PracticeImport.StableId(north.WorkspaceId,"qa-fixture","task","task-one");
            var vid=PracticeImport.StableId(north.WorkspaceId,"qa-fixture","variant","variant-one");
            Assert.NotEqual(tid,PracticeImport.StableId(south.WorkspaceId,"qa-fixture","task","task-one"));
            async Task<int> Revs()=>await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTaskRevisions" WHERE workspace_id={north.WorkspaceId} AND task_id={tid}""").SingleAsync(ct);
            Assert.Equal(1,await Revs());
            var changed=json.DeepClone();changed["tasks"]![0]!["answer"]!["accepted"]![0]="7";
            Assert.Equal("PRACTICE_IMPORT_SNAPSHOT_CONFLICT",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Apply(changed))).Message);
            async Task<PracticeImportResult> Apply(JsonNode node)=>await PracticeImport.ApplyAsync(db,store,north.WorkspaceId,await Load(node),0,ct);
            changed["source"]!["snapshotId"]="two";changed["variants"]=new JsonArray();changed["skills"]=new JsonArray();
            Assert.False((await Apply(changed)).AlreadyCommitted);Assert.Equal(2,await Revs());
            var rev=await db.Database.SqlQuery<int>($"""SELECT latest_revision AS "Value" FROM platform."PracticeTasks" WHERE workspace_id={north.WorkspaceId} AND id={tid}""").SingleAsync(ct);Assert.Equal(2,rev);
            var pin=await db.Database.SqlQuery<int>($"""SELECT revision AS "Value" FROM platform."PracticeVariantTasks" WHERE workspace_id={north.WorkspaceId} AND variant_id={vid}""").SingleAsync(ct);Assert.Equal(1,pin);
            var missing=changed.DeepClone();missing["source"]!["snapshotId"]="three";missing["tasks"]=new JsonArray();missing["variants"]=new JsonArray(JsonNode.Parse("""{"sourceId":"missing","title":"Missing","exam":"ЕГЭ","subject":"Математика","taskSourceIds":["unknown"]}"""));
            Assert.Equal("PRACTICE_IMPORT_MISSING_TASK_REFERENCE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Apply(missing))).Message);
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={north.WorkspaceId} AND snapshot_id='three'""").SingleAsync(ct));
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTasks" WHERE workspace_id={south.WorkspaceId}""").SingleAsync(ct));
        } finally { Directory.Delete(root,true); }
    }
}
