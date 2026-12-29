using TestingHosting.Platform.Practice;
using Xunit;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeOgeSlugNativeAttributionTests
{
    [Fact]
    public void OgeNativeProsePreservesOnlyExplicitObservedWrappers()
    {
        const string probability="1e61c40d-e920-4102-99fc-8270e7489df1",progression="cd4284a3-4fd1-447c-802e-33354434ea82";
        Assert.Equal("Событие 12.",PracticeBankMetadataBackfill.OgeNativeProse("Событие $12$.",10,"qa"));
        Assert.Equal("Вероятность 0,02.",PracticeBankMetadataBackfill.OgeNativeProse("Вероятность $0{,}02$.",10,"qa"));
        Assert.Equal("N = 40, N(A) = 28, A.",PracticeBankMetadataBackfill.OgeNativeProse("$N=40$, $N(A)=28$, $A$.",10,probability));
        Assert.Equal("−8.",PracticeBankMetadataBackfill.OgeNativeProse("$-8$.",14,progression));
        foreach(var bad in new[]{"$N=41$.","$-9$.","$1/2$.","$2^3$.","$12","$ 12$","$12 $","a$12$","$12$b","$1$$2$",@"$\frac{1}{2}$","x\u0001"," $12$"})
            Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.OgeNativeProse(bad,10,probability));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.OgeNativeProse("$-8$.",14,"wrong"));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.OgeNativeProse("$N=40$.",14,probability));
    }
    [Fact]
    public void OgeNativeSlugIsLiteralProviderHrefNotFabricatedUuid()
    {
        Assert.True(PracticeBankMetadataBackfill.OgeNativeSlug("https://bank-zadach.ru/task/example-slug-2"));
        foreach(var bad in new[]{"https://bank-zadach.ru/tasks/example-slug","https://bank-zadach.ru/task/a0-f0","https://bank-zadach.ru/task/00000000-0000-4000-8000-000000000001",
            "https://bank-zadach.ru/task/Example-Slug","https://bank-zadach.ru/task/example-slug?q=x","https://other.invalid/task/example-slug"})
            Assert.False(PracticeBankMetadataBackfill.OgeNativeSlug(bad));
    }
    [Fact]
    public void OgeNativeEvidenceStatusIsExactPerObservedCorpus()
    {
        const string probability="exact verified PDF hash; source identity and condition observed, owner task relation requires content proof; actual href slug preserved; never ordinal";
        const string progression="exact verified PDF hash; source identity and condition observed, owner task relation requires content proof; actual href preserved; never ordinal";
        Assert.True(PracticeBankMetadataBackfill.OgeEvidenceStatusMatch(10,probability));
        Assert.True(PracticeBankMetadataBackfill.OgeEvidenceStatusMatch(14,progression));
        Assert.False(PracticeBankMetadataBackfill.OgeEvidenceStatusMatch(10,progression));
        Assert.False(PracticeBankMetadataBackfill.OgeEvidenceStatusMatch(14,probability));
        Assert.False(PracticeBankMetadataBackfill.OgeEvidenceStatusMatch(14,progression+" "));
    }
    [Fact]
    public void OgeNativeModeRejectsInventedSourceCorpus()
    {
        string sha=new('a',64),source="pdf:"+sha+":1";
        var p=new PracticeBankMetadataBackfill.PdfAttributionProof(sha,1,"pdfs/"+sha+".pdf",sha,1,13,"captures/"+sha+".json",sha,
            "https://bank-zadach.ru/tasks/8811c2a6-b4af-4549-a0fb-59a6c848666b","2026-12-29T01:39:23.581Z","ОГЭ","Математика",10,
            "Теория вероятностей","Теория вероятностей",sha,"exact-oge-slug-native-prose-v1");
        var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",Guid.NewGuid(),Guid.NewGuid(),"bank-zadach-pdf",source,1,sha,
            "00000000-0000-4000-8000-000000000001","reviewed-source-attribution-only-v1","Банк ОГЭ","bank-zadach-bank-oge",
            "https://bank-zadach.ru/task/example-slug",null,"review A","review B","captures/"+sha+".jsonl",sha,"source-attribution-only-reviewed",Attribution:p);
        Assert.False(PracticeBankMetadataBackfill.OgeNativeScopeIsReviewed(p,e,sha,sha));
    }
}
