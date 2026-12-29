using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeNumberedTextSourceTests
{
    internal const string Final="В ответе запишите номера выбранных утверждений без пробелов, запятых и других дополнительных символов.";
    internal static readonly string[] Parts=["Синтетическое условие: 12 элементов.","1) Первое.","2) Второе.","3) Третье.","4) Четвёртое.",Final];
    private static string Raw=>"Синтетическое условие: $12$ элементов.$1$) Первое.$2$) Второе.$3$) Третье.$4$) Четвёртое."+Final;
    [Fact]
    public void NumberedTextSourceRendersOnlyObservedIntegerAndOrderedSixBlocks()
    {
        Assert.Equal(Parts,PracticeBankMetadataBackfill.RenderNumberedTextSource(Raw));
        var b=JsonSerializer.SerializeToElement(Parts.Select(text=>new{type="text",text}).ToArray());Assert.True(PracticeBankMetadataBackfill.ValidNumberedTextBlocks(b));
        var changed=Parts.ToArray();(changed[1],changed[2])=(changed[2],changed[1]);
        Assert.False(PracticeBankMetadataBackfill.ValidNumberedTextBlocks(JsonSerializer.SerializeToElement(changed.Select(text=>new{type="text",text}).ToArray())));
        Assert.False(PracticeBankMetadataBackfill.ValidNumberedTextBlocks(JsonSerializer.SerializeToElement(Parts.Select(text=>new{type="text",text,alt="extra"}).ToArray())));
        Assert.False(PracticeBankMetadataBackfill.ValidNumberedTextBlocks(JsonSerializer.SerializeToElement(Parts[..5].Select(text=>new{type="text",text}).ToArray())));
        foreach(var invalid in new[]{Raw.Replace("$12$","$x$"),Raw.Replace("$12$",@"$12\%$"),Raw.Replace("$12$","$1$$2$"),Raw.Replace("$12$ ","$12$кг "),Raw.Replace("$12$","$12$\u0301"),Raw.Replace("$2$)","$1$)"),Raw.Replace("$2$)","$3$)"),Raw.Replace(Final,"Неверный конец.")})Assert.Null(PracticeBankMetadataBackfill.RenderNumberedTextSource(invalid));
    }
    private static (PracticeBankMetadataBackfill.Entry row,PracticeBankMetadataBackfill.Evidence e,PracticeBankMetadataBackfill.PdfAttributionProof p) ReviewedSets()
    {
        const string pdf="1cb339bfb6986d391ef8e2540e2da892ff7a923fe56108a4e2fea94bbba2c225",raw="21da01a82087e46bcbb339b3b71fb7889db149cd4fa9dd476d279c47dae2148a",witness="0e097b9c1d62608278f43b326e723ddc5b423c5f022662186238ebec264b727c",selection="c2cb542676c3c9e9c6a2ee96855ab3de62c0b75b8d5c93967730c5da5ac8554b";
        var digest=new string('a',64);var p=new PracticeBankMetadataBackfill.PdfAttributionProof(pdf,1,"pdfs/"+pdf+".pdf",pdf,1,36,"captures/"+witness+".json",witness,"https://bank-zadach.ru/tasks/677cb401-7912-47ac-8be0-2aa4dc271b39","2026-12-29T02:25:27.164Z","ЕГЭ (базовый уровень)","Математика",8,"Анализ утверждений","Логические утверждения о множествах",digest,"exact-legacy-numbered-text-v1",NumberedTextSelection:new("captures/"+selection+".json",selection,digest));
        var row=new PracticeBankMetadataBackfill.Entry(Guid.NewGuid(),"bank-zadach-pdf","pdf:"+pdf+":1",1,digest,[]);var observed=Guid.NewGuid().ToString("D");
        var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",Guid.NewGuid(),row.TaskId,row.Provider,row.SourceId,1,digest,observed,"reviewed-source-attribution-only-v1","ФИПИ","bank-zadach-fipi","https://bank-zadach.ru/task/"+observed,null,"A","B","captures/"+raw+".jsonl",raw,"source-attribution-only-reviewed",Attribution:p);return(row,e,p);
    }
    [Fact]
    public void NumberedTextSourceRequiresExactReviewedScopeAndWhole36()
    {
        var (_,e,p)=ReviewedSets();Assert.True(PracticeBankMetadataBackfill.NumberedTextScopeIsReviewed(p,e));
        Assert.False(PracticeBankMetadataBackfill.NumberedTextScopeIsReviewed(p with{SourceCount=35},e));
        Assert.False(PracticeBankMetadataBackfill.NumberedTextScopeIsReviewed(p with{Number=7},e));
        Assert.False(PracticeBankMetadataBackfill.NumberedTextScopeIsReviewed(p with{Subtopic="Сравнение"},e));
        Assert.False(PracticeBankMetadataBackfill.NumberedTextScopeIsReviewed(p with{NumberedTextSelection=null},e));
        Assert.False(PracticeBankMetadataBackfill.NumberedTextScopeIsReviewed(p with{NumberedTextSelection=p.NumberedTextSelection! with{SelectionSha256=new string('b',64)}},e));
        Assert.False(PracticeBankMetadataBackfill.NumberedTextScopeIsReviewed(p with{ObservationFile="invented.json"},e));
        Assert.False(PracticeBankMetadataBackfill.NumberedTextScopeIsReviewed(p,e with{RawLabel="Профиматика",BankId="bank-zadach-profimatika"}));
        var entries=Enumerable.Range(1,36).Select(n=>e with{Attribution=p with{HistoricalOrdinal=n,SourcePdfOrdinal=n}}).ToArray();PracticeBankMetadataBackfill.RequireNumberedTextBatch(entries,36);
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireNumberedTextBatch(entries[..35],35));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireNumberedTextBatch(entries[..35].Append(entries[0]).ToArray(),36));
    }
    [Fact]
    public void NumberedTextSourceSelectedReviewBindsExactCurrentCasAndObservedHref()
    {
        var (row,e,p)=ReviewedSets();var x=new PracticeBankMetadataBackfill.NumberedTextSelected(row.TaskId,row.ExpectedRevision,row.ExpectedDigest,row.SourceId,1,e.ObservedSourceId!,e.SourceRef,36,new string('d',64),p.StatementExactDigest,p.NumberedTextSelection!.ReadingCandidateDigest);
        Assert.True(PracticeBankMetadataBackfill.NumberedTextSelectionMatches(row,e,x));
        Assert.False(PracticeBankMetadataBackfill.NumberedTextSelectionMatches(row with{ExpectedRevision=2},e,x));
        Assert.False(PracticeBankMetadataBackfill.NumberedTextSelectionMatches(row with{ExpectedDigest=new string('e',64)},e,x));
        Assert.False(PracticeBankMetadataBackfill.NumberedTextSelectionMatches(row with{SourceId=row.SourceId+"0"},e,x));
        Assert.False(PracticeBankMetadataBackfill.NumberedTextSelectionMatches(row,e with{ObservedSourceId=Guid.NewGuid().ToString("D")},x));
        Assert.False(PracticeBankMetadataBackfill.NumberedTextSelectionMatches(row,e with{SourceRef="https://bank-zadach.ru/task/different"},x));
        Assert.False(PracticeBankMetadataBackfill.NumberedTextSelectionMatches(row,e with{Attribution=p with{StatementExactDigest=new string('e',64)}},x));
        Assert.False(PracticeBankMetadataBackfill.NumberedTextSelectionMatches(row,e with{Attribution=p with{NumberedTextSelection=p.NumberedTextSelection! with{ReadingCandidateDigest=new string('e',64)}}},x));
    }
}

