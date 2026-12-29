using TestingHosting.Platform.Practice;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using System.Text.Json;
using TestingHosting.Platform.Persistence;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeMixedInlineSourceTests
{
    [Theory]
    [InlineData("Взяли $12$ предметов.","Взяли 12 предметов.")]
    [InlineData("Цена $1{,}25$ рубля.","Цена 1,25 рубля.")]
    [InlineData(@"Скидка $15\%$.","Скидка 15%.")]
    public void MixedInlineSourceOnlyObservedLiteralWrappers(string raw,string text)=>Assert.Equal(text,PracticeBankMetadataBackfill.RenderMixedInline(raw));
    [Theory]
    [InlineData("x$12$")]
    [InlineData("$12$кг")]
    [InlineData("_$12$")]
    [InlineData("$12$\u0301")]
    [InlineData("$x$")]
    [InlineData("$1.25$")]
    [InlineData(@"$\frac{1}{2}$")]
    [InlineData("$1$$2$")]
    [InlineData("$12")]
    [InlineData("$ 12$")]
    [InlineData("A  B")]
    [InlineData("A\tB")]
    [InlineData(@"Text\unknown")]
    public void MixedInlineSourceRejectsUnsupportedOrAmbiguousPresentation(string raw)=>Assert.Null(PracticeBankMetadataBackfill.RenderMixedInline(raw));
    private static (PracticeBankMetadataBackfill.Entry row,PracticeBankMetadataBackfill.Evidence e,PracticeBankMetadataBackfill.PdfAttributionProof p) ReviewedNatural()
    {
        const string pdf="eb5f4d450c66491da46838653518b768c5587c02b3bb04430faaed9818574b15",raw="fceecdf7f3cb71019ba4e925c95c97f76e726cdc9d19fb1f7acb8254696f0193",receipt="f3cf6f0849708dc84a90fe6b1d300897d8b56d83ef3d3f78eb320f1c2e0680f1",witness="a70d5bbd94ac436794bcb6cf92a2ee9ce7dff32d6341fde0f1e7a0715f818adc",selection="aee377186122a4984d6b032b731c318c5743e37c2f6dfed0e9599b72f91e8892";
        var digest=new string('a',64);var mixed=new PracticeBankMetadataBackfill.MixedInlineSelectionProof("captures/"+selection+".json",selection,digest);
        var p=new PracticeBankMetadataBackfill.PdfAttributionProof(pdf,1,"pdfs/"+pdf+".pdf",pdf,1,69,"captures/"+witness+".json",witness,"https://bank-zadach.ru/tasks/d2d29eca-7b65-491b-81ed-b00f91e9df51","2026-12-29T02:08:16.732Z","ЕГЭ (базовый уровень)","Математика",21,"Задачи на смекалку","Натуральные числа и нумерация",digest,"exact-reviewed-mixed-inline-original-v1","captures/"+receipt+".json",receipt,MixedInlineSelection:mixed);
        var row=new PracticeBankMetadataBackfill.Entry(Guid.NewGuid(),"bank-zadach-pdf","pdf:"+pdf+":1",1,digest,[]);var observed=Guid.NewGuid().ToString("D");
        var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",Guid.NewGuid(),row.TaskId,row.Provider,row.SourceId,1,digest,observed,"reviewed-source-attribution-only-v1","Профиматика","bank-zadach-profimatika","https://bank-zadach.ru/task/"+observed,null,"A","B","captures/"+raw+".jsonl",raw,"source-attribution-only-reviewed",Attribution:p);
        return(row,e,p);
    }
    [Fact]
    public void MixedInlineSourceRequiresExactReviewedScopeAndWholeSelection()
    {
        var (_,e,p)=ReviewedNatural();Assert.True(PracticeBankMetadataBackfill.MixedInlineScopeIsReviewed(p,e));
        Assert.True(PracticeBankMetadataBackfill.MixedInlineScopeIsReviewed(p,e with{RawLabel="ФИПИ",BankId="bank-zadach-fipi"}));
        Assert.False(PracticeBankMetadataBackfill.MixedInlineScopeIsReviewed(p,e with{RawLabel="Другие источники"}));
        Assert.False(PracticeBankMetadataBackfill.MixedInlineScopeIsReviewed(p,e with{BankId="profimatika"}));
        Assert.False(PracticeBankMetadataBackfill.MixedInlineScopeIsReviewed(p with{SourceCount=68},e));
        Assert.False(PracticeBankMetadataBackfill.MixedInlineScopeIsReviewed(p with{Number=20},e));
        Assert.False(PracticeBankMetadataBackfill.MixedInlineScopeIsReviewed(p with{ObservationSha256=new string('b',64)},e));
        Assert.False(PracticeBankMetadataBackfill.MixedInlineScopeIsReviewed(p with{HistoricalPdfSha256=new string('b',64)},e));
        Assert.False(PracticeBankMetadataBackfill.MixedInlineScopeIsReviewed(p with{MixedInlineSelection=null},e));
        Assert.False(PracticeBankMetadataBackfill.MixedInlineScopeIsReviewed(p with{MixedInlineSelection=p.MixedInlineSelection! with{SelectionSha256=new string('b',64)}},e));
        var entries=Enumerable.Range(1,52).Select(n=>e with{Attribution=p with{HistoricalOrdinal=n,SourcePdfOrdinal=n}}).ToArray();
        PracticeBankMetadataBackfill.RequireMixedInlineBatch(entries,52);
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireMixedInlineBatch(entries[..51],51));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireMixedInlineBatch(entries[..51].Append(entries[0]).ToArray(),52));
    }
    [Fact]
    public void MixedInlineSourceSelectedReviewBindsExactCurrentCasAndObservedIdentity()
    {
        var (row,e,p)=ReviewedNatural();var x=new PracticeBankMetadataBackfill.MixedInlineSelected(row.TaskId,1,e.ObservedSourceId!,e.RawLabel,p.StatementExactDigest,p.MixedInlineSelection!.ReadingCandidateDigest,new string('d',64),5,row.SourceId,row.ExpectedRevision,row.ExpectedDigest);
        Assert.True(PracticeBankMetadataBackfill.MixedInlineSelectionMatches(row,e,x));
        Assert.False(PracticeBankMetadataBackfill.MixedInlineSelectionMatches(row with{ExpectedRevision=2},e,x));
        Assert.False(PracticeBankMetadataBackfill.MixedInlineSelectionMatches(row with{ExpectedDigest=new string('e',64)},e,x));
        Assert.False(PracticeBankMetadataBackfill.MixedInlineSelectionMatches(row with{SourceId=row.SourceId+"0"},e,x));
        Assert.False(PracticeBankMetadataBackfill.MixedInlineSelectionMatches(row,e with{ObservedSourceId=Guid.NewGuid().ToString("D")},x));
        Assert.False(PracticeBankMetadataBackfill.MixedInlineSelectionMatches(row,e with{RawLabel="ФИПИ"},x));
        Assert.False(PracticeBankMetadataBackfill.MixedInlineSelectionMatches(row,e with{Attribution=p with{StatementExactDigest=new string('e',64)}},x));
        Assert.False(PracticeBankMetadataBackfill.MixedInlineSelectionMatches(row,e with{Attribution=p with{MixedInlineSelection=p.MixedInlineSelection! with{ReadingCandidateDigest=new string('e',64)}}},x));
    }
}

