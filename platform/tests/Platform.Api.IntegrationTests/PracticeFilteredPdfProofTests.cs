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
    private static byte[] RawObservation()=>JsonSerializer.SerializeToUtf8Bytes(new{thematicUrl=Page,filteredUrl=Filter,selectedLabel="ФИПИ",reexportAllSha256=Hash(Original),filteredSha256=Hash(Filtered),visibleAllCount=2,visibleFilteredCount=1,synthetic=true},Json);
    internal static string Source(int n=1)=>"pdf:"+Hash(Original)+":"+n;
    internal static PracticeBankMetadataBackfill.FilteredPdfProof Proof(int original=1,int filtered=1,PracticeBankMetadataBackfill.StoredContent? content=null)=>new(
        "pdfs/"+Hash(Original)+".pdf",Hash(Original),original,2,Page,2,"pdfs/"+Hash(Filtered)+".pdf",Hash(Filtered),filtered,1,Filter,1,"2026-12-29T00:00:00Z",
        "captures/"+Hash(RawObservation())+".json",Hash(RawObservation()),content??new("ОГЭ","Математика",8,"QA","",null,null,null,null,
            JsonSerializer.SerializeToElement(new[]{new{type="text",text="fixture"}},Json),JsonSerializer.SerializeToElement(new{kind="exact",accepted=new[]{"2"}},Json),
            JsonSerializer.SerializeToElement(Array.Empty<object>(),Json),[new("ОГЭ","Математика",8,"QA","")],[]));
    internal static (PracticeBankMetadataBackfill.Entry Entry,Dictionary<string,byte[]> Files) Evidence(Guid workspace,string digest,int revision,PracticeBankMetadataBackfill.FilteredPdfProof p,
        Func<PracticeBankMetadataBackfill.Evidence,PracticeBankMetadataBackfill.Evidence>? change=null)
    {
        var capture=JsonSerializer.SerializeToUtf8Bytes(new PracticeBankMetadataBackfill.FilterReceipt(p.OriginalPageUrl,p.FilteredPageUrl,"ФИПИ",p.CapturedUtc,p.OriginalPdfSha256,p.FilteredPdfSha256,
            p.OriginalVisibleCount,p.OriginalExportCount,p.FilteredVisibleCount,p.FilteredExportCount,p.SourceObservationSha256),Json);
        var ch=Hash(capture);var source=Source(p.OriginalOrdinal);var id=PracticeImport.StableId(workspace,Provider,"task",source);
        var ev=new PracticeBankMetadataBackfill.Evidence("exact-filtered-pdf-occurrence",workspace,id,Provider,source,revision,digest,null,"exact-filtered-pdf-occurrence","ФИПИ","fipi",
            p.FilteredPageUrl+"#tas-pdf-occurrence="+p.FilteredPdfSha256+":"+p.FilteredOrdinal,null,"reviewer A","reviewer B","captures/"+ch+".json",ch,"independently-verified",
            Checks:new[]{"identity","statement","answer","solution","figures","classification","bankFilter","uniqueMatch","currentStoredContent"}.ToDictionary(x=>x,x=>true),EvidencePageUrl:p.FilteredPageUrl,Filtered:p);
        ev=change?.Invoke(ev)??ev;var bytes=JsonSerializer.SerializeToUtf8Bytes(ev,Json);var sha=Hash(bytes);var ef="evidence/"+sha+".json";
        return(new(id,Provider,source,revision,digest,[new(ev.BankId,ev.RawLabel,ef,sha)]),new(){{ef,bytes},{"captures/"+ch+".json",capture},{"pdfs/"+Hash(Original)+".pdf",Original},{"pdfs/"+Hash(Filtered)+".pdf",Filtered},{"captures/"+Hash(RawObservation())+".json",RawObservation()}});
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
    public async Task FilteredZipAcceptsOnlyExactBoundedProofArtifactsAndNoInventedId()
    {
        var w=Guid.NewGuid();var digest=new string('a',64);var proof=Proof();
        var valid=Evidence(w,digest,1,proof);var loaded=await Load(Zip(w,"valid",valid));Assert.Null(loaded.Evidence[valid.Entry.TaskId][0].ObservedSourceId);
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
}
