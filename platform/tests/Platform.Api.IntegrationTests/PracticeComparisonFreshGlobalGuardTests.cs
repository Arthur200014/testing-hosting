using TestingHosting.Platform.Practice;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using System.Text.Json;
using TestingHosting.Platform.Persistence;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaComparisonFreshReadingDuplicateAfterPlanRejectsAtomicApply()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var life=new CancellationTokenSource(TimeSpan.FromMinutes(3));var ct=life.Token;
        await ResetAsync(factory);var owner=await SeedAsync(factory,"qa-comparison-fresh-reading","qa-comparison-fresh-reading@example.invalid","owner");
        var w=owner.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-comparison-fresh-reading-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();var json=PracticePdfSourceAttributionTests.Json;
            var parts=PracticeNumberedTextSourceTests.Parts;var provider=PracticePdfSourceAttributionTests.Provider;var page=PracticePdfSourceAttributionTests.Page;
            var tasks=Enumerable.Range(1,2).Select(n=>new PracticeImportTask(PracticePdfSourceAttributionTests.Source(n),page,n==1?"ЕГЭ (базовый уровень)":"ОГЭ","Математика",n==1?8:10,"QA","",null,null,
                [new("bank-not-verified","Банк не установлен (PDF)",page,null)],n==1?parts.Select(text=>new PracticeImportBlock("text",text,null,null,null,null)).ToArray():[new("text","Synthetic distinct.",null,null,null,null)],new("exact",["12"],null),
                [new("Synthetic",[new("text","Synthetic solution",null,null,null,null)])],null,null,null,new(PracticePdfSourceAttributionTests.HistoricalSha,n,"human-reviewed"))).ToArray();
            var path=Path.Combine(root.FullName,"import.json");await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(new PracticeImportManifest(1,new(provider,"qa-comparison-fresh-reading"),tasks,[],[],[],null,null),json),ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},'bank-zadach-fipi','ФИПИ')",ct);
            var id=PracticeImport.StableId(w,provider,"task",tasks[0].SourceId);var second=PracticeImport.StableId(w,provider,"task",tasks[1].SourceId);
            var digest=await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=1").SingleAsync(ct);
            var statement=JsonSerializer.SerializeToElement(parts.Select(text=>new{type="text",text}).ToArray(),json);var fp=PracticeAliasFingerprintV1.Statement(statement);var sha=PracticePdfSourceAttributionTests.SourceSha;
            var p=new PracticeBankMetadataBackfill.PdfAttributionProof(sha,1,"pdfs/"+sha+".pdf",sha,1,1,"captures/"+sha+".json",sha,page,"2026-12-29T00:00:00Z","ЕГЭ (базовый уровень)","Математика",8,"QA","",fp.StatementExactDigest,"exact-original-comparison-fresh-corroboration-v1",ComparisonFreshSelection:new("captures/"+sha+".json",sha,"captures/"+sha+".tsv",sha,"captures/"+sha+".json",sha,"captures/"+sha+".json",sha,"captures/"+sha+".json",sha,fp.ReadingCandidateDigest,"2026-12-29T22:25:09.080Z","2026-12-29T22:25:26.218Z",false,false,false,true,true));
            var observed=PracticePdfSourceAttributionTests.UUID(1);var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",w,id,provider,tasks[0].SourceId,1,digest,observed,"reviewed-source-attribution-only-v1","ФИПИ","bank-zadach-fipi","https://bank-zadach.ru/task/"+observed,null,"A","B","captures/"+sha+".jsonl",sha,"source-attribution-only-reviewed",Attribution:p);
            // Production HTTP Load validates the pinned original and fresh selected30 artifacts.
            // This synthetic already-loaded fixture tests the same executor's
            // plan/apply duplicate recheck without any production admission hook.
            var row=new PracticeBankMetadataBackfill.Entry(id,provider,tasks[0].SourceId,1,digest,[new("bank-zadach-fipi","ФИПИ","evidence/"+sha+".json",sha)]);
            var input=new PracticeBankMetadataBackfill.Loaded(new(1,w,"qa-comparison-fresh-reading",[row]),new string('a',64),new(){{id,[e]}});
            var plan=await PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct);var planned=Assert.Single(plan.Changes);
            var receipt=Assert.Single(planned.Evidence);Assert.False(receipt.PrivateContentReviewed??true);
            var fresh=Assert.IsType<PracticeBankMetadataBackfill.ComparisonFreshSelectionProof>(receipt.Attribution?.ComparisonFreshSelection);
            Assert.False(fresh.OriginalSeparateReceiptRetained??true);Assert.False(fresh.FreshObservationReexportedPdf??true);Assert.False(fresh.FreshRawTexBytesRetained??true);
            Assert.True(fresh.FreshObservationVerified??false);Assert.True(fresh.FullSourceCorpusObservedByFreshCapture??false);
            // Other exam/number, single joined block. Reading still identical.
            var duplicate=JsonSerializer.Serialize(new[]{new{type="text",text=string.Join(" ",parts)}},json);
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskRevisions\" SET statement=CAST({duplicate} AS jsonb) WHERE workspace_id={w} AND task_id={second} AND revision=1",ct);
            var failure=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct));Assert.Contains("ATTRIBUTION_COMPARISON_FRESH_AMBIGUOUS_CURRENT",failure.Message);
            Assert.Equal(0,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND revision=2").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND task_id={id} AND revision=1 AND bank_id='bank-not-verified'").SingleAsync(ct));
        }
        finally{root.Delete(true);}
    }
}
