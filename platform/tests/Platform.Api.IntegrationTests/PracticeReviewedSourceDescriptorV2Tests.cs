using TestingHosting.Platform.Practice;
using System.Text.Json;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeReviewedSourceDescriptorV2Tests
{
    internal static PracticeBankMetadataBackfill.PdfAttributionProof Natural(string exact,string reading)
    {
        const string pdf="eb5f4d450c66491da46838653518b768c5587c02b3bb04430faaed9818574b15",receipt="f3cf6f0849708dc84a90fe6b1d300897d8b56d83ef3d3f78eb320f1c2e0680f1",witness="a70d5bbd94ac436794bcb6cf92a2ee9ce7dff32d6341fde0f1e7a0715f818adc",selection="db79f7fa25d0cf65cdfca6c6f10519eed6c0ed5103c2e9c71d3971384857d472";
        return new(pdf,13,"pdfs/"+pdf+".pdf",pdf,13,69,"captures/"+witness+".json",witness,"https://bank-zadach.ru/tasks/d2d29eca-7b65-491b-81ed-b00f91e9df51","2026-12-29T02:08:16.732Z","ЕГЭ (базовый уровень)","Математика",21,"Задачи на смекалку","Натуральные числа и нумерация",exact,"exact-reviewed-source-descriptor-v2","captures/"+receipt+".json",receipt,ReviewedDescriptorSelection:new("captures/"+selection+".json",selection,reading));
    }
    internal static PracticeBankMetadataBackfill.Evidence NaturalEvidence(Guid w,Guid id,string digest,PracticeBankMetadataBackfill.PdfAttributionProof p)
    {
        const string raw="fceecdf7f3cb71019ba4e925c95c97f76e726cdc9d19fb1f7acb8254696f0193";var uid=Guid.NewGuid().ToString("D");
        return new("exact-pdf-source-attribution-v1",w,id,"bank-zadach-pdf","pdf:"+p.SourcePdfSha256+":"+p.HistoricalOrdinal,1,digest,uid,"reviewed-source-attribution-only-v1","ФИПИ","bank-zadach-fipi","https://bank-zadach.ru/task/"+uid,null,"A","B","captures/"+raw+".jsonl",raw,"source-attribution-only-reviewed",Attribution:p);
    }
    internal static PracticeBankMetadataBackfill.Evidence Prior(PracticeBankMetadataBackfill.Evidence e)
    {
        const string oldSelection="aee377186122a4984d6b032b731c318c5743e37c2f6dfed0e9599b72f91e8892";
        return e with{Attribution=e.Attribution! with{CorpusMode="exact-reviewed-mixed-inline-original-v1",MixedInlineSelection=new("captures/"+oldSelection+".json",oldSelection,e.Attribution!.ReviewedDescriptorSelection!.ReadingCandidateDigest),ReviewedDescriptorSelection=null}};
    }
    [Fact]
    public void DescriptorV2PriorMixedReceiptAndDisjointSelectionRequired()
    {
        var p=Natural(new string('a',64),new string('b',64));var e=NaturalEvidence(Guid.NewGuid(),Guid.NewGuid(),new string('c',64),p);Assert.True(PracticeBankMetadataBackfill.DescriptorV2ScopeIsReviewed(p,e));
        Assert.Equal(PracticeBankMetadataBackfill.AttributionCorpusDigest(Prior(e)),PracticeBankMetadataBackfill.DescriptorV2PriorDigest(e));
        Assert.NotEqual(PracticeBankMetadataBackfill.AttributionCorpusDigest(e),PracticeBankMetadataBackfill.DescriptorV2PriorDigest(e));
        var entries=Enumerable.Range(13,10).Concat(Enumerable.Range(66,4)).Select(n=>e with{Attribution=p with{HistoricalOrdinal=n,SourcePdfOrdinal=n}}).ToArray();PracticeBankMetadataBackfill.RequireDescriptorV2Batch(entries,14);
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireDescriptorV2Batch(entries[..13],13));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireDescriptorV2Batch(entries[..13].Append(entries[0]).ToArray(),14));
        Assert.False(PracticeBankMetadataBackfill.DescriptorV2ScopeIsReviewed(p with{HistoricalOrdinal=12,SourcePdfOrdinal=12},e));
        Assert.False(PracticeBankMetadataBackfill.DescriptorV2ScopeIsReviewed(p with{ObservationSha256=null,ObservationFile=null},e));
        Assert.False(PracticeBankMetadataBackfill.DescriptorV2ScopeIsReviewed(p with{CompatibleCorpusMode="exact-reviewed-mixed-inline-original-v1"},e));
        Assert.False(PracticeBankMetadataBackfill.DescriptorV2ScopeIsReviewed(p,e with{RawLabel="ФИПИ|ЕГЭ 2026 (Основная волна)"}));
    }
    [Fact]
    public void DescriptorV2PriorDescriptorV1AndProfileReceiptsAreExact()
    {
        const string pdf="2fa85ecc7c4e3edd5efede81e0f6fbd450dea25c6da3850d09ae7ce917cb1c28",raw="c69531354922ecc9c8d2af123db25d9d6cb47075f5b96add9a0b06e8c33fadf0",rec="39d204ece8472587248af0d0caa931a4581f4887b19415555ca1e2c32961154a",witness="f06105c15ae10870f22d98c9146b43fa9ccb4cd9320899214276a10c97f0a170",sel="a346e7af849ea6e756bf22829269a3ec81f37cb56b0026d7c018b630b293bf9a",oldW="eb785851b9019b8635e8b6fecb73d1473768748d66cfa7dd6b228bf91699421b",oldS="fff15f100296738256439d1293940503decf143d50d28c5dc098c7e3f557038d";
        var d=new string('a',64);var n=new PracticeBankMetadataBackfill.PdfAttributionProof(pdf,21,"pdfs/"+pdf+".pdf",pdf,21,22,"captures/"+witness+".json",witness,"https://bank-zadach.ru/tasks/32b53b74-4843-418a-8a8e-b3ff5091c556","2026-12-29T02:29:23.181Z","ЕГЭ (базовый уровень)","Математика",4,"Расчеты по формулам","Расстояние, шаги и эхолокация",d,"exact-reviewed-source-descriptor-v2","captures/"+rec+".json",rec,ReviewedDescriptorSelection:new("captures/"+sel+".json",sel,d));
        var e=NaturalEvidence(Guid.NewGuid(),Guid.NewGuid(),d,n) with{CaptureSha256=raw,CaptureFile="captures/"+raw+".jsonl"};Assert.True(PracticeBankMetadataBackfill.DescriptorV2ScopeIsReviewed(n,e));
        var old=e with{Attribution=n with{CorpusMode="exact-reviewed-source-descriptor-v1",WitnessSha256=oldW,WitnessFile="captures/"+oldW+".json",ReviewedDescriptorSelection=new("captures/"+oldS+".json",oldS,d)}};Assert.Equal(PracticeBankMetadataBackfill.AttributionCorpusDigest(old),PracticeBankMetadataBackfill.DescriptorV2PriorDigest(e));
        const string mp="eac387d05e9dd425ac0f19cbc4ced9aa6d520d65f44c54fb7aa6c60ed5bf1140",mr="2f656c08d3d3514743502514f026eab47db6a85e17822e9abbb1a33b64978ac8",mw="86b624dee03a94d235ba6e7251a6db5551572c70d59a142145dd76fc83161179",ms="8170c8271ab213fddfe75723d066369c62d71d1274211f5dc4534bd390a710b7",mo="ee7de2eaca6f2098b059781d365c82a6021e1647774a83e3fc6c6d81a3226345";
        var pn=new PracticeBankMetadataBackfill.PdfAttributionProof(mp,1,"pdfs/"+mp+".pdf",mp,1,42,"captures/"+mw+".json",mw,"https://bank-zadach.ru/tasks/c77fad85-bc01-4366-85c3-ebc7aac389c9","2026-12-29T01:55:21.347Z","ЕГЭ (профильный уровень)","Математика",10,"Текстовые задачи","Движение по прямой",d,"exact-reviewed-source-descriptor-v2",ReviewedDescriptorSelection:new("captures/"+ms+".json",ms,d));
        var pe=NaturalEvidence(Guid.NewGuid(),Guid.NewGuid(),d,pn) with{CaptureSha256=mr,CaptureFile="captures/"+mr+".jsonl"};Assert.True(PracticeBankMetadataBackfill.DescriptorV2ScopeIsReviewed(pn,pe));
        Assert.False(PracticeBankMetadataBackfill.DescriptorV2ScopeIsReviewed(pn with{HistoricalOrdinal=3,SourcePdfOrdinal=3},pe));
        var prior=pe with{Attribution=pn with{CorpusMode="exact-reviewed-profile-mathege-native-v1",WitnessSha256=mo,WitnessFile="captures/"+mo+".json",ReviewedDescriptorSelection=null,ProfileNativeSelection=new(d)}};Assert.Equal(PracticeBankMetadataBackfill.AttributionCorpusDigest(prior),PracticeBankMetadataBackfill.DescriptorV2PriorDigest(pe));
    }
    [Fact]
    public void DescriptorV2ProseClosedLiteralPresentations()
    {
        Assert.Equal("Числа A, B и C. Он в квартире №465.",PracticeBankMetadataBackfill.V2RenderProseForTest("Natural","Числа $A$, $B$ и $C$. Он в квартире № $465$."));
        Assert.Equal("Двух операций: — за 3; и одну медную; — за 2 и одну медную. У Николая.",PracticeBankMetadataBackfill.V2RenderProseForTest("Conservation","Двух операций:— за $3$; и одну медную;— за $2$ и одну медную.У Николая."));
        Assert.Equal("Из A в B 120 км.",PracticeBankMetadataBackfill.V2RenderProseForTest("ProfileMotion","Из $A$ в $B$ $120$ км."));
        Assert.Null(PracticeBankMetadataBackfill.V2RenderProseForTest("ProfileMotion","Из $A$ в $B$ $12{,}5$ км."));
        Assert.Null(PracticeBankMetadataBackfill.V2RenderProseForTest("Natural","Число $D$."));
        Assert.Null(PracticeBankMetadataBackfill.V2RenderProseForTest("Natural","Число 1$23$."));
        Assert.Null(PracticeBankMetadataBackfill.V2RenderProseForTest("Conservation","Число $2^3$."));
    }
    [Fact]
    public void DescriptorV2FormulaExactSourceOrderAndSelector()
    {
        const string selector="Если уравнение имеет более одного корня, в ответе укажите меньший из них.";
        Assert.Equal(new[]{"Решите уравнение.","x^{2} + 20 = 9x",selector},PracticeBankMetadataBackfill.V2RenderFormulaForTest("BaseQuadratic","Решите уравнение $x^{2}+20=9x$. "+selector,["Решите уравнение x^{2} + 20 = 9x. "+selector]));
        Assert.Null(PracticeBankMetadataBackfill.V2RenderFormulaForTest("BaseQuadratic","Решите уравнение $x^{2}+20=9x$. "+selector,["Решите уравнение x^{2} + 21 = 9x. "+selector]));
        Assert.Null(PracticeBankMetadataBackfill.V2RenderFormulaForTest("BaseQuadratic","Решите уравнение $x^{2}+20=9x$. "+selector,["Решите уравнение x^{2} + 20 = 9x. "+selector.Replace("меньший","больший")]));
        Assert.Equal(new[]{"Формула",@"h=\frac{vt}{2}","где h — 3 с."},PracticeBankMetadataBackfill.V2RenderFormulaForTest("Echo",@"Формула$h = \frac{vt}{2}$где $h$ — $3\ \text{с}$.",["Формула","h = vt","2","где h — 3 с."]));
        Assert.Null(PracticeBankMetadataBackfill.V2RenderFormulaForTest("Echo",@"Формула$h = \frac{vt}{2}$где $h$ — $3\ \text{м}$.",["Формула","h = vt","2","где h — 3 м."]));
        Assert.Equal(new[]{"Формула","C=150+11(t-5)","где t ≥5."},PracticeBankMetadataBackfill.V2RenderFormulaForTest("Taxi",@"Формула$C = 150 + 11(t - 5)$где $t \ge 5$.",["Формула","C = 150 + 11(t −5)","где t ≥5."]));
        Assert.Null(PracticeBankMetadataBackfill.V2RenderFormulaForTest("Taxi",@"Формула$C = 150 + 11(t - 5)$где $t \le 5$.",["Формула","C = 150 + 11(t −5)","где t ≤5."]));
    }
    [Fact]
    public void DescriptorV2NativeBlocksRejectUnknownFormulaAndAssets()
    {
        static bool Check(string s){using var d=JsonDocument.Parse(s);return PracticeBankMetadataBackfill.ValidDescriptorV2Blocks(d.RootElement);}
        Assert.True(Check("""[{"type":"text","text":"Решите уравнение."},{"type":"math","latex":"x^{2} + 20 = 9x","display":true},{"type":"text","text":"Выберите меньший корень."}]"""));
        Assert.False(Check("""[{"type":"text","text":"Решите уравнение."},{"type":"math","latex":"x^{3} + 20 = 9x","display":true},{"type":"text","text":"Выберите меньший корень."}]"""));
        Assert.False(Check("""[{"type":"text","text":"Решите уравнение."},{"type":"math","latex":"x^{2} + 20 = 9x","display":true},{"type":"text","text":"Выберите меньший корень.","assetId":"x"}]"""));
        Assert.False(Check("""[{"type":"text","text":"Решите уравнение."},{"type":"math","latex":"x^{2} + 20 = 9x","display":false},{"type":"text","text":"Выберите меньший корень."}]"""));
    }

    [Fact]
    public void DescriptorV2OgeAndProfileRequireObservedSlugAndNoDetachedReceipt()
    {
        const string ogePdf="c7a230e67c489996b7ce4038a148a478df627a51ad3a8811fb82286c28fdfa50",ogeRaw="6865b3832701864e5b282d69a68cb8698cd19e1be23a1389064c51aa06141873",ogeW="9b00df676393b23cc43ec04d86a310eeacff9422ce31d5c4025ed2ccd1173d5b",ogeS="b9888223193183938052482af1a10fea50a57929c8acabdd8371ccb0c9244dff";
        var d=new string('a',64);var p=new PracticeBankMetadataBackfill.PdfAttributionProof(ogePdf,1,"pdfs/"+ogePdf+".pdf",ogePdf,1,7,"captures/"+ogeW+".json",ogeW,"https://bank-zadach.ru/tasks/50553e54-2016-4433-80ac-cea75df81f82","2026-12-29T01:46:39.379Z","ОГЭ","Математика",9,"Уравнения","Квадратные уравнения",d,"exact-reviewed-source-descriptor-v2",ReviewedDescriptorSelection:new("captures/"+ogeS+".json",ogeS,d));
        var e=NaturalEvidence(Guid.NewGuid(),Guid.NewGuid(),d,p) with{CaptureSha256=ogeRaw,CaptureFile="captures/"+ogeRaw+".jsonl",RawLabel="Банк ОГЭ",BankId="bank-zadach-bank-oge",SourceRef="https://bank-zadach.ru/task/synthetic-oge-card"};var r=new PracticeBankMetadataBackfill.Entry(e.TaskId,e.Provider,e.SourceId,1,d,[]);
        Assert.True(PracticeBankMetadataBackfill.DescriptorV2ScopeIsReviewed(p,e));Assert.True(PracticeBankMetadataBackfill.DescriptorV2Identity(e,r));Assert.False(PracticeBankMetadataBackfill.DescriptorV2Identity(e with{SourceRef="https://bank-zadach.ru/task/"+e.ObservedSourceId},r));Assert.False(PracticeBankMetadataBackfill.DescriptorV2Identity(e with{SourceRef=e.SourceRef+"?a=1"},r));Assert.False(PracticeBankMetadataBackfill.DescriptorV2ScopeIsReviewed(p with{ObservationFile="captures/"+d+".json",ObservationSha256=d},e));
        const string mp="eac387d05e9dd425ac0f19cbc4ced9aa6d520d65f44c54fb7aa6c60ed5bf1140",mr="2f656c08d3d3514743502514f026eab47db6a85e17822e9abbb1a33b64978ac8",mw="86b624dee03a94d235ba6e7251a6db5551572c70d59a142145dd76fc83161179",ms="8170c8271ab213fddfe75723d066369c62d71d1274211f5dc4534bd390a710b7";
        var pn=new PracticeBankMetadataBackfill.PdfAttributionProof(mp,1,"pdfs/"+mp+".pdf",mp,1,42,"captures/"+mw+".json",mw,"https://bank-zadach.ru/tasks/c77fad85-bc01-4366-85c3-ebc7aac389c9","2026-12-29T01:55:21.347Z","ЕГЭ (профильный уровень)","Математика",10,"Текстовые задачи","Движение по прямой",d,"exact-reviewed-source-descriptor-v2",ReviewedDescriptorSelection:new("captures/"+ms+".json",ms,d));
        var pe=NaturalEvidence(Guid.NewGuid(),Guid.NewGuid(),d,pn) with{CaptureSha256=mr,CaptureFile="captures/"+mr+".jsonl",SourceRef="https://bank-zadach.ru/task/synthetic-profile-card"};var pr=new PracticeBankMetadataBackfill.Entry(pe.TaskId,pe.Provider,pe.SourceId,1,d,[]);Assert.True(PracticeBankMetadataBackfill.DescriptorV2ScopeIsReviewed(pn,pe));Assert.True(PracticeBankMetadataBackfill.DescriptorV2Identity(pe,pr));Assert.False(PracticeBankMetadataBackfill.DescriptorV2Identity(pe with{SourceRef="https://bank-zadach.ru/task/"+pe.ObservedSourceId},pr));Assert.False(PracticeBankMetadataBackfill.DescriptorV2ScopeIsReviewed(pn with{ObservationFile="captures/"+d+".json",ObservationSha256=d},pe));Assert.False(PracticeBankMetadataBackfill.DescriptorV2ScopeIsReviewed(pn,pe with{RawLabel="ФИПИ|ЕГЭ 2026 (Основная волна)"}));
    }

}
