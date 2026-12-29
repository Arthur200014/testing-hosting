using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeDirectPdfAliasV3ProofTests
{
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
    internal static (PracticeBankMetadataBackfill.Entry Entry,Dictionary<string,byte[]> Files) Evidence(Guid workspace,string digest,int revision,
        PracticeBankMetadataBackfill.StoredContent c,string observed,string[] labels,string[] bankIds,int ordinal=1,bool selectedHeading=true,
        Action<Dictionary<string,object?>>? rawChange=null,
        Func<PracticeBankMetadataBackfill.DirectPdfAliasV3Proof,PracticeBankMetadataBackfill.DirectPdfAliasV3Proof>? proofChange=null,
        Func<PracticeBankMetadataBackfill.Evidence,PracticeBankMetadataBackfill.Evidence>? change=null,string? sourceHref=null,bool slugMode=false)
    {
        Assert.Equal(labels.Length,bankIds.Length);
        var original=PracticeDirectPdfAliasProofTests.Proof(c,ordinal);var page=original.OriginalPageUrl;
        var rawTopic=selectedHeading?"Synthetic broad catalogue":c.Topic;
        var heading=selectedHeading?c.Topic:null;
        var proof=new PracticeBankMetadataBackfill.DirectPdfAliasV3Proof(original,rawTopic,heading,
            selectedHeading?"selected-heading":"exact-topic","visible-sibling-span-pipe-v1",labels,slugMode?"hydrated-card-root-slug-v1":null);
        var url=sourceHref??"https://bank-zadach.ru/task/"+observed;
        var raw=new Dictionary<string,object?>{{"sourceUuid",observed},{"sourceUrl",url},{"rawBankBadge",string.Join("|",labels)},
            {"rawBankBadgeStatus","observed from fully hydrated card"},{"thematicUrl",page},{"expectedPdfSha256",original.OriginalPdfSha256},
            {"reexportPdfSha256",original.OriginalPdfSha256},{"sourceConditionText","Synthetic condition"},{"exam",original.SourceExam},
            {"subject",original.SourceSubject},{"number",c.Number},{"topic",rawTopic},{"subtopic",c.Subtopic},{"observedUtc",original.CapturedUtc}};
        if(heading is not null)raw["observedSourceHeading"]=heading;
        rawChange?.Invoke(raw);proof=proofChange?.Invoke(proof)??proof;
        var capture=JsonSerializer.SerializeToUtf8Bytes(raw,Json);var ch=PracticeFilteredPdfProofTests.Hash(capture);
        var cf="captures/"+ch+".json";var source=PracticeDirectPdfAliasProofTests.Source(ordinal);var provider=PracticeDirectPdfAliasProofTests.Provider;
        var id=PracticeImport.StableId(workspace,provider,"task",source);
        var files=new Dictionary<string,byte[]>{{cf,capture},{original.OriginalPdfFile,PracticeDirectPdfAliasProofTests.Original}};
        var memberships=new List<PracticeBankMetadataBackfill.Membership>();
        for(var i=0;i<labels.Length;i++)
        {
            var checks=new[]{"identity","statement","answer","solution","figures","classification","bankBadge","uniqueMatch","currentStoredContent",
                    "sourceScope","sourceHeading","separateObservedBadges"}.ToDictionary(x=>x,x=>true);
            if(slugMode)checks.Add("sameCardUuidAndHref",true);
            var ev=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-card-v3",workspace,id,provider,source,revision,digest,observed,
                "reviewed-pdf-alias-v3",labels[i],bankIds[i],url,null,"reviewer A","reviewer B",cf,ch,"independently-verified",
                Checks:checks,EvidencePageUrl:page,DirectPdfV3:proof);
            ev=change?.Invoke(ev)??ev;
            var bytes=JsonSerializer.SerializeToUtf8Bytes(ev,Json);var eh=PracticeFilteredPdfProofTests.Hash(bytes);var ef="evidence/"+eh+".json";
            files.Add(ef,bytes);memberships.Add(new(ev.BankId,ev.RawLabel,ef,eh));
        }
        return(new(id,provider,source,revision,digest,memberships.ToArray()),files);
    }
    [Fact]
    public async Task DirectPdfV3RequiresExactObservedHeadingAndCompleteLiteralBadgeSet()
    {
        var w=Guid.NewGuid();var digest=new string('a',64);var c=PracticeDirectPdfAliasProofTests.Current();var uuid=Guid.NewGuid().ToString("D");
        var plain=Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],selectedHeading:false);
        var p=await PracticeDirectPdfAliasProofTests.Load(w,"plain",plain);
        Assert.Equal("exact-topic",p.Evidence[plain.Entry.TaskId][0].DirectPdfV3!.HeadingMode);
        var composite=Evidence(w,digest,1,c,uuid,["Профиматика","ФИПИ"],["profi","fipi"]);
        var loaded=await PracticeDirectPdfAliasProofTests.Load(w,"composite",composite);
        Assert.Equal(2,loaded.Evidence[composite.Entry.TaskId].Length);
        Assert.All(loaded.Evidence[composite.Entry.TaskId],e=>{
            Assert.Equal(uuid,e.ObservedSourceId);
            Assert.Equal("Synthetic broad catalogue",e.DirectPdfV3!.RawTopic);
            Assert.Equal(c.Topic,e.DirectPdfV3.ObservedSourceHeading);
            Assert.Equal(new[]{"Профиматика","ФИПИ"},e.DirectPdfV3.ObservedBadgeTokens);
        });
        var dated=Evidence(w,digest,1,c,uuid,["СтатГрад 17.12.2026","ЕГКР 15.12.2026"],["statgrad-dated","egkr-dated"]);
        Assert.Equal(2,(await PracticeDirectPdfAliasProofTests.Load(w,"dated-literal",dated)).Evidence[dated.Entry.TaskId].Length);
        var explicitBadges=Evidence(w,digest,1,c,uuid,["ФИПИ","Профиматика"],["fipi","profi"],
            rawChange:r=>r["rawBankBadges"]=new[]{"ФИПИ","Профиматика"});
        Assert.Equal(2,(await PracticeDirectPdfAliasProofTests.Load(w,"actual-array",explicitBadges)).Evidence[explicitBadges.Entry.TaskId].Length);
        foreach(var invalid in new[]{
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],rawChange:r=>r["topic"]="unobserved topic"),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],rawChange:r=>r["observedSourceHeading"]="unobserved heading"),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],rawChange:r=>r.Remove("observedSourceHeading")),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],rawChange:r=>r["subtopic"]="unobserved subtopic"),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],rawChange:r=>r["subject"]="Физика"),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],rawChange:r=>r.Remove("observedUtc")),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],rawChange:r=>r["rawBankBadgeStatus"]="inferred"),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],rawChange:r=>r["rawBankBadge"]="ФИПИ|Профиматика"),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],proofChange:v=>v with{ObservedBadgeTokens=["ФИПИ","Профиматика"]}),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],proofChange:v=>v with{BadgeEncoding="arbitrary-split"}),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],proofChange:v=>v with{HeadingMode="exact-topic"}),
            Evidence(w,digest,1,c,uuid,["ФИПИ","Профиматика"],["fipi","same"],change:e=>e with{BankId="same"}),
            Evidence(w,digest,1,c,uuid,["ФИПИ","Профиматика"],["fipi","profi"],rawChange:r=>r["rawBankBadges"]=new[]{"ФИПИ","СтатГрад"}),
            Evidence(w,digest,1,c,uuid,["ФИПИ","МЦКО"],["fipi","mcko"]),
            Evidence(w,digest,1,c,uuid,["ФИПИ","Банк не установлен (PDF)"],["fipi","unknown"]),
            Evidence(w,digest,1,c,uuid,["ФИПИ|Профиматика"],["fipi"]),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],proofChange:v=>v with{ObservedBadgeTokens=["ФИПИ","ФИПИ"]}),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],change:e=>e with{Year=2026,SourceDate="2026-12-17"}),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],change:e=>e with{Checks=e.Checks!.Where(x=>x.Key!="separateObservedBadges").ToDictionary(x=>x.Key,x=>x.Value)})})
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"invalid",invalid));
        var truncated=composite.Entry with{Memberships=[composite.Entry.Memberships[0]]};
        var truncatedFiles=composite.Files.Where(x=>x.Key!=composite.Entry.Memberships[1].EvidenceFile).ToDictionary(x=>x.Key,x=>x.Value);
        Assert.Equal("PRACTICE_BANK_METADATA_DIRECT_PDF_V3_BADGE_SET",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"partial",(truncated,truncatedFiles)))).Message);
        var duplicateIdentity=Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],ordinal:2);
        Assert.Equal("PRACTICE_BANK_METADATA_AMBIGUOUS_ALIAS",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"duplicate",plain,duplicateIdentity))).Message);
        var v2=PracticeDirectPdfAliasProofTests.Evidence(w,digest,1,PracticeDirectPdfAliasProofTests.Proof(c,2),Guid.NewGuid().ToString("D"));
        Assert.Equal("PRACTICE_BANK_METADATA_MIXED_PROOF_TYPES",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"mixed",plain,v2))).Message);
    }
    [Fact]
    public async Task DirectPdfV3SlugRequiresExactIndependentSameCardHref()
    {
        var w=Guid.NewGuid();var digest=new string('a',64);var c=PracticeDirectPdfAliasProofTests.Current();var uuid=Guid.NewGuid().ToString("D");
        const string href="https://bank-zadach.ru/task/synthetic-card-123";
        var valid=Evidence(w,digest,1,c,uuid,["ФИПИ","Профиматика"],["fipi","profi"],sourceHref:href,slugMode:true);
        var loaded=await PracticeDirectPdfAliasProofTests.Load(w,"slug-ok",valid);
        Assert.All(loaded.Evidence[valid.Entry.TaskId],e=>{
            Assert.Equal(uuid,e.ObservedSourceId);Assert.Equal(href,e.SourceRef);
            Assert.Equal("hydrated-card-root-slug-v1",e.DirectPdfV3!.SourceHrefMode);
            Assert.True(e.Checks!["sameCardUuidAndHref"]);
        });
        foreach(var url in new[]{
            "https://bank-zadach.ru.evil.invalid/task/synthetic-card-123",
            "http://bank-zadach.ru/task/synthetic-card-123","https://BANK-ZADACH.RU/task/synthetic-card-123",
            href+"?bank=bank-fipi",href+"#anything",href+"/",href+"%2fother","https://bank-zadach.ru/task/../synthetic-card-123",
            "https://bank-zadach.ru/task/synthetic--card","https://bank-zadach.ru/task/Upper-Case",
            "https://bank-zadach.ru/task/"+Guid.NewGuid().ToString("D"),"https://bank-zadach.ru/task/"+uuid,
            "https://bank-zadach.ru/task/abcdef-1234",href+new string('a',201)})
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"bad-href",Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],sourceHref:url,slugMode:true)));
        foreach(var invalid in new[]{
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],sourceHref:href),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],sourceHref:href,slugMode:true,rawChange:r=>r["sourceUrl"]="https://bank-zadach.ru/task/another-card"),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],sourceHref:href,slugMode:true,rawChange:r=>r["sourceUuid"]=Guid.NewGuid().ToString("D")),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],sourceHref:href,slugMode:true,change:e=>e with{Checks=e.Checks!.Where(x=>x.Key!="sameCardUuidAndHref").ToDictionary(x=>x.Key,x=>x.Value)}),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],sourceHref:href,slugMode:true,change:e=>e with{Checks=e.Checks!.ToDictionary(x=>x.Key,x=>x.Key!="sameCardUuidAndHref")}),
            Evidence(w,digest,1,c,uuid,["ФИПИ"],["fipi"],sourceHref:href,slugMode:true,proofChange:p=>p with{SourceHrefMode="unknown"})})
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"bad-slug-evidence",invalid));
        var duplicate=Evidence(w,digest,1,c,Guid.NewGuid().ToString("D"),["ФИПИ"],["fipi"],ordinal:2,sourceHref:href,slugMode:true);
        Assert.Equal("PRACTICE_BANK_METADATA_AMBIGUOUS_SLUG",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"duplicate-slug",valid,duplicate))).Message);
        var old=PracticeDirectPdfAliasProofTests.Evidence(w,digest,1,PracticeDirectPdfAliasProofTests.Proof(c,1),uuid,
            change:e=>e with{SourceRef=href});
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"v2-slug-rejected",old));
    }
}
