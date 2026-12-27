using System.Text.Json.Nodes;
using TestingHosting.Platform.Practice;
using Xunit;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticePdfProvenanceTests
{
    [Fact]
    public async Task ValidEvidenceAndInvalidProofAreGated()
    {
        var dir=Path.Combine(Path.GetTempPath(),"tas-pdf-provenance-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            var manifest=JsonNode.Parse("""{"schemaVersion":1,"source":{"provider":"synthetic-pdf","snapshotId":"one"},"assets":[],"variants":[],"skills":[],"tasks":[{"sourceId":"pdf:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:1","sourceUrl":"https://example.invalid/tasks/catalog","exam":"ЕГЭ","subject":"Математика","number":6,"topic":"Уравнения","subtopic":"Линейные","memberships":[{"bankId":"bank-not-verified","title":"Банк не установлен (PDF)","sourceRef":"https://example.invalid/tasks/catalog"}],"statement":[{"type":"math","latex":"x+11=17"}],"answer":{"kind":"exact","accepted":["6"]},"solutions":[{"blocks":[{"type":"math","latex":"x=6"}]}],"pdfEvidence":{"pdfSha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","ordinal":1,"reviewStatus":"machine-verified","extractor":"synthetic-extractor","verifier":"synthetic-independent-verifier","recordSha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","verificationReportSha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","checks":{"statement":true,"solution":true,"answer":true,"math":true,"figures":true,"readingOrder":true}}}]}""")!;
            async Task<PracticeImportLoaded> Load(JsonNode node)
            {
                var p=Path.Combine(dir,"manifest.json");await File.WriteAllTextAsync(p,node.ToJsonString());
                return await PracticeImport.LoadAsync(p,CancellationToken.None);
            }
            Assert.Equal(1,(await Load(manifest)).Summary.Tasks);
            const string variant="https://bank-zadach.ru/variant/11111111-2222-4333-8444-555555555555/pdf/solutions";
            JsonNode Variant(string url)
            {
                var m=manifest.DeepClone();var t=m["tasks"]![0]!.AsObject();
                t["sourceUrl"]=url;t["memberships"]![0]!["sourceRef"]=url;
                return m;
            }
            Assert.Equal(1,(await Load(Variant(variant))).Summary.Tasks);
            foreach(var bad in new[]{variant.Replace("bank-zadach.ru","example.invalid"),variant.Replace("/pdf/solutions","/pdf"),
                variant+"?x=1",variant+"?",variant+"#fragment",variant.Replace("https://","https://user@"),
                variant.Replace("bank-zadach.ru","bank-zadach.ru:443"),variant.Replace("/variant/","/%76ariant/"),variant+"/",
                variant.Replace("11111111-2222-4333-8444-555555555555","not-a-uuid")})
                await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Variant(bad)));
            var human=Variant(variant);
            human["tasks"]![0]!["pdfEvidence"]=JsonNode.Parse("""{"pdfSha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","ordinal":1,"reviewStatus":"human-reviewed"}""");
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(human));
            var nonPdf=Variant(variant);nonPdf["tasks"]![0]!["sourceId"]="synthetic";
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(nonPdf));
            var gate=Variant(variant);gate["tasks"]![0]!["pdfEvidence"]!["checks"]!["math"]=false;
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(gate));
            var ordinalMismatch=Variant(variant);ordinalMismatch["tasks"]![0]!["pdfEvidence"]!["ordinal"]=2;
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(ordinalMismatch));

            foreach(var mode in Enumerable.Range(0,5))
            {
                var m=manifest.DeepClone();var t=m["tasks"]![0]!.AsObject();
                if(mode==0)t.Remove("pdfEvidence");
                if(mode==1)t["pdfEvidence"]!["ordinal"]=2;
                if(mode==2)t["pdfEvidence"]!["verifier"]="synthetic-extractor";
                if(mode==3)t["pdfEvidence"]!["checks"]!["figures"]=false;
                if(mode==4)t["memberships"]![0]!["title"]="ФИПИ";
                await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(m));
            }
        }
        finally {Directory.Delete(dir,true);}
    }
}
