using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public Task PracticeQaHomogeneousLatexAAtomicMetadataOnly()=>RunHomogeneousLatexAtomic("hydrated-card-latex-jsonl-v1");

    [PracticeQaLoopbackFact]
    public Task PracticeQaHomogeneousLatexBAtomicMetadataOnly()=>RunHomogeneousLatexAtomic("hydrated-card-latex-jsonl-v2");

    private async Task RunHomogeneousLatexAtomic(string schema)
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=cts.Token;
        await ResetAsync(factory);
        var seed=await SeedAsync(factory,"qa-latex-metadata","qa-latex-metadata@example.invalid","owner");
        var w=seed.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-latex-metadata-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
            var json=new JsonSerializerOptions(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
            var provider=PracticeDirectPdfAliasProofTests.Provider;
            var url=PracticeDirectPdfAliasProofTests.Page;var sha=PracticeDirectPdfAliasProofTests.Sha;
            const string bank="qa-synthetic-fipi";
            const string wrong="qa-synthetic-wrong";
            PracticeImportTask Fixture(int ordinal)=>new(PracticeDirectPdfAliasProofTests.Source(ordinal),url,"ЕГЭ (базовый уровень)","Математика",16,"QA","",null,null,
                [new("bank-not-verified","Банк не установлен (PDF)",url,null)],[new("text","Synthetic condition",null,null,null,null)],new("exact",["2"],null),
                [new("Разбор",[new("text","Synthetic review",null,null,null,null)])],null,null,null,new(sha,ordinal,"human-reviewed"));
            var tasks=new[]{Fixture(1),Fixture(2)};var fixture=tasks[0];
            var manifest=new PracticeImportManifest(1,new(provider,"qa-latex-fixture"),tasks,[],
                [new("variant","Synthetic variant",fixture.Exam,fixture.Subject,tasks.Select(x=>x.SourceId).ToArray(),bank,2026,null,null,null,null,null)],[],null,null);
            var path=Path.Combine(root.FullName,"import.json");
            await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(manifest,json),ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},{bank},'ФИПИ'),({w},{wrong},'СтатГрад')",ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);
            var ids=tasks.Select(x=>PracticeImport.StableId(w,provider,"task",x.SourceId)).ToArray();
            var variant=PracticeImport.StableId(w,provider,"variant","variant");
            async Task<string> Digest(Guid id,int rev)=>await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision={rev}").SingleAsync(ct);
            var digests=new[]{await Digest(ids[0],1),await Digest(ids[1],1)};
            var current=new PracticeBankMetadataBackfill.StoredContent(fixture.Exam,fixture.Subject,fixture.Number,fixture.Topic,fixture.Subtopic,null,null,null,null,
                JsonSerializer.SerializeToElement(fixture.Statement,json),JsonSerializer.SerializeToElement(fixture.Answer,json),JsonSerializer.SerializeToElement(fixture.Solutions,json),
                [new(fixture.Exam,fixture.Subject,fixture.Number,fixture.Topic,fixture.Subtopic)],[]);
            var receipt=PracticeBankMetadataBackfill.HomogeneousEvidenceReceiptProvider;
            async Task<int> Revisions(int rev)=>await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND revision={rev}").SingleAsync(ct);
            async Task<int> Receipts()=>await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={receipt}").SingleAsync(ct);
            async Task AssertUnchanged()
            {
                Assert.Equal(2,await Revisions(1));Assert.Equal(0,await Revisions(2));Assert.Equal(0,await Receipts());
                Assert.Equal(digests[0],await Digest(ids[0],1));Assert.Equal(digests[1],await Digest(ids[1],1));
            }
            var one=PracticeHomogeneousPdfProofTests.LatexEvidence(w,digests[0],1,current,schema,ordinal:1,bankId:bank);
            var two=PracticeHomogeneousPdfProofTests.LatexEvidence(w,digests[1],1,current,schema,ordinal:2,bankId:bank);
            var ordered=new[]{one,two}.OrderBy(x=>x.Entry.TaskId).ToArray();
            var unchanged=ordered[0];var racing=ordered[1];
            int UnchangedOrdinal()=>unchanged.Entry.TaskId==ids[0]?1:2;
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"qa-duplicate-id",one,one));
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(Guid.NewGuid(),"qa-cross-workspace",one));
            foreach(var bad in new[]{
                current with{Statement=JsonSerializer.SerializeToElement(new[]{new{kind="text",text="Different condition"}},json)},
                current with{Answer=JsonSerializer.SerializeToElement(new{kind="exact",accepted=new[]{"3"}},json)},
                current with{Solutions=JsonSerializer.SerializeToElement(Array.Empty<object>(),json)}})
            {
                var invalid=PracticeHomogeneousPdfProofTests.LatexEvidence(w,digests[1],1,bad,schema,ordinal:2,bankId:bank);
                var input=await PracticeDirectPdfAliasProofTests.Load(w,"qa-private-mismatch-"+Guid.NewGuid(),one,invalid);
                await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct));
                await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct));
                await AssertUnchanged();
            }
            var wrongBank=PracticeHomogeneousPdfProofTests.LatexEvidence(w,digests[0],1,current,schema,ordinal:1,bankId:wrong);
            var wrongInput=await PracticeDirectPdfAliasProofTests.Load(w,"qa-wrong-bank",wrongBank);
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,wrongInput,false,ct));
            await AssertUnchanged();
            var batch=await PracticeDirectPdfAliasProofTests.Load(w,"qa-stale-latex-batch",one,two);
            var preview=await PracticeBankMetadataBackfill.ExecuteAsync(db,batch,false,ct);
            Assert.Equal(2,preview.Changes.Length);await AssertUnchanged();
            // The concurrent write repairs exactly one target. The stale batch must publish none of its changes.
            var race=await PracticeDirectPdfAliasProofTests.Load(w,"qa-latex-race",racing);
            Assert.Single((await PracticeBankMetadataBackfill.ExecuteAsync(db,race,true,ct)).Changes);
            Assert.Equal(1,await Revisions(2));
            Assert.Equal("PRACTICE_BANK_METADATA_STALE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,batch,true,ct))).Message);
            Assert.Equal(1,await Revisions(2));Assert.Equal(5,await Receipts());
            Assert.Equal(0,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND snapshot_id='qa-stale-latex-batch'").SingleAsync(ct));
            // Even a self-consistent alternate raw receipt/map cannot change the whole source map already pinned by the first repair.
            var conflicting=PracticeHomogeneousPdfProofTests.LatexEvidence(w,unchanged.Entry.ExpectedDigest,1,current,schema,ordinal:UnchangedOrdinal(),bankId:bank,
                receiptChange:r=>r[schema=="hydrated-card-latex-jsonl-v2"?"caveat":"warning"]="Different valid review note");
            var wrongMap=await PracticeDirectPdfAliasProofTests.Load(w,"qa-latex-map-conflict",conflicting);
            Assert.Equal("PRACTICE_BANK_METADATA_HOMOGENEOUS_MAP_CONFLICT",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,wrongMap,false,ct))).Message);
            Assert.Equal("PRACTICE_BANK_METADATA_HOMOGENEOUS_MAP_CONFLICT",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,wrongMap,true,ct))).Message);
            Assert.Equal(1,await Revisions(2));Assert.Equal(5,await Receipts());
            Assert.Equal(2,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeVariantTasks\" WHERE workspace_id={w} AND variant_id={variant} AND revision=1").SingleAsync(ct));
            var final=await PracticeDirectPdfAliasProofTests.Load(w,"qa-latex-final",unchanged);
            var plan=await PracticeBankMetadataBackfill.ExecuteAsync(db,final,false,ct);
            var applied=await PracticeBankMetadataBackfill.ExecuteAsync(db,final,true,ct);
            Assert.Equal(plan.Changes[0].NewDigest,applied.Changes[0].NewDigest);
            Assert.True((await PracticeBankMetadataBackfill.ExecuteAsync(db,final,true,ct)).AlreadyCommitted);
            var sameSnapshot=await PracticeDirectPdfAliasProofTests.Load(w,"qa-latex-final",racing);
            Assert.Equal("PRACTICE_BANK_METADATA_SNAPSHOT_CONFLICT",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,sameSnapshot,true,ct))).Message);
            Assert.Equal(2,await Revisions(1));Assert.Equal(2,await Revisions(2));Assert.Equal(10,await Receipts());
            Assert.Equal(2,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTasks\" WHERE workspace_id={w} AND latest_revision=2").SingleAsync(ct));
            Assert.Equal(2,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND revision=2 AND bank_id={bank}").SingleAsync(ct));
            Assert.Equal(0,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND revision=2 AND bank_id='bank-not-verified'").SingleAsync(ct));
            Assert.Equal(2,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeVariantTasks\" WHERE workspace_id={w} AND variant_id={variant} AND revision=1").SingleAsync(ct));
            Assert.Equal(2,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."PracticeTaskRevisions" a JOIN platform."PracticeTaskRevisions" b USING(workspace_id,task_id)
                JOIN platform."PracticeTaskAnswers" x ON (x.workspace_id,x.task_id,x.revision)=(a.workspace_id,a.task_id,a.revision)
                JOIN platform."PracticeTaskAnswers" y ON (y.workspace_id,y.task_id,y.revision)=(b.workspace_id,b.task_id,b.revision)
                WHERE a.workspace_id={w} AND a.revision=1 AND b.revision=2
                AND ((to_jsonb(a)-'revision'-'content_digest')=(to_jsonb(b)-'revision'-'content_digest'))
                AND ((to_jsonb(x)-'revision')=(to_jsonb(y)-'revision'))
                """).SingleAsync(ct));
            // A different proof mode cannot silently reinterpret an already repaired original occurrence as a direct card alias.
            var observed=Guid.NewGuid().ToString("D");
            var downgrade=PracticeDirectPdfAliasProofTests.Evidence(w,await Digest(ids[0],2),2,PracticeDirectPdfAliasProofTests.Proof(current),observed,
                change:e=>PracticeDirectPdfAliasProofTests.AsV1(e) with{BankId=wrong,RawLabel="СтатГрад"});
            downgrade.Files.Remove("pdfs/"+sha+".pdf");
            var legacy=await PracticeDirectPdfAliasProofTests.Load(w,"qa-latex-direct-downgrade",downgrade);
            Assert.Equal("PRACTICE_BANK_METADATA_MIXED_PROOF_TYPES",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,legacy,false,ct))).Message);
            Assert.Equal("PRACTICE_BANK_METADATA_MIXED_PROOF_TYPES",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,legacy,true,ct))).Message);
            Assert.Equal(2,await Revisions(1));Assert.Equal(2,await Revisions(2));Assert.Equal(10,await Receipts());
            var later=manifest with{Source=new(provider,"qa-latex-ordinary-downgrade")};
            await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(later,json),ct);
            var ordinary=await PracticeImport.LoadAsync(path,ct);
            Assert.Equal("PRACTICE_IMPORT_REPAIRED_BANK_REGRESSION",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeImport.ApplyAsync(db,store,w,ordinary,0,ct))).Message);
        }
        finally{root.Delete(true);}
    }
}
