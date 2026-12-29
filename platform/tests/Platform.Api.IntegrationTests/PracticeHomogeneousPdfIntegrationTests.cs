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
    public async Task PracticeQaHomogeneousPdfOriginRequiresExactCurrentContentAndPreservesDuplicateIdentity()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=cts.Token;
        await ResetAsync(factory);var north=await SeedAsync(factory,"qa-homogeneous-pdf-north","qa-homogeneous-pdf-north@example.invalid","owner");
        var w=north.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-homogeneous-pdf-db-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
            var json=new JsonSerializerOptions(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
            var provider=PracticeDirectPdfAliasProofTests.Provider;var url=PracticeDirectPdfAliasProofTests.Page;var sha=PracticeDirectPdfAliasProofTests.Sha;
            PracticeImportTask Fixture(int ordinal)=>new(PracticeDirectPdfAliasProofTests.Source(ordinal),url,"ЕГЭ (базовый уровень)","Математика",16,"QA","",null,null,
                [new("bank-not-verified","Банк не установлен (PDF)",url,null)],[new("text","Synthetic condition",null,null,null,null)],new("exact",["2"],null),
                [new("Разбор",[new("text","Synthetic review",null,null,null,null)])],null,null,null,new(sha,ordinal,"human-reviewed"));
            var fixture=Fixture(1);
            var manifest=new PracticeImportManifest(1,new(provider,"fixture"),[fixture],[],
                [new("variant","Synthetic variant",fixture.Exam,fixture.Subject,[fixture.SourceId],"fipi",2026,null,null,null,null,null)],[],null,null);
            var path=Path.Combine(root.FullName,"import.json");await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(manifest,json),ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},'fipi','ФИПИ'),({w},'statgrad','СтатГрад')",ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);
            var id=PracticeImport.StableId(w,provider,"task",fixture.SourceId);
            var variant=PracticeImport.StableId(w,provider,"variant","variant");
            async Task<string> Digest(Guid task,int revision)=>await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={task} AND revision={revision}").SingleAsync(ct);
            var oldDigest=await Digest(id,1);
            var current=new PracticeBankMetadataBackfill.StoredContent(fixture.Exam,fixture.Subject,fixture.Number,fixture.Topic,fixture.Subtopic,null,null,null,null,
                JsonSerializer.SerializeToElement(fixture.Statement,json),JsonSerializer.SerializeToElement(fixture.Answer,json),JsonSerializer.SerializeToElement(fixture.Solutions,json),
                [new(fixture.Exam,fixture.Subject,fixture.Number,fixture.Topic,fixture.Subtopic)],[]);
            var observed=Guid.NewGuid().ToString("D");
            async Task<PracticeBankMetadataBackfill.Loaded> Input(string snapshot,PracticeBankMetadataBackfill.StoredContent c)=>
                await PracticeDirectPdfAliasProofTests.Load(w,snapshot,PracticeHomogeneousPdfProofTests.Evidence(w,oldDigest,1,c));
            foreach(var bad in new[]{current with{Answer=JsonSerializer.SerializeToElement(new{kind="exact",accepted=new[]{"3"}},json)},
                current with{Solutions=JsonSerializer.SerializeToElement(Array.Empty<object>(),json)}})
            {
                var input=await Input("bad-"+Guid.NewGuid(),bad);
                Assert.Equal("PRACTICE_BANK_METADATA_HOMOGENEOUS_CURRENT_CONTENT_MISMATCH",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct))).Message);
            }
            var valid=await Input("verified",current);var dry=await PracticeBankMetadataBackfill.ExecuteAsync(db,valid,false,ct);
            Assert.Single(dry.Changes);Assert.True(dry.Changes[0].RemovedUnknown);Assert.Null(dry.Changes[0].Evidence[0].ObservedSourceId);Assert.Equal(sha,dry.Changes[0].Evidence[0].OriginalPdfSha256);Assert.NotNull(dry.Changes[0].Evidence[0].HomogeneousMapSha256);
            var applied=await PracticeBankMetadataBackfill.ExecuteAsync(db,valid,true,ct);
            Assert.Equal(dry.Changes[0].NewDigest,applied.Changes[0].NewDigest);Assert.True((await PracticeBankMetadataBackfill.ExecuteAsync(db,valid,true,ct)).AlreadyCommitted);
            var stale=await Input("stale",current);
            Assert.Equal("PRACTICE_BANK_METADATA_STALE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,stale,true,ct))).Message);
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT revision AS \"Value\" FROM platform.\"PracticeVariantTasks\" WHERE workspace_id={w} AND variant_id={variant}").SingleAsync(ct));
            Assert.True(await db.Database.SqlQuery<bool>($"""
                SELECT ((to_jsonb(a)-'revision'-'content_digest')=(to_jsonb(b)-'revision'-'content_digest'))
                AND ((to_jsonb(x)-'revision')=(to_jsonb(y)-'revision')) AS "Value"
                FROM platform."PracticeTaskRevisions" a JOIN platform."PracticeTaskRevisions" b USING(workspace_id,task_id)
                JOIN platform."PracticeTaskAnswers" x ON (x.workspace_id,x.task_id,x.revision)=(a.workspace_id,a.task_id,a.revision)
                JOIN platform."PracticeTaskAnswers" y ON (y.workspace_id,y.task_id,y.revision)=(b.workspace_id,b.task_id,b.revision)
                WHERE a.workspace_id={w} AND a.task_id={id} AND a.revision=1 AND b.revision=2
                """).SingleAsync(ct));
            var receipt=PracticeBankMetadataBackfill.HomogeneousEvidenceReceiptProvider;
            Assert.Equal(5,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={receipt}").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTasks\" WHERE workspace_id={w}").SingleAsync(ct));
            var downgrade=PracticeDirectPdfAliasProofTests.Evidence(w,await Digest(id,2),2,PracticeDirectPdfAliasProofTests.Proof(current),observed,
                change:e=>PracticeDirectPdfAliasProofTests.AsV1(e) with{BankId="statgrad",RawLabel="СтатГрад"});
            downgrade.Files.Remove("pdfs/"+sha+".pdf");
            var legacy=await PracticeDirectPdfAliasProofTests.Load(w,"legacy-downgrade",downgrade);
            Assert.Equal("PRACTICE_BANK_METADATA_MIXED_PROOF_TYPES",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,legacy,false,ct))).Message);
            Assert.Equal(2,await db.Database.SqlQuery<int>($"SELECT latest_revision AS \"Value\" FROM platform.\"PracticeTasks\" WHERE workspace_id={w} AND id={id}").SingleAsync(ct));
            var later=manifest with{Source=new(provider,"later-ordinary")};
            await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(later,json),ct);
            var downgradeImport=await PracticeImport.LoadAsync(path,ct);
            Assert.Equal("PRACTICE_IMPORT_REPAIRED_BANK_REGRESSION",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeImport.ApplyAsync(db,store,w,downgradeImport,0,ct))).Message);
        }
        finally{root.Delete(true);}
    }
}
