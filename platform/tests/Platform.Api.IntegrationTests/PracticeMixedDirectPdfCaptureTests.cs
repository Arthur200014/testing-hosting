using System.Text;
using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeMixedDirectPdfCaptureTests
{
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
    private const string When="2026-12-29T00:00:00Z";
    private const string Later="2026-12-29T00:01:00Z";
    private const string Uuid1="00000000-0000-4000-8000-000000000011",Uuid2="00000000-0000-4000-8000-000000000012";
    private const string SourceProof="user-visible hydrated card; full exact normalized condition with raw rendered math TeX; PDF exported with solutions, main method, explanations off; TAS join still pending";
    internal static (PracticeBankMetadataBackfill.Entry Entry,Dictionary<string,byte[]> Files) Fixture(Guid w,
        Action<List<Dictionary<string,object?>>>? cardChange=null,Action<Dictionary<string,object?>>? receiptChange=null,
        Func<PracticeBankMetadataBackfill.Evidence,PracticeBankMetadataBackfill.Evidence>? evidenceChange=null,bool reorder=false,PracticeBankMetadataBackfill.StoredContent? stored=null,string? currentDigest=null,int ordinal=1,string? canonicalBank=null)
    {
        var c=stored??PracticeDirectPdfAliasProofTests.Current();
        var sha=PracticeDirectPdfAliasProofTests.Sha;var page=PracticeDirectPdfAliasProofTests.Page;
        Dictionary<string,object?> Card(string uuid,int n,string bank,string condition)=>new(){{"observedOrdinal",n},{"sourceUuid",uuid},{"sourceUrl","https://bank-zadach.ru/task/"+uuid},
            {"topic",c.Topic},{"subtopic",c.Subtopic},{"number",c.Number},{"exam",c.Exam},{"subject",c.Subject},{"thematicUrl",page},
            {"selectedFilter","Все банки"},{"rawBankBadge",bank},{"sourceConditionLatex",condition},{"sourceFigureCount",0},
            {"observedAt",When},{"exportedAt",Later},{"reexportPdfSha256",sha},{"sourceProof",SourceProof}};
        // Deliberately distinct UI and archival PDF ordinal; Cyrillic and astral text for UTF-16 FNV.
        var raw=new List<Dictionary<string,object?>>{Card(Uuid1,1,"Профиматика","Первая задача"),Card(Uuid2,2,"ФИПИ","Вторая задача 🌱")};
        var expectedPacket=string.Join("\n",raw.Select(r=>$"{r["observedOrdinal"]}\t{r["sourceUuid"]}\t{r["sourceConditionLatex"]}"));
        uint fnv=2166136261; foreach(char unit in expectedPacket)fnv=unchecked((fnv^unit)*16777619u);
        cardChange?.Invoke(raw);
        if(reorder)raw.Reverse();
        var lines=raw.Select(r=>JsonSerializer.SerializeToUtf8Bytes(r,Json)).ToArray();
        var capture=Encoding.UTF8.GetBytes(string.Join("\n",lines.Select(b=>Encoding.UTF8.GetString(b)))+"\n");
        var ch=PracticeFilteredPdfProofTests.Hash(capture);
        var receipt=new Dictionary<string,object?>{{"source",page},{"sourceCardsObserved",2},{"distinctSourceUuids",2},
            {"selectedFilter","Все банки"},{"rawBadges",new Dictionary<string,int>{{"Профиматика",1},{"ФИПИ",1}}},{"conditionFigures",0},
            {"observedAt",When},{"downloadedAt",Later},{"pdfSha256",sha},{"pdfPages",1},{"pdfHashMatchesHistorical",true},
            {"pdfOptions","С решениями; Основной способ; Включить пояснения OFF"},{"uiConditionWithRawRenderedTexFNV1a32",fnv.ToString("x")},
            {"uiConditionPacketCharacters",expectedPacket.Length},{"manifestSha256",ch},{"caveat","Synthetic source receipt"}};
        receiptChange?.Invoke(receipt);
        var rb=JsonSerializer.SerializeToUtf8Bytes(receipt,Json);var rh=PracticeFilteredPdfProofTests.Hash(rb);
        var selectedUuid=ordinal==1?Uuid2:Uuid1;var observedOrdinal=ordinal==1?2:1;
        var selectedLabel=ordinal==1?"ФИПИ":"Профиматика";var bank=canonicalBank??(ordinal==1?"fipi":"profi");
        int selectedIndex=raw.FindIndex(r=>Equals(r.GetValueOrDefault("sourceUuid"),selectedUuid));
        if(selectedIndex<0)selectedIndex=0;
        var lh=PracticeFilteredPdfProofTests.Hash(lines[selectedIndex]);
        var descriptor=new PracticeBankMetadataBackfill.DirectCaptureManifest("controls-hydrated-card-latex-jsonl-v2","captures/"+rh+".json",rh,lh,observedOrdinal);
        var original=new PracticeBankMetadataBackfill.DirectPdfAliasProof("pdfs/"+sha+".pdf",sha,ordinal,2,page,2,When,c.Exam,c.Subject,c);
        var proof=new PracticeBankMetadataBackfill.DirectPdfAliasV3Proof(original,c.Topic,null,"exact-topic","observed-single-bank-label-v1",[selectedLabel],CaptureManifest:descriptor);
        var source=PracticeDirectPdfAliasProofTests.Source(ordinal);var provider=PracticeDirectPdfAliasProofTests.Provider;
        var id=PracticeImport.StableId(w,provider,"task",source);var digest=currentDigest??new string('a',64);
        var ev=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-card-v3",w,id,provider,source,1,digest,selectedUuid,"reviewed-pdf-alias-v3",selectedLabel,bank,
            "https://bank-zadach.ru/task/"+selectedUuid,null,"reviewer A","reviewer B","captures/"+ch+".jsonl",ch,"independently-verified",
            Checks:new[]{"identity","statement","answer","solution","figures","classification","bankBadge","uniqueMatch","currentStoredContent","sourceScope","sourceHeading","separateObservedBadges"}.ToDictionary(x=>x,x=>true),
            EvidencePageUrl:page,DirectPdfV3:proof);
        ev=evidenceChange?.Invoke(ev)??ev;
        var bytes=JsonSerializer.SerializeToUtf8Bytes(ev,Json);var eh=PracticeFilteredPdfProofTests.Hash(bytes);var ef="evidence/"+eh+".json";
        return(new(id,provider,source,1,digest,[new(ev.BankId,ev.RawLabel,ef,eh)]),
            new(){{ef,bytes},{"captures/"+ch+".jsonl",capture},{descriptor.ReceiptFile,rb},{original.OriginalPdfFile,PracticeDirectPdfAliasProofTests.Original}});
    }

    [Fact]
    public async Task MixedProofBindsEachRowAndCompleteManifestNotPdfOrdinal()
    {
        var w=Guid.NewGuid();
        foreach(var v in new[]{Fixture(w),Fixture(w,reorder:true)})
        {
            var loaded=await PracticeDirectPdfAliasProofTests.Load(w,"mixed-direct",v);
            var review=loaded.Evidence[v.Entry.TaskId][0];
            Assert.Equal(Uuid2,review.ObservedSourceId);
            Assert.Equal("ФИПИ",review.RawLabel);
            Assert.Equal(1,review.DirectPdfV3!.Original.OriginalOrdinal);
            Assert.Equal(2,review.DirectPdfV3.CaptureManifest!.ObservedCardOrdinal);
        }
        foreach(var v in new[]{
            Fixture(w,cardChange:r=>r.RemoveAt(0)),
            Fixture(w,cardChange:r=>r[0].Remove("sourceProof")),
            Fixture(w,cardChange:r=>r[0]["expectedPdfSha256"]="invented"),
            Fixture(w,cardChange:r=>r[0]["rawBankBadge"]="МЦКО"),
            Fixture(w,cardChange:r=>r[1]["rawBankBadge"]="Профиматика"),
            Fixture(w,cardChange:r=>r[0]["observedOrdinal"]=2),
            Fixture(w,cardChange:r=>r[0]["sourceUuid"]=Uuid2),
            Fixture(w,cardChange:r=>r[1]["sourceUrl"]="https://bank-zadach.ru/task/not-a-uuid"),
            Fixture(w,cardChange:r=>r[0]["sourceFigureCount"]=1),
            Fixture(w,cardChange:r=>r[0]["subject"]="Физика"),
            Fixture(w,cardChange:r=>r[0]["selectedFilter"]="ФИПИ"),
            Fixture(w,cardChange:r=>r[0]["sourceConditionLatex"]=r[1]["sourceConditionLatex"]),
            Fixture(w,receiptChange:r=>r["manifestSha256"]=new string('b',64)),
            Fixture(w,receiptChange:r=>r["pdfPages"]=0),
            Fixture(w,receiptChange:r=>r["pdfHashMatchesHistorical"]=false),
            Fixture(w,receiptChange:r=>r["pdfOptions"]="Без решений"),
            Fixture(w,receiptChange:r=>r["downloadedAt"]="2025-01-01T00:00:00Z"),
            Fixture(w,receiptChange:r=>r["uiConditionPacketCharacters"]=1),
            Fixture(w,receiptChange:r=>r["uiConditionWithRawRenderedTexFNV1a32"]="00000000"),
            Fixture(w,receiptChange:r=>r["rawBadges"]=new Dictionary<string,int>{{"ФИПИ",2}}),
            Fixture(w,evidenceChange:e=>e with{DirectPdfV3=e.DirectPdfV3! with{CaptureManifest=e.DirectPdfV3!.CaptureManifest! with{ObservedCardOrdinal=1}}}),
            Fixture(w,evidenceChange:e=>e with{DirectPdfV3=e.DirectPdfV3! with{CaptureManifest=e.DirectPdfV3!.CaptureManifest! with{ObservedRowSha256=new string('b',64)}}}),
            Fixture(w,evidenceChange:e=>e with{DirectPdfV3=e.DirectPdfV3! with{BadgeEncoding="visible-sibling-span-pipe-v1"}}),
            Fixture(w,evidenceChange:e=>e with{DirectPdfV3=e.DirectPdfV3! with{CaptureManifest=null}}),
            Fixture(w,evidenceChange:e=>e with{RawLabel="Профиматика",BankId="profi",DirectPdfV3=e.DirectPdfV3! with{ObservedBadgeTokens=["Профиматика"]}})})
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"mixed-direct-invalid",v));
    }
}
