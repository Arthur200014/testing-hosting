using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using TestingHosting.Platform.Practice;
using Xunit;
using V=TestingHosting.Platform.Practice.PracticeAuthorVisualConditions;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeAuthorVisualConditionsTests
{
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
    private static PracticeAliasFingerprintV1.StatementResult[] Fps(PracticeImportManifest m)=>m.Tasks.Select(t=>PracticeAliasFingerprintV1.Statement(JsonSerializer.SerializeToElement(t.Statement,Json))).ToArray();
    [Fact] public void ReadingOnlyAndExactDuplicatesRemainRejectedWithoutExactReviewedManifest()
    {
        var m=PracticeAuthorCorpusProofTests.Fixture();Assert.True(V.ValidInternal(m,new string('d',64),Fps(m)));
        var t=m.Tasks[0];var equal=m with{Tasks=[t,t]};Assert.False(V.ValidInternal(equal,new string('d',64),Fps(equal)));
        var variant=t with{SourceId=t.SourceId+".1",Statement=[t.Statement[0] with{Text=t.Statement[0].Text+" "},t.Statement[1]]};var reading=m with{Tasks=[t,variant]};var fingerprints=Fps(reading);
        Assert.NotEqual(fingerprints[0].StatementExactDigest,fingerprints[1].StatementExactDigest);Assert.Equal(fingerprints[0].ReadingCandidateDigest,fingerprints[1].ReadingCandidateDigest);Assert.False(V.ValidInternal(reading,new string('d',64),fingerprints));
    }
    [Fact] public async Task ActualReviewedVisualPackageOptionalLocalProof()
    {
        var path=Environment.GetEnvironmentVariable("TAS_AUTHOR_VISUAL_LOCAL_PACKAGE");if(string.IsNullOrEmpty(path))return;
        var dir=Directory.CreateTempSubdirectory("qa-author-visual-load-");try{
            var loaded=await PracticeOwnerImportEndpoints.LoadZipAsync(await File.ReadAllBytesAsync(path),dir.FullName,CancellationToken.None);var m=loaded.Content.Manifest;var fps=Fps(m);
            Assert.True(fps.Select(f=>f.ReadingCandidateDigest).Distinct(StringComparer.Ordinal).Count()<m.Tasks.Length);Assert.True(V.ValidInternal(m,loaded.Content.Digest,fps));Assert.False(V.ValidInternal(m,new string('d',64),fps));
            // Every approved exact manifest is source-bound; even an unchanged
            // digest argument cannot be used with an extra/removed collision member.
            var colliding=Enumerable.Range(0,fps.Length).GroupBy(i=>fps[i].ReadingCandidateDigest).First(g=>g.Count()>1).First();var fewer=m with{Tasks=m.Tasks.Where((_,i)=>i!=colliding).ToArray()};
            Assert.False(V.ValidInternal(fewer,loaded.Content.Digest,Fps(fewer)));
            var modified=m with{Tasks=m.Tasks.Select((t,i)=>i==colliding?t with{AuthorCorpusEvidence=t.AuthorCorpusEvidence! with{IndependentReviewSha256=new string('d',64)}}:t).ToArray()};Assert.False(V.ValidInternal(modified,loaded.Content.Digest,Fps(modified)));
        }finally{dir.Delete(true);}
    }
}