public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaNumberedTextReadingDuplicateAfterPlanRejectsAtomicApply()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var life=new CancellationTokenSource(TimeSpan.FromMinutes(3));var ct=life.Token;
        await ResetAsync(factory);var owner=await SeedAsync(factory,"qa-numbered-text-reading","qa-numbered-text-reading@example.invalid","owner");
        var w=owner.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-numbered-text-reading-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();var json=PracticePdfSourceAttributionTests.Json;
            var parts=PracticeNumberedTextSourceTests.Parts;var provider=PracticePdfSourceAttributionTests.Provider;var page=PracticePdfSourceAttributionTests.Page;
            var tasks=Enumerable.Range(1,2).Select(n=>new PracticeImportTask(PracticePdfSourceAttributionTests.Source(n),page,n==1?"ЕГЭ (базовый уровень)":"ОГЭ","Математика",n==1?8:10,"QA","",null,null,
                [new("bank-not-verified","Банк не установлен (PDF)",page,null)],n==1?parts.Select(text=>new PracticeImportBlock("text",text,null,null,null,null)).ToArray():[new("text","Synthetic distinct.",null,null,null,null)],new("exact",["12"],null),
                [new("Synthetic",[new("text","Synthetic solution",null,null,null,null)])],null,null,null,new(PracticePdfSourceAttributionTests.HistoricalSha,n,"human-reviewed"))).ToArray();
            var path=Path.Combine(root.FullName,"import.json");await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(new PracticeImportManifest(1,new(provider,"qa-numbered-text-reading"),tasks,[],[],[],null,null),json),ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},'bank-zadach-fipi','ФИПИ')",ct);
            var id=PracticeImport.StableId(w,provider,"task",tasks[0].SourceId);var second=PracticeImport.StableId(w,provider,"task",tasks[1].SourceId);
            var digest=await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=1").SingleAsync(ct);
            var statement=JsonSerializer.SerializeToElement(parts.Select(text=>new{type="text",text}).ToArray(),json);var fp=PracticeAliasFingerprintV1.Statement(statement);var sha=PracticePdfSourceAttributionTests.SourceSha;
            var p=new PracticeBankMetadataBackfill.PdfAttributionProof(sha,1,"pdfs/"+sha+".pdf",sha,1,1,"captures/"+sha+".json",sha,page,"2026-12-29T00:00:00Z","ЕГЭ (базовый уровень)","Математика",8,"QA","",fp.StatementExactDigest,"exact-legacy-numbered-text-v1",NumberedTextSelection:new("captures/"+sha+".json",sha,fp.ReadingCandidateDigest));
            var observed=PracticePdfSourceAttributionTests.UUID(1);var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",w,id,provider,tasks[0].SourceId,1,digest,observed,"reviewed-source-attribution-only-v1","ФИПИ","bank-zadach-fipi","https://bank-zadach.ru/task/"+observed,null,"A","B","captures/"+sha+".jsonl",sha,"source-attribution-only-reviewed",Attribution:p);
            // Production HTTP Load validates the pinned complete36 artifacts.
            // This synthetic already-loaded fixture tests the same executor's
            // plan/apply duplicate recheck without any production admission hook.
            var row=new PracticeBankMetadataBackfill.Entry(id,provider,tasks[0].SourceId,1,digest,[new("bank-zadach-fipi","ФИПИ","evidence/"+sha+".json",sha)]);
            var input=new PracticeBankMetadataBackfill.Loaded(new(1,w,"qa-numbered-text-reading",[row]),new string('a',64),new(){{id,[e]}});
            var plan=await PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct);Assert.Single(plan.Changes);
            // Other exam/number, single joined block. Reading still identical.
            var duplicate=JsonSerializer.Serialize(new[]{new{type="text",text=string.Join(" ",parts)}},json);
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskRevisions\" SET statement=CAST({duplicate} AS jsonb) WHERE workspace_id={w} AND task_id={second} AND revision=1",ct);
            var failure=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct));Assert.Contains("ATTRIBUTION_NUMBERED_TEXT_AMBIGUOUS_CURRENT",failure.Message);
            Assert.Equal(0,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND revision=2").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND task_id={id} AND revision=1 AND bank_id='bank-not-verified'").SingleAsync(ct));
        }
        finally{root.Delete(true);}
    }
}
