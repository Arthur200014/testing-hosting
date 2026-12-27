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
