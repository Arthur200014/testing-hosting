using System.Text.Json;
using System.Text.Json.Serialization;
using TestingHosting.Platform.Practice;
using Xunit;
using U=TestingHosting.Platform.Practice.PracticeUserPdfProof;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeUserPdfProofTests
{
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
    private static PracticeAliasFingerprintV1.StatementResult[] Fps(PracticeImportManifest m)=>m.Tasks.Select(t=>PracticeAliasFingerprintV1.Statement(JsonSerializer.SerializeToElement(t.Statement,Json))).ToArray();
    [Fact] public void ReservedSourceProviderIdentityCannotBeSmuggledIntoOrdinaryImport()
    {
        var m=PracticeAuthorCorpusProofTests.Fixture();U.Validate(m);var t=m.Tasks[0];
        Assert.Throws<PracticeImportRejected>(()=>U.Validate(m with{Source=new(U.Provider,"fake")}));
        Assert.Throws<PracticeImportRejected>(()=>U.Validate(m with{Tasks=[t with{SourceId="user-pdf:"+new string('a',64)+":variant:1:position:1"}]}));
        Assert.Throws<PracticeImportRejected>(()=>U.Validate(m with{Tasks=[t with{Memberships=[new("user-pdf-sha256:"+new string('a',64),"fake",null,null)]}]}));
    }
    [Fact] public async Task ActualReviewedUserSourcePackageOptionalLocalProof()
    {
        var path=Environment.GetEnvironmentVariable("TAS_USER_SOURCE_LOCAL_PACKAGE");if(string.IsNullOrEmpty(path))return;
        var dir=Directory.CreateTempSubdirectory("qa-user-source-load-");try{
            var loaded=await PracticeOwnerImportEndpoints.LoadZipAsync(await File.ReadAllBytesAsync(path),dir.FullName,CancellationToken.None);var m=loaded.Content.Manifest;Assert.True(U.IsUser(m));U.Validate(m);var d=U.Descriptor(m.UserPdfSource);Assert.NotNull(d);var assets=m.Assets.ToDictionary(a=>a.Id);Assert.All(m.Tasks,t=>Assert.True(U.ValidTask(d,t,assets),t.SourceId));
            var f=Fps(m);Assert.True(PracticeUserPdfVisualReview.ValidInternal(m,loaded.Content.Digest,f));if(f.Select(x=>x.ReadingCandidateDigest).Distinct(StringComparer.Ordinal).Count()!=f.Length)Assert.False(PracticeUserPdfVisualReview.ValidInternal(m,new string('d',64),f));
            var t=m.Tasks[0];var p=t.UserPdfEvidence!;Assert.False(U.ValidTask(d,t with{SourceId=t.SourceId+".invented"},assets));Assert.False(U.ValidTask(d,t with{SourceUrl="https://bank-zadach.ru/tasks/fake"},assets));
            if(p.StatementScan is {} scan){Assert.False(U.ValidTask(d,t with{UserPdfEvidence=p with{StatementScan=scan with{Page=scan.Page with{LeafIndex=scan.Page.LeafIndex+1}}}},assets));Assert.False(U.ValidTask(d,t with{UserPdfEvidence=p with{StatementScan=scan with{SourceRawImageSha256=new string('d',64)}}},assets));Assert.False(U.ValidTask(d,t with{UserPdfEvidence=p with{ScanKeyVariant=p.ScanKeyVariant! with{LeafIndex=p.ScanKeyVariant!.LeafIndex+1}}},assets));Assert.False(U.ValidTask(d,t with{UserPdfEvidence=p with{AnswerMode="exact-independent-authored-no-key",AnswerScan=null,PrintedKeyLiteral="",PrintedKeyOrdinal=""}},assets));}
            else if(p.NativeExample is {} native)Assert.False(U.ValidTask(d,t with{UserPdfEvidence=p with{NativeExample=native with{LeafIndex=native.LeafIndex+1}}},assets));
            Assert.False(U.ValidTask(d,t with{UserPdfEvidence=p with{PrintedKeyLiteral="999999"}},assets));
            foreach(var conflict in m.Tasks.Where(x=>x.UserPdfEvidence!.AnswerMode=="manual-reviewed-source-conflict")){Assert.Equal("manual",conflict.Answer.Kind);Assert.Empty(conflict.Answer.Accepted??[]);Assert.False(U.ValidTask(d,conflict with{UserPdfEvidence=conflict.UserPdfEvidence! with{AnswerMode="manual-reviewed-printed-key",SourceConflictReason=null}},assets));Assert.False(U.ValidTask(d,conflict with{Answer=new("exact",["0"],null)},assets));}
        }finally{dir.Delete(true);}
    }
}
