using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeBase19ConstructTextSourceTests
{
    [Fact]
    public void ConstructTextSourceOnlyExactIsolatedIntegerWrappers()
    {
        Assert.Equal("Из цифр 1 и 3.",PracticeBankMetadataBackfill.RenderConstructText("Из цифр $1$ и $3$."));
        foreach(var x in new[]{"x$12$","$12$кг","_$12$","$12$\u0301","$x$","$1{,}25$",@"$15\%$",@"$\frac{1}{2}$","$1$$2$","$12","$ 12$","A  B"})
            Assert.Null(PracticeBankMetadataBackfill.RenderConstructText(x));
        static JsonElement B(string v)=>JsonSerializer.SerializeToElement(new[]{new{type="text",text=v}});
        Assert.True(PracticeBankMetadataBackfill.ValidConstructTextBlocks(B("Из цифр 1 и 3.")));
        Assert.False(PracticeBankMetadataBackfill.ValidConstructTextBlocks(B("Из цифр $1$ и $3$.")));
        Assert.False(PracticeBankMetadataBackfill.ValidConstructTextBlocks(JsonSerializer.SerializeToElement(new[]{new{type="text",text="Текст",alt="private"}})));
    }
    private static (PracticeBankMetadataBackfill.Entry row,PracticeBankMetadataBackfill.Evidence e,PracticeBankMetadataBackfill.PdfAttributionProof p) Reviewed()
    {
        const string pdf="906c350dd2c32b97268aecfa430ffe83635d7b5d561266ef0b49bff39e7c4f38",raw="182f835d261f846dc302dd3740a9de28735f4c0909e6cf38566d2fdd704d8100",witness="b27da90daeba270e5bf8b6bf787a337282dbe9ccda9c68423cb4b64a826ac867",sel="6373694fa88f7a39b3ce9627c6f640fa49066c4fce8e6af78526e5a161d41485";
        var digest=new string('a',64);
        var p=new PracticeBankMetadataBackfill.PdfAttributionProof(pdf,11,"pdfs/"+pdf+".pdf",pdf,11,40,"captures/"+witness+".json",witness,"https://bank-zadach.ru/tasks/c6477e29-f5ee-4327-8f0a-7dd6c41badd6","2026-12-29T02:23:59.839Z","ЕГЭ (базовый уровень)","Математика",19,"Числа и их свойства","Конструирование числа из заданных цифр",digest,"exact-reviewed-legacy-construct-text-v1",ConstructTextSelection:new("captures/"+sel+".json",sel,digest,false));
        var row=new PracticeBankMetadataBackfill.Entry(Guid.NewGuid(),"bank-zadach-pdf","pdf:"+pdf+":11",1,digest,[]);var observed=Guid.NewGuid().ToString("D");
        var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",Guid.NewGuid(),row.TaskId,row.Provider,row.SourceId,1,digest,observed,"reviewed-source-attribution-only-v1","ФИПИ","bank-zadach-fipi","https://bank-zadach.ru/task/"+observed,null,"A","B","captures/"+raw+".jsonl",raw,"source-attribution-only-reviewed",Attribution:p);return(row,e,p);
    }
    [Fact]
    public void ConstructTextFull40CorpusExactly22SelectedAndNoDetachedReceipt()
    {
        var (_,e,p)=Reviewed();Assert.True(PracticeBankMetadataBackfill.ConstructTextScopeIsReviewed(p,e));
        foreach(var n in Enumerable.Range(1,10).Concat(Enumerable.Range(22,8)))
            Assert.False(PracticeBankMetadataBackfill.ConstructTextScopeIsReviewed(p with{HistoricalOrdinal=n,SourcePdfOrdinal=n},e));
        Assert.False(PracticeBankMetadataBackfill.ConstructTextScopeIsReviewed(p with{SourceCount=22},e));
        Assert.False(PracticeBankMetadataBackfill.ConstructTextScopeIsReviewed(p with{ConstructTextSelection=p.ConstructTextSelection! with{OriginalSeparateReceiptRetained=true}},e));
        Assert.False(PracticeBankMetadataBackfill.ConstructTextScopeIsReviewed(p with{ConstructTextSelection=p.ConstructTextSelection! with{OriginalSeparateReceiptRetained=null}},e));
        Assert.False(PracticeBankMetadataBackfill.ConstructTextScopeIsReviewed(p with{ObservationSha256=new string('b',64)},e));
        Assert.False(PracticeBankMetadataBackfill.ConstructTextScopeIsReviewed(p with{CapturedUtc="2026-12-29T02:23:59Z"},e));
        Assert.False(PracticeBankMetadataBackfill.ConstructTextScopeIsReviewed(p,e with{CaptureSha256=new string('b',64)}));
        Assert.False(PracticeBankMetadataBackfill.ConstructTextScopeIsReviewed(p,e with{RawLabel="Профиматика",BankId="bank-zadach-profimatika"}));
        var all=Enumerable.Range(11,11).Concat(Enumerable.Range(30,11)).Select(n=>e with{Attribution=p with{HistoricalOrdinal=n,SourcePdfOrdinal=n}}).ToArray();
        PracticeBankMetadataBackfill.RequireConstructTextBatch(all,22);
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireConstructTextBatch(all[..21],21));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireConstructTextBatch(all[..21].Append(all[0]).ToArray(),22));
    }
    [Fact]
    public void ConstructTextSelectedBindsExactCurrentCasAndObservedUuidHref()
    {
        var (row,e,p)=Reviewed();
        var x=new PracticeBankMetadataBackfill.ConstructTextSelected(row.TaskId,11,e.ObservedSourceId!,e.RawLabel,p.StatementExactDigest,p.ConstructTextSelection!.ReadingCandidateDigest,new string('d',64),5,row.SourceId,row.ExpectedRevision,row.ExpectedDigest);
        Assert.True(PracticeBankMetadataBackfill.ConstructTextSelectionMatches(row,e,x));
        Assert.False(PracticeBankMetadataBackfill.ConstructTextSelectionMatches(row with{ExpectedRevision=2},e,x));
        Assert.False(PracticeBankMetadataBackfill.ConstructTextSelectionMatches(row with{ExpectedDigest=new string('b',64)},e,x));
        Assert.False(PracticeBankMetadataBackfill.ConstructTextSelectionMatches(row,e with{SourceRef="https://bank-zadach.ru/task/other"},x));
        Assert.False(PracticeBankMetadataBackfill.ConstructTextSelectionMatches(row,e with{ObservedSourceId=Guid.NewGuid().ToString("D")},x));
        Assert.False(PracticeBankMetadataBackfill.ConstructTextSelectionMatches(row,e,x with{ReadingCandidateDigest=new string('b',64)}));
    }
}