public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaMixedInlineReadingDuplicateAfterPlanRejectsAtomicApply()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var life=new CancellationTokenSource(TimeSpan.FromMinutes(3));var ct=life.Token;
        await ResetAsync(factory);var owner=await SeedAsync(factory,"qa-mixed-inline-reading","qa-mixed-inline-reading@example.invalid","owner");
        var w=owner.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-mixed-inline-reading-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();var json=PracticePdfSourceAttributionTests.Json;
            const string text="Synthetic shared prose condition.";
            var provider=PracticePdfSourceAttributionTests.Provider;var page=PracticePdfSourceAttributionTests.Page;
            var tasks=Enumerable.Range(1,2).Select(n=>new PracticeImportTask(PracticePdfSourceAttributionTests.Source(n),page,n==1?"ЕГЭ (базовый уровень)":"ОГЭ","Математика",n==1?21:10,"QA","",null,null,
                [new("bank-not-verified","Банк не установлен (PDF)",page,null)],[new("text",n==1?text:"Synthetic different prose condition.",null,null,null,null)],new("exact",["SYNTHETIC_ANSWER"],null),
                [new("Synthetic",[new("text","Synthetic solution",null,null,null,null)])],null,null,null,new(PracticePdfSourceAttributionTests.HistoricalSha,n,"human-reviewed"))).ToArray();
            var path=Path.Combine(root.FullName,"import.json");await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(new PracticeImportManifest(1,new(provider,"qa-mixed-inline-reading"),tasks,[],[],[],null,null),json),ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},'bank-zadach-fipi','ФИПИ')",ct);
            var id=PracticeImport.StableId(w,provider,"task",tasks[0].SourceId);var second=PracticeImport.StableId(w,provider,"task",tasks[1].SourceId);
            var digest=await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=1").SingleAsync(ct);
            var statement=JsonSerializer.SerializeToElement(new[]{new{type="text",text}},json);var fp=PracticeAliasFingerprintV1.Statement(statement);var sha=PracticePdfSourceAttributionTests.SourceSha;
            var p=new PracticeBankMetadataBackfill.PdfAttributionProof(sha,1,"pdfs/"+sha+".pdf",sha,1,1,"captures/"+sha+".json",sha,page,"2026-12-29T00:00:00Z","ЕГЭ (базовый уровень)","Математика",21,"QA","",fp.StatementExactDigest,"exact-reviewed-mixed-inline-original-v1","captures/"+sha+".json",sha,MixedInlineSelection:new("captures/"+sha+".json",sha,fp.ReadingCandidateDigest));
            var observed=PracticePdfSourceAttributionTests.UUID(1);
            var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",w,id,provider,tasks[0].SourceId,1,digest,observed,"reviewed-source-attribution-only-v1","ФИПИ","bank-zadach-fipi","https://bank-zadach.ru/task/"+observed,null,"A","B","captures/"+sha+".jsonl",sha,"source-attribution-only-reviewed",Attribution:p);
            // Exercise the same plan/apply executor with a synthetic already
            // loaded fixture. Production HTTP always requires the separately
            // pinned full source corpus and selection before entering Execute.
            var row=new PracticeBankMetadataBackfill.Entry(id,provider,tasks[0].SourceId,1,digest,[new("bank-zadach-fipi","ФИПИ","evidence/"+sha+".json",sha)]);
            var input=new PracticeBankMetadataBackfill.Loaded(new(1,w,"qa-mixed-inline-reading",[row]),new string('a',64),new(){{id,[e]}});
            var plan=await PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct);Assert.Single(plan.Changes);
            // Different exam/number and JSON block structure; same normalized
            // reading. Target revision/digest and reviewed source are unchanged.
            var duplicate=JsonSerializer.Serialize(new[]{new{type="text",text="Synthetic shared"},new{type="text",text="prose condition."}},json);
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskRevisions\" SET statement=CAST({duplicate} AS jsonb) WHERE workspace_id={w} AND task_id={second} AND revision=1",ct);
            var failure=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct));
            Assert.Contains("ATTRIBUTION_MIXED_INLINE_AMBIGUOUS_CURRENT",failure.Message);
            Assert.Equal(0,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND revision=2").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND task_id={id} AND revision=1 AND bank_id='bank-not-verified'").SingleAsync(ct));
        }
        finally{root.Delete(true);}
    }
}
