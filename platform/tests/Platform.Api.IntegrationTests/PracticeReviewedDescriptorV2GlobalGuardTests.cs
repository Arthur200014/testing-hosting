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
    public async Task PracticeQaReviewedDescriptorV2PriorReceiptAndDuplicateGuardAtomicApply()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var life=new CancellationTokenSource(TimeSpan.FromMinutes(3));var ct=life.Token;
        await ResetAsync(factory);var owner=await SeedAsync(factory,"qa-reviewed-descriptor-v2","qa-reviewed-descriptor-v2@example.invalid","owner");
        var w=owner.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-reviewed-descriptor-v2-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();var json=PracticePdfSourceAttributionTests.Json;
            const string text="Synthetic shared prose condition.";
            var provider=PracticePdfSourceAttributionTests.Provider;var statement=JsonSerializer.SerializeToElement(new[]{new{type="text",text}},json);var fp=PracticeAliasFingerprintV1.Statement(statement);
            var p=PracticeReviewedSourceDescriptorV2Tests.Natural(fp.StatementExactDigest,fp.ReadingCandidateDigest);var sha=p.SourcePdfSha256;
            var tasks=Enumerable.Range(13,2).Select(n=>new PracticeImportTask("pdf:"+sha+":"+n,p.ThematicUrl,n==13?p.Exam:"ОГЭ",p.Subject,n==13?p.Number:10,n==13?p.Topic:"QA",n==13?p.Subtopic:"",null,null,
                [new("bank-not-verified","Банк не установлен (PDF)",p.ThematicUrl,null)],[new("text",n==13?text:"Synthetic different prose condition.",null,null,null,null)],new("exact",["SYNTHETIC_ANSWER"],null),
                [new("Synthetic",[new("text","Synthetic solution",null,null,null,null)])],null,null,null,new(sha,n,"human-reviewed"))).ToArray();
            var path=Path.Combine(root.FullName,"import.json");await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(new PracticeImportManifest(1,new(provider,"qa-reviewed-descriptor-v2"),tasks,[],[],[],null,null),json),ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},'bank-zadach-fipi','ФИПИ')",ct);
            var id=PracticeImport.StableId(w,provider,"task",tasks[0].SourceId);var second=PracticeImport.StableId(w,provider,"task",tasks[1].SourceId);
            var digest=await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=1").SingleAsync(ct);
            var e=PracticeReviewedSourceDescriptorV2Tests.NaturalEvidence(w,id,digest,p);
            const string oldProvider="tas-bank-attribution-corpus-v1",newProvider="tas-bank-reviewed-source-descriptor-v2";var prior=PracticeBankMetadataBackfill.AttributionCorpusDigest(PracticeReviewedSourceDescriptorV2Tests.Prior(e));var next=PracticeBankMetadataBackfill.AttributionCorpusDigest(e);
            var row=new PracticeBankMetadataBackfill.Entry(id,provider,tasks[0].SourceId,1,digest,[new("bank-zadach-fipi","ФИПИ","evidence/"+sha+".json",sha)]);
            // Synthetic already-loaded executor fixture: HTTP still demands the pinned
            // complete 14-row archive, source replay and exact reviewed selection.
            var input=new PracticeBankMetadataBackfill.Loaded(new(1,w,"qa-reviewed-descriptor-v2-plan",[row]),new string('a',64),new(){{id,[e]}});
            var missing=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct));Assert.Contains("ATTRIBUTION_DESCRIPTOR_V2_PRIOR_CORPUS",missing.Message);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeImportReceipts\"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{oldProvider},{sha},{prior},{DateTimeOffset.UtcNow})",ct);
            var plan=await PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct);Assert.Single(plan.Changes);
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeImportReceipts\" SET manifest_digest={new string('b',64)} WHERE workspace_id={w} AND provider={oldProvider} AND snapshot_id={sha}",ct);
            var stale=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct));Assert.Contains("ATTRIBUTION_DESCRIPTOR_V2_PRIOR_CORPUS",stale.Message);
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeImportReceipts\" SET manifest_digest={prior} WHERE workspace_id={w} AND provider={oldProvider} AND snapshot_id={sha}",ct);
            var duplicate=JsonSerializer.Serialize(new[]{new{type="text",text="Synthetic shared"},new{type="text",text="prose condition."}},json);
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskRevisions\" SET statement=CAST({duplicate} AS jsonb) WHERE workspace_id={w} AND task_id={second} AND revision=1",ct);
            var ambiguity=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct));Assert.Contains("ATTRIBUTION_DESCRIPTOR_V2_AMBIGUOUS_CURRENT",ambiguity.Message);
            Assert.Equal(0,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND revision=2").SingleAsync(ct));
            Assert.Equal(0,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={newProvider}").SingleAsync(ct));
            var other=JsonSerializer.Serialize(new[]{new{type="text",text="Synthetic different prose condition."}},json);
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskRevisions\" SET statement=CAST({other} AS jsonb) WHERE workspace_id={w} AND task_id={second} AND revision=1",ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeImportReceipts\"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{newProvider},{sha},{new string('e',64)},{DateTimeOffset.UtcNow})",ct);
            var conflict=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct));Assert.Contains("ATTRIBUTION_DESCRIPTOR_V2_CORPUS_CONFLICT",conflict.Message);
            await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={newProvider} AND snapshot_id={sha}",ct);
            // A valid new preview is required after deliberately mutated synthetic state.
            var fresh=await PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct);Assert.Single(fresh.Changes);
            var applied=await PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct);Assert.Single(applied.Changes);
            Assert.Equal(prior,await db.Database.SqlQuery<string>($"SELECT manifest_digest AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={oldProvider} AND snapshot_id={sha}").SingleAsync(ct));
            Assert.Equal(next,await db.Database.SqlQuery<string>($"SELECT manifest_digest AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={newProvider} AND snapshot_id={sha}").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND task_id={id} AND revision=1 AND bank_id='bank-not-verified'").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND task_id={id} AND revision=2 AND bank_id='bank-zadach-fipi'").SingleAsync(ct));
        }
        finally{root.Delete(true);}
    }
}
