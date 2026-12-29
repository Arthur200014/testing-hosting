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
    public async Task PracticeQaFilteredPdfMetadataRequiresCurrentPrivateContentAndPreservesPins()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=cts.Token;
        await ResetAsync(factory);var north=await SeedAsync(factory,"qa-filter-pdf-north","qa-filter-pdf-north@example.invalid","owner");
        var w=north.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-filtered-pdf-db-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
            var json=new JsonSerializerOptions(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
            var sha=PracticeFilteredPdfProofTests.Hash(PracticeFilteredPdfProofTests.Original);var provider=PracticeFilteredPdfProofTests.Provider;
            var source=PracticeFilteredPdfProofTests.Source();var url=PracticeFilteredPdfProofTests.Page;
            var fixture=new PracticeImportTask(source,url,"ОГЭ","Математика",8,"QA","",null,null,
                [new("bank-not-verified","Банк не установлен (PDF)",url,null)],
                [new("text","Synthetic condition",null,null,null,null)],new("exact",["2"],null),
                [new("Разбор",[new("text","Synthetic review",null,null,null,null)])],null,null,null,new(sha,1,"human-reviewed"));
            var manifest=new PracticeImportManifest(1,new(provider,"fixture"),[fixture],[],[new("variant","Synthetic variant","ОГЭ","Математика",[source],"fipi",2026,null,null,null,null,null)],[],null,null);
            async Task<PracticeImportLoaded> SaveImport(PracticeImportManifest m)
            {
                var path=Path.Combine(root.FullName,"import.json");await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(m,json),ct);
                return await PracticeImport.LoadAsync(path,ct);
            }
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},'fipi','ФИПИ')",ct);
            await PracticeImport.ApplyAsync(db,store,w,await SaveImport(manifest),0,ct);
            var id=PracticeImport.StableId(w,provider,"task",source);var variant=PracticeImport.StableId(w,provider,"variant","variant");
            var digest=await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=1").SingleAsync(ct);
            var current=new PracticeBankMetadataBackfill.StoredContent(fixture.Exam,fixture.Subject,fixture.Number,fixture.Topic,fixture.Subtopic,null,null,null,null,
                JsonSerializer.SerializeToElement(fixture.Statement,json),JsonSerializer.SerializeToElement(fixture.Answer,json),JsonSerializer.SerializeToElement(fixture.Solutions,json),
                [new(fixture.Exam,fixture.Subject,fixture.Number,fixture.Topic,fixture.Subtopic)],[]);
            async Task<PracticeBankMetadataBackfill.Loaded> Input(string snapshot,PracticeBankMetadataBackfill.StoredContent c)
            {
                var dir=Directory.CreateTempSubdirectory("qa-filtered-pdf-proof-");try
                {
                    var proof=PracticeFilteredPdfProofTests.Proof(content:c);
                    return await PracticeOwnerBankMetadataEndpoints.LoadZipAsync(PracticeFilteredPdfProofTests.Zip(w,snapshot,PracticeFilteredPdfProofTests.Evidence(w,digest,1,proof)),dir.FullName,ct);
                }finally{dir.Delete(true);}
            }
            foreach(var bad in new[]{current with{Answer=JsonSerializer.SerializeToElement(new{kind="exact",accepted=new[]{"3"}},json)},
                current with{Solutions=JsonSerializer.SerializeToElement(Array.Empty<object>(),json)},current with{Classifications=[new("ОГЭ","Математика",8,"QA",""),new("ОГЭ","Математика",8,"Extra","")]}})
            {
                var input=await Input("bad-"+Guid.NewGuid(),bad);
                Assert.Equal("PRACTICE_BANK_METADATA_FILTERED_CURRENT_CONTENT_MISMATCH",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct))).Message);
            }
            var valid=await Input("verified",current);var dry=await PracticeBankMetadataBackfill.ExecuteAsync(db,valid,false,ct);
            Assert.Single(dry.Changes);Assert.True(dry.Changes[0].RemovedUnknown);Assert.Null(dry.Changes[0].Evidence[0].ObservedSourceId);
            var apply=await PracticeBankMetadataBackfill.ExecuteAsync(db,valid,true,ct);
            Assert.Equal(dry.Changes[0].NewDigest,apply.Changes[0].NewDigest);Assert.True((await PracticeBankMetadataBackfill.ExecuteAsync(db,valid,true,ct)).AlreadyCommitted);
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT revision AS \"Value\" FROM platform.\"PracticeVariantTasks\" WHERE workspace_id={w} AND variant_id={variant}").SingleAsync(ct));
            Assert.True(await db.Database.SqlQuery<bool>($"""
                SELECT ((to_jsonb(a)-'revision'-'content_digest')=(to_jsonb(b)-'revision'-'content_digest'))
                AND ((to_jsonb(x)-'revision')=(to_jsonb(y)-'revision')) AS "Value"
                FROM platform."PracticeTaskRevisions" a JOIN platform."PracticeTaskRevisions" b USING(workspace_id,task_id)
                JOIN platform."PracticeTaskAnswers" x ON (x.workspace_id,x.task_id,x.revision)=(a.workspace_id,a.task_id,a.revision)
                JOIN platform."PracticeTaskAnswers" y ON (y.workspace_id,y.task_id,y.revision)=(b.workspace_id,b.task_id,b.revision)
                WHERE a.workspace_id={w} AND a.task_id={id} AND a.revision=1 AND b.revision=2
                """).SingleAsync(ct));
            var restored=await db.Database.SqlQuery<string>($"SELECT source_ref AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND task_id={id} AND revision=2").SingleAsync(ct);
            Assert.Contains("#tas-pdf-occurrence=",restored);
            var providerReceipt=PracticeBankMetadataBackfill.FilteredEvidenceReceiptProvider;
            Assert.Equal(5,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={providerReceipt}").SingleAsync(ct));
            // Old ordinary import cannot erase a verified filtered membership.
            var regressed=manifest with{Source=new(provider,"stale-normal"),Variants=[]};
            Assert.Equal("PRACTICE_IMPORT_REPAIRED_BANK_REGRESSION",(await Assert.ThrowsAsync<PracticeImportRejected>(async()=>await PracticeImport.ApplyAsync(db,store,w,await SaveImport(regressed),0,ct))).Message);
        }
        finally{root.Delete(true);}
    }

    [PracticeQaLoopbackFact]
    public async Task PracticeQaFilteredPdfMetadataSubjectNeutralRequiresExactCurrentTaxonomy()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=cts.Token;
        await ResetAsync(factory);var north=await SeedAsync(factory,"qa-filter-pdf-physics","qa-filter-pdf-physics@example.invalid","owner");
        var w=north.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-filtered-pdf-db-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
            var json=new JsonSerializerOptions(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
            var sha=PracticeFilteredPdfProofTests.Hash(PracticeFilteredPdfProofTests.Original);var provider=PracticeFilteredPdfProofTests.Provider;
            var source=PracticeFilteredPdfProofTests.Source();var url=PracticeFilteredPdfProofTests.Page;
            var fixture=new PracticeImportTask(source,url,"ЕГЭ","Физика",8,"QA","",null,null,
                [new("bank-not-verified","Банк не установлен (PDF)",url,null)],
                [new("text","Synthetic condition",null,null,null,null)],new("exact",["2"],null),
                [new("Разбор",[new("text","Synthetic review",null,null,null,null)])],null,null,null,new(sha,1,"human-reviewed"));
            var manifest=new PracticeImportManifest(1,new(provider,"fixture"),[fixture],[],[new("variant","Synthetic variant","ЕГЭ","Физика",[source],"fipi",2026,null,null,null,null,null)],[],null,null);
            async Task<PracticeImportLoaded> SaveImport(PracticeImportManifest m)
            {
                var path=Path.Combine(root.FullName,"import.json");await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(m,json),ct);
                return await PracticeImport.LoadAsync(path,ct);
            }
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},'fipi','ФИПИ')",ct);
            await PracticeImport.ApplyAsync(db,store,w,await SaveImport(manifest),0,ct);
            var id=PracticeImport.StableId(w,provider,"task",source);var variant=PracticeImport.StableId(w,provider,"variant","variant");
            var digest=await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=1").SingleAsync(ct);
            var current=new PracticeBankMetadataBackfill.StoredContent(fixture.Exam,fixture.Subject,fixture.Number,fixture.Topic,fixture.Subtopic,null,null,null,null,
                JsonSerializer.SerializeToElement(fixture.Statement,json),JsonSerializer.SerializeToElement(fixture.Answer,json),JsonSerializer.SerializeToElement(fixture.Solutions,json),
                [new(fixture.Exam,fixture.Subject,fixture.Number,fixture.Topic,fixture.Subtopic)],[]);
            async Task<PracticeBankMetadataBackfill.Loaded> Input(string snapshot,PracticeBankMetadataBackfill.StoredContent c)
            {
                var dir=Directory.CreateTempSubdirectory("qa-filtered-pdf-proof-");try
                {
                    var proof=PracticeFilteredPdfProofTests.Proof(content:c,sourceExam:c.Exam,sourceSubject:c.Subject);
                    return await PracticeOwnerBankMetadataEndpoints.LoadZipAsync(PracticeFilteredPdfProofTests.Zip(w,snapshot,PracticeFilteredPdfProofTests.Evidence(w,digest,1,proof)),dir.FullName,ct);
                }finally{dir.Delete(true);}
            }
            foreach(var bad in new[]{current with{Answer=JsonSerializer.SerializeToElement(new{kind="exact",accepted=new[]{"3"}},json)},
                current with{Solutions=JsonSerializer.SerializeToElement(Array.Empty<object>(),json)},current with{Classifications=[new("ЕГЭ","Физика",8,"QA",""),new("ЕГЭ","Физика",8,"Extra","")]},
                current with{Subject="Химия",Classifications=[new("ЕГЭ","Химия",8,"QA","")]},current with{Exam="ОГЭ",Classifications=[new("ОГЭ","Физика",8,"QA","")]}})
            {
                var input=await Input("bad-"+Guid.NewGuid(),bad);
                Assert.Equal("PRACTICE_BANK_METADATA_FILTERED_CURRENT_CONTENT_MISMATCH",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct))).Message);
            }
            var valid=await Input("verified",current);var dry=await PracticeBankMetadataBackfill.ExecuteAsync(db,valid,false,ct);
            Assert.Single(dry.Changes);Assert.True(dry.Changes[0].RemovedUnknown);Assert.Null(dry.Changes[0].Evidence[0].ObservedSourceId);Assert.Equal("ЕГЭ",dry.Changes[0].Evidence[0].SourceExam);Assert.Equal("Физика",dry.Changes[0].Evidence[0].SourceSubject);
            var apply=await PracticeBankMetadataBackfill.ExecuteAsync(db,valid,true,ct);
            Assert.Equal(dry.Changes[0].NewDigest,apply.Changes[0].NewDigest);Assert.True((await PracticeBankMetadataBackfill.ExecuteAsync(db,valid,true,ct)).AlreadyCommitted);
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT revision AS \"Value\" FROM platform.\"PracticeVariantTasks\" WHERE workspace_id={w} AND variant_id={variant}").SingleAsync(ct));
            Assert.True(await db.Database.SqlQuery<bool>($"""
                SELECT ((to_jsonb(a)-'revision'-'content_digest')=(to_jsonb(b)-'revision'-'content_digest'))
                AND ((to_jsonb(x)-'revision')=(to_jsonb(y)-'revision')) AS "Value"
                FROM platform."PracticeTaskRevisions" a JOIN platform."PracticeTaskRevisions" b USING(workspace_id,task_id)
                JOIN platform."PracticeTaskAnswers" x ON (x.workspace_id,x.task_id,x.revision)=(a.workspace_id,a.task_id,a.revision)
                JOIN platform."PracticeTaskAnswers" y ON (y.workspace_id,y.task_id,y.revision)=(b.workspace_id,b.task_id,b.revision)
                WHERE a.workspace_id={w} AND a.task_id={id} AND a.revision=1 AND b.revision=2
                """).SingleAsync(ct));
            var restored=await db.Database.SqlQuery<string>($"SELECT source_ref AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND task_id={id} AND revision=2").SingleAsync(ct);
            Assert.Contains("#tas-pdf-occurrence=",restored);
            var providerReceipt=PracticeBankMetadataBackfill.FilteredEvidenceReceiptProvider;
            Assert.Equal(5,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={providerReceipt}").SingleAsync(ct));
            // Old ordinary import cannot erase a verified filtered membership.
            var regressed=manifest with{Source=new(provider,"stale-normal"),Variants=[]};
            Assert.Equal("PRACTICE_IMPORT_REPAIRED_BANK_REGRESSION",(await Assert.ThrowsAsync<PracticeImportRejected>(async()=>await PracticeImport.ApplyAsync(db,store,w,await SaveImport(regressed),0,ct))).Message);
        }
        finally{root.Delete(true);}
    }
}
