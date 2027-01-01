using System.IO.Compression;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeOfficialPublicProofTests
{
    [Fact] public void ProviderAndDocumentPrefixesCannotEnterOrdinaryImports()
    {
        var fake=new PracticeImportManifest(1,new("ordinary","qa"),[],[],[],[],null,null,OfficialDocumentAliases:[]);
        Assert.Throws<PracticeImportRejected>(()=>PracticeUserPdfProof.Validate(fake));
        Assert.Throws<PracticeImportRejected>(()=>PracticeUserPdfProof.Validate(fake with{OfficialDocumentAliases=null,Source=new("OFFICIAL-PUBLIC-PDF","qa")}));
        var original=PracticeAuthorialNativeProofTests.Fixture().Descriptor;Assert.False((original with{OfficialPublic=new("https://example.invalid/x.zip",new string('a',64),"x.pdf","official-demonstration-variant",2026)}).IsValid);
        Assert.Equal("official-public-pdf:",PracticeOfficialPublicProof.SourcePrefix);Assert.Equal("official-public-pdf-sha256:",PracticeOfficialPublicProof.BankPrefix);
    }
    [Fact] public void SameKeyAliasesCompareExactNormalizedSetsNotPrintedOrdering()
    {
        Assert.True(PracticeOfficialPublicProof.SameAnswers(new("exact",["0,5","0.5"],null),new("exact",["0.50","0,50"],null)));
        Assert.True(PracticeOfficialPublicProof.SameAnswers(new("exact",["15","51"],null),new("exact",["51","15"],null)));
        Assert.False(PracticeOfficialPublicProof.SameAnswers(new("exact",["4213"],null),new("exact",["4321"],null)));
        Assert.False(PracticeOfficialPublicProof.SameAnswers(new("exact",["0,5","1"],null),new("exact",["0.5"],null)));
        Assert.True(PracticeOfficialPublicProof.SameAnswers(new("exact",["АБВ"],null),new("exact",["АБВ"],null)));
    }
    [Fact] public async Task ActualOfficialPublicPackagesOptionalLocal()
    {
        var paths=Environment.GetEnvironmentVariable("TAS_OFFICIAL_PUBLIC_LOCAL_PACKAGES");if(string.IsNullOrEmpty(paths))return;
        int expectedDocs=int.Parse(Environment.GetEnvironmentVariable("TAS_OFFICIAL_PUBLIC_TEST_DOCS")??"5"),expectedTasks=int.Parse(Environment.GetEnvironmentVariable("TAS_OFFICIAL_PUBLIC_TEST_TASKS")??"40"),expectedAliases=int.Parse(Environment.GetEnvironmentVariable("TAS_OFFICIAL_PUBLIC_TEST_ALIASES")??"13");
        var ids=new HashSet<string>(StringComparer.Ordinal);var fingerprints=new List<object>();int total=0,aliases=0,docs=0;foreach(var path in paths.Split(Path.PathSeparator,StringSplitOptions.RemoveEmptyEntries)){
            var temp=Directory.CreateTempSubdirectory("official-public-proof-");try{
                var raw=await File.ReadAllBytesAsync(path);using(var ms=new MemoryStream(raw))using(var z=new ZipArchive(ms,ZipArchiveMode.Read,false)){using var stream=z.GetEntry("manifest.json")!.Open();var m=JsonSerializer.Deserialize<PracticeImportManifest>(stream,new JsonSerializerOptions(JsonSerializerDefaults.Web))!;var d=JsonSerializer.Deserialize<PracticeSourcePdfDescriptor>(m.UserPdfSource!.DescriptorJson,new JsonSerializerOptions(JsonSerializerDefaults.Web))!;var assetMap=m.Assets.ToDictionary(a=>a.Id);Assert.True(d.IsValid);var rows=m.Tasks.Concat(m.OfficialDocumentAliases!.Select(a=>a.Source)).ToArray();var bad=rows.Where(t=>!PracticeOfficialPublicProof.ValidTask(d,t,assetMap)).Select(t=>new{t.SourceId,actual=PracticeOfficialPublicProof.NativeStatementHash(t.Statement),leaf=JsonDocument.Parse(t.UserPdfEvidence!.NativeExample!.LeafJson).RootElement.GetProperty("sourceNativeStatementSha256").GetString()}).ToArray();Assert.True(bad.Length==0,JsonSerializer.Serialize(bad));}
                var loaded=await PracticeOwnerImportEndpoints.LoadZipAsync(raw,temp.FullName,CancellationToken.None);var x=loaded.Content;var mm=x.Manifest;Assert.True(mm.InsertOnly);Assert.Equal(PracticeOfficialPublicProof.Provider,mm.Source.Provider);var dd=PracticeUserPdfProof.Descriptor(mm.UserPdfSource)!;Assert.True(dd.IsValid);Assert.False(dd.OfficialFipiPerCardIdentityVerified);Assert.Equal(PracticeOfficialPublicProof.BankPrefix+dd.PdfSha256,dd.BankId);Assert.Equal(mm.Tasks.Length+mm.OfficialDocumentAliases!.Length,x.Summary.OfficialOccurrences);Assert.All(mm.Tasks,t=>Assert.True(ids.Add(t.SourceId)));Assert.All(mm.OfficialDocumentAliases,a=>Assert.True(ids.Add(a.Source.SourceId)));total+=mm.Tasks.Length;aliases+=mm.OfficialDocumentAliases.Length;docs++;foreach(var t in mm.Tasks){var f=PracticeAliasFingerprintV1.Statement(JsonSerializer.SerializeToElement(t.Statement,new JsonSerializerOptions(JsonSerializerDefaults.Web){DefaultIgnoreCondition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull}));fingerprints.Add(new{t.SourceId,t.Number,f.StatementExactDigest,f.ReadingCandidateDigest,f.FigureByteRefDigest,manifest=x.Digest});}
                Assert.Throws<PracticeImportRejected>(()=>PracticeOfficialPublicProof.RequireApproved(x with{Digest=new string('a',64)},dd));Assert.False((dd with{OfficialFipiPerCardIdentityVerified=true}).IsValid);Assert.False((dd with{OfficialPublic=dd.OfficialPublic! with{SourceDocumentUrl="https://fipi.ru/alternate.zip"}}).IsValid);
            }finally{temp.Delete(true);}
        }Assert.Equal(expectedDocs,docs);Assert.Equal(expectedTasks,total);Assert.Equal(expectedAliases,aliases);Assert.Equal(expectedTasks+expectedAliases,ids.Count);if(Environment.GetEnvironmentVariable("TAS_OFFICIAL_PUBLIC_TEST_FINGERPRINTS") is {Length:>0} output)await File.WriteAllTextAsync(output,JsonSerializer.Serialize(fingerprints,new JsonSerializerOptions(JsonSerializerDefaults.Web)));
    }
}
public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact] public async Task PracticeQaOfficialDocumentOccurrenceArchiveAndAssetsAreImmutable()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var lifetime=new CancellationTokenSource(TimeSpan.FromSeconds(90));var ct=lifetime.Token;await ResetAsync(factory);var north=await SeedAsync(factory,"qa-official-doc","qa-official-doc@example.invalid","owner");var w=north.WorkspaceId;
        await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
        string H(char c)=>new(c,64);var pdf="e5fc404729bfa3809b34f4cf481bc794cc13b455fa22e041b608421935a2cf57";var descriptor="8d5181e6c8b3471bdc9dd9f0a88538652b03e6365a8fe085294656b84fdf5b45";var manifest="f578b488c1ffcb53cb296bf6a13c33f55a9497ae1f70cc692c883368f74a2231";var digest=PracticeCurriculumPlacement.Hash(System.Text.Encoding.UTF8.GetBytes("{}"));var asset=H('e');var proof=digest;var sid=PracticeOfficialPublicProof.SourcePrefix+pdf+":position:3:example:1";var snapshot="qa-document-receipt";var provider=PracticeOfficialPublicProof.Provider;var id=PracticeImport.StableId(w,provider,"task",sid);
        await using(var tx=await db.Database.BeginTransactionAsync(ct)){
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeSourceCorpora"(workspace_id,pdf_sha256,size_bytes,descriptor_sha256,descriptor,registered_by,reserved_at,verified_at) VALUES({w},{pdf},100,{descriptor},CAST({"{}"} AS jsonb),{north.MembershipId},{DateTimeOffset.UtcNow},{DateTimeOffset.UtcNow})""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTasks"(workspace_id,id,provider,source_id,latest_revision) VALUES({w},{id},{provider},{sid},1)""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic,statement,answer_kind,content_digest) VALUES({w},{id},1,'ЕГЭ (базовый уровень)','Математика',3,'qa','','[]'::jsonb,'exact',{digest})""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions) VALUES({w},{id},1,CAST({"{\"kind\":\"exact\",\"accepted\":[\"24\"]}"} AS jsonb),'[]'::jsonb)""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{provider},{snapshot},{manifest},{DateTimeOffset.UtcNow})""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeOfficialDocumentBatches"(workspace_id,manifest_sha256,provider,snapshot_id,manifest_bytes,created_at) VALUES({w},{manifest},{provider},{snapshot},{new byte[]{1,2,3}},{DateTimeOffset.UtcNow})""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeOfficialDocumentOccurrences"(workspace_id,source_id,source_pdf_sha256,descriptor_sha256,manifest_sha256,canonical_task_id,canonical_revision,canonical_digest,mode,source_proof,source_proof_sha256,created_at) VALUES({w},{sid},{pdf},{descriptor},{manifest},{id},1,{digest},'physical',{"{}"},{proof},{DateTimeOffset.UtcNow})""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeAssets"(workspace_id,id,sha256,media_type,size_bytes) VALUES({w},{asset},{asset},'image/png',100)""",ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeOfficialDocumentOccurrenceAssets"(workspace_id,source_id,asset_id) VALUES({w},{sid},{asset})""",ct);
        await tx.CommitAsync(ct);}
        var qa=PracticeAuthorialNativeProofTests.Fixture(number:3,figure:false).Task with{Answer=new("exact",["24"],null)};var equivalent=new PracticeOfficialPublicAlias(qa,sid,proof,"same-key");
        Assert.Equal(id,(await PracticeOfficialPublicProof.Resolve(db,w,equivalent,ct)).Id);
        var different=equivalent with{Source=qa with{Answer=new("exact",["25"],null)}};
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeOfficialPublicProof.Resolve(db,w,different,ct));
        Assert.Equal(id,(await PracticeOfficialPublicProof.Resolve(db,w,different with{Mode="permuted-options-provenance-only"},ct)).Id);
        // Fresh aliases require the reviewed revision to remain latest. Historical
        // retries can still verify the exact original pin after an ordinary edit.
        await using(var tx=await db.Database.BeginTransactionAsync(ct)){
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic,statement,answer_kind,content_digest) VALUES({w},{id},2,'ЕГЭ (базовый уровень)','Математика',3,'qa','','[]'::jsonb,'exact',{H('1')})""",ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeTasks" SET latest_revision=2 WHERE workspace_id={w} AND id={id}""",ct);await tx.CommitAsync(ct);}
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeOfficialPublicProof.Resolve(db,w,equivalent,ct));
        Assert.Equal(1,(await PracticeOfficialPublicProof.Resolve(db,w,equivalent,ct,replay:true)).Revision);
        var retained=await db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeOfficialDocumentOccurrenceAssets" a JOIN platform."PracticeOfficialDocumentOccurrences" o USING(workspace_id,source_id) JOIN platform."PracticeOfficialDocumentBatches" b USING(workspace_id,manifest_sha256) WHERE a.workspace_id={w} AND a.asset_id={asset} AND o.source_id={sid} AND b.manifest_bytes={new byte[]{1,2,3}}) AS "Value" """).SingleAsync(ct);Assert.True(retained);
        var ax=await Assert.ThrowsAsync<Npgsql.PostgresException>(()=>db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeAssets" WHERE workspace_id={w} AND id={asset}""",ct));Assert.Equal("23503",ax.SqlState);
        var rx=await Assert.ThrowsAsync<Npgsql.PostgresException>(()=>db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={provider} AND snapshot_id={snapshot}""",ct));Assert.Equal("23503",rx.SqlState);
        Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTasks" WHERE workspace_id={w}""").SingleAsync(ct));
    }
}
