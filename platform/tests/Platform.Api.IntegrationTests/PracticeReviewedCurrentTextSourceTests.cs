using TestingHosting.Platform.Practice;
using System.Text.Json;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeReviewedCurrentTextSourceTests
{
    internal const string MovementOld="29dc1fb847cdddd3f0a9be4716bb035c3074dd8a097c8dc8b11815cccb3abd50",MovementPdf="80af1f9a89de14552a531f3862e36100cfce8d5714ee7c6a9231d87024d7f9f4",MovementRaw="7538527ce5b2d68d6ccd6c99dae7c76e626793742b5d468dbe191f64adf98218",MovementWitness="14692bb4bb2c293b797b5d69765a91099450ce0812a8351fc745dd5cc7ece2e3",MovementObservation="5a8b9ac8fa6623f6d2a2f9c234761a12f1afc3be138bacb875d9df30a7e9a0f9",MovementRoute="https://bank-zadach.ru/tasks/6b5498c5-7b62-42d3-8b8f-ca06df12ce30";
    internal static PracticeBankMetadataBackfill.Evidence Movement(Guid w,Guid task,string digest,string exact,string reading)
    {
        var uid=Guid.NewGuid().ToString("D");var p=new PracticeBankMetadataBackfill.CurrentSourceProof("captures/"+MovementWitness+".json",MovementWitness,"captures/"+MovementObservation+".json",MovementObservation,exact,reading,false,false,new("exact-reviewed-current-prose-reexport-v1",MovementOld,"pdfs/"+MovementPdf+".pdf",MovementPdf,true,true));
        return new("reviewed-current-source-membership-v1",w,task,"bank-zadach-pdf","pdf:"+MovementOld+":1",1,digest,uid,"exact-reviewed-current-statement","ФИПИ","bank-zadach-fipi","https://bank-zadach.ru/task/"+uid,null,"TAS source observation agent","TAS independent public text reviewer","captures/"+MovementRaw+".jsonl",MovementRaw,"current-source-membership-only-reviewed",Checks:new[]{"identity","statement","figures","bankBadge","sourceCorpus","currentScope"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:MovementRoute,CurrentSource:p);
    }
    [Fact]
    public void CurrentTextMovementHasExplicitDifferentPdfAndNoHistoricalClaim()
    {
        var d=new string('a',64);var e=Movement(Guid.NewGuid(),Guid.NewGuid(),d,d,d);var row=new PracticeBankMetadataBackfill.Entry(e.TaskId,e.Provider,e.SourceId,1,d,[]);Assert.True(PracticeBankMetadataBackfill.CurrentSourceIdentity(e,row));var p=e.CurrentSource!;var m=p.TextDescriptor!;
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{HistoricalImportOriginVerified=true}},row));Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{PrivateContentReviewed=true}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{TextDescriptor=m with{SourcePdfSha256=MovementOld}}},row));Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{TextDescriptor=m with{FreshSourcePdfReexportRetained=false}}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{TextDescriptor=null}},row));Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{SourceRef="https://bank-zadach.ru/task/other-slug"},row));
        var batch=Enumerable.Range(1,44).Select(n=>e with{TaskId=Guid.NewGuid(),SourceId="pdf:"+MovementOld+":"+n}).ToArray();PracticeBankMetadataBackfill.RequireCurrentTextBatch(batch,44);Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireCurrentTextBatch(batch[..43],43));
    }
    [Fact]
    public void CurrentTextConditionsNoPdfOrOriginalReceiptAndNoLegacyFallback()
    {
        const string old="725011205751a49eb174ed4d16cd49e81d76041cfb6de0f2209c479385a9c374",raw="3baed9a551527cb3531751471ade8abcf818aadea86928b72e2fa0bdb89ded6f",witness="75f1382151629e8a1619d726d7ba05d68819a33b14eb03791a7a48d0ee85691c",observation="dc64cc7ac3c861a727d28b4500a4548c32e5a75baa3a496a55ab059e4563d782";
        var d=new string('b',64);var p=new PracticeBankMetadataBackfill.CurrentSourceProof("captures/"+witness+".json",witness,"captures/"+observation+".json",observation,d,d,false,false,new("exact-reviewed-current-numbered-prose-v1",old,null,null,false,false));var e=Movement(Guid.NewGuid(),Guid.NewGuid(),d,d,d) with{SourceId="pdf:"+old+":1",CaptureSha256=raw,CaptureFile="captures/"+raw+".json",EvidencePageUrl="https://bank-zadach.ru/tasks/85fdf488-c271-48d1-b903-da51ef95018d",CurrentSource=p};var row=new PracticeBankMetadataBackfill.Entry(e.TaskId,e.Provider,e.SourceId,1,d,[]);Assert.True(PracticeBankMetadataBackfill.CurrentSourceIdentity(e,row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{TextDescriptor=p.TextDescriptor! with{OriginalSeparateReceiptRetained=true}}},row));Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{TextDescriptor=p.TextDescriptor! with{SourcePdfSha256=old,SourcePdfFile="pdfs/"+old+".pdf"}}},row));Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{RawLabel="Профиматика",BankId="bank-zadach-profimatika"},row));
        var all=Enumerable.Range(1,22).Select(n=>e with{TaskId=Guid.NewGuid()}).ToArray();PracticeBankMetadataBackfill.RequireCurrentTextBatch(all,22);Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireCurrentTextBatch(all[..21],21));
        var movement=Movement(Guid.NewGuid(),Guid.NewGuid(),d,d,d);Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireCurrentTextBatch(all[..21].Append(movement).ToArray(),22));
    }
    [Fact]
    public void CurrentTextClosedRenderersRejectUnsupportedAndReorderedMarkers()
    {
        Assert.Equal("Скорость 12,5 км/ч.",PracticeBankMetadataBackfill.RenderCurrentMovement("Скорость $12{,}5$ км/ч."));
        Assert.Null(PracticeBankMetadataBackfill.RenderCurrentMovement("Скорость 1$23$ км/ч."));Assert.Null(PracticeBankMetadataBackfill.RenderCurrentMovement("Скорость $12^2$ км/ч."));Assert.Null(PracticeBankMetadataBackfill.RenderCurrentMovement("Скорость $12\\%$ км/ч."));
        const string raw="Условие.$1$) А.$2$) Б.$3$) В.$4$) Г.В ответе запишите номера.";Assert.Equal(new[]{"Условие.","1) А.","2) Б.","3) В.","4) Г.","В ответе запишите номера."},PracticeBankMetadataBackfill.RenderCurrentConditions(raw));
        Assert.Null(PracticeBankMetadataBackfill.RenderCurrentConditions(raw.Replace("$2$)","$3$)")));Assert.Null(PracticeBankMetadataBackfill.RenderCurrentConditions(raw.Replace("А.","$x$.")));Assert.Null(PracticeBankMetadataBackfill.RenderCurrentConditions(raw.Replace("В ответе запишите", "Ответ")));
        using var bad=JsonDocument.Parse("""[{"type":"image","assetId":"x"}]""");Assert.False(PracticeBankMetadataBackfill.ValidCurrentTextBlocks(bad.RootElement,"exact-reviewed-current-prose-reexport-v1"));
    }
}
