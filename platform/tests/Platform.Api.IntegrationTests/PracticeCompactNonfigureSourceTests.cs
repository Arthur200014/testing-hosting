using TestingHosting.Platform.Practice;
using System.Text.Json;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeCompactNonfigureSourceTests
{
    private static (PracticeBankMetadataBackfill.Entry row,PracticeBankMetadataBackfill.Evidence e,PracticeBankMetadataBackfill.PdfAttributionProof p) Reviewed()
    {
        const string pdf="005793cbb6ed2ada8dc58be94c464550b1d2fa4041b0cbd02a63a467997a2e68",raw="b73a43b5af325195717b35149f728d9bc990491c860902125b2834551db7ca96",map="d914e7ec4adcf12ac2dd6f13dd996653070f1ad404c9f7ccc393cda59c2417da",decoded="81defda32a22b492eb316f737fddc9cae2c848b4082b6f2232423dc27930914d",witness="14b02ffc0f70fa7c103c8ca82a29021a9ba697da317e94a78acdb3e5d5ac33a3",selection="6d01888c576eed90391535d51abc4a7f1099b04ff9de220600753a7fff7abf6f";
        var digest=new string('a',64);var sel=new PracticeBankMetadataBackfill.CompactNonfigureSelectionProof("captures/"+selection+".json",selection,"captures/"+map+".b64",map,decoded,digest,false,false);
        var p=new PracticeBankMetadataBackfill.PdfAttributionProof(pdf,33,"pdfs/"+pdf+".pdf",pdf,33,108,"captures/"+witness+".json",witness,"https://bank-zadach.ru/tasks/49ac5573-4a1a-4752-bb66-63793fdd8df4","2026-12-29T17:34:20.998Z","ЕГЭ (базовый уровень)","Математика",21,"Задачи на смекалку","Геометрические задачи и разбиения",digest,"exact-original-compact-nonfigure-subset-v1",CompactNonfigureSelection:sel);
        var row=new PracticeBankMetadataBackfill.Entry(Guid.NewGuid(),"bank-zadach-pdf","pdf:"+pdf+":33",1,digest,[]);var observed=Guid.NewGuid().ToString("D");
        var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",Guid.NewGuid(),row.TaskId,row.Provider,row.SourceId,1,digest,observed,"reviewed-source-attribution-only-v1","ФИПИ","bank-zadach-fipi","https://bank-zadach.ru/task/"+observed,null,"A","B","captures/"+raw+".jsonl",raw,"source-attribution-only-reviewed",Attribution:p);return(row,e,p);
    }
    [Fact]
    public void CompactNonfigureSubsetRequiresExplicitFalseClaimsAndRejectsHeldOrdinals()
    {
        var (_,e,p)=Reviewed();Assert.True(PracticeBankMetadataBackfill.CompactNonfigureScopeIsReviewed(p,e));
        Assert.True(PracticeBankMetadataBackfill.CompactNonfigureScopeIsReviewed(p,e with{RawLabel="Профиматика",BankId="bank-zadach-profimatika"}));
        Assert.False(PracticeBankMetadataBackfill.CompactNonfigureScopeIsReviewed(p with{HistoricalOrdinal=32,SourcePdfOrdinal=32},e));
        Assert.False(PracticeBankMetadataBackfill.CompactNonfigureScopeIsReviewed(p with{SourceCount=76},e));
        Assert.False(PracticeBankMetadataBackfill.CompactNonfigureScopeIsReviewed(p with{ObservationFile="captures/guessed.json"},e));
        var m=p.CompactNonfigureSelection!;
        Assert.False(PracticeBankMetadataBackfill.CompactNonfigureScopeIsReviewed(p with{CompactNonfigureSelection=m with{OriginalSeparateReceiptRetained=true}},e));
        Assert.False(PracticeBankMetadataBackfill.CompactNonfigureScopeIsReviewed(p with{CompactNonfigureSelection=m with{OriginalSeparateReceiptRetained=null}},e));
        Assert.False(PracticeBankMetadataBackfill.CompactNonfigureScopeIsReviewed(p with{CompactNonfigureSelection=m with{FullSourceCorpusObservedByThisMap=true}},e));
        Assert.False(PracticeBankMetadataBackfill.CompactNonfigureScopeIsReviewed(p with{CompactNonfigureSelection=m with{FullSourceCorpusObservedByThisMap=null}},e));
        Assert.False(PracticeBankMetadataBackfill.CompactNonfigureScopeIsReviewed(p with{CompactNonfigureSelection=m with{CompactMapSha256=new string('b',64)}},e));
    }
    [Fact]
    public void CompactNonfigureRequiresAtomic76AndNeverFigureScope()
    {
        var (_,e,p)=Reviewed();var entries=Enumerable.Range(33,76).Select(n=>e with{Attribution=p with{HistoricalOrdinal=n,SourcePdfOrdinal=n}}).ToArray();
        PracticeBankMetadataBackfill.RequireCompactNonfigureBatch(entries,76);
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireCompactNonfigureBatch(entries[..75],75));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireCompactNonfigureBatch(entries[..75].Append(entries[0]).ToArray(),76));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireCompactNonfigureBatch(entries[..75].Append(e with{Attribution=p with{HistoricalOrdinal=32,SourcePdfOrdinal=32}}).ToArray(),76));
    }
    [Fact]
    public void CompactNonfigureSelectedBindsExactCurrentCasAndObservedIdentity()
    {
        var (row,e,p)=Reviewed();var x=new PracticeBankMetadataBackfill.CompactNonfigureSelected(33,row.TaskId,row.SourceId,row.ExpectedRevision,row.ExpectedDigest,e.ObservedSourceId!,e.SourceRef!,1,new string('d',64),new string('e',64),e.RawLabel,p.StatementExactDigest,p.CompactNonfigureSelection!.ReadingCandidateDigest);
        Assert.True(PracticeBankMetadataBackfill.CompactNonfigureSelectionMatches(row,e,x));
        Assert.False(PracticeBankMetadataBackfill.CompactNonfigureSelectionMatches(row with{ExpectedRevision=2},e,x));
        Assert.False(PracticeBankMetadataBackfill.CompactNonfigureSelectionMatches(row with{ExpectedDigest=new string('b',64)},e,x));
        Assert.False(PracticeBankMetadataBackfill.CompactNonfigureSelectionMatches(row,e with{RawLabel="Профиматика"},x));
        Assert.False(PracticeBankMetadataBackfill.CompactNonfigureSelectionMatches(row,e,x with{ReadingCandidateDigest=new string('b',64)}));
    }
    [Fact]
    public void CompactNonfigureRejectsAnyRepairsOrSubstitutedMapAndNativeMedia()
    {
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.DecodeCompactNonfigureMap(new byte[5070]));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.DecodeCompactNonfigureMap(new byte[3800]));
        static bool Check(string s){using var d=JsonDocument.Parse(s);return PracticeBankMetadataBackfill.ValidCompactNonfigureBlocks(d.RootElement);}
        Assert.True(Check("""[{"type":"text","text":"Текст — 2×3."}]"""));
        Assert.False(Check("""[{"type":"text","text":"Текст"},{"type":"image","assetId":"x"}]"""));
        Assert.False(Check("""[{"type":"text","text":"Текст","alt":"подпись"}]"""));
        Assert.False(Check("""[{"type":"text","text":"Текст $x$"}]"""));
        Assert.False(Check("""[{"type":"text","text":"Текст  пробел"}]"""));
    }
    [Fact]
    public void CompactNonfigureBrowserCompactJsonUsesLiteralUnicodeAndNull()
    {
        var result=PracticeBankMetadataBackfill.CompactNonfigureFingerprint(new string?[][]{["1","uuid","ФИПИ","Текст — 2×3.",null]});
        Assert.Equal((41,"5ee85291"),result);
    }
}
