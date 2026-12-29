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
    public async Task PracticeQaDirectPdfV3AtomicHeadingBadgeSetPreservesPinsAndRejectsDowngrade()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=cts.Token;
        await ResetAsync(factory);var north=await SeedAsync(factory,"qa-direct-v3-north","qa-direct-v3-north@example.invalid","owner");
        var w=north.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-direct-v3-db-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
            var json=new JsonSerializerOptions(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
            var provider=PracticeDirectPdfAliasProofTests.Provider;var url=PracticeDirectPdfAliasProofTests.Page;var sha=PracticeDirectPdfAliasProofTests.Sha;
            PracticeImportTask Fixture(int ordinal)=>new(PracticeDirectPdfAliasProofTests.Source(ordinal),url,"ЕГЭ (базовый уровень)","Математика",16,"QA","",null,null,
                [new("bank-not-verified","Банк не установлен (PDF)",url,null)],[new("text","Synthetic condition",null,null,null,null)],new("exact",["2"],null),
                [new("Разбор",[new("text","Synthetic review",null,null,null,null)])],null,null,null,new(sha,ordinal,"human-reviewed"));
            var fixture=Fixture(1);var second=Fixture(2);
            var manifest=new PracticeImportManifest(1,new(provider,"fixture"),[fixture,second],[],
                [new("variant","Synthetic variant",fixture.Exam,fixture.Subject,[fixture.SourceId],"fipi",2026,null,null,null,null,null)],[],null,null);
            var path=Path.Combine(root.FullName,"import.json");await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(manifest,json),ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},'fipi','ФИПИ'),({w},'statgrad','СтатГрад')",ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);
            var id=PracticeImport.StableId(w,provider,"task",fixture.SourceId);var secondId=PracticeImport.StableId(w,provider,"task",second.SourceId);
            var variant=PracticeImport.StableId(w,provider,"variant","variant");
            async Task<string> Digest(Guid task,int revision)=>await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={task} AND revision={revision}").SingleAsync(ct);
            var oldDigest=await Digest(id,1);var secondDigest=await Digest(secondId,1);
            var current=new PracticeBankMetadataBackfill.StoredContent(fixture.Exam,fixture.Subject,fixture.Number,fixture.Topic,fixture.Subtopic,null,null,null,null,
                JsonSerializer.SerializeToElement(fixture.Statement,json),JsonSerializer.SerializeToElement(fixture.Answer,json),JsonSerializer.SerializeToElement(fixture.Solutions,json),
                [new(fixture.Exam,fixture.Subject,fixture.Number,fixture.Topic,fixture.Subtopic)],[]);
            var observed=Guid.NewGuid().ToString("D");var observed2=Guid.NewGuid().ToString("D");
            var plain=PracticeDirectPdfAliasV3ProofTests.Evidence(w,oldDigest,1,current,observed,["ФИПИ"],["fipi"],selectedHeading:false);
            var composite=PracticeDirectPdfAliasV3ProofTests.Evidence(w,secondDigest,1,current,observed2,["Профиматика","ФИПИ"],["profi","fipi"],ordinal:2);
            var valid=await PracticeDirectPdfAliasProofTests.Load(w,"v3-verified",plain,composite);
            var missing=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,valid,false,ct));
            Assert.Equal("PRACTICE_BANK_METADATA_BANK_LABEL_CONFLICT",missing.Message);
            // Whole set fails atomically: no first task revision committed.
            Assert.Equal(2,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTasks\" WHERE workspace_id={w} AND latest_revision=1").SingleAsync(ct));
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},'profi','Профиматика')",ct);
            var badCurrent=current with{Answer=JsonSerializer.SerializeToElement(new{kind="exact",accepted=new[]{"3"}},json)};
            var wrong=PracticeDirectPdfAliasV3ProofTests.Evidence(w,secondDigest,1,badCurrent,observed2,["Профиматика","ФИПИ"],["profi","fipi"],ordinal:2);
            var invalid=await PracticeDirectPdfAliasProofTests.Load(w,"wrong-current",plain,wrong);
            Assert.Equal("PRACTICE_BANK_METADATA_DIRECT_PDF_V3_CURRENT_CONTENT_MISMATCH",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,invalid,false,ct))).Message);
            var dry=await PracticeBankMetadataBackfill.ExecuteAsync(db,valid,false,ct);Assert.Equal(2,dry.Changes.Length);
            var secondChange=dry.Changes.Single(x=>x.TaskId==secondId);Assert.Equal(2,secondChange.Added.Length);
            Assert.All(secondChange.Evidence,e=>{
                Assert.Equal("Synthetic broad catalogue",e.SourceRawTopic);Assert.Equal(current.Topic,e.SourceObservedHeading);
                Assert.Equal("visible-sibling-span-pipe-v1",e.SourceBadgeEncoding);Assert.Equal(new[]{"Профиматика","ФИПИ"},e.SourceObservedBadges);
            });
            var applied=await PracticeBankMetadataBackfill.ExecuteAsync(db,valid,true,ct);
            Assert.Equal(dry.Changes.Select(x=>x.NewDigest),applied.Changes.Select(x=>x.NewDigest));
            Assert.True((await PracticeBankMetadataBackfill.ExecuteAsync(db,valid,true,ct)).AlreadyCommitted);
            var stale=await PracticeDirectPdfAliasProofTests.Load(w,"v3-stale",plain,composite);
            Assert.Equal("PRACTICE_BANK_METADATA_STALE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,stale,true,ct))).Message);
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT revision AS \"Value\" FROM platform.\"PracticeVariantTasks\" WHERE workspace_id={w} AND variant_id={variant}").SingleAsync(ct));
            foreach(var task in new[]{id,secondId})
            {
                Assert.True(await db.Database.SqlQuery<bool>($"""
                    SELECT ((to_jsonb(a)-'revision'-'content_digest')=(to_jsonb(b)-'revision'-'content_digest'))
                    AND ((to_jsonb(x)-'revision')=(to_jsonb(y)-'revision')) AS "Value"
                    FROM platform."PracticeTaskRevisions" a JOIN platform."PracticeTaskRevisions" b USING(workspace_id,task_id)
                    JOIN platform."PracticeTaskAnswers" x ON (x.workspace_id,x.task_id,x.revision)=(a.workspace_id,a.task_id,a.revision)
                    JOIN platform."PracticeTaskAnswers" y ON (y.workspace_id,y.task_id,y.revision)=(b.workspace_id,b.task_id,b.revision)
                    WHERE a.workspace_id={w} AND a.task_id={task} AND a.revision=1 AND b.revision=2
                    """).SingleAsync(ct));
                Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskClassifications\" WHERE workspace_id={w} AND task_id={task} AND revision=2 AND topic='QA'").SingleAsync(ct));
            }
            Assert.Equal(3,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND revision=2 AND bank_id IN ('fipi','profi')").SingleAsync(ct));
            var receipt=PracticeBankMetadataBackfill.EvidenceReceiptProvider;
            Assert.Equal(12,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={receipt}").SingleAsync(ct));
            var digest2=await Digest(secondId,2);
            // A valid older proof using the existing literal FIPI label
            // must still fail because it would downgrade v3 scope evidence.
            var downgrade=PracticeDirectPdfAliasProofTests.Evidence(w,digest2,2,PracticeDirectPdfAliasProofTests.Proof(current,2),observed2);
            var older=await PracticeDirectPdfAliasProofTests.Load(w,"older-v2",downgrade);
            Assert.Equal("PRACTICE_BANK_METADATA_DIRECT_PDF_V3_DOWNGRADE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,older,false,ct))).Message);
            var legacy=PracticeDirectPdfAliasProofTests.Evidence(w,digest2,2,PracticeDirectPdfAliasProofTests.Proof(current,2),observed2,
                change:PracticeDirectPdfAliasProofTests.AsV1);
            legacy.Files.Remove("pdfs/"+sha+".pdf");
            var olderV1=await PracticeDirectPdfAliasProofTests.Load(w,"older-v1",legacy);
            Assert.Equal("PRACTICE_BANK_METADATA_DIRECT_PDF_V3_DOWNGRADE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,olderV1,false,ct))).Message);
            var conflict=PracticeDirectPdfAliasV3ProofTests.Evidence(w,digest2,2,current,Guid.NewGuid().ToString("D"),["Профиматика","ФИПИ"],["profi","fipi"],ordinal:2);
            var conflicting=await PracticeDirectPdfAliasProofTests.Load(w,"conflict-alias",conflict);
            Assert.Equal("PRACTICE_BANK_METADATA_AMBIGUOUS_ALIAS",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,conflicting,false,ct))).Message);
            // Subsequent independent observation can add a confirmed literal
            // badge for the same UUID without losing the previous membership.
            var union=PracticeDirectPdfAliasV3ProofTests.Evidence(w,await Digest(id,2),2,current,observed,["ФИПИ","Профиматика"],["fipi","profi"],selectedHeading:false);
            var later=await PracticeDirectPdfAliasProofTests.Load(w,"later-union",union);
            var unionDry=await PracticeBankMetadataBackfill.ExecuteAsync(db,later,false,ct);
            Assert.Equal("fipi",Assert.Single(Assert.Single(unionDry.Changes).Preserved).BankId);
            Assert.Equal("profi",Assert.Single(Assert.Single(unionDry.Changes).Added).BankId);
            await PracticeBankMetadataBackfill.ExecuteAsync(db,later,true,ct);
            Assert.Equal(2,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND task_id={id} AND revision=3").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT revision AS \"Value\" FROM platform.\"PracticeVariantTasks\" WHERE workspace_id={w} AND variant_id={variant}").SingleAsync(ct));
        }
        finally{root.Delete(true);}
    }
    [PracticeQaLoopbackFact]
    public async Task PracticeQaDirectPdfV3SlugLocksExactIdentityAndPreservesCurrentContent()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=cts.Token;
        await ResetAsync(factory);var north=await SeedAsync(factory,"qa-slug-north","qa-slug-north@example.invalid","owner");
        var w=north.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-v3-slug-db-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
            var json=new JsonSerializerOptions(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
            var provider=PracticeDirectPdfAliasProofTests.Provider;var url=PracticeDirectPdfAliasProofTests.Page;var sha=PracticeDirectPdfAliasProofTests.Sha;
            const string href="https://bank-zadach.ru/task/synthetic-card-123";
            const string conflictingSource="https://bank-zadach.ru/task/source-already-recorded";
            const string conflictingMembership="https://bank-zadach.ru/task/membership-already-recorded";
            PracticeImportTask Fixture(int ordinal)=>new(PracticeDirectPdfAliasProofTests.Source(ordinal),url,"ЕГЭ (базовый уровень)","Математика",16,"QA","",null,null,
                [new("bank-not-verified","Банк не установлен (PDF)",url,null)],[new("text","Synthetic condition",null,null,null,null)],new("exact",["2"],null),
                [new("Разбор",[new("text","Synthetic review",null,null,null,null)])],null,null,null,new(sha,ordinal,"human-reviewed"));
            var fixture=Fixture(1);var second=Fixture(2);
            var manifest=new PracticeImportManifest(1,new(provider,"slug-fixture"),[fixture,second],[],
                [new("variant","Synthetic variant",fixture.Exam,fixture.Subject,[fixture.SourceId],"fipi",2026,null,null,null,null,null)],[],null,null);
            var path=Path.Combine(root.FullName,"import.json");
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},'fipi','ФИПИ'),({w},'profi','Профиматика')",ct);
            await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(manifest,json),ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);
            // Separate provider has its own existing actual source URL and
            // membership, neither sharing the target PDF identity.
            var other=fixture with{SourceId="other-source",SourceUrl=conflictingSource,PdfEvidence=null,
                Memberships=[new("fipi","ФИПИ",conflictingMembership,null)]};
            var otherManifest=new PracticeImportManifest(1,new("qa-source","slug-other"),[other],[],[],[],null,null);
            await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(otherManifest,json),ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);
            var id=PracticeImport.StableId(w,provider,"task",fixture.SourceId);var secondId=PracticeImport.StableId(w,provider,"task",second.SourceId);
            var variant=PracticeImport.StableId(w,provider,"variant","variant");
            async Task<string> Digest(Guid task,int revision)=>await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={task} AND revision={revision}").SingleAsync(ct);
            var oldDigest=await Digest(id,1);var secondDigest=await Digest(secondId,1);
            var current=new PracticeBankMetadataBackfill.StoredContent(fixture.Exam,fixture.Subject,fixture.Number,fixture.Topic,fixture.Subtopic,null,null,null,null,
                JsonSerializer.SerializeToElement(fixture.Statement,json),JsonSerializer.SerializeToElement(fixture.Answer,json),JsonSerializer.SerializeToElement(fixture.Solutions,json),
                [new(fixture.Exam,fixture.Subject,fixture.Number,fixture.Topic,fixture.Subtopic)],[]);
            var observed=Guid.NewGuid().ToString("D");var observed2=Guid.NewGuid().ToString("D");
            var good=PracticeDirectPdfAliasV3ProofTests.Evidence(w,oldDigest,1,current,observed,["ФИПИ","Профиматика"],["fipi","profi"],
                sourceHref:href,slugMode:true);
            foreach(var conflict in new[]{conflictingSource,conflictingMembership})
            {
                var invalid=PracticeDirectPdfAliasV3ProofTests.Evidence(w,oldDigest,1,current,observed,["ФИПИ"],["fipi"],sourceHref:conflict,slugMode:true);
                var input=await PracticeDirectPdfAliasProofTests.Load(w,"slug-recorded-conflict",invalid);
                Assert.Equal("PRACTICE_BANK_METADATA_AMBIGUOUS_SLUG",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct))).Message);
            }
            var wrong=current with{Answer=JsonSerializer.SerializeToElement(new{kind="exact",accepted=new[]{"3"}},json)};
            var wrongInput=await PracticeDirectPdfAliasProofTests.Load(w,"slug-wrong-current",PracticeDirectPdfAliasV3ProofTests.Evidence(w,oldDigest,1,wrong,observed,["ФИПИ"],["fipi"],sourceHref:href,slugMode:true));
            Assert.Equal("PRACTICE_BANK_METADATA_DIRECT_PDF_V3_CURRENT_CONTENT_MISMATCH",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,wrongInput,false,ct))).Message);
            var valid=await PracticeDirectPdfAliasProofTests.Load(w,"slug-good",good);
            var dry=await PracticeBankMetadataBackfill.ExecuteAsync(db,valid,false,ct);
            Assert.All(Assert.Single(dry.Changes).Evidence,e=>{Assert.Equal(href,e.SourceRef);Assert.Equal(observed,e.ObservedSourceId);Assert.Equal("hydrated-card-root-slug-v1",e.SourceHrefMode);});
            var applied=await PracticeBankMetadataBackfill.ExecuteAsync(db,valid,true,ct);Assert.Equal(Assert.Single(dry.Changes).NewDigest,Assert.Single(applied.Changes).NewDigest);
            Assert.True((await PracticeBankMetadataBackfill.ExecuteAsync(db,valid,true,ct)).AlreadyCommitted);
            var receipt=PracticeBankMetadataBackfill.EvidenceReceiptProvider;
            Assert.Equal(2,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={receipt} AND split_part(snapshot_id,':',5)='v3-source-href'").SingleAsync(ct));
            var duplicate=PracticeDirectPdfAliasV3ProofTests.Evidence(w,secondDigest,1,current,observed2,["ФИПИ"],["fipi"],ordinal:2,sourceHref:href,slugMode:true);
            var duplicateInput=await PracticeDirectPdfAliasProofTests.Load(w,"slug-other-pdf",duplicate);
            Assert.Equal("PRACTICE_BANK_METADATA_AMBIGUOUS_SLUG",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,duplicateInput,false,ct))).Message);
            var changed=PracticeDirectPdfAliasV3ProofTests.Evidence(w,await Digest(id,2),2,current,observed2,["ФИПИ"],["fipi"],sourceHref:href,slugMode:true);
            var changedInput=await PracticeDirectPdfAliasProofTests.Load(w,"slug-other-uuid",changed);
            Assert.Equal("PRACTICE_BANK_METADATA_AMBIGUOUS_ALIAS",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,changedInput,false,ct))).Message);
            var stale=await PracticeDirectPdfAliasProofTests.Load(w,"slug-stale",good);
            Assert.Equal("PRACTICE_BANK_METADATA_STALE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,stale,true,ct))).Message);
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT revision AS \"Value\" FROM platform.\"PracticeVariantTasks\" WHERE workspace_id={w} AND variant_id={variant}").SingleAsync(ct));
            Assert.Equal(2,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND task_id={id} AND revision=2 AND source_ref={href}").SingleAsync(ct));
            Assert.True(await db.Database.SqlQuery<bool>($"""
                SELECT ((to_jsonb(a)-'revision'-'content_digest')=(to_jsonb(b)-'revision'-'content_digest'))
                AND ((to_jsonb(x)-'revision')=(to_jsonb(y)-'revision')) AS "Value"
                FROM platform."PracticeTaskRevisions" a JOIN platform."PracticeTaskRevisions" b USING(workspace_id,task_id)
                JOIN platform."PracticeTaskAnswers" x ON (x.workspace_id,x.task_id,x.revision)=(a.workspace_id,a.task_id,a.revision)
                JOIN platform."PracticeTaskAnswers" y ON (y.workspace_id,y.task_id,y.revision)=(b.workspace_id,b.task_id,b.revision)
                WHERE a.workspace_id={w} AND a.task_id={id} AND a.revision=1 AND b.revision=2
                """).SingleAsync(ct));
        }
        finally{root.Delete(true);}
    }
}
