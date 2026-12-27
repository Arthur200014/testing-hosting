using System.Text.Json.Nodes;
using TestingHosting.Platform.Practice;
using Xunit;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeVariantReferenceTests
{
    [Fact]
    public async Task VariantReferencesAcceptOneOrderedRepresentationAndExactQualifiedIds()
    {
        var dir=Directory.CreateTempSubdirectory("tas-variant-qualified-");
        try
        {
            var json=JsonNode.Parse("""{"schemaVersion":1,"source":{"provider":"tas-original","snapshotId":"qualified-test"},"assets":[],"tasks":[],"skills":[],"variants":[{"sourceId":"qa-variant","title":"QA variant","exam":"ОГЭ","subject":"Математика","minutes":235,"taskRefs":[{"provider":"bank-zadach","sourceId":"same-id"},{"provider":"bank-zadach-pdf","sourceId":"same-id"}]}]}""")!;
            async Task<PracticeImportLoaded> Load(JsonNode node)
            {
                var p=Path.Combine(dir.FullName,"manifest.json");await File.WriteAllTextAsync(p,node.ToJsonString());
                return await PracticeImport.LoadAsync(p,CancellationToken.None);
            }
            var variant=(await Load(json)).Manifest.Variants.Single();
            Assert.Equal(new[]{"bank-zadach","bank-zadach-pdf"},variant.TaskRefs!.Select(x=>x.Provider));
            Assert.Null(variant.TaskSourceIds);
            foreach(var refs in new[]{
                "[]",
                """[{"provider":"bank-zadach","sourceId":"same-id"},{"provider":"bank-zadach","sourceId":"same-id"}]""",
                """[{"provider":"a..b","sourceId":"same-id"}]""",
                """[{"provider":"a","sourceId":"bad id"}]""",
                """[{"provider":"a","sourceId":"same-id","workspaceId":"synthetic"}]""",
                """[{"sourceId":"same-id"}]""",
                """[null]"""})
            {
                var invalid=json.DeepClone();invalid["variants"]![0]!["taskRefs"]=JsonNode.Parse(refs);
                await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(invalid));
            }
            foreach(var field in new[]{"provider","sourceId"})
            {
                var invalid=json.DeepClone();invalid["variants"]![0]!["taskRefs"]![0]![field]=new string('a',field=="provider"?101:257);
                await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(invalid));
            }
            var tooMany=json.DeepClone();tooMany["variants"]![0]!["taskRefs"]=new JsonArray(Enumerable.Range(0,501)
                .Select(i=>(JsonNode?)new JsonObject{["provider"]="bank-zadach",["sourceId"]=$"task:{i}"}).ToArray());
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(tooMany));
            var both=json.DeepClone();both["variants"]![0]!["taskSourceIds"]=new JsonArray("same-id");
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(both));
            var legacy=json.DeepClone();legacy["variants"]![0]!.AsObject().Remove("taskRefs");legacy["variants"]![0]!["taskSourceIds"]=new JsonArray("same-id");
            Assert.Equal("same-id",(await Load(legacy)).Manifest.Variants.Single().TaskSourceIds!.Single());
            legacy["variants"]![0]!["taskSourceIds"]=new JsonArray("same-id","same-id");
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(legacy));
        }
        finally{dir.Delete(true);}
    }
    [Fact]
    public async Task SkillPracticeReservedPrefixRequiresExactAuthoredBinding()
    {
        var dir=Directory.CreateTempSubdirectory("tas-skill-practice-");
        try
        {
            var id=PracticeImport.SkillPracticeSourceId("bank-zadach","skill:one");
            var json=JsonNode.Parse("""{"schemaVersion":1,"source":{"provider":"tas-original","snapshotId":"skill-bundle"},"assets":[],"tasks":[],"skills":[],"variants":[{"sourceId":"id","collectionId":"id","collectionTitle":"Практика TAS по навыку","title":"Практика TAS","exam":"ОГЭ","subject":"Математика","skillRef":{"provider":"bank-zadach","sourceId":"skill:one"},"taskRefs":[{"provider":"bank-zadach-pdf","sourceId":"task:one"}]}]}""")!;
            json["variants"]![0]!["sourceId"]=id;json["variants"]![0]!["collectionId"]=id;
            async Task<PracticeImportLoaded> Load(JsonNode node)
            {
                var path=Path.Combine(dir.FullName,"manifest.json");await File.WriteAllTextAsync(path,node.ToJsonString());
                return await PracticeImport.LoadAsync(path,CancellationToken.None);
            }
            Assert.Equal("skill:one",(await Load(json)).Manifest.Variants.Single().SkillRef!.SourceId);
            foreach(var pair in new[]{("sourceId","tas-skill-practice:invalid"),("collectionId","other"),
                      ("sourceUrl","https://example.invalid"),("bankId","fake"),("collectionTitle","other")})
            {
                var bad=json.DeepClone();bad["variants"]![0]![pair.Item1]=pair.Item2;
                await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(bad));
            }
            var foreign=json.DeepClone();foreign["source"]!["provider"]="bank-zadach";
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(foreign));
            var missing=json.DeepClone();missing["variants"]![0]!.AsObject().Remove("skillRef");
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(missing));
            var unreserved=json.DeepClone();unreserved["variants"]![0]!["sourceId"]="ordinary";unreserved["variants"]![0]!["collectionId"]="ordinary";
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(unreserved));
        }
        finally{dir.Delete(true);}
    }
}
