using System.Text.Json;
using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaBankMetadataCloneAndStaleCas()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=cts.Token;
        await ResetAsync(factory);
        var north=await SeedAsync(factory,"qa-bank-meta-north","qa-bank-meta-north@example.invalid","owner");
        var south=await SeedAsync(factory,"qa-bank-meta-south","qa-bank-meta-south@example.invalid","owner");
        var root=Directory.CreateTempSubdirectory("tas-qa-bank-metadata-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
            var json=new JsonSerializerOptions(JsonSerializerDefaults.Web);
            string Hash(byte[] value)=>Convert.ToHexStringLower(SHA256.HashData(value));
            async Task<string> Save(string name,object value)
            {
                var bytes=JsonSerializer.SerializeToUtf8Bytes(value,json);
                await File.WriteAllBytesAsync(Path.Combine(root.FullName,name),bytes,ct);
                return Hash(bytes);
            }
            var source=Guid.NewGuid().ToString("D");var observed=Guid.NewGuid().ToString("D");
            var url="https://bank-zadach.ru/tasks/"+source;
            var pdf="pdf:"+new string('a',64)+":1";
            var unknown=new[]{new PracticeImportBank("bank-not-verified","Банк не установлен (PDF)",url,null)};
            PracticeImportTask TaskRow(string sid,PracticeImportBank[] memberships,PracticeImportPdfEvidence? evidence=null)
                =>new(sid,url,"ОГЭ","Математика",1,"Тарифы","QA","family","medium",memberships,
                [new("text","Synthetic only",null,null,null,null)],new("exact",["6"],null),
                [new("Разбор",[new("text","Synthetic solution",null,null,null,null)])],
                [new("ОГЭ","Математика",1,"Тарифы","Alternate")],"stimulus",1,evidence);
            var fixture=TaskRow(pdf,unknown,new(new string('a',64),1,"human-reviewed"));
            var provider="bank-zadach-pdf";
            var original=new PracticeImportManifest(1,new(provider,"fixture"),[fixture],[],
                [new("variant","Synthetic pinned","ОГЭ","Математика",[pdf],"fipi",2026,null,null,null,null,null)],
                [],null,null);
            // Existing canonical FIPI title; variant only would create the bank ID as label.
            foreach(var w in new[]{north.WorkspaceId,south.WorkspaceId})
            {
                await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeBanks"(workspace_id,bank_id,title) VALUES({w},'fipi','ФИПИ'),({w},'statgrad','СтатГрад')""",ct);
                await Save("fixture.json",original);
                await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(Path.Combine(root.FullName,"fixture.json"),ct),0,ct);
            }
            var workspace=north.WorkspaceId;
            var id=PracticeImport.StableId(workspace,provider,"task",pdf);
            var southId=PracticeImport.StableId(south.WorkspaceId,provider,"task",pdf);
            var vid=PracticeImport.StableId(workspace,provider,"variant","variant");
            async Task<string> Digest(Guid w,Guid task,int revision)=>await db.Database.SqlQuery<string>($"""
                SELECT content_digest AS "Value" FROM platform."PracticeTaskRevisions" WHERE workspace_id={w} AND task_id={task} AND revision={revision}
                """).SingleAsync(ct);
            async Task<int> Revision(Guid w,Guid task)=>await db.Database.SqlQuery<int>($"""
                SELECT latest_revision AS "Value" FROM platform."PracticeTasks" WHERE workspace_id={w} AND id={task}
                """).SingleAsync(ct);
            async Task<PracticeBankMetadataBackfill.Loaded> Input(string snapshot,int revision,string digest,string bankId,string label,string reviewStatus="independently-verified",string? targetSource=null,Guid? targetId=null)
            {
                var capture=await Save("capture.json",new{originalId=observed,rawLabel=label,isSynthetic=true});
                var evidence=new PracticeBankMetadataBackfill.Evidence("source-card-badge",workspace,targetId??id,provider,targetSource??pdf,revision,digest,observed,
                    "reviewed-pdf-alias",label,bankId,"https://bank-zadach.ru/task/"+observed,null,
                    "reviewer A","reviewer B","capture.json",capture,reviewStatus,Checks:new[]{"identity","statement","answer","solution","figures","bankBadge"}.ToDictionary(x=>x,x=>true));
                var hash=await Save("evidence.json",evidence);
                var m=new PracticeBankMetadataBackfill.Manifest(1,workspace,snapshot,
                    [new(targetId??id,provider,targetSource??pdf,revision,digest,[new(bankId,label,"evidence.json",hash)])]);
                await Save("manifest.json",m);
                return await PracticeBankMetadataBackfill.LoadAsync(Path.Combine(root.FullName,"manifest.json"),ct);
            }
            var oldDigest=await Digest(workspace,id,1);
            var first=await Input("metadata-one",1,oldDigest,"fipi","ФИПИ");
            var dry=await PracticeBankMetadataBackfill.ExecuteAsync(db,first,false,ct);
            Assert.Single(dry.Changes);Assert.True(dry.Changes[0].RemovedUnknown);
            Assert.Equal(1,await Revision(workspace,id));
            var apply=await PracticeBankMetadataBackfill.ExecuteAsync(db,first,true,ct);
            Assert.Equal(dry.Changes[0].NewDigest,apply.Changes[0].NewDigest);
            Assert.Equal(2,await Revision(workspace,id));
            Assert.Equal(1,await Revision(south.WorkspaceId,southId));
            Assert.True((await PracticeBankMetadataBackfill.ExecuteAsync(db,first,true,ct)).AlreadyCommitted);
            var stale=await Input("stale",1,oldDigest,"statgrad","СтатГрад");
            Assert.Equal("PRACTICE_BANK_METADATA_STALE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,stale,true,ct))).Message);
            var second=await Input("metadata-two",2,await Digest(workspace,id,2),"statgrad","СтатГрад");
            var outcome=await PracticeBankMetadataBackfill.ExecuteAsync(db,second,true,ct);
            Assert.Single(outcome.Changes[0].Preserved);
            Assert.Equal("fipi",outcome.Changes[0].Preserved[0].BankId);
            Assert.False(outcome.Changes[0].RemovedUnknown);
            Assert.Equal(3,await Revision(workspace,id));
            var conflict=await Input("metadata-two",3,await Digest(workspace,id,3),"fipi","ФИПИ");
            Assert.Equal("PRACTICE_BANK_METADATA_SNAPSHOT_CONFLICT",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,conflict,true,ct))).Message);
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Input("bad",3,second.Manifest.Entries[0].ExpectedDigest,"fipi","ФИПИ","unverified"));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT revision AS "Value" FROM platform."PracticeVariantTasks" WHERE workspace_id={workspace} AND variant_id={vid}""").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTaskBanks" WHERE workspace_id={workspace} AND task_id={id} AND revision=1 AND bank_id='bank-not-verified'""").SingleAsync(ct));
            Assert.Equal(2,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTaskBanks" WHERE workspace_id={workspace} AND task_id={id} AND revision=3""").SingleAsync(ct));
            Assert.True(await db.Database.SqlQuery<bool>($"""
                SELECT ((to_jsonb(a)-'revision'-'content_digest')=(to_jsonb(b)-'revision'-'content_digest'))
                AND ((to_jsonb(x)-'revision')=(to_jsonb(y)-'revision')) AS "Value"
                FROM platform."PracticeTaskRevisions" a JOIN platform."PracticeTaskRevisions" b USING(workspace_id,task_id)
                JOIN platform."PracticeTaskAnswers" x ON (x.workspace_id,x.task_id,x.revision)=(a.workspace_id,a.task_id,a.revision)
                JOIN platform."PracticeTaskAnswers" y ON (y.workspace_id,y.task_id,y.revision)=(b.workspace_id,b.task_id,b.revision)
                WHERE a.workspace_id={workspace} AND a.task_id={id} AND a.revision=1 AND b.revision=3
                """).SingleAsync(ct));
            // A later full snapshot carrying the archived unknown attribution
            // cannot supersede the verified revision. Rejection precedes asset I/O.
            var regressed=original with{Source=new(provider,"new-ordinary-stale"),Variants=[]};
            await Save("fixture.json",regressed);
            var rejected=await Assert.ThrowsAsync<PracticeImportRejected>(async()=>await PracticeImport.ApplyAsync(db,store,workspace,
                await PracticeImport.LoadAsync(Path.Combine(root.FullName,"fixture.json"),ct),0,ct));
            Assert.Equal("PRACTICE_IMPORT_REPAIRED_BANK_REGRESSION",rejected.Message);
            Assert.Equal(3,await Revision(workspace,id));
            // Exact source card already linked to the recovered PDF occurrence.
            // A later ordinary package claiming it as a new task must be quarantined.
            var alias=TaskRow(observed,[new("fipi","ФИПИ","https://bank-zadach.ru/task/"+observed,null)]);
            var aliasManifest=original with{Source=new("bank-zadach","new-ordinary-alias"),Tasks=[alias],Variants=[]};
            await Save("fixture.json",aliasManifest);
            Assert.Equal("PRACTICE_IMPORT_REPAIRED_ALIAS_CONFLICT",(await Assert.ThrowsAsync<PracticeImportRejected>(async()=>await PracticeImport.ApplyAsync(db,store,workspace,
                await PracticeImport.LoadAsync(Path.Combine(root.FullName,"fixture.json"),ct),0,ct))).Message);
            // A second PDF occurrence of the already verified original card
            // is ambiguous; retain old IDs and reject automatic relabeling/merging.
            var aliasPdf="pdf:"+new string('c',64)+":2";
            var duplicate=TaskRow(aliasPdf,unknown,new(new string('c',64),2,"human-reviewed"));
            await Save("fixture.json",original with {Source=new(provider,"second-pdf-occurrence"),Tasks=[duplicate],Variants=[]});
            await PracticeImport.ApplyAsync(db,store,workspace,await PracticeImport.LoadAsync(Path.Combine(root.FullName,"fixture.json"),ct),0,ct);
            var duplicateId=PracticeImport.StableId(workspace,provider,"task",aliasPdf);
            var duplicateInput=await Input("second-pdf-repair",1,await Digest(workspace,duplicateId,1),"fipi","ФИПИ",
                targetSource:aliasPdf,targetId:duplicateId);
            Assert.Equal("PRACTICE_BANK_METADATA_AMBIGUOUS_ALIAS",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,duplicateInput,true,ct))).Message);
            Assert.Equal(1,await Revision(workspace,duplicateId));
            // Correct ordinary content import carrying every known verified bank remains legal.
            var repairedUrl="https://bank-zadach.ru/task/"+observed;
            var carried=fixture with {Memberships=[new("fipi","ФИПИ",repairedUrl,null),new("statgrad","СтатГрад",repairedUrl,null)]};
            var current=original with {Source=new(provider,"new-ordinary-verified"),Tasks=[carried],Variants=[]};
            await Save("fixture.json",current);
            Assert.False((await PracticeImport.ApplyAsync(db,store,workspace,
                await PracticeImport.LoadAsync(Path.Combine(root.FullName,"fixture.json"),ct),0,ct)).AlreadyCommitted);
            Assert.Equal(4,await Revision(workspace,id));
            Assert.Equal(1,await Revision(south.WorkspaceId,southId));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT revision AS "Value" FROM platform."PracticeVariantTasks" WHERE workspace_id={workspace} AND variant_id={vid}""").SingleAsync(ct));
            Assert.Equal(2,await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeTaskClassifications" WHERE workspace_id={workspace} AND task_id={id} AND revision=3""").SingleAsync(ct));
        }
        finally{root.Delete(true);}
    }
}
