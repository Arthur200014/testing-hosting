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
    public async Task PracticeQaCurrentTextMembershipDuplicateAfterPlanRejectsAtomicApply()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var life=new CancellationTokenSource(TimeSpan.FromMinutes(3));var ct=life.Token;await ResetAsync(factory);var owner=await SeedAsync(factory,"qa-current-text-reading","qa-current-text-reading@example.invalid","owner");var w=owner.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-current-text-reading-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();var json=PracticePdfSourceAttributionTests.Json;
            const string text="Synthetic current prose condition.";var provider=PracticePdfSourceAttributionTests.Provider;var page=PracticeReviewedCurrentTextSourceTests.MovementRoute;var sha=PracticeReviewedCurrentTextSourceTests.MovementOld;
            var tasks=Enumerable.Range(1,2).Select(n=>new PracticeImportTask("pdf:"+sha+":"+n,page,n==1?"ЕГЭ (базовый уровень)":"ОГЭ","Математика",n==1?21:10,n==1?"Задачи на смекалку":"QA",n==1?"Движение и периодические процессы":"",null,null,
                [new("bank-not-verified","Банк не установлен (PDF)",page,null)],[new("text",n==1?text:"Synthetic different prose condition.",null,null,null,null)],new("exact",["SYNTHETIC_ANSWER"],null),[new("Synthetic",[new("text","Synthetic solution",null,null,null,null)])],null,null,null,new(sha,n,"human-reviewed"))).ToArray();
            var path=Path.Combine(root.FullName,"import.json");await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(new PracticeImportManifest(1,new(provider,"qa-current-text-reading"),tasks,[],[],[],null,null),json),ct);await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},'bank-zadach-fipi','ФИПИ')",ct);var id=PracticeImport.StableId(w,provider,"task",tasks[0].SourceId);var second=PracticeImport.StableId(w,provider,"task",tasks[1].SourceId);
            var digest=await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=1").SingleAsync(ct);var statement=JsonSerializer.SerializeToElement(new[]{new{type="text",text}},json);var fp=PracticeAliasFingerprintV1.Statement(statement);var e=PracticeReviewedCurrentTextSourceTests.Movement(w,id,digest,fp.StatementExactDigest,fp.ReadingCandidateDigest);
            var row=new PracticeBankMetadataBackfill.Entry(id,provider,tasks[0].SourceId,1,digest,[new("bank-zadach-fipi","ФИПИ","evidence/"+sha+".json",sha)]);var input=new PracticeBankMetadataBackfill.Loaded(new(1,w,"qa-current-text-reading",[row]),new string('a',64),new(){{id,[e]}});
            // Synthetic already-loaded executor fixture: actual HTTP requires the
            // complete44-row reviewed source archive and exact source membership.
            var plan=await PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct);var receipt=Assert.Single(Assert.Single(plan.Changes).Evidence);Assert.False(receipt.PrivateContentReviewed??true);Assert.False(receipt.HistoricalImportOriginVerified??true);
            var duplicate=JsonSerializer.Serialize(new[]{new{type="text",text="Synthetic current"},new{type="text",text="prose condition."}},json);await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskRevisions\" SET statement=CAST({duplicate} AS jsonb) WHERE workspace_id={w} AND task_id={second} AND revision=1",ct);
            var failure=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct));Assert.Contains("CURRENT_TEXT_AMBIGUOUS_CURRENT",failure.Message);Assert.Equal(0,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND revision=2").SingleAsync(ct));
            var other=JsonSerializer.Serialize(new[]{new{type="text",text="Synthetic different prose condition."}},json);await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskRevisions\" SET statement=CAST({other} AS jsonb) WHERE workspace_id={w} AND task_id={second} AND revision=1",ct);
            const string receiptProvider="tas-bank-reviewed-current-text-corpus-v1";var raw=PracticeReviewedCurrentTextSourceTests.MovementRaw;await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeImportReceipts\"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{receiptProvider},{raw},{new string('b',64)},{DateTimeOffset.UtcNow})",ct);
            var conflict=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct));Assert.Contains("CURRENT_TEXT_CORPUS_CONFLICT",conflict.Message);Assert.Equal(0,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND revision=2").SingleAsync(ct));
            await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={receiptProvider} AND snapshot_id={raw}",ct);
            Assert.Single((await PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct)).Changes);Assert.Single((await PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct)).Changes);
            Assert.Equal(tasks[0].SourceId,await db.Database.SqlQuery<string>($"SELECT source_id AS \"Value\" FROM platform.\"PracticeTasks\" WHERE workspace_id={w} AND id={id}").SingleAsync(ct));Assert.Equal(page,await db.Database.SqlQuery<string>($"SELECT source_url AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=2").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider='tas-bank-reviewed-current-text-corpus-v1'").SingleAsync(ct));Assert.Equal(0,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider='tas-bank-current-source-corpus-v1'").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND task_id={id} AND revision=1 AND bank_id='bank-not-verified'").SingleAsync(ct));Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND task_id={id} AND revision=2 AND bank_id='bank-zadach-fipi'").SingleAsync(ct));
        }
        finally{root.Delete(true);}
    }
}
