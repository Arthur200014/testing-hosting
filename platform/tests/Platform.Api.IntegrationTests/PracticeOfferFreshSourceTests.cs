using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeOfferFreshSourceTests
{
    [Fact]
    public void OfferFreshStemNarrowNumericAndTypography()
    {
        Assert.Equal("Нужны 70 м3. 1,6 км.",PracticeBankMetadataBackfill.RenderOfferStem(13,"Нужны $70$ м$^{3}$. $1{,}6$ км."));
        Assert.Null(PracticeBankMetadataBackfill.RenderOfferStem(12,"Нужны $70$ м$^{3}$."));
        Assert.Null(PracticeBankMetadataBackfill.RenderOfferStem(13,"Нужны $70^{4}$ м."));
        Assert.Equal("Список интернет- магазинов.",PracticeBankMetadataBackfill.RenderOfferStem(40,"Список интернет-магазинов."));
        Assert.Equal("Список интернет-магазинов.",PracticeBankMetadataBackfill.RenderOfferStem(39,"Список интернет-магазинов."));
    }
    [Fact]
    public void OfferFreshNativeOrderedCellsAndClosedHeaders()
    {
        string[][] table=[["Номер магазина","Стоимость пылесоса (руб.)","Удалённость от дома Алексея (км)"],["1","5 499","1,7"],["2","5450","2,8"],["3","4890","2,2"],["4","5299","1,1"],["5","4990","2,5"],["6","6350","0,5"]];
        var actual=PracticeBankMetadataBackfill.RenderOfferNative(1,"В таблице показано 6 предложений.",table);
        Assert.NotNull(actual);Assert.Equal("Ниже приведено 6 предложений.",actual[0]);Assert.Equal("Магазин №1: 5499 руб.; расстояние 1,7 км.",actual[1]);
        Assert.Null(PracticeBankMetadataBackfill.RenderOfferNative(1,"В таблице показано 6 предложений.",table[..6]));
        Assert.Null(PracticeBankMetadataBackfill.RenderOfferNative(1,"Другой текст.",table));
        Assert.Null(PracticeBankMetadataBackfill.RenderOfferNative(1,"В таблице показано 6 предложений.",[..table[..1],["1","не число","1,7"],..table[2..]]));
        Assert.Null(PracticeBankMetadataBackfill.RenderOfferNative(1,"В таблице показано 6 предложений.",[..table[..1],table[2],table[1],..table[3..]]));
        Assert.Null(PracticeBankMetadataBackfill.RenderOfferNative(1,"В таблице показано 6 предложений.",[["Номер","Стоимость","Удалённость"],..table[1..]]));
        using var blocks=JsonDocument.Parse(JsonSerializer.Serialize(actual.Select(x=>new{type="text",text=x})));Assert.True(PracticeBankMetadataBackfill.ValidOfferFreshBlocks(blocks.RootElement));
        using var wrong=JsonDocument.Parse("""[{"type":"text","text":"x"},{"type":"text","text":"x"},{"type":"text","text":"x"},{"type":"image","text":"x"}]""");Assert.False(PracticeBankMetadataBackfill.ValidOfferFreshBlocks(wrong.RootElement));
    }
    [Fact]
    public void OfferFreshNativeSupplierKeepsOrderedDeliveryConditions()
    {
        string[][] table=[["Поставщик","Стоимость пеноблоков (руб. за 1 м 3 )","Стоимость доставки (руб.)","Дополнительные условия"],["А","2600","10 000","Нет"],["Б","2800","8000","При заказе товара на сумму свыше 150 000 рублей доставка бесплатная"],["В","2700","8000","При заказе товара на сумму свыше 200 000 рублей доставка бесплатная"]];
        var blocks=PracticeBankMetadataBackfill.RenderOfferNative(13,"Нужны 70 м3. Цены приведены в таблице.",table);
        Assert.NotNull(blocks);Assert.Equal("Нужны 70 м³. Цены приведены ниже.",blocks[0]);
        Assert.Equal("Поставщик А: цена 2600 руб. за 1 м³; стоимость доставки 10000 руб. Дополнительных условий нет.",blocks[1]);
        Assert.Equal("Поставщик Б: цена 2800 руб. за 1 м³; стоимость доставки 8000 руб. При заказе товара на сумму свыше 150000 рублей доставка бесплатная.",blocks[2]);
        Assert.Null(PracticeBankMetadataBackfill.RenderOfferNative(13,"Нужны 70 м3. Цены приведены в таблице.",[..table[..1],["А","2600","10 000","Неизвестный бонус"],..table[2..]]));
    }
    private static (PracticeBankMetadataBackfill.Evidence e,PracticeBankMetadataBackfill.PdfAttributionProof p) Reviewed()
    {
        const string pdf="708b0893b816e03ea8de4751d31dad8d5fe34f14f4013c50869a00e7260c66b9",witness="0e335b60a8baaca9ed368e24025aa054ed54ff27b6009aba3932dfcc3019a4dc",raw="45ab3276bc26e0a6288a74958aefaf3698bc5a5d8cdc6f47e776d19760528e4f",map="ae0481222d6bda9f84fa0574df9adfdfdc6febc5d4d9a8a8e88481742350c9b9",mapDecoded="ca85fe8317dd4436b5ca18ee81f6aeae01129c3240f4bd5cd52bbed82d48f6f0",paths="17867c6daa22271d51874f3263082b0efe4aa45295438bfc69ac2e519ae74a29",pathsDecoded="c2a5280c526ecd3c81e23f52a634f6c93a3498b42ce1f5a378aace264bb23b33";
        var d=new string('a',64);var sel=new PracticeBankMetadataBackfill.OfferFreshSelectionProof("captures/"+map+".b64",map,mapDecoded,"captures/"+paths+".b64",paths,pathsDecoded,"captures/"+d+".json",d,d,false,true,false,false,"97d83533b1f1c91cad2e47b1e2501b5bd7e377f554fc1dc0ca5cdf69ed53a749",false);
        var p=new PracticeBankMetadataBackfill.PdfAttributionProof(pdf,1,"pdfs/"+pdf+".pdf",pdf,1,70,"captures/"+witness+".json",witness,"https://bank-zadach.ru/tasks/65bc02d1-0a16-4d2d-bc9d-4c09c8ab9939","2026-12-29T22:24:09.018Z","ЕГЭ (базовый уровень)","Математика",6,"Выбор оптимального варианта","Выбор предложения с ограничениями",d,"exact-reviewed-native-offer-fresh-v1",OfferFreshSelection:sel);
        var u=Guid.NewGuid().ToString("D");var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",Guid.NewGuid(),Guid.NewGuid(),"bank-zadach-pdf","pdf:"+pdf+":1",1,d,u,"reviewed-source-attribution-only-v1","ФИПИ","bank-zadach-fipi","https://bank-zadach.ru/task/"+u,null,"A","B","captures/"+raw+".json",raw,"source-attribution-only-reviewed",Attribution:p);return(e,p);
    }
    [Fact]
    public void OfferFreshRequiresPinnedFlagsAndWholeAtomicGroup()
    {
        var (e,p)=Reviewed();Assert.True(PracticeBankMetadataBackfill.OfferFreshScopeIsReviewed(p,e));var m=p.OfferFreshSelection!;
        Assert.False(PracticeBankMetadataBackfill.OfferFreshScopeIsReviewed(p with{ObservationFile="captures/fake.json"},e));
        Assert.False(PracticeBankMetadataBackfill.OfferFreshScopeIsReviewed(p with{OfferFreshSelection=m with{OriginalRawBrowserCaptureRetained=true}},e));
        Assert.False(PracticeBankMetadataBackfill.OfferFreshScopeIsReviewed(p with{OfferFreshSelection=m with{FreshSourceFigureBytesFetched=true}},e));
        Assert.False(PracticeBankMetadataBackfill.OfferFreshScopeIsReviewed(p with{OfferFreshSelection=m with{FreshPdfReexported=true}},e));
        Assert.False(PracticeBankMetadataBackfill.OfferFreshScopeIsReviewed(p with{OfferFreshSelection=m with{FreshAllBanksObserved=null}},e));
        Assert.False(PracticeBankMetadataBackfill.OfferFreshScopeIsReviewed(p with{OfferFreshSelection=m with{OriginalSeparateReceiptRetained=true}},e));
        Assert.False(PracticeBankMetadataBackfill.OfferFreshScopeIsReviewed(p with{OfferFreshSelection=m with{FreshSourceReviewSha256=null}},e));
        Assert.False(PracticeBankMetadataBackfill.OfferFreshScopeIsReviewed(p,e with{BankId="bank-zadach-profimatika"}));
        var all=Enumerable.Range(1,70).Select(n=>e with{Attribution=p with{HistoricalOrdinal=n,SourcePdfOrdinal=n},RawLabel=n<=8?"ФИПИ":"Профиматика",BankId=n<=8?"bank-zadach-fipi":"bank-zadach-profimatika"}).ToArray();
        PracticeBankMetadataBackfill.RequireOfferFreshBatch(all,70);
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireOfferFreshBatch(all[..69],69));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireOfferFreshBatch([..all[..69],all[0]],70));
    }
    [Fact]
    public void OfferFreshCompleteStrictWitnessDtoRejectsUnknownFields()
    {
        // Synthetic only: verifies all 19 authentic DTO field names and strict
        // nested shapes, without pretending to satisfy production proof pins.
        var id=Guid.NewGuid();var d=new string('a',64);
        var r=new{sourcePdfOrdinal=1,conditionFromPdf="Синтетическое условие.",pdfTable=new[]{new[]{"A","B"}},sourceStatement=new[]{new{type="text",text="Текст."}},statementExactDigest=d,readingCandidateDigest=d,
            source=new{observedOrdinal=1,rawBankBadge="ФИПИ",sourceConditionSha256Prefix=new string('b',44),sourceSvgSha256=d,sourceUrl="https://example.invalid",sourceUuid=id.ToString("D"),svgBytes=123,svgDownloadFileUuid=id.ToString("D"),normalizedVectorRelativeError=0.0001},
            current=new{taskId=id,expectedRevision=1,expectedDigest=d,sourceId="synthetic",provider="bank-zadach-pdf"},taskId=id};
        var shape=new{schema="synthetic",count=1,sourcePdfSha256=d,sourceMapDecodedSha256=d,svgPathMapDecodedSha256=d,rows=new[]{r},
            bankCounts=new Dictionary<string,int>{{"ФИПИ",1},{"Профиматика",0}},cellIndicesSha256=d,currentFingerprintSha256=d,nativeWitnessSha256=d,normalizedStemAggregateRecomputed=false,originalObservedNormalizedStemAggregateSha256=d,pdfExportedUtc="synthetic",rawBrowserCaptureRetained=false,sourceObservedUtc="synthetic",status="synthetic",svgCapturedUtc="synthetic",tableTextSha256=d,vectorReplaySha256=d};
        var bytes=JsonSerializer.SerializeToUtf8Bytes(shape);Assert.Equal(1,PracticeBankMetadataBackfill.OfferWitnessShapeCount(bytes));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ReplayPinnedOfferWitness(bytes));
        var json=System.Text.Encoding.UTF8.GetString(bytes);var extra=System.Text.Encoding.UTF8.GetBytes(json.Insert(json.Length-1,",\"unexpected\":1"));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.OfferWitnessShapeCount(extra));
        var nested=System.Text.Encoding.UTF8.GetBytes(json.Replace("\"provider\":","\"extra\":1,\"provider\":",StringComparison.Ordinal));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.OfferWitnessShapeCount(nested));
    }
}
