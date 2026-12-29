using TestingHosting.Platform.Practice;
using System.Text.Json;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeBase04FormulaProseSourceTests
{
    [Fact]
    public void FormulaProseOnlyReviewedDisplayAndInlineLiteralForms()
    {
        Assert.Equal(new[]{"Формула","P=I^2R","где R = 2 Ом."},PracticeBankMetadataBackfill.RenderFormulaProseForTest("electricity",@"Формула$P = I^2R$где $R = 2\ \text{Ом}$.",["Формула","P = I2R","где R = 2 Ом."]));
        Assert.Equal(new[]{"Формула",@"\Sigma=(n-2)\pi","где Σ = 9π."},PracticeBankMetadataBackfill.RenderFormulaProseForTest("triangles",@"Формула$\Sigma = (n - 2)\pi$где $\Sigma = 9\pi$.",["Формула","Σ = (n −2)π","где Σ = 9π."]));
        Assert.Equal(new[]{"Формула","F=kx","где F = 38 Н."},PracticeBankMetadataBackfill.RenderFormulaProseForTest("mechanics",@"Формула$F = kx$где $F = 38\ \text{Н}$.",["Формула","F = kx","где F = 38 Н."]));
        Assert.Equal(new[]{"Формула",@"S=\frac{a+b}{2}\cdot h","где a = 2."},PracticeBankMetadataBackfill.RenderFormulaProseForTest("triangles",@"Формула$S = \frac{a+b}{2}\cdot h$где $a = 2$.",["Формула","S = a+b","2","·h","где a = 2."]));
    }
    [Theory]
    [InlineData("Формула$P = I^2R$где $R = 2$.","P = I3R","где R = 2.")]
    [InlineData("Формула$P = I^2R$где $R = 2$.","P = I2R","где R = 3.")]
    [InlineData("Формула$P = I^3R$где $R = 2$.","P = I3R","где R = 2.")]
    [InlineData("Формула $P = I^2R$ где $R = 2$.","P = I2R","где R = 2.")]
    [InlineData("Формула$P = I^2R$где $R = 5\\cdot 10^{-4}$.","P = I2R","где R = 5·10−4.")]
    [InlineData("Формула$P = I^2R$где $R = 2$$I = 3$.","P = I2R","где R = 2I = 3.")]
    public void FormulaProseRejectsChangedFormulaAndUnsupportedInlineMath(string raw,string formula,string tail)=>Assert.Null(PracticeBankMetadataBackfill.RenderFormulaProseForTest("electricity",raw,["Формула",formula,tail]));
    [Theory]
    [InlineData("06b326af","6b326af",true)]
    [InlineData("b468d1bd","b468d1bd",true)]
    [InlineData("c2f2da1a","c2f2da1a",true)]
    [InlineData("16b326af","6b326af",false)]
    [InlineData("6b326af","6b326af",false)]
    [InlineData("06b326af","6B326AF",false)]
    public void FormulaProseOriginalReceiptLeadingZeroIsComparedWithoutMutatingReceipt(string computed,string observed,bool expected)
        =>Assert.Equal(expected,PracticeBankMetadataBackfill.FormulaProseCompactFnvMatches(computed,observed));
    [Fact]
    public void FormulaProseNativeBlocksRequireExactOrderDisplayAndNoExtraFields()
    {
        static bool Check(string s){using var d=JsonDocument.Parse(s);return PracticeBankMetadataBackfill.ValidFormulaProseBlocks(d.RootElement);}
        Assert.True(Check("""[{"type":"text","text":"Формула"},{"type":"math","latex":"F=kx","display":true},{"type":"text","text":"где k = 2."}]"""));
        Assert.False(Check("""[{"type":"text","text":"Формула"},{"type":"math","latex":"F=kx","display":false},{"type":"text","text":"где k = 2."}]"""));
        Assert.False(Check("""[{"type":"text","text":"Формула"},{"type":"math","latex":"F=kx","display":true,"assetId":"x"},{"type":"text","text":"где k = 2."}]"""));
        Assert.False(Check("""[{"type":"math","latex":"F=kx","display":true},{"type":"text","text":"Формула"},{"type":"text","text":"где k = 2."}]"""));
        Assert.False(Check("""[{"type":"text","text":"Формула"},{"type":"math","latex":"F=ky","display":true},{"type":"text","text":"где k = 2."}]"""));
    }
    private static (PracticeBankMetadataBackfill.Entry row,PracticeBankMetadataBackfill.Evidence e,PracticeBankMetadataBackfill.PdfAttributionProof p) ReviewedElectricity()
    {
        const string pdf="5bad7c169fdf3aa2717f2384431b7c5d2f20e6f9a3c7b67b9102f1c1918c4297",raw="62811b621ff2aad6f585d3555f503bb81aaf7632b9a6a3ca9a22d2ae0918f529",receipt="41c1bb518b1591a4b6076cd0183e303922bcc6aa3496f029da1734e00bc20b9f",witness="bf590489e66087682cde042f8cc789b910f69fa9aae2db246e6ae8d96e29465a",selection="9bcb319da435197fcc47fa0ef44e8996fc7bf82b8539c395e0e278b74d1a8931";
        var digest=new string('a',64);var sel=new PracticeBankMetadataBackfill.FormulaProseSelectionProof("captures/"+selection+".json",selection,digest);
        var p=new PracticeBankMetadataBackfill.PdfAttributionProof(pdf,1,"pdfs/"+pdf+".pdf",pdf,1,55,"captures/"+witness+".json",witness,"https://bank-zadach.ru/tasks/897aa94b-e6cb-4a29-9cb9-e2486bb4f85f","2026-12-29T01:35:09.159Z","ЕГЭ (базовый уровень)","Математика",4,"Расчеты по формулам","Формулы электричества",digest,"exact-reviewed-base04-formula-prose-v1","captures/"+receipt+".json",receipt,FormulaProseSelection:sel);
        var row=new PracticeBankMetadataBackfill.Entry(Guid.NewGuid(),"bank-zadach-pdf","pdf:"+pdf+":1",1,digest,[]);var observed=Guid.NewGuid().ToString("D");
        var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",Guid.NewGuid(),row.TaskId,row.Provider,row.SourceId,1,digest,observed,"reviewed-source-attribution-only-v1","ФИПИ","bank-zadach-fipi","https://bank-zadach.ru/task/"+observed,null,"A","B","captures/"+raw+".jsonl",raw,"source-attribution-only-reviewed",Attribution:p);return(row,e,p);
    }
    [Fact]
    public void FormulaProseRequiresFullAtomicReviewedScope()
    {
        var (_,e,p)=ReviewedElectricity();Assert.True(PracticeBankMetadataBackfill.FormulaProseScopeIsReviewed(p,e));
        Assert.False(PracticeBankMetadataBackfill.FormulaProseScopeIsReviewed(p with{HistoricalOrdinal=26,SourcePdfOrdinal=26},e));
        Assert.False(PracticeBankMetadataBackfill.FormulaProseScopeIsReviewed(p with{SourceCount=54},e));
        Assert.False(PracticeBankMetadataBackfill.FormulaProseScopeIsReviewed(p with{Number=5},e));
        Assert.False(PracticeBankMetadataBackfill.FormulaProseScopeIsReviewed(p with{ObservationSha256=new string('b',64)},e));
        Assert.False(PracticeBankMetadataBackfill.FormulaProseScopeIsReviewed(p,e with{RawLabel="Профиматика",BankId="bank-zadach-profimatika"}));
        var entries=Enumerable.Range(1,25).Concat(Enumerable.Range(37,9)).Select(n=>e with{Attribution=p with{HistoricalOrdinal=n,SourcePdfOrdinal=n}}).ToArray();
        PracticeBankMetadataBackfill.RequireFormulaProseBatch(entries,34);
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireFormulaProseBatch(entries[..33],33));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireFormulaProseBatch(entries[..33].Append(entries[0]).ToArray(),34));
    }
    [Fact]
    public void FormulaProseSelectedBindsExactCurrentCasAndSourceIdentity()
    {
        var (row,e,p)=ReviewedElectricity();var x=new PracticeBankMetadataBackfill.FormulaProseSelected(1,row.TaskId,row.SourceId,row.ExpectedRevision,row.ExpectedDigest,e.ObservedSourceId!,e.SourceRef!,1,new string('d',64),p.StatementExactDigest,p.FormulaProseSelection!.ReadingCandidateDigest);
        Assert.True(PracticeBankMetadataBackfill.FormulaProseSelectionMatches(row,e,x));
        Assert.False(PracticeBankMetadataBackfill.FormulaProseSelectionMatches(row with{ExpectedRevision=2},e,x));
        Assert.False(PracticeBankMetadataBackfill.FormulaProseSelectionMatches(row with{ExpectedDigest=new string('e',64)},e,x));
        Assert.False(PracticeBankMetadataBackfill.FormulaProseSelectionMatches(row,e with{SourceRef="https://bank-zadach.ru/task/other"},x));
        Assert.False(PracticeBankMetadataBackfill.FormulaProseSelectionMatches(row,e,x with{ReadingCandidateDigest=new string('b',64)}));
    }
}
