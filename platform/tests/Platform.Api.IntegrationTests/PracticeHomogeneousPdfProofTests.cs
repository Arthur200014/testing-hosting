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
        Func<PracticeBankMetadataBackfill.Evidence,PracticeBankMetadataBackfill.Evidence>? change=null,int count=2)
    {
        var sha=PracticeDirectPdfAliasProofTests.Sha;var page=PracticeDirectPdfAliasProofTests.Page;
        Dictionary<string,object?> Card(string uuid,int n)=>new(){{"observedOrdinal",n},{"sourceUuid",uuid},{"sourceUrl","https://bank-zadach.ru/task/"+uuid},
            {"topic",c.Topic},{"subtopic",c.Subtopic},{"number",c.Number},{"exam",c.Exam},{"subject",c.Subject},{"thematicUrl",page},
            {"selectedFilter","Все банки"},{"rawBankBadge","ФИПИ"},{"sourceCondition","Synthetic condition"},{"sourceFigureCount",0},
            {"observedAt",When},{"exportedAt",When},{"reexportPdfSha256",sha},{"sourceProof","Synthetic observed card"}};
        var raw=Enumerable.Range(1,count).Select(n=>Card(n==1?Uuid1:n==2?Uuid2:$"00000000-0000-4000-8000-{n+10:000000000000}",n)).ToList();
        var compact=string.Join("\n",raw.Select(r=>$"{r["observedOrdinal"]}\t{r["sourceUuid"]}\tSynthetic condition"));uint fnv=2166136261;
        foreach(var ch0 in compact)fnv=unchecked((fnv^ch0)*16777619u);
        var receipt=new PracticeBankMetadataBackfill.HomogeneousCaptureReceipt(count,$"ФИПИ (all {count} observed independently, not inferred from selected filter)",0,
            When,When,page,"Все банки","solutions ON, main method, explanations OFF",sha,1,fnv.ToString("x8"),compact.Length,"Synthetic");
        var receiptBytes=JsonSerializer.SerializeToUtf8Bytes(receipt,Json);var rh=PracticeFilteredPdfProofTests.Hash(receiptBytes);
        rawChange?.Invoke(raw);
        var capture=Encoding.UTF8.GetBytes(string.Join("\n",raw.Select(r=>JsonSerializer.Serialize(r,Json)))+"\n");
        var ch=PracticeFilteredPdfProofTests.Hash(capture);
        var map=new PracticeBankMetadataBackfill.HomogeneousMap(1,"hydrated-card-jsonl-v1",ch,sha,page,c.Exam,c.Subject,c.Number,c.Topic,c.Subtopic,
            "ФИПИ","fipi",When,When,count,rh,Enumerable.Range(1,count).Select(n=>new PracticeBankMetadataBackfill.HomogeneousOccurrence(n,"Synthetic condition",null)).ToArray());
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
}
