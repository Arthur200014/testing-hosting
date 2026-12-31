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
    [Fact] public async Task ActualNextUserSourceCandidateFingerprintOptionalLocalProof()
    {
        var paths=Environment.GetEnvironmentVariable("TAS_USER_SOURCE_NEXT_PACKAGES");if(string.IsNullOrEmpty(paths))return;
        var reports=new List<object>();var dir=Directory.CreateTempSubdirectory("qa-next-user-source-load-");try{
            foreach(var path in paths.Split(Path.PathSeparator,StringSplitOptions.RemoveEmptyEntries)){
                using(var zip=System.IO.Compression.ZipFile.OpenRead(path)){await using var input=zip.GetEntry("manifest.json")!.Open();var raw=await JsonSerializer.DeserializeAsync<PracticeImportManifest>(input,Json);Assert.NotNull(raw);var desc=U.Descriptor(raw.UserPdfSource);Assert.NotNull(desc);var originalAssets=raw.Assets.ToDictionary(a=>a.Id);var failed=raw.Tasks.Where(t=>!U.ValidTask(desc,t,originalAssets)).Select(t=>t.SourceId).ToArray();Assert.True(failed.Length==0,path+":"+string.Join(",",failed));}
                var child=Directory.CreateDirectory(Path.Combine(dir.FullName,Guid.NewGuid().ToString("N")));var loaded=await PracticeOwnerImportEndpoints.LoadZipAsync(await File.ReadAllBytesAsync(path),child.FullName,CancellationToken.None);var m=loaded.Content.Manifest;Assert.True(U.IsUser(m));U.Validate(m);var d=U.Descriptor(m.UserPdfSource);Assert.NotNull(d);var assets=m.Assets.ToDictionary(a=>a.Id);Assert.All(m.Tasks,t=>Assert.True(U.ValidTask(d,t,assets),t.SourceId));
                var fps=Fps(m);Assert.True(PracticeUserPdfVisualReview.ValidInternal(m,loaded.Content.Digest,fps),path);Assert.True(PracticeUserPdfWrittenReview.ValidManifest(m,loaded.Content.Digest));
                if(m.Tasks.Any(t=>t.UserPdfEvidence!.NativeWrittenReview is not null)){Assert.False(PracticeUserPdfWrittenReview.ValidManifest(m,new string('d',64)));foreach(var t in m.Tasks.Where(t=>t.UserPdfEvidence!.NativeWrittenReview is not null)){var p=t.UserPdfEvidence!;Assert.False(U.ValidTask(d,t with{Answer=new("exact",["15"],null)},assets));Assert.False(U.ValidTask(d,t with{UserPdfEvidence=p with{NativeWrittenReview=p.NativeWrittenReview! with{MaximumPoints=3}}},assets));Assert.False(U.ValidTask(d,t with{UserPdfEvidence=p with{NativeWrittenReview=p.NativeWrittenReview! with{ProofSha256=new string('d',64)}}},assets));}}
                foreach(var t in m.Tasks.Where(t=>t.Number<=13&&t.UserPdfEvidence!.PrintedKeyLiteral.Contains(';'))){Assert.False(U.ValidTask(d,t with{Answer=t.Answer with{Accepted=[t.UserPdfEvidence!.ReviewedReferenceAnswer]}},assets));Assert.False(U.ValidTask(d,t with{Answer=t.Answer with{Accepted=[..t.Answer.Accepted!,"999"]}},assets));}
                var semantic=Environment.GetEnvironmentVariable("TAS_USER_SOURCE_NEXT_SEMANTIC_REPORT");if(!string.IsNullOrEmpty(semantic)){using var sem=JsonDocument.Parse(await File.ReadAllBytesAsync(semantic));var root=sem.RootElement;var expected=PracticeUserPdfVisualReview.ExpectedCross(loaded.Content.Digest);foreach(var pair in root.GetProperty("crossLivePairs").EnumerateArray()){var id=pair.GetProperty("sourceId").GetString();var kt=Array.FindIndex(m.Tasks,t=>t.SourceId==id);if(kt<0)continue;var old=root.GetProperty("existingMembers").GetProperty(pair.GetProperty("oldCanonicalTaskId").GetString()!);var pin=old.GetProperty("currentPin");var statement=old.GetProperty("nativeCondition");var op=new PracticeUserPdfVisualReview.ExistingPin(Guid.Parse(old.GetProperty("taskId").GetString()!),pin.GetProperty("provider").GetString()!,pin.GetProperty("sourceId").GetString()!,pin.GetProperty("revision").GetInt32(),pin.GetProperty("contentDigest").GetString()!,statement.GetRawText());var f=PracticeAliasFingerprintV1.Statement(statement);Assert.True(PracticeUserPdfVisualReview.ValidCross(m,loaded.Content.Digest,m.Tasks[kt],fps[kt],op,f,out var key),id);Assert.True(expected.Remove(key));Assert.False(PracticeUserPdfVisualReview.ValidCross(m,loaded.Content.Digest,m.Tasks[kt],fps[kt],op with{Revision=op.Revision+1},f,out _));Assert.False(PracticeUserPdfVisualReview.ValidCross(m,loaded.Content.Digest,m.Tasks[kt],fps[kt],op with{Digest=new string('f',64)},f,out _));Assert.False(PracticeUserPdfVisualReview.ValidCross(m,new string('f',64),m.Tasks[kt],fps[kt],op,f,out _));Assert.False(PracticeUserPdfVisualReview.ValidCross(m,loaded.Content.Digest,m.Tasks[kt],fps[kt],op,fps[kt],out _));}Assert.Empty(expected);}
                reports.Add(new{path,manifest=loaded.Content.Digest,review=m.UserPdfSource!.IndependentReviewSha256,tasks=m.Tasks.Select((t,i)=>new{t.SourceId,fingerprint=fps[i],t.UserPdfEvidence!.Figures,t.Statement,t.Number})});
                foreach(var t in m.Tasks.Where(t=>t.UserPdfEvidence!.Figures.Any(f=>f.ScanCrop?.PhysicalPdfPage!=t.UserPdfEvidence.StatementScan?.PhysicalPdfPage&&f.ScanCrop is not null))){var p=t.UserPdfEvidence!;var asset=p.Figures.First(f=>f.ScanCrop?.PhysicalPdfPage!=p.StatementScan?.PhysicalPdfPage).AssetId;var block=t.Solutions.SelectMany(s=>s.Blocks).First(b=>b.Type=="image"&&b.AssetId==asset);Assert.False(U.ValidTask(d,t with{Statement=[..t.Statement,block]},assets));Assert.False(U.ValidTask(d,t with{UserPdfEvidence=p with{SourceWorkedSolutionPages=[]}},assets));}
            }
            var report=Environment.GetEnvironmentVariable("TAS_USER_SOURCE_NEXT_REPORT");if(!string.IsNullOrEmpty(report))await File.WriteAllTextAsync(report,JsonSerializer.Serialize(reports,Json));
        }finally{dir.Delete(true);}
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
