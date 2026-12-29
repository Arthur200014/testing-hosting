using System.Security.Cryptography;
using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeDirectPdfAliasProofTests
{
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
    internal static readonly byte[] Original=PracticeFilteredPdfProofTests.Original;
    internal static string Sha=>PracticeFilteredPdfProofTests.Hash(Original);
    internal const string Page=PracticeFilteredPdfProofTests.Page,Provider="bank-zadach-pdf";
    internal static string Source(int n=1)=>"pdf:"+Sha+":"+n;
    internal static PracticeBankMetadataBackfill.StoredContent Current()=>PracticeFilteredPdfProofTests.Proof().CurrentStoredContent;
    internal static PracticeBankMetadataBackfill.DirectPdfAliasProof Proof(PracticeBankMetadataBackfill.StoredContent? content=null,int ordinal=1)
    {
        var c=content??Current();
        return new("pdfs/"+Sha+".pdf",Sha,ordinal,2,Page,2,"2026-12-29T00:00:00Z",c.Exam,c.Subject,c);
    }
    internal static (PracticeBankMetadataBackfill.Entry Entry,Dictionary<string,byte[]> Files) Evidence(Guid workspace,string digest,int revision,
        PracticeBankMetadataBackfill.DirectPdfAliasProof proof,string observed,
        Action<Dictionary<string,object?>>? rawChange=null,Func<PracticeBankMetadataBackfill.Evidence,PracticeBankMetadataBackfill.Evidence>? change=null)
    {
        var c=proof.CurrentStoredContent;var url="https://bank-zadach.ru/task/"+observed;
        var raw=new Dictionary<string,object?>{{"sourceUuid",observed},{"sourceUrl",url},{"rawBankBadge","ФИПИ"},
            {"rawBankBadgeStatus","observed from fully hydrated card"},{"thematicUrl",Page},{"expectedPdfSha256",Sha},{"reexportPdfSha256",Sha},
            {"sourceConditionText","Synthetic condition"},{"exam",proof.SourceExam},{"subject",proof.SourceSubject},{"number",c.Number},{"topic",c.Topic},{"subtopic",c.Subtopic}};
        rawChange?.Invoke(raw);var capture=JsonSerializer.SerializeToUtf8Bytes(raw,Json);var ch=PracticeFilteredPdfProofTests.Hash(capture);
        var source=Source(proof.OriginalOrdinal);var id=PracticeImport.StableId(workspace,Provider,"task",source);
        var ev=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-card-v2",workspace,id,Provider,source,revision,digest,observed,
            "reviewed-pdf-alias-v2","ФИПИ","fipi",url,null,"reviewer A","reviewer B","captures/"+ch+".json",ch,"independently-verified",
            Checks:new[]{"identity","statement","answer","solution","figures","classification","bankBadge","uniqueMatch","currentStoredContent","sourceScope"}.ToDictionary(x=>x,x=>true),
            EvidencePageUrl:Page,DirectPdf:proof);
        ev=change?.Invoke(ev)??ev;
        var bytes=JsonSerializer.SerializeToUtf8Bytes(ev,Json);var eh=PracticeFilteredPdfProofTests.Hash(bytes);var ef="evidence/"+eh+".json";
        return(new(id,Provider,source,revision,digest,[new(ev.BankId,ev.RawLabel,ef,eh)]),
            new(){{ef,bytes},{"captures/"+ch+".json",capture},{"pdfs/"+Sha+".pdf",Original}});
    }
    internal static async Task<PracticeBankMetadataBackfill.Loaded> Load(Guid workspace,string snapshot,params (PracticeBankMetadataBackfill.Entry Entry,Dictionary<string,byte[]> Files)[] items)
    {
        var dir=Directory.CreateTempSubdirectory("qa-direct-pdf-v2-");try
        {
            return await PracticeOwnerBankMetadataEndpoints.LoadZipAsync(PracticeFilteredPdfProofTests.Zip(workspace,snapshot,items),dir.FullName,CancellationToken.None);
        }finally{dir.Delete(true);}
    }
    internal static PracticeBankMetadataBackfill.Evidence AsV1(PracticeBankMetadataBackfill.Evidence e)=>e with{
        Type="source-card-badge",MatchKind="reviewed-pdf-alias",DirectPdf=null,
        Checks=new[]{"identity","statement","answer","solution","figures","bankBadge"}.ToDictionary(x=>x,x=>true)};
    [Fact]
    public async Task DirectPdfV2RequiresActualCardIdentityExactSourceScopeAndOriginalArtifact()
    {
        var w=Guid.NewGuid();var digest=new string('a',64);var uuid=Guid.NewGuid().ToString("D");var proof=Proof();
        var valid=Evidence(w,digest,1,proof,uuid);var loaded=await Load(w,"valid",valid);
        Assert.Equal(uuid,loaded.Evidence[valid.Entry.TaskId][0].ObservedSourceId);
        Assert.NotNull(loaded.Evidence[valid.Entry.TaskId][0].DirectPdf);
        var math=Current() with{Exam="ЕГЭ (базовый уровень)",Classifications=[new("ЕГЭ (базовый уровень)","Математика",8,"QA","")]};
        var legacySourceTrack=Evidence(w,digest,1,Proof(math),uuid,raw=>{raw.Remove("subject");raw["track"]="ege_math_base";});
        Assert.NotNull((await Load(w,"observed-track",legacySourceTrack)).Evidence[legacySourceTrack.Entry.TaskId][0].DirectPdf);
        var physics=Current() with{Exam="ЕГЭ",Subject="Физика",Classifications=[new("ЕГЭ","Физика",8,"QA","")]};
        var scoped=Evidence(w,digest,1,Proof(physics),uuid);
        Assert.NotNull((await Load(w,"physics",scoped)).Evidence[scoped.Entry.TaskId][0].DirectPdf);
        foreach(var invalid in new[]{
            Evidence(w,digest,1,proof,uuid,raw=>raw["rawBankBadge"]="СтатГрад"),
            Evidence(w,digest,1,proof,uuid,raw=>raw["sourceUuid"]=Guid.NewGuid().ToString("D")),
            Evidence(w,digest,1,proof,uuid,raw=>raw["sourceConditionText"]=""),
            Evidence(w,digest,1,proof,uuid,raw=>raw["reexportPdfSha256"]=new string('b',64)),
            Evidence(w,digest,1,proof,uuid,raw=>raw["sourceUrl"]="https://bank-zadach.ru/task/"+uuid+"?bank=bank-fipi"),
            Evidence(w,digest,1,proof,uuid,raw=>raw["subject"]="Физика"),
            Evidence(w,digest,1,Proof(physics),uuid,raw=>raw.Remove("subject")),
            Evidence(w,digest,1,proof,uuid,change:e=>e with{DirectPdf=proof with{OriginalOrdinal=2}}),
            Evidence(w,digest,1,proof,uuid,change:e=>e with{SourceRef=e.SourceRef+"?bank=bank-fipi"}),
            Evidence(w,digest,1,proof,uuid,change:e=>e with{Checks=e.Checks!.Where(x=>x.Key!="currentStoredContent").ToDictionary(x=>x.Key,x=>x.Value)})})
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(w,"invalid",invalid));
        var tampered=Evidence(w,digest,1,proof,uuid);tampered.Files[proof.OriginalPdfFile]=PracticeFilteredPdfProofTests.Filtered;
        Assert.Equal("PRACTICE_BANK_METADATA_DIRECT_PDF_DIGEST",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(w,"tampered",tampered))).Message);
        var duplicate=Evidence(w,digest,1,Proof(ordinal:2),uuid);
        Assert.Equal("PRACTICE_BANK_METADATA_AMBIGUOUS_ALIAS",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(w,"duplicate",valid,duplicate))).Message);
        var v1=Evidence(w,digest,1,Proof(ordinal:2),Guid.NewGuid().ToString("D"),change:AsV1);
        Assert.Equal("PRACTICE_BANK_METADATA_MIXED_PROOF_TYPES",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(w,"mixed",valid,v1))).Message);
    }
}
