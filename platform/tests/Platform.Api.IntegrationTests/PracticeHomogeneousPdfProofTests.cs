using System.Text;
using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeHomogeneousPdfProofTests
{
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
    private const string When="2026-12-29T00:00:00Z";
    private const string Uuid1="00000000-0000-4000-8000-000000000011",Uuid2="00000000-0000-4000-8000-000000000012";
    internal static (PracticeBankMetadataBackfill.Entry Entry,Dictionary<string,byte[]> Files) Evidence(Guid workspace,string digest,int revision,
        PracticeBankMetadataBackfill.StoredContent c,int ordinal=1,
        Action<List<Dictionary<string,object?>>>? rawChange=null,Func<PracticeBankMetadataBackfill.HomogeneousMap,PracticeBankMetadataBackfill.HomogeneousMap>? mapChange=null,
        Func<PracticeBankMetadataBackfill.Evidence,PracticeBankMetadataBackfill.Evidence>? change=null,int count=2,
        string condition="Synthetic condition",bool legacyUnpaddedFnv=false)
    {
        var sha=PracticeDirectPdfAliasProofTests.Sha;var page=PracticeDirectPdfAliasProofTests.Page;
        Dictionary<string,object?> Card(string uuid,int n)=>new(){{"observedOrdinal",n},{"sourceUuid",uuid},{"sourceUrl","https://bank-zadach.ru/task/"+uuid},
            {"topic",c.Topic},{"subtopic",c.Subtopic},{"number",c.Number},{"exam",c.Exam},{"subject",c.Subject},{"thematicUrl",page},
            {"selectedFilter","Все банки"},{"rawBankBadge","ФИПИ"},{"sourceCondition",condition},{"sourceFigureCount",0},
            {"observedAt",When},{"exportedAt",When},{"reexportPdfSha256",sha},{"sourceProof","Synthetic observed card"}};
        var raw=Enumerable.Range(1,count).Select(n=>Card(n==1?Uuid1:n==2?Uuid2:$"00000000-0000-4000-8000-{n+10:000000000000}",n)).ToList();
        var compact=string.Join("\n",raw.Select(r=>$"{r["observedOrdinal"]}\t{r["sourceUuid"]}\t{condition}"));uint fnv=2166136261;
        foreach(var ch0 in compact)fnv=unchecked((fnv^ch0)*16777619u);
        var receipt=new PracticeBankMetadataBackfill.HomogeneousCaptureReceipt(count,$"ФИПИ (all {count} observed independently, not inferred from selected filter)",0,
            When,When,page,"Все банки","solutions ON, main method, explanations OFF",sha,1,fnv.ToString(legacyUnpaddedFnv?"x":"x8"),compact.Length,"Synthetic");
        var receiptBytes=JsonSerializer.SerializeToUtf8Bytes(receipt,Json);var rh=PracticeFilteredPdfProofTests.Hash(receiptBytes);
        rawChange?.Invoke(raw);
        var capture=Encoding.UTF8.GetBytes(string.Join("\n",raw.Select(r=>JsonSerializer.Serialize(r,Json)))+"\n");
        var ch=PracticeFilteredPdfProofTests.Hash(capture);
        var map=new PracticeBankMetadataBackfill.HomogeneousMap(1,"hydrated-card-jsonl-v1",ch,sha,page,c.Exam,c.Subject,c.Number,c.Topic,c.Subtopic,
            "ФИПИ","fipi",When,When,count,rh,Enumerable.Range(1,count).Select(n=>new PracticeBankMetadataBackfill.HomogeneousOccurrence(n,condition,null)).ToArray());
        map=mapChange?.Invoke(map)??map;
        var mapBytes=JsonSerializer.SerializeToUtf8Bytes(map,Json);var mh=PracticeFilteredPdfProofTests.Hash(mapBytes);
        var proof=new PracticeBankMetadataBackfill.HomogeneousPdfProof("pdfs/"+sha+".pdf",sha,ordinal,count,page,c.Exam,c.Subject,"captures/"+mh+".json",mh,"captures/"+rh+".json",rh,c);
        var source=PracticeDirectPdfAliasProofTests.Source(ordinal);var provider=PracticeDirectPdfAliasProofTests.Provider;
        var id=PracticeImport.StableId(workspace,provider,"task",source);
        var ev=new PracticeBankMetadataBackfill.Evidence("homogeneous-source-pdf-origin-v1",workspace,id,provider,source,revision,digest,null,
            "reviewed-homogeneous-export-v1","ФИПИ","fipi",page+"#tas-pdf-origin="+sha+":"+ordinal,null,"reviewer A","reviewer B",
            "captures/"+ch+".jsonl",ch,"independently-verified",Checks:new[]{"identity","statement","answer","solution","figures","classification",
                "bankBadge","wholeMultiset","currentStoredContent","sourceScope"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:page,Homogeneous:proof);
        ev=change?.Invoke(ev)??ev;
        var bytes=JsonSerializer.SerializeToUtf8Bytes(ev,Json);var eh=PracticeFilteredPdfProofTests.Hash(bytes);var ef="evidence/"+eh+".json";
        return(new(id,provider,source,revision,digest,[new(ev.BankId,ev.RawLabel,ef,eh)]),
            new(){{ef,bytes},{"captures/"+ch+".jsonl",capture},{proof.MapFile,mapBytes},{proof.ReceiptFile,receiptBytes},{proof.OriginalPdfFile,PracticeDirectPdfAliasProofTests.Original}});
    }
    [Fact]
    public async Task HomogeneousProofUsesCompleteSameBankMultisetWithoutAssigningUuid()
    {
        var w=Guid.NewGuid();var digest=new string('a',64);var c=PracticeDirectPdfAliasProofTests.Current();
        var valid=Evidence(w,digest,1,c);
        var loaded=await PracticeDirectPdfAliasProofTests.Load(w,"valid",valid);
        Assert.Null(loaded.Evidence[valid.Entry.TaskId][0].ObservedSourceId);
        Assert.NotNull(loaded.Evidence[valid.Entry.TaskId][0].Homogeneous);
        // Same source condition repeated twice is valid for bank provenance,
        // not an asserted unique original identity and not a deduplication.
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(Guid.NewGuid(),"wrong-workspace",valid));
        var second=Evidence(w,digest,1,c,2);
        Assert.Equal(2,(await PracticeDirectPdfAliasProofTests.Load(w,"two",valid,second)).Manifest.Entries.Length);
        foreach(var invalid in new[]{
            Evidence(w,digest,1,c,rawChange:r=>r.RemoveAt(1)),
            Evidence(w,digest,1,c,rawChange:r=>r[1]["rawBankBadge"]="СтатГрад"),
            Evidence(w,digest,1,c,rawChange:r=>r[1]["selectedFilter"]="ФИПИ"),
            Evidence(w,digest,1,c,rawChange:r=>r[1]["subject"]="Физика"),
            Evidence(w,digest,1,c,rawChange:r=>r[1]["sourceUuid"]=Uuid1),
            Evidence(w,digest,1,c,rawChange:r=>r[1]["observedOrdinal"]=1),
            Evidence(w,digest,1,c,rawChange:r=>r[1]["sourceFigureCount"]=1),
            Evidence(w,digest,1,c,rawChange:r=>r[1]["sourceCondition"]="Different condition"),
            Evidence(w,digest,1,c,mapChange:m=>m with{PdfOccurrences=[new(1,"Synthetic condition",null),new(2,"Different condition",null)]}),
            Evidence(w,digest,1,c,mapChange:m=>m with{PdfOccurrences=[new(1,"Synthetic condition",null),new(1,"Synthetic condition",null)]}),
            Evidence(w,digest,1,c,mapChange:m=>m with{VisibleCount=1}),
            Evidence(w,digest,1,c,mapChange:m=>m with{BankId="other"}),
            Evidence(w,digest,1,c,change:e=>e with{ObservedSourceId=Uuid1}),
            Evidence(w,digest,1,c,change:e=>e with{Homogeneous=e.Homogeneous! with{OriginalOrdinal=2}})})
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"invalid",invalid));
        var direct=PracticeDirectPdfAliasProofTests.Evidence(w,digest,1,PracticeDirectPdfAliasProofTests.Proof(c,2),Uuid1);
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"mixed",valid,direct));
        var tampered=Evidence(w,digest,1,c);
        var mapFile=loaded.Evidence[valid.Entry.TaskId][0].Homogeneous!.MapFile;
        tampered.Files[mapFile]=Encoding.UTF8.GetBytes("{}");
        Assert.Equal("PRACTICE_BANK_METADATA_HOMOGENEOUS_MAP_DIGEST",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"tampered",tampered))).Message);
    }

    private const string LatexA="hydrated-card-latex-jsonl-v1",LatexB="hydrated-card-latex-jsonl-v2";
    // This fixture has a seven-character unpadded FNV (693d505). The old
    // capture must still require the padded value, while A/B must reject it.
    private const string LeadingZeroCondition="Synthetic condition $x^2$ 6";
    internal static (PracticeBankMetadataBackfill.Entry Entry,Dictionary<string,byte[]> Files) LatexEvidence(
        Guid workspace,string digest,int revision,PracticeBankMetadataBackfill.StoredContent c,string schema,int ordinal=1,
        Action<List<Dictionary<string,object?>>>? rawChange=null,Action<Dictionary<string,object?>>? receiptChange=null,
        Func<PracticeBankMetadataBackfill.HomogeneousMap,PracticeBankMetadataBackfill.HomogeneousMap>? mapChange=null,
        string condition=LeadingZeroCondition,bool padded=false,Func<string,string>? receiptJsonChange=null,string bankId="fipi")
    {
        var sha=PracticeDirectPdfAliasProofTests.Sha;var page=PracticeDirectPdfAliasProofTests.Page;
        Dictionary<string,object?> Card(string uuid,int n)=>new(){{"observedOrdinal",n},{"sourceUuid",uuid},{"sourceUrl","https://bank-zadach.ru/task/"+uuid},
            {"topic",c.Topic},{"subtopic",c.Subtopic},{"number",c.Number},{"exam",c.Exam},{"subject",c.Subject},{"thematicUrl",page},
            {"selectedFilter","Все банки"},{"rawBankBadge","ФИПИ"},{"sourceConditionLatex",condition},{"sourceFigureCount",0},
            {"observedAt",When},{"exportedAt",When},{"reexportPdfSha256",sha},{"sourceProof","Synthetic observed card"}};
        var raw=new List<Dictionary<string,object?>>{Card(Uuid1,1),Card(Uuid2,2)};
        var compact=string.Join("\n",raw.Select(r=>$"{r["observedOrdinal"]}\t{r["sourceUuid"]}\t{condition}"));
        uint fnv=2166136261;foreach(var ch0 in compact)fnv=unchecked((fnv^ch0)*16777619u);
        var fnvText=fnv.ToString(padded?"x8":"x",System.Globalization.CultureInfo.InvariantCulture);
        rawChange?.Invoke(raw);
        var capture=Encoding.UTF8.GetBytes(string.Join("\n",raw.Select(r=>JsonSerializer.Serialize(r,Json)))+"\n");
        var ch=PracticeFilteredPdfProofTests.Hash(capture);
        Dictionary<string,object?> receipt=schema==LatexB?
            new(){{"source",page},{"sourceCardsObserved",2},{"distinctSourceUuids",2},{"selectedFilter","Все банки"},
                {"rawBadges",new Dictionary<string,int>{{"ФИПИ",2}}},{"conditionFigures",0},{"observedAt",When},{"downloadedAt",When},
                {"pdfSha256",sha},{"pdfPages",1},{"pdfHashMatchesHistorical",true},{"pdfOptions","С решениями; Основной способ; Включить пояснения OFF"},
                {"uiConditionWithRawRenderedTexFNV1a32",fnvText},{"uiConditionPacketCharacters",compact.Length},{"manifestSha256",ch},{"caveat","Synthetic observed packet"}}:
            new(){{"observedCount",2},{"bankBadge","ФИПИ (all 2 observed independently, not inferred from selected filter)"},{"figureCount",0},
                {"time",When},{"pdfExportTime",When},{"thematicUrl",page},{"selectedFilter","Все банки"},
                {"exportOptions","solutions ON, main method, explanations OFF"},{"pdfSha256",sha},{"pdfPages",1},
                {"compactRowsFnv1a32",fnvText},{"compactRowsChars",compact.Length},{"warning","Synthetic observed packet"}};
        receiptChange?.Invoke(receipt);
        var receiptText=JsonSerializer.Serialize(receipt,Json);
        if(receiptJsonChange is not null)receiptText=receiptJsonChange(receiptText);
        var receiptBytes=Encoding.UTF8.GetBytes(receiptText);var rh=PracticeFilteredPdfProofTests.Hash(receiptBytes);
        var map=new PracticeBankMetadataBackfill.HomogeneousMap(1,schema,ch,sha,page,c.Exam,c.Subject,c.Number,c.Topic,c.Subtopic,
            "ФИПИ",bankId,When,When,2,rh,[new(1,condition,null),new(2,condition,null)]);
        map=mapChange?.Invoke(map)??map;
        var mapBytes=JsonSerializer.SerializeToUtf8Bytes(map,Json);var mh=PracticeFilteredPdfProofTests.Hash(mapBytes);
        var proof=new PracticeBankMetadataBackfill.HomogeneousPdfProof("pdfs/"+sha+".pdf",sha,ordinal,2,page,c.Exam,c.Subject,
            "captures/"+mh+".json",mh,"captures/"+rh+".json",rh,c);
        var source=PracticeDirectPdfAliasProofTests.Source(ordinal);var provider=PracticeDirectPdfAliasProofTests.Provider;
        var id=PracticeImport.StableId(workspace,provider,"task",source);
        var ev=new PracticeBankMetadataBackfill.Evidence("homogeneous-source-pdf-origin-v1",workspace,id,provider,source,revision,digest,null,
            "reviewed-homogeneous-export-v1","ФИПИ",bankId,page+"#tas-pdf-origin="+sha+":"+ordinal,null,"reviewer A","reviewer B",
            "captures/"+ch+".jsonl",ch,"independently-verified",Checks:new[]{"identity","statement","answer","solution","figures","classification",
                "bankBadge","wholeMultiset","currentStoredContent","sourceScope"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:page,Homogeneous:proof);
        var bytes=JsonSerializer.SerializeToUtf8Bytes(ev,Json);var eh=PracticeFilteredPdfProofTests.Hash(bytes);var ef="evidence/"+eh+".json";
        return(new(id,provider,source,revision,digest,[new(ev.BankId,ev.RawLabel,ef,eh)]),
            new(){{ef,bytes},{"captures/"+ch+".jsonl",capture},{proof.MapFile,mapBytes},{proof.ReceiptFile,receiptBytes},{proof.OriginalPdfFile,PracticeDirectPdfAliasProofTests.Original}});
    }

    [Theory]
    [InlineData(LatexA)]
    [InlineData(LatexB)]
    public async Task HomogeneousRenderedTexUsesExactRawShapeAndOriginalUnpaddedPacket(string schema)
    {
        var w=Guid.NewGuid();var digest=new string('a',64);var c=PracticeDirectPdfAliasProofTests.Current();
        var valid=LatexEvidence(w,digest,1,c,schema);
        var loaded=await PracticeDirectPdfAliasProofTests.Load(w,"latex-valid",valid);
        Assert.Null(loaded.Evidence[valid.Entry.TaskId][0].ObservedSourceId);
        Assert.NotNull(loaded.Evidence[valid.Entry.TaskId][0].Homogeneous);
        var second=LatexEvidence(w,digest,1,c,schema,ordinal:2);
        Assert.Equal(2,(await PracticeDirectPdfAliasProofTests.Load(w,"latex-two",valid,second)).Manifest.Entries.Length);
        // Browser observations are keyed by actual ordinal, not file row
        // order. Complete duplicate-condition multiset remains permitted.
        await PracticeDirectPdfAliasProofTests.Load(w,"latex-reordered",LatexEvidence(w,digest,1,c,schema,rawChange:r=>r.Reverse()));
        await PracticeDirectPdfAliasProofTests.Load(w,"latex-unicode",LatexEvidence(w,digest,1,c,schema,condition:"Synthetic $x^2$ 🧮"));
        var fnv=schema==LatexA?"compactRowsFnv1a32":"uiConditionWithRawRenderedTexFNV1a32";
        var length=schema==LatexA?"compactRowsChars":"uiConditionPacketCharacters";
        var figure=schema==LatexA?"figureCount":"conditionFigures";
        var observed=schema==LatexA?"time":"observedAt";
        var exported=schema==LatexA?"pdfExportTime":"downloadedAt";
        var page=schema==LatexA?"thematicUrl":"source";
        var options=schema==LatexA?"exportOptions":"pdfOptions";
        var count=schema==LatexA?"observedCount":"sourceCardsObserved";
        foreach(var invalid in new[]{
            LatexEvidence(w,digest,1,c,schema,padded:true),
            LatexEvidence(w,digest,1,c,schema,receiptChange:r=>r[fnv]="693D505"),
            LatexEvidence(w,digest,1,c,schema,receiptChange:r=>r[length]=123),
            LatexEvidence(w,digest,1,c,schema,receiptChange:r=>r.Remove(figure)),
            LatexEvidence(w,digest,1,c,schema,receiptChange:r=>r[figure]=1),
            LatexEvidence(w,digest,1,c,schema,receiptChange:r=>r[count]=1),
            LatexEvidence(w,digest,1,c,schema,receiptChange:r=>r["wrongField"]=0),
            LatexEvidence(w,digest,1,c,schema,receiptChange:r=>r[observed]="2026-12-29T04:00:00Z"),
            LatexEvidence(w,digest,1,c,schema,receiptChange:r=>r[exported]="2026-12-29T04:00:00Z"),
            LatexEvidence(w,digest,1,c,schema,receiptChange:r=>r[page]="https://bank-zadach.ru/tasks/00000000-0000-4000-8000-000000000022"),
            LatexEvidence(w,digest,1,c,schema,receiptChange:r=>r[options]="Unknown options"),
            LatexEvidence(w,digest,1,c,schema,receiptChange:r=>r["selectedFilter"]="ФИПИ"),
            LatexEvidence(w,digest,1,c,schema,receiptChange:r=>r["pdfSha256"]=new string('b',64)),
            LatexEvidence(w,digest,1,c,schema,receiptChange:r=>r["pdfPages"]=0),
            LatexEvidence(w,digest,1,c,schema,receiptJsonChange:s=>s.Insert(1,"\"pdfPages\":1,")),
            LatexEvidence(w,digest,1,c,schema,rawChange:r=>r.RemoveAt(1)),
            LatexEvidence(w,digest,1,c,schema,rawChange:r=>r[1]["sourceUuid"]=Uuid1),
            LatexEvidence(w,digest,1,c,schema,rawChange:r=>r[1]["observedOrdinal"]=1),
            LatexEvidence(w,digest,1,c,schema,rawChange:r=>r[1]["sourceUrl"]="https://bank-zadach.ru/task/synthetic-slug"),
            LatexEvidence(w,digest,1,c,schema,rawChange:r=>r[1]["rawBankBadge"]="СтатГрад"),
            LatexEvidence(w,digest,1,c,schema,rawChange:r=>r[1]["sourceFigureCount"]=1),
            LatexEvidence(w,digest,1,c,schema,rawChange:r=>r[1]["sourceTables"]=new[]{new[]{"Synthetic cell"}}),
            LatexEvidence(w,digest,1,c,schema,rawChange:r=>r[1]["sourceCondition"]=null),
            LatexEvidence(w,digest,1,c,schema,rawChange:r=>r[1]["normalizedKaTex"]=null),
            LatexEvidence(w,digest,1,c,schema,rawChange:r=>r[1].Remove("sourceConditionLatex")),
            LatexEvidence(w,digest,1,c,schema,rawChange:r=>r[1]["sourceConditionLatex"]="Different condition"),
            LatexEvidence(w,digest,1,c,schema,rawChange:r=>r[1]["subject"]="Физика"),
            LatexEvidence(w,digest,1,c,schema,rawChange:r=>r[1]["reexportPdfSha256"]=new string('b',64)),
            LatexEvidence(w,digest,1,c,schema,mapChange:m=>m with{CaptureSchema="hydrated-card-latex-jsonl-v3"}),
            LatexEvidence(w,digest,1,c,schema,mapChange:m=>m with{CaptureSchema=schema==LatexA?LatexB:LatexA}),
            LatexEvidence(w,digest,1,c,schema,mapChange:m=>m with{VisibleCount=1}),
            LatexEvidence(w,digest,1,c,schema,mapChange:m=>m with{PdfOccurrences=[new(1,LeadingZeroCondition,null),new(2,"Different condition",null)]}),
            LatexEvidence(w,digest,1,c,schema,mapChange:m=>m with{PdfOccurrences=[new(1,LeadingZeroCondition,"$x^2$"),new(2,LeadingZeroCondition,null)]}),
            LatexEvidence(w,digest,1,c,schema,mapChange:m=>m with{PdfOccurrences=[new(1,LeadingZeroCondition,null),new(1,LeadingZeroCondition,null)]})
        })await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"latex-invalid",invalid));
    }

    [Fact]
    public async Task HomogeneousLatexReceiptBRequiresExactManifestAndOneActualBank()
    {
        var w=Guid.NewGuid();var digest=new string('a',64);var c=PracticeDirectPdfAliasProofTests.Current();
        foreach(var invalid in new[]{
            LatexEvidence(w,digest,1,c,LatexB,receiptChange:r=>r["manifestSha256"]=new string('b',64)),
            LatexEvidence(w,digest,1,c,LatexB,receiptChange:r=>r["distinctSourceUuids"]=1),
            LatexEvidence(w,digest,1,c,LatexB,receiptChange:r=>r["rawBadges"]=new Dictionary<string,int>{{"ФИПИ",1},{"Профиматика",1}}),
            LatexEvidence(w,digest,1,c,LatexB,receiptChange:r=>r["rawBadges"]=new Dictionary<string,int>{{"ФИПИ",1}}),
            LatexEvidence(w,digest,1,c,LatexB,receiptChange:r=>r["pdfHashMatchesHistorical"]=false),
            LatexEvidence(w,digest,1,c,LatexB,receiptChange:r=>r.Remove("pdfHashMatchesHistorical"))
        })await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"latex-b-invalid",invalid));
    }

    [Fact]
    public async Task OriginalHomogeneousReceiptStillRequiresPaddedFNV()
    {
        var w=Guid.NewGuid();var digest=new string('a',64);var c=PracticeDirectPdfAliasProofTests.Current();
        await PracticeDirectPdfAliasProofTests.Load(w,"legacy-padded",Evidence(w,digest,1,c,condition:LeadingZeroCondition));
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeDirectPdfAliasProofTests.Load(w,"legacy-unpadded",
            Evidence(w,digest,1,c,condition:LeadingZeroCondition,legacyUnpaddedFnv:true)));
    }
}
