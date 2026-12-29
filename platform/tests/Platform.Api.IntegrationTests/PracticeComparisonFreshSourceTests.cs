using TestingHosting.Platform.Practice;
using System.Text.Json;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeComparisonFreshSourceTests
{
    private const string Final="В ответе запишите номера выбранных утверждений без пробелов, запятых и других дополнительных символов.";
    private static string Stem(string pre)=>pre+" 1) Первый. 2) Второй. 3) Третий. 4) Четвёртый. "+Final;
    [Fact]
    public void ComparisonFreshSixNativeBlocksAndOnlyOneDegreeAdapter()
    {
        var source=Stem("Выберите утверждения.");var expected=new[]{"Выберите утверждения.","1) Первый.","2) Второй.","3) Третий.","4) Четвёртый.",Final};
        Assert.Equal(expected,PracticeBankMetadataBackfill.RenderComparisonFresh(1,source,source));
        Assert.Null(PracticeBankMetadataBackfill.RenderComparisonFresh(20,source,source));
        var pdf=Stem("Температуры 3◦ С, 4◦ С и 3◦ С.");var visible=pdf.Replace("◦ С","°С",StringComparison.Ordinal);var parts=PracticeBankMetadataBackfill.RenderComparisonFresh(30,pdf,visible);
        Assert.NotNull(parts);Assert.Equal("Температуры 3◦С, 4◦С и 3◦С.",parts[0]);
        Assert.Null(PracticeBankMetadataBackfill.RenderComparisonFresh(29,pdf,visible));
        Assert.Null(PracticeBankMetadataBackfill.RenderComparisonFresh(30,pdf,visible.Replace("3°С","5°С",StringComparison.Ordinal)));
        Assert.Null(PracticeBankMetadataBackfill.RenderComparisonFresh(30,Stem("Температура 3◦ С."),Stem("Температура 3°С.")));
        Assert.Null(PracticeBankMetadataBackfill.RenderComparisonFresh(1,source,source.Replace("Второй","Другой",StringComparison.Ordinal)));
    }
    [Fact]
    public void ComparisonFreshRejectsMalformedNativeLayout()
    {
        var parts=PracticeBankMetadataBackfill.RenderComparisonFresh(1,Stem("Выбор."),Stem("Выбор."))!;
        static bool Check(object[] b){using var d=JsonDocument.Parse(JsonSerializer.Serialize(b));return PracticeBankMetadataBackfill.ValidComparisonFreshBlocks(d.RootElement);}
        var blocks=parts.Select(x=>(object)new{type="text",text=x}).ToArray();Assert.True(Check(blocks));
        Assert.False(Check(blocks[..5]));Assert.False(Check([..blocks[..1],blocks[2],blocks[1],..blocks[3..]]));Assert.False(Check([..blocks[..5],new{type="text",text=Final,alt="x"}]));
        Assert.False(Check([..blocks[..5],new{type="math",latex="x",display=true}]));
    }
    private static (PracticeBankMetadataBackfill.Entry row,PracticeBankMetadataBackfill.Evidence e,PracticeBankMetadataBackfill.PdfAttributionProof p) Reviewed()
    {
        const string pdf="5d285e5020767c76b84d92a95f8ed0c460e370e568c0e4d68d99869d7bd4e7ec",raw="fb8c8edca3d3759980521027b895ac72b5be15181f7e87663506197e05ecaef1",map="0bb3966aba748ebd07f7c86ea96d90d1cb7881d5027241adcf2ecea5b886e7cc",witness="3d727772bc492891c682861e34c0cfdd18d62b992a3d62fc207085f9fd388f5d",selection="ed2635c529a8839baa8ae52a2d0a71e121cbc45e81deacd2baa8cc0b84697801",freshRows="c107509c9267ef3dd13a8c8cc39a4bdd0b71c3214b8a403fce7cbc8dab67c4c7",freshCompact="8ca0289b75e2201ed3ec651a1c92f67801ef8fd7c4acd84b8da86778f4e89cc9",freshBadge="0619cd6cf937f0ad30cd600d2d10949c424d96a4afb92499a3c74a669104ff8a";
        var d=new string('a',64);var sel=new PracticeBankMetadataBackfill.ComparisonFreshSelectionProof("captures/"+selection+".json",selection,"captures/"+map+".tsv",map,"captures/"+freshRows+".json",freshRows,"captures/"+freshCompact+".json",freshCompact,"captures/"+freshBadge+".json",freshBadge,d,"2026-12-29T22:25:09.080Z","2026-12-29T22:25:26.218Z",false,false,false,true,true);
        var p=new PracticeBankMetadataBackfill.PdfAttributionProof(pdf,1,"pdfs/"+pdf+".pdf",pdf,1,31,"captures/"+witness+".json",witness,"https://bank-zadach.ru/tasks/3e32511d-2e90-454b-969a-a7c96181e5df","2026-12-29T17:28:56.166Z","ЕГЭ (базовый уровень)","Математика",8,"Анализ утверждений","Сравнение и упорядочивание величин",d,"exact-original-comparison-fresh-corroboration-v1",ComparisonFreshSelection:sel);
        var row=new PracticeBankMetadataBackfill.Entry(Guid.NewGuid(),"bank-zadach-pdf","pdf:"+pdf+":1",1,d,[]);var observed=Guid.NewGuid().ToString("D");var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",Guid.NewGuid(),row.TaskId,row.Provider,row.SourceId,1,d,observed,"reviewed-source-attribution-only-v1","ФИПИ","bank-zadach-fipi","https://bank-zadach.ru/task/"+observed,null,"A","B","captures/"+raw+".jsonl",raw,"source-attribution-only-reviewed",Attribution:p);return(row,e,p);
    }
    [Fact]
    public void ComparisonFreshRequiresAllExplicitClaimsAndExactAtomicSelection()
    {
        var (_,e,p)=Reviewed();Assert.True(PracticeBankMetadataBackfill.ComparisonFreshScopeIsReviewed(p,e));var m=p.ComparisonFreshSelection!;
        Assert.False(PracticeBankMetadataBackfill.ComparisonFreshScopeIsReviewed(p with{HistoricalOrdinal=20,SourcePdfOrdinal=20},e));
        Assert.False(PracticeBankMetadataBackfill.ComparisonFreshScopeIsReviewed(p with{ObservationFile="captures/fake.json"},e));
        Assert.False(PracticeBankMetadataBackfill.ComparisonFreshScopeIsReviewed(p with{ComparisonFreshSelection=m with{OriginalSeparateReceiptRetained=true}},e));
        Assert.False(PracticeBankMetadataBackfill.ComparisonFreshScopeIsReviewed(p with{ComparisonFreshSelection=m with{OriginalSeparateReceiptRetained=null}},e));
        Assert.False(PracticeBankMetadataBackfill.ComparisonFreshScopeIsReviewed(p with{ComparisonFreshSelection=m with{FreshObservationReexportedPdf=true}},e));
        Assert.False(PracticeBankMetadataBackfill.ComparisonFreshScopeIsReviewed(p with{ComparisonFreshSelection=m with{FreshRawTexBytesRetained=true}},e));
        Assert.False(PracticeBankMetadataBackfill.ComparisonFreshScopeIsReviewed(p with{ComparisonFreshSelection=m with{FreshObservationVerified=false}},e));
        Assert.False(PracticeBankMetadataBackfill.ComparisonFreshScopeIsReviewed(p with{ComparisonFreshSelection=m with{FullSourceCorpusObservedByFreshCapture=null}},e));
        Assert.False(PracticeBankMetadataBackfill.ComparisonFreshScopeIsReviewed(p with{ComparisonFreshSelection=m with{FreshObservedEndUtc="2026-12-29T22:25:26.219Z"}},e));
        var entries=Enumerable.Range(1,31).Where(n=>n!=20).Select(n=>e with{Attribution=p with{HistoricalOrdinal=n,SourcePdfOrdinal=n}}).ToArray();PracticeBankMetadataBackfill.RequireComparisonFreshBatch(entries,30);
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireComparisonFreshBatch(entries[..29],29));Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireComparisonFreshBatch(entries[..29].Append(entries[0]).ToArray(),30));
    }
    [Fact]
    public void ComparisonFreshCasAndBrowserCompactLiteralUnicode()
    {
        var (row,e,p)=Reviewed();var x=new PracticeBankMetadataBackfill.ComparisonFreshSelected(1,row.TaskId,row.SourceId,row.ExpectedRevision,row.ExpectedDigest,e.ObservedSourceId!,e.SourceRef!,1,new string('d',64),new string('e',64),e.RawLabel,p.StatementExactDigest,p.ComparisonFreshSelection!.ReadingCandidateDigest);
        Assert.True(PracticeBankMetadataBackfill.ComparisonFreshSelectionMatches(row,e,x));Assert.False(PracticeBankMetadataBackfill.ComparisonFreshSelectionMatches(row with{ExpectedRevision=2},e,x));Assert.False(PracticeBankMetadataBackfill.ComparisonFreshSelectionMatches(row,e,x with{ReadingCandidateDigest=new string('b',64)}));
        var bytes=PracticeBankMetadataBackfill.ComparisonFreshCompactBytes([["1","uuid","ФИПИ","Текст — 2×3.",null]]);Assert.Equal((41,"5ee85291"),PracticeBankMetadataBackfill.ComparisonFreshFingerprint(bytes));
    }
}
