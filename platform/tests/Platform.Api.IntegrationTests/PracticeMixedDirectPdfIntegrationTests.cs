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
    public async Task PracticeQaMixedDirectAtomicMetadataOnly()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=cts.Token;
        await ResetAsync(factory);var seed=await SeedAsync(factory,"qa-mixed-direct","qa-mixed-direct@example.invalid","owner");
        var w=seed.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-mixed-direct-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
            var json=new JsonSerializerOptions(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
            var provider=PracticeDirectPdfAliasProofTests.Provider;var url=PracticeDirectPdfAliasProofTests.Page;var sha=PracticeDirectPdfAliasProofTests.Sha;
            const string fipi="qa-synthetic-fipi",profi="qa-synthetic-profi",wrong="qa-synthetic-wrong";
            PracticeImportTask Fixture(int ordinal)=>new(PracticeDirectPdfAliasProofTests.Source(ordinal),url,"ЕГЭ (базовый уровень)","Математика",16,"QA","",null,null,
                [new("bank-not-verified","Банк не установлен (PDF)",url,null)],[new("text",ordinal==1?"Вторая задача 🌱":"Первая задача",null,null,null,null)],new("exact",["2"],null),
                [new("Разбор",[new("text","Synthetic review",null,null,null,null)])],null,null,null,new(sha,ordinal,"human-reviewed"));
            var tasks=new[]{Fixture(1),Fixture(2)};var fixture=tasks[0];
            var manifest=new PracticeImportManifest(1,new(provider,"qa-mixed-fixture"),tasks,[],
                [new("variant","Synthetic variant",fixture.Exam,fixture.Subject,tasks.Select(x=>x.SourceId).ToArray(),fipi,2026,null,null,null,null,null)],[],null,null);
            var path=Path.Combine(root.FullName,"import.json");await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(manifest,json),ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},{fipi},'ФИПИ'),({w},{profi},'Профиматика'),({w},{wrong},'СтатГрад')",ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);
            var ids=tasks.Select(x=>PracticeImport.StableId(w,provider,"task",x.SourceId)).ToArray();
            var variant=PracticeImport.StableId(w,provider,"variant","variant");
            async Task<string> Digest(Guid id,int rev)=>await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision={rev}").SingleAsync(ct);
            var digests=new[]{await Digest(ids[0],1),await Digest(ids[1],1)};
            var currents=tasks.Select(t=>new PracticeBankMetadataBackfill.StoredContent(t.Exam,t.Subject,t.Number,t.Topic,t.Subtopic,null,null,null,null,
                JsonSerializer.SerializeToElement(t.Statement,json),JsonSerializer.SerializeToElement(t.Answer,json),JsonSerializer.SerializeToElement(t.Solutions,json),
                [new(t.Exam,t.Subject,t.Number,t.Topic,t.Subtopic)],[])).ToArray();
            var one=PracticeMixedDirectPdfCaptureTests.Fixture(w,stored:currents[0],currentDigest:digests[0],canonicalBank:fipi);
            var two=PracticeMixedDirectPdfCaptureTests.Fixture(w,stored:currents[1],currentDigest:digests[1],ordinal:2,canonicalBank:profi);
            var ordered=new[]{one,two}.OrderBy(x=>x.Entry.TaskId).ToArray();
            async Task<int> Revisions(int rev)=>await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND revision={rev}").SingleAsync(ct);
            var directReceipt=PracticeBankMetadataBackfill.EvidenceReceiptProvider;
            async Task<int> Receipts()=>await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={directReceipt}").SingleAsync(ct);
            var bad=PracticeMixedDirectPdfCaptureTests.Fixture(w,stored:currents[1] with{Answer=JsonSerializer.SerializeToElement(new{kind="exact",accepted=new[]{"3"}},json)},currentDigest:digests[1],ordinal:2,canonicalBank:profi);
            var mismatch=await PracticeDirectPdfAliasProofTests.Load(w,"qa-mixed-bad-content",one,bad);
            foreach(var apply in new[]{false,true})Assert.Equal("PRACTICE_BANK_METADATA_DIRECT_PDF_V3_CURRENT_CONTENT_MISMATCH",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,mismatch,apply,ct))).Message);
            var wrongBank=await PracticeDirectPdfAliasProofTests.Load(w,"qa-mixed-wrong-label",PracticeMixedDirectPdfCaptureTests.Fixture(w,stored:currents[0],currentDigest:digests[0],canonicalBank:wrong));
            Assert.Equal("PRACTICE_BANK_METADATA_BANK_LABEL_CONFLICT",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,wrongBank,true,ct))).Message);
            Assert.Equal(0,await Revisions(2));Assert.Equal(0,await Receipts());
            var plan=await PracticeDirectPdfAliasProofTests.Load(w,"qa-mixed-stale",ordered);
            Assert.Equal(2,(await PracticeBankMetadataBackfill.ExecuteAsync(db,plan,false,ct)).Changes.Length);
            Assert.Equal(0,await Revisions(2));
            var race=await PracticeDirectPdfAliasProofTests.Load(w,"qa-mixed-race",ordered[1]);
            Assert.Single((await PracticeBankMetadataBackfill.ExecuteAsync(db,race,true,ct)).Changes);
            var receiptCount=await Receipts();Assert.True(receiptCount>=2);
            Assert.Equal("PRACTICE_BANK_METADATA_STALE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,plan,true,ct))).Message);
            Assert.Equal(1,await Revisions(2));Assert.Equal(receiptCount,await Receipts());
            var remaining=await PracticeDirectPdfAliasProofTests.Load(w,"qa-mixed-final",ordered[0]);
            var dry=await PracticeBankMetadataBackfill.ExecuteAsync(db,remaining,false,ct);
            Assert.Equal(dry.Changes[0].NewDigest,(await PracticeBankMetadataBackfill.ExecuteAsync(db,remaining,true,ct)).Changes[0].NewDigest);
            Assert.True((await PracticeBankMetadataBackfill.ExecuteAsync(db,remaining,true,ct)).AlreadyCommitted);
            Assert.Equal(2,await Revisions(1));Assert.Equal(2,await Revisions(2));Assert.Equal(2*receiptCount,await Receipts());
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND revision=2 AND task_id={ids[0]} AND bank_id={fipi}").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND revision=2 AND task_id={ids[1]} AND bank_id={profi}").SingleAsync(ct));
            Assert.Equal(2,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeVariantTasks\" WHERE workspace_id={w} AND variant_id={variant} AND revision=1").SingleAsync(ct));
            Assert.Equal(2,await db.Database.SqlQuery<int>($"""
                SELECT count(*)::int AS "Value" FROM platform."PracticeTaskRevisions" a JOIN platform."PracticeTaskRevisions" b USING(workspace_id,task_id)
                JOIN platform."PracticeTaskAnswers" x ON (x.workspace_id,x.task_id,x.revision)=(a.workspace_id,a.task_id,a.revision)
                JOIN platform."PracticeTaskAnswers" y ON (y.workspace_id,y.task_id,y.revision)=(b.workspace_id,b.task_id,b.revision)
                WHERE a.workspace_id={w} AND a.revision=1 AND b.revision=2
                AND ((to_jsonb(a)-'revision'-'content_digest')=(to_jsonb(b)-'revision'-'content_digest'))
                AND ((to_jsonb(x)-'revision')=(to_jsonb(y)-'revision'))
                """).SingleAsync(ct));
            // Valid plain v3 bytes assembled solely from synthetic test fixture. It must not bypass the stronger mixed receipt.
            var reviewed=plan.Evidence[ids[0]][0];var observed=reviewed.ObservedSourceId!;
            var orig=reviewed.DirectPdfV3!.Original;var raw=new Dictionary<string,object?>{{"sourceUuid",observed},{"sourceUrl",reviewed.SourceRef},
                {"topic",currents[0].Topic},{"subtopic",currents[0].Subtopic},{"exam",currents[0].Exam},{"subject",currents[0].Subject},{"number",currents[0].Number},
                {"rawBankBadge","СтатГрад"},{"rawBankBadgeStatus","observed from fully hydrated card"},{"observedUtc",orig.CapturedUtc},
                {"thematicUrl",url},{"expectedPdfSha256",sha},{"reexportPdfSha256",sha},{"sourceConditionText","Вторая задача 🌱"}};
            var capture=JsonSerializer.SerializeToUtf8Bytes(raw,json);var ch=PracticeFilteredPdfProofTests.Hash(capture);var cf="captures/"+ch+".json";
            var latestDigest=await Digest(ids[0],2);var ev=reviewed with{ExpectedRevision=2,ExpectedDigest=latestDigest,BankId=wrong,RawLabel="СтатГрад",CaptureFile=cf,CaptureSha256=ch,
                DirectPdfV3=reviewed.DirectPdfV3! with{BadgeEncoding="visible-sibling-span-pipe-v1",ObservedBadgeTokens=["СтатГрад"],CaptureManifest=null}};
            var eb=JsonSerializer.SerializeToUtf8Bytes(ev,json);var eh=PracticeFilteredPdfProofTests.Hash(eb);var ef="evidence/"+eh+".json";
            var legacy=(new PracticeBankMetadataBackfill.Entry(ids[0],provider,tasks[0].SourceId,2,latestDigest,[new(wrong,"СтатГрад",ef,eh)]),
                new Dictionary<string,byte[]>{{cf,capture},{ef,eb},{orig.OriginalPdfFile,PracticeDirectPdfAliasProofTests.Original}});
            var downgrade=await PracticeDirectPdfAliasProofTests.Load(w,"qa-mixed-legacy-v3",legacy);
            foreach(var apply in new[]{false,true})Assert.Equal("PRACTICE_BANK_METADATA_DIRECT_MIXED_DOWNGRADE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,downgrade,apply,ct))).Message);
            Assert.Equal(2,await Revisions(2));Assert.Equal(2*receiptCount,await Receipts());
        }
        finally{root.Delete(true);}
    }
}
