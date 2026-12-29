using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeFilteredPdfProofTests
{
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
    internal static readonly byte[] Original=Encoding.ASCII.GetBytes("%PDF-1.7\nSynthetic original test only\n%%EOF\n"),Filtered=Encoding.ASCII.GetBytes("%PDF-1.7\nSynthetic filtered test only\n%%EOF\n");
    internal static string Hash(byte[] b)=>Convert.ToHexStringLower(SHA256.HashData(b));
    internal const string Page="https://bank-zadach.ru/tasks/00000000-0000-4000-8000-000000000001",Filter=Page+"?bank=bank-fipi";
    internal const string Provider="bank-zadach-pdf";
    private static byte[] RawObservation(string? exam=null,string? subject=null)=>exam is null&&subject is null?
        JsonSerializer.SerializeToUtf8Bytes(new{thematicUrl=Page,filteredUrl=Filter,selectedLabel="ФИПИ",reexportAllSha256=Hash(Original),filteredSha256=Hash(Filtered),visibleAllCount=2,visibleFilteredCount=1,synthetic=true},Json):
        JsonSerializer.SerializeToUtf8Bytes(new{exam,subject,thematicUrl=Page,filteredUrl=Filter,selectedLabel="ФИПИ",reexportAllSha256=Hash(Original),filteredSha256=Hash(Filtered),visibleAllCount=2,visibleFilteredCount=1,synthetic=true},Json);
    internal static string Source(int n=1)=>"pdf:"+Hash(Original)+":"+n;
    internal static PracticeBankMetadataBackfill.FilteredPdfProof Proof(int original=1,int filtered=1,PracticeBankMetadataBackfill.StoredContent? content=null,string? sourceExam=null,string? sourceSubject=null)=>new(
        "pdfs/"+Hash(Original)+".pdf",Hash(Original),original,2,Page,2,"pdfs/"+Hash(Filtered)+".pdf",Hash(Filtered),filtered,1,Filter,1,"2026-12-29T00:00:00Z",
        "captures/"+Hash(RawObservation(sourceExam,sourceSubject))+".json",Hash(RawObservation(sourceExam,sourceSubject)),content??new("ОГЭ","Математика",8,"QA","",null,null,null,null,
            JsonSerializer.SerializeToElement(new[]{new{type="text",text="fixture"}},Json),JsonSerializer.SerializeToElement(new{kind="exact",accepted=new[]{"2"}},Json),
            JsonSerializer.SerializeToElement(Array.Empty<object>(),Json),[new("ОГЭ","Математика",8,"QA","")],[]),sourceExam,sourceSubject);
    internal static (PracticeBankMetadataBackfill.Entry Entry,Dictionary<string,byte[]> Files) Evidence(Guid workspace,string digest,int revision,PracticeBankMetadataBackfill.FilteredPdfProof p,
        Func<PracticeBankMetadataBackfill.Evidence,PracticeBankMetadataBackfill.Evidence>? change=null)
    {
        var legacy=p.SourceExam is null&&p.SourceSubject is null;
        var capture=legacy?JsonSerializer.SerializeToUtf8Bytes(new{originalPageUrl=p.OriginalPageUrl,filteredPageUrl=p.FilteredPageUrl,rawLabel="ФИПИ",capturedUtc=p.CapturedUtc,
            originalPdfSha256=p.OriginalPdfSha256,filteredPdfSha256=p.FilteredPdfSha256,originalVisibleCount=p.OriginalVisibleCount,originalExportCount=p.OriginalExportCount,
            filteredVisibleCount=p.FilteredVisibleCount,filteredExportCount=p.FilteredExportCount,sourceObservationSha256=p.SourceObservationSha256},Json):
            JsonSerializer.SerializeToUtf8Bytes(new PracticeBankMetadataBackfill.FilterReceipt(p.OriginalPageUrl,p.FilteredPageUrl,"ФИПИ",p.CapturedUtc,p.OriginalPdfSha256,p.FilteredPdfSha256,
            p.OriginalVisibleCount,p.OriginalExportCount,p.FilteredVisibleCount,p.FilteredExportCount,p.SourceObservationSha256,p.SourceExam,p.SourceSubject),Json);
        var ch=Hash(capture);var source=Source(p.OriginalOrdinal);var id=PracticeImport.StableId(workspace,Provider,"task",source);
        var ev=new PracticeBankMetadataBackfill.Evidence("exact-filtered-pdf-occurrence",workspace,id,Provider,source,revision,digest,null,"exact-filtered-pdf-occurrence","ФИПИ","fipi",
            p.FilteredPageUrl+"#tas-pdf-occurrence="+p.FilteredPdfSha256+":"+p.FilteredOrdinal,null,"reviewer A","reviewer B","captures/"+ch+".json",ch,"independently-verified",
            Checks:new[]{"identity","statement","answer","solution","figures","classification","bankFilter","uniqueMatch","currentStoredContent"}.Concat(p.SourceExam is not null||p.SourceSubject is not null?new[]{"sourceScope"}:Array.Empty<string>()).ToDictionary(x=>x,x=>true),EvidencePageUrl:p.FilteredPageUrl,Filtered:p);
        ev=change?.Invoke(ev)??ev;var text=JsonSerializer.Serialize(ev,Json);
        if(legacy)text=text.Replace(",\"sourceExam\":null,\"sourceSubject\":null","",StringComparison.Ordinal); // Literal v1 proof omits these properties.
        var bytes=Encoding.UTF8.GetBytes(text);var sha=Hash(bytes);var ef="evidence/"+sha+".json";
        return(new(id,Provider,source,revision,digest,[new(ev.BankId,ev.RawLabel,ef,sha)]),new(){{ef,bytes},{"captures/"+ch+".json",capture},{"pdfs/"+Hash(Original)+".pdf",Original},{"pdfs/"+Hash(Filtered)+".pdf",Filtered},{"captures/"+Hash(RawObservation(p.SourceExam,p.SourceSubject))+".json",RawObservation(p.SourceExam,p.SourceSubject)}});
    }
    internal static byte[] Zip(Guid workspace,string snapshot,params (PracticeBankMetadataBackfill.Entry Entry,Dictionary<string,byte[]> Files)[] items)
    {
        using var buffer=new MemoryStream();using(var zip=new ZipArchive(buffer,ZipArchiveMode.Create,true))
        {
            var files=items.SelectMany(i=>i.Files).GroupBy(x=>x.Key,StringComparer.Ordinal).ToDictionary(x=>x.Key,x=>x.First().Value,StringComparer.Ordinal);
            files.Add("manifest.json",JsonSerializer.SerializeToUtf8Bytes(new PracticeBankMetadataBackfill.Manifest(1,workspace,snapshot,items.Select(x=>x.Entry).ToArray()),Json));
            foreach(var (path,bytes) in files){using var stream=zip.CreateEntry(path).Open();stream.Write(bytes);}
        }
        return buffer.ToArray();
    }
    private static async Task<PracticeBankMetadataBackfill.Loaded> Load(byte[] zip)
    {
        var dir=Directory.CreateTempSubdirectory("qa-filtered-proof-");try{return await PracticeOwnerBankMetadataEndpoints.LoadZipAsync(zip,dir.FullName,CancellationToken.None);}finally{dir.Delete(true);}
    }
    [Fact]
    public async Task GeneralizedFilteredProofBindsSourceScopeAndRejectsCrossSubjectOrOtherExam()
    {
        var w=Guid.NewGuid();var digest=new string('b',64);var math=Proof().CurrentStoredContent;
        var physics=math with{Exam="ЕГЭ",Subject="Физика",Classifications=[new("ЕГЭ","Физика",8,"QA","")]};
        var chemistry=math with{Exam="ОГЭ",Subject="Химия",Classifications=[new("ОГЭ","Химия",8,"QA","")]};
        foreach(var c in new[]{physics,chemistry})
        {
            var valid=Evidence(w,digest,1,Proof(content:c,sourceExam:c.Exam,sourceSubject:c.Subject));
            var loaded=await Load(Zip(w,"scope",valid));
            Assert.Equal(c.Subject,loaded.Evidence[valid.Entry.TaskId][0].Filtered!.SourceSubject);
        }
        var invalid=new[]{
            Proof(content:physics), // no observed source taxonomy
            Proof(content:physics,sourceExam:"ЕГЭ",sourceSubject:"Химия"), // source subject mismatch
            Proof(content:physics,sourceExam:"ОГЭ",sourceSubject:"Физика"), // source exam mismatch
            Proof(content:physics,sourceExam:"ЕГЭ"), // partial scope
            Proof(content:physics with{Exam="МЦКО",Classifications=[new("МЦКО","Физика",8,"QA","")]},sourceExam:"МЦКО",sourceSubject:"Физика"),
            Proof(content:physics with{Exam=PracticeMathBlueprint.ProfileExam,Classifications=[new(PracticeMathBlueprint.ProfileExam,"Физика",8,"QA","")]},sourceExam:PracticeMathBlueprint.ProfileExam,sourceSubject:"Физика"),
            Proof(content:physics with{Classifications=[new("ЕГЭ","Физика",8,"QA",""),new("ЕГЭ","Химия",8,"QA","")]},sourceExam:"ЕГЭ",sourceSubject:"Физика"),
            Proof(content:physics with{Classifications=[new("ЕГЭ","Физика",8,"QA",""),new("ОГЭ","Физика",8,"QA","")]},sourceExam:"ЕГЭ",sourceSubject:"Физика")
        };
        foreach(var proof in invalid)
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"scope-invalid",Evidence(w,digest,1,proof))));
        // The raw independently observed taxonomy is also required, not just the supplied proof fields.
        var scoped=Proof(content:physics,sourceExam:"ЕГЭ",sourceSubject:"Физика");
        await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"scope-review-missing",Evidence(w,digest,1,scoped,e=>e with{Checks=e.Checks!.Where(x=>x.Key!="sourceScope").ToDictionary(x=>x.Key,x=>x.Value)}))));
        var wrongRaw=Evidence(w,digest,1,scoped with{SourceObservationFile="captures/"+Hash(RawObservation("ЕГЭ","Химия"))+".json",SourceObservationSha256=Hash(RawObservation("ЕГЭ","Химия"))});
        wrongRaw.Files.Remove(scoped.SourceObservationFile);
        wrongRaw.Files["captures/"+Hash(RawObservation("ЕГЭ","Химия"))+".json"]=RawObservation("ЕГЭ","Химия");
        Assert.Equal("PRACTICE_BANK_METADATA_FILTERED_SOURCE_SCOPE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"raw-scope-invalid",wrongRaw)))).Message);
    }
    [Fact]
    public async Task FilteredZipAcceptsOnlyExactBoundedProofArtifactsAndNoInventedId()
    {
        var w=Guid.NewGuid();var digest=new string('a',64);var proof=Proof();
        var valid=Evidence(w,digest,1,proof);
        using(var old=JsonDocument.Parse(valid.Files[valid.Entry.Memberships[0].EvidenceFile])){var f=old.RootElement.GetProperty("filtered");Assert.False(f.TryGetProperty("sourceExam",out _));Assert.False(f.TryGetProperty("sourceSubject",out _));}
        var loaded=await Load(Zip(w,"valid",valid));Assert.Null(loaded.Evidence[valid.Entry.TaskId][0].ObservedSourceId);
        foreach(var invalid in new[]{Evidence(w,digest,1,proof,e=>e with{ObservedSourceId=Guid.NewGuid().ToString("D")}),
            Evidence(w,digest,1,proof,e=>e with{Checks=e.Checks!.Where(x=>x.Key!="currentStoredContent").ToDictionary(x=>x.Key,x=>x.Value)}),
            Evidence(w,digest,1,proof with{FilteredVisibleCount=2}),Evidence(w,digest,1,proof with{FilteredOrdinal=2}),
            Evidence(w,digest,1,proof with{FilteredPageUrl=Page+"?bank=other"}),Evidence(w,digest,1,proof,e=>e with{SourceRef=Filter}),
            Evidence(w,digest,1,proof,e=>e with{IndependentReviewer=e.Reviewer})})
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"invalid",invalid)));
        var tampered=Evidence(w,digest,1,proof);tampered.Files[proof.OriginalPdfFile]=Filtered;
        Assert.Equal("PRACTICE_BANK_METADATA_FILTERED_PDF_DIGEST",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"tampered",tampered)))).Message);
        var extra=Evidence(w,digest,1,proof);extra.Files.Add("pdfs/"+new string('f',64)+".pdf",Filtered);
        Assert.Equal("PRACTICE_BANK_METADATA_ARCHIVE_PATH",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"extra",extra)))).Message);
        var duplicate=Evidence(w,digest,1,Proof(2));
        Assert.Equal("PRACTICE_BANK_METADATA_AMBIGUOUS_FILTERED_OCCURRENCE",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>Load(Zip(w,"duplicate",valid,duplicate)))).Message);
    }
    [Fact]
    public async Task OrdinaryImportCannotCreateOrReuseInternalRecoveryReceiptProviders()
    {
        var workspace=Guid.NewGuid();var dir=Directory.CreateTempSubdirectory("qa-reserved-receipt-provider-");
        try
        {
            var path=Path.Combine(dir.FullName,"manifest.json");
            var snapshot="forged-receipt";
            PracticeImportManifest Manifest(string provider)=>new(1,new(provider,snapshot),[],[],[],[],null,null);
            foreach(var provider in new[]{"tas-bank-metadata-backfill-v1","tas-bank-metadata-evidence-v1","tas-bank-metadata-filtered-evidence-v1","tas-bank-metadata-evidence-bundle-v1","TAS-BANK-METADATA-EVIDENCE-V1"})
            {
                var m=Manifest(provider);
                await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(m,Json));
                const string error="PRACTICE_IMPORT_RESERVED_PROVIDER";
                Assert.Equal(error,(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeImport.LoadAsync(path,CancellationToken.None))).Message);
                // Even a directly constructed loaded package or internal call cannot reach a receipt/database/asset write.
                var loaded=new PracticeImportLoaded(m,dir.FullName,new string('d',64),new(0,0,0,0,0,0,0,0));
                Assert.Equal(error,(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeImport.ReadReceiptDigestAsync(null!,workspace,loaded,CancellationToken.None))).Message);
                Assert.Equal(error,(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeImport.RequireInsertOnlyAsync(null!,workspace,m,CancellationToken.None))).Message);
                Assert.Equal(error,(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeImport.ApplyAsync(null!,null!,workspace,loaded,0,CancellationToken.None))).Message);
            }
            foreach(var provider in new[]{"bank-zadach-pdf","bank-zadach","tas-original","synthetic-fixture"})
            {
                await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(Manifest(provider),Json));
                var loaded=await PracticeImport.LoadAsync(path,CancellationToken.None);
                Assert.Equal(provider,loaded.Manifest.Source.Provider);
            }
        }
        finally{dir.Delete(true);}
    }

}
