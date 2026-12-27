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

    [PracticeQaLoopbackFact]
    public async Task PracticeQaQualifiedVariantPinsSameWorkspaceTrackAndImmutableLatest()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed()) throw new InvalidOperationException("Explicit disposable database required.");
        using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=cts.Token;
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"qa-qualified-north","qa-qualified-north@example.invalid","owner");
        var south=await SeedAsync(factory,"qa-qualified-south","qa-qualified-south@example.invalid","owner");
        var root=Directory.CreateTempSubdirectory("tas-qa-qualified-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
            async Task<PracticeImportLoaded> Load(JsonNode node)
            {
                var path=Path.Combine(root.FullName,"manifest.json");await File.WriteAllTextAsync(path,node.ToJsonString(),ct);
                return await PracticeImport.LoadAsync(path,ct);
            }
            async Task<PracticeImportResult> Apply(JsonNode node,Guid workspace)=>
                await PracticeImport.ApplyAsync(db,store,workspace,await Load(node),0,ct);
            JsonNode Task(string provider,string snapshot,string sourceId,string exam="ОГЭ",string subject="Математика",string answer="1")
            {
                var node=JsonNode.Parse("""{"schemaVersion":1,"source":{"provider":"qa","snapshotId":"qa"},"assets":[],"variants":[],"skills":[],"tasks":[{"sourceId":"task","exam":"ОГЭ","subject":"Математика","number":6,"topic":"QA","subtopic":"QA","memberships":[{"bankId":"qa","title":"QA"}],"statement":[{"type":"text","text":"Synthetic task"}],"answer":{"kind":"exact","accepted":["1"]},"solutions":[{"blocks":[{"type":"text","text":"Synthetic solution"}]}]}]}""")!;
                node["source"]!["provider"]=provider;node["source"]!["snapshotId"]=snapshot;
                var task=node["tasks"]![0]!;task["sourceId"]=sourceId;task["exam"]=exam;task["subject"]=subject;
                task["answer"]!["accepted"]![0]=answer;return node;
            }
            JsonNode Variant(string sourceId,string snapshot,params (string Provider,string SourceId)[] refs)
            {
                var node=JsonNode.Parse("""{"schemaVersion":1,"source":{"provider":"tas-original","snapshotId":"variant-one"},"tasks":[],"assets":[],"skills":[],"variants":[{"sourceId":"variant","title":"Synthetic TAS","exam":"ОГЭ","subject":"Математика","minutes":235,"taskRefs":[]}]}""")!;
                node["source"]!["snapshotId"]=snapshot;node["variants"]![0]!["sourceId"]=sourceId;
                node["variants"]![0]!["taskRefs"]=new JsonArray(refs.Select(r=>(JsonNode?)new JsonObject{["provider"]=r.Provider,["sourceId"]=r.SourceId}).ToArray());return node;
            }
            var w=north.WorkspaceId;
            await Apply(Task("bank-zadach","group-1","same"),w);
            await Apply(Task("bank-zadach-pdf","ordinary-1","same"),w);
            await Apply(Task("bank-zadach-pdf","wrong-track","other","ЕГЭ"),w);
            await Apply(Task("bank-zadach-pdf","wrong-subject","other-subject","ОГЭ","Физика"),w);
            await Apply(Task("bank-zadach-pdf","south-only","private"),south.WorkspaceId);
            var original=Variant("v-one","snap-one",("bank-zadach","same"),("bank-zadach-pdf","same"));
            var outcome=await Apply(original,w);Assert.Equal(1,outcome.Variants);Assert.False(outcome.AlreadyCommitted);
            Assert.True((await Apply(original,w)).AlreadyCommitted);
            var vid=PracticeImport.StableId(w,"tas-original","variant","v-one");
            var first=PracticeImport.StableId(w,"bank-zadach","task","same");
            var second=PracticeImport.StableId(w,"bank-zadach-pdf","task","same");
            Assert.NotEqual(first,second);
            async Task<PracticeImportVariantPinRow[]> QueryPins(Guid variantId)=>
                await db.Database.SqlQuery<PracticeImportVariantPinRow>($"""
                  SELECT position AS "Position",task_id AS "TaskId",revision AS "Revision"
                  FROM platform."PracticeVariantTasks" WHERE workspace_id={w} AND variant_id={variantId} ORDER BY position
                  """).ToArrayAsync(ct);
            Assert.Equal(new[]{new PracticeImportVariantPinRow(1,first,1),new PracticeImportVariantPinRow(2,second,1)},await QueryPins(vid));
            await Apply(Task("bank-zadach-pdf","ordinary-2","same",answer:"2"),w);
            Assert.Equal(1,(await QueryPins(vid))[1].Revision); // pinned prior revision remains immutable.
            await Apply(Variant("v-two","snap-two",("bank-zadach-pdf","same")),w);
            var vid2=PracticeImport.StableId(w,"tas-original","variant","v-two");
            Assert.Equal(new PracticeImportVariantPinRow(1,second,2),(await QueryPins(vid2)).Single());
            var historical=Variant("v-one","snap-conflict",("bank-zadach","same"),("bank-zadach-pdf","same"));
            Assert.Equal("PRACTICE_IMPORT_VARIANT_CONFLICT",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Apply(historical,w))).Message);
            foreach(var pair in new[]{("wrong-provider","same"),("bank-zadach-pdf","private"),("bank-zadach-pdf","missing")})
            {
                var invalid=Variant("v-missing","snap-missing",pair);
                Assert.Equal("PRACTICE_IMPORT_MISSING_TASK_REFERENCE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Apply(invalid,w))).Message);
            }
            foreach(var pair in new[]{("bank-zadach-pdf","other"),("bank-zadach-pdf","other-subject")})
            {
                var invalid=Variant("v-wrong-track","snap-wrong-track",pair);
                Assert.Equal("PRACTICE_IMPORT_VARIANT_TRACK_MISMATCH",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Apply(invalid,w))).Message);
            }
            // Legacy single-provider references retain identical external representation and check track too.
            var legacy=Variant("v-legacy","snap-legacy",("bank-zadach-pdf","same"));
            legacy["source"]!["provider"]="bank-zadach-pdf";
            legacy["variants"]![0]!.AsObject().Remove("taskRefs");
            legacy["variants"]![0]!["taskSourceIds"]=new JsonArray("same");
            await Apply(legacy,w);
            var oldVid=PracticeImport.StableId(w,"bank-zadach-pdf","variant","v-legacy");
            Assert.Equal(new PracticeImportVariantPinRow(1,second,2),(await QueryPins(oldVid)).Single());
            legacy["source"]!["snapshotId"]="snap-legacy-bad";legacy["variants"]![0]!["sourceId"]="v-legacy-bad";
            legacy["variants"]![0]!["taskSourceIds"]=new JsonArray("other");
            Assert.Equal("PRACTICE_IMPORT_VARIANT_TRACK_MISMATCH",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Apply(legacy,w))).Message);
            Assert.Equal(3,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeVariants" WHERE workspace_id={w}""").SingleAsync(ct));
            Assert.Equal(0,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND snapshot_id IN ('snap-conflict','snap-missing','snap-wrong-track','snap-legacy-bad')""").SingleAsync(ct));
        }
        finally{root.Delete(true);}
    }

    private sealed record PracticeImportVariantPinRow(int Position,Guid TaskId,int Revision);
}
