using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;
using M=TestingHosting.Platform.Practice.PracticeReviewedSelectedBankMembership;
namespace TestingHosting.Platform.IntegrationTests;
public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact] public async Task PracticeQaReviewedSelectedBankMembershipAtomicClone()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(110));var ct=cts.Token;
        await ResetAsync(factory);var north=await SeedAsync(factory,"qa-crossbank","qa-crossbank@example.invalid","owner");var foreign=await SeedAsync(factory,"qa-crossbank-other","qa-crossbank-other@example.invalid","owner");var w=north.WorkspaceId;
        await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();const string provider="bank-zadach", source="slug:qa-crossbank-task",href="https://bank-zadach.ru/task/qa-crossbank-task", selector="https://bank-zadach.ru/tasks/ba6a0453-3ccb-47f7-b8ad-0831d984c816?bank=Real-EGE", bank="bank-zadach-past-ege",label="ЕГЭ прошлых лет",exam="ЕГЭ (профильный уровень)",subject="Математика";var id=PracticeImport.StableId(w,provider,"task",source);var dir=Directory.CreateTempSubdirectory("qa-crossbank-");
        try{
            var task=new PracticeImportTask(source,href,exam,subject,4,"QA","",null,"Средний",[new("bank-zadach-fipi","ФИПИ","https://example.invalid/source",null)],[new("text","Найдите значение выражения 15+8.",null,null,null,null)],new("exact",["23"],null),[new("QA solution",[new("text","Ответ: 23",null,null,null,null)])],null,null,null,null);
            var manifest=new PracticeImportManifest(1,new(provider,"crossbank-fixture"),[task],[],[new("qa-variant-crossbank","Synthetic pinned",exam,subject,[source],"bank-zadach-fipi",2026,null,null,null,null,null)],[],null,null);var path=Path.Combine(dir.FullName,"manifest.json");await File.WriteAllTextAsync(path,JsonSerializer.Serialize(manifest,PracticeOfficialFipiMembershipTests.Json),ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeBanks"(workspace_id,bank_id,title) VALUES({w},'bank-zadach-fipi','ФИПИ'),({w},{bank},{label})""",ct);await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);
            var digest=await db.Database.SqlQuery<string>($"""SELECT content_digest AS "Value" FROM platform."PracticeTaskRevisions" WHERE workspace_id={w} AND task_id={id} AND revision=1""").SingleAsync(ct);var statement=await db.Database.SqlQuery<string>($"""SELECT statement::text AS "Value" FROM platform."PracticeTaskRevisions" WHERE workspace_id={w} AND task_id={id} AND revision=1""").SingleAsync(ct);using var doc=JsonDocument.Parse(statement);var f=PracticeAliasFingerprintV1.Statement(doc.RootElement);
            var e=new M.Selection(id,provider,source,href,1,digest,4,"QA","",f.StatementExactDigest,f.ReadingCandidateDigest,f.FigureShapeDigest,f.FigureByteRefDigest,bank,label,href,selector,new string('a',64),new string('b',64),1,["ЕГЭ 2026 (резерв)"],[new("bank-zadach-fipi","ФИПИ","https://example.invalid/source",null)]);var data=new M.Loaded(new string('c',64),new string('d',64),[e]);
            Task<PracticeBankMetadataBackfill.Result> Run(M.Loaded d,bool apply=false,string? expected=null)=>M.ExecuteAsync(db,w,d,apply,expected,_=>Task.FromResult(true),ct);
            Assert.Equal("PRACTICE_SELECTED_BANK_IDENTITY",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>M.ExecuteAsync(db,foreign.WorkspaceId,data,false,null,_=>Task.FromResult(true),ct))).Message);
            Assert.Equal("PRACTICE_SELECTED_BANK_STALE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Run(data with{Entries=[e with{Revision=2}]}))).Message);
            var plan=await Run(data);Assert.Equal(1,Assert.Single(plan.Changes).OldRevision);Assert.Equal(2,plan.Changes[0].NewRevision);Assert.Equal(bank,Assert.Single(plan.Changes[0].Added).BankId);Assert.False(plan.Changes[0].RemovedUnknown);Assert.False(plan.Changes[0].Evidence[0].PrivateContentReviewed);
            Assert.Equal("PRACTICE_SELECTED_BANK_PLAN_MISMATCH",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Run(data,true,new string('0',64)))).Message);
            var result=await Run(data,true,plan.ManifestDigest);Assert.False(result.AlreadyCommitted);Assert.True((await Run(data,true,plan.ManifestDigest)).AlreadyCommitted);
            Assert.True(await db.Database.SqlQuery<bool>($"""SELECT ((to_jsonb(a)-'revision'-'content_digest')=(to_jsonb(b)-'revision'-'content_digest')) AND ((to_jsonb(x)-'revision')=(to_jsonb(y)-'revision')) AND EXISTS(SELECT FROM platform."PracticeTaskBanks" m WHERE m.workspace_id={w} AND m.task_id={id} AND m.revision=2 AND m.bank_id='bank-zadach-fipi') AND EXISTS(SELECT FROM platform."PracticeTaskBanks" m WHERE m.workspace_id={w} AND m.task_id={id} AND m.revision=2 AND m.bank_id={bank} AND m.source_ref={href}) AND NOT EXISTS(SELECT FROM platform."PracticeTaskBanks" m WHERE m.workspace_id={w} AND m.task_id={id} AND m.revision=1 AND m.bank_id={bank}) AS "Value" FROM platform."PracticeTaskRevisions" a JOIN platform."PracticeTaskRevisions" b USING(workspace_id,task_id) JOIN platform."PracticeTaskAnswers" x ON (x.workspace_id,x.task_id,x.revision)=(a.workspace_id,a.task_id,a.revision) JOIN platform."PracticeTaskAnswers" y ON (y.workspace_id,y.task_id,y.revision)=(b.workspace_id,b.task_id,b.revision) WHERE a.workspace_id={w} AND a.task_id={id} AND a.revision=1 AND b.revision=2""").SingleAsync(ct));
            var v=PracticeImport.StableId(w,provider,"variant","qa-variant-crossbank");Assert.Equal(1,await db.Database.SqlQuery<int>($"""SELECT revision AS "Value" FROM platform."PracticeVariantTasks" WHERE workspace_id={w} AND variant_id={v}""").SingleAsync(ct));
            Assert.Equal("PRACTICE_SELECTED_BANK_AMBIGUOUS_SOURCE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>M.RequireNoAliasImport(db,w,"bank-zadach-pdf",[task with{SourceId="qa-crossbank-task"}],ct))).Message);
        }finally{dir.Delete(true);}
    }
}
