using TestingHosting.Platform.Practice;
using System.Text.Json;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeReviewedSourceDescriptorTests
{
    internal static PracticeBankMetadataBackfill.PdfAttributionProof Units(string exact,string reading)
    {
        const string pdf="be27c72333ddd6cc3ebc1a2fb0bb54b5d10369a86c3cca967138bafa4636f15d",receipt="19b0df0ce1def3a82c3bb4f2cfef5cb17f09b44f3d34f046712d4b87641d3930",witness="d450d7f242ffd55a5f274cf8315d5a8b775b4bd6e1fd79440389bd95d64da9c7",selection="5414a37c573b6c753fcc6c69c47cbce743e7dc5e04313b971ae7b2342f3af007";
        return new(pdf,1,"pdfs/"+pdf+".pdf",pdf,1,67,"captures/"+witness+".json",witness,"https://bank-zadach.ru/tasks/f6f26a42-c499-4e00-8d08-3580dc314dd0","2026-12-29T01:23:34.390Z","ЕГЭ (базовый уровень)","Математика",1,"Простейшие текстовые задачи","Перевод единиц измерения",exact,"exact-reviewed-source-descriptor-v1","captures/"+receipt+".json",receipt,ReviewedDescriptorSelection:new("captures/"+selection+".json",selection,reading));
    }
    internal static PracticeBankMetadataBackfill.Evidence UnitEvidence(Guid w,Guid id,string digest,PracticeBankMetadataBackfill.PdfAttributionProof p)
    {
        const string raw="a86ead57ceca48f8801b48d0d8e6e7a82b0d60c654ce854381d9d51e84141e0d";var uid=Guid.NewGuid().ToString("D");
        return new("exact-pdf-source-attribution-v1",w,id,"bank-zadach-pdf","pdf:"+p.SourcePdfSha256+":"+p.HistoricalOrdinal,1,digest,uid,"reviewed-source-attribution-only-v1","ФИПИ","bank-zadach-fipi","https://bank-zadach.ru/task/"+uid,null,"A","B","captures/"+raw+".jsonl",raw,"source-attribution-only-reviewed",Attribution:p);
    }
    internal static PracticeBankMetadataBackfill.Evidence Prior(PracticeBankMetadataBackfill.Evidence e)
    {
        const string old="14fcc7cb1af00ef55a1ce537bd8ec1bdd20a30a57b2bbaf51943189f7b100535";
        return e with{Attribution=e.Attribution! with{CorpusMode="homogeneous-text-v1",WitnessSha256=old,WitnessFile="captures/"+old+".json",ReviewedDescriptorSelection=null},ObservedSourceId=null};
    }
    [Fact]
    public void ReviewedDescriptorPriorReceiptMatchesOnlyPinnedLegacyCorpus()
    {
        var p=Units(new string('a',64),new string('b',64));var e=UnitEvidence(Guid.NewGuid(),Guid.NewGuid(),new string('c',64),p);Assert.True(PracticeBankMetadataBackfill.ReviewedDescriptorScopeIsReviewed(p,e));
        Assert.Equal(PracticeBankMetadataBackfill.AttributionCorpusDigest(Prior(e)),PracticeBankMetadataBackfill.DescriptorPriorCorpusDigest(e));
        Assert.NotEqual(PracticeBankMetadataBackfill.AttributionCorpusDigest(e),PracticeBankMetadataBackfill.DescriptorPriorCorpusDigest(e));
        var entries=Enumerable.Range(1,25).Select(n=>e with{Attribution=p with{HistoricalOrdinal=n,SourcePdfOrdinal=n}}).ToArray();PracticeBankMetadataBackfill.RequireReviewedDescriptorBatch(entries,25);
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireReviewedDescriptorBatch(entries[..24],24));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireReviewedDescriptorBatch(entries[..24].Append(entries[0]).ToArray(),25));
        Assert.False(PracticeBankMetadataBackfill.ReviewedDescriptorScopeIsReviewed(p with{HistoricalOrdinal=26,SourcePdfOrdinal=26},e));
        Assert.False(PracticeBankMetadataBackfill.ReviewedDescriptorScopeIsReviewed(p with{WitnessSha256=new string('d',64)},e));
        Assert.False(PracticeBankMetadataBackfill.ReviewedDescriptorScopeIsReviewed(p with{CompatibleCorpusMode="homogeneous-text-v1"},e));
        Assert.False(PracticeBankMetadataBackfill.ReviewedDescriptorScopeIsReviewed(p,e with{CaptureSha256=new string('d',64)}));
    }
    [Theory]
    [InlineData("Стоимость 12 345 рублей.","Стоимость 12345 рублей.")]
    [InlineData("Стоимость 1 234 567 рублей.","Стоимость 1234567 рублей.")]
    [InlineData("Число 12,345 678.","Число 12,345 678.")]
    [InlineData("Число 012 345.","Число 012 345.")]
    [InlineData("Число 12 34.","Число 12 34.")]
    [InlineData("Число 12 345,6.","Число 12 345,6.")]
    [InlineData("Число 12 345 678,6.","Число 12 345 678,6.")]
    [InlineData("Число 012 345 678 рублей.","Число 012 345 678 рублей.")]
    public void ReviewedDescriptorGroupingOnlyAsciiIntegerPresentation(string input,string output)=>Assert.Equal(output,PracticeBankMetadataBackfill.DescriptorGroupingKey(input));
    [Fact]
    public void ReviewedDescriptorFormulaOnlyClosedFamilies()
    {
        Assert.Equal(new[]{"Формула","V=abc","где a = 2."},PracticeBankMetadataBackfill.RenderDescriptorFormulaForTest("FormulaStereo","Формула$V = abc$где $a$ = $2$.",["Формула","V = abc","где a = 2."]));
        Assert.Equal(new[]{"Формула","C=6000+4100n","где n = 2."},PracticeBankMetadataBackfill.RenderDescriptorFormulaForTest("FormulaCost","Формула$C = 6000 + 4100n$где $n$ = $2$.",["Формула","C = 6000 + 4100n","где n = 2."]));
        Assert.Equal(new[]{"Формула","s=nl","где l = 50 см."},PracticeBankMetadataBackfill.RenderDescriptorFormulaForTest("FormulaDistance",@"Формула$s = nl$где $l = 50\ \text{см}$.",["Формула","s = nl","где l = 50 см."]));
        Assert.Null(PracticeBankMetadataBackfill.RenderDescriptorFormulaForTest("FormulaDistance",@"Формула$s = nl$где $l = 50\ \text{м}$.",["Формула","s = nl","где l = 50 м."]));
        Assert.Null(PracticeBankMetadataBackfill.RenderDescriptorFormulaForTest("FormulaStereo","Формула$V = abc$где $a_1$.",["Формула","V = abc","где a1."]));
        Assert.Null(PracticeBankMetadataBackfill.RenderDescriptorFormulaForTest("FormulaStereo","Формула$V = ab$где $a$.",["Формула","V = ab","где a."]));
        Assert.Null(PracticeBankMetadataBackfill.RenderDescriptorFormulaForTest("FormulaCost","Формула $C = 6000 + 4100n$ где $n$.",["Формула","C = 6000 + 4100n","где n."]));
    }
    [Fact]
    public void ReviewedDescriptorNativeShapeRejectsUnreviewedFormulaAndMedia()
    {
        static bool Check(string s){using var d=JsonDocument.Parse(s);return PracticeBankMetadataBackfill.ValidReviewedDescriptorBlocks(d.RootElement);}
        Assert.True(Check("""[{"type":"text","text":"Пример."}]"""));
        Assert.True(Check("""[{"type":"text","text":"Формула"},{"type":"math","latex":"s=nl","display":true},{"type":"text","text":"где n = 1."}]"""));
        Assert.False(Check("""[{"type":"text","text":"Формула"},{"type":"math","latex":"s=ml","display":true},{"type":"text","text":"где n = 1."}]"""));
        Assert.False(Check("""[{"type":"text","text":"Формула","assetId":"x"}]"""));
        Assert.False(Check("""[{"type":"text","text":"Формула"},{"type":"math","latex":"s=nl","display":false},{"type":"text","text":"где n = 1."}]"""));
    }
}
