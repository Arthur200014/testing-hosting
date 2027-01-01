using System.IO.Compression;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// Only the existing primary-site workspace owner can submit a reviewed recovery
// bundle. A normal practice import token cannot authorize metadata repair.
internal static partial class PracticeOwnerBankMetadataEndpoints
{
    internal const int MaxZipBytes=8*1024*1024;
    private const int MaxExpanded=16*1024*1024;
    private const int MaxEntries=256;
    private const string Header="X-Practice-Plan";
    internal static string PlanBinding(string archiveDigest)=>PracticeEndpoints.Digest("tas-bank-metadata-plan-v1:"+archiveDigest);
    internal static void Map(WebApplication app)
    {
        var owner=app.MapGroup("/api/v1/teacher/practice/bank-metadata")
            .RequireAuthorization("workspace-owner").WithMetadata(RestrictedAccessPilot.Covered)
            .AddEndpointFilter(async(c,next)=>{
                var h=c.HttpContext.Response.Headers;h.CacheControl="no-store";
                h["X-Content-Type-Options"]="nosniff";h["Cross-Origin-Resource-Policy"]="same-origin";
                return await next(c);
            });
        PracticeBankCanonicalIdentity.Map(owner);
        PracticeMathEgeRegistration.Map(owner);
        PracticeReviewedClassification.Map(owner);
        PracticeReviewedSolutions.Map(owner);
        PracticeCatalogSuppression.Map(owner);
        owner.MapPost("/purge/plan",PurgePlan).WithMetadata(new RequestSizeLimitAttribute(2048)).RequireRateLimiting("practice-bank-audit");
        owner.MapPost("/purge/apply",PurgeApply).WithMetadata(new RequestSizeLimitAttribute(2048)).RequireRateLimiting("file-uploads");
        owner.MapPost("/purge-assets/plan",OrphanPlan).WithMetadata(new RequestSizeLimitAttribute(2048)).RequireRateLimiting("practice-bank-audit");
        owner.MapPost("/purge-assets/apply",OrphanApply).WithMetadata(new RequestSizeLimitAttribute(2048)).RequireRateLimiting("file-uploads");
        owner.MapPost("/typed-proof-export",PracticeOwnerTypedProofExport.Export).WithMetadata(new RequestSizeLimitAttribute(PracticeOwnerTypedProofExport.MaxRequestBytes)).RequireRateLimiting("practice-bank-audit");
        owner.MapPost("/plan",Plan).WithMetadata(new RequestSizeLimitAttribute(MaxZipBytes)).RequireRateLimiting("file-uploads");
        owner.MapPost("/apply",Apply).WithMetadata(new RequestSizeLimitAttribute(MaxZipBytes)).RequireRateLimiting("file-uploads");
    }
    private static IResult Error(int status,string code)=>Results.Json(new{code},statusCode:status);
    internal static bool Actor(ClaimsPrincipal p,out Guid workspace,out Guid member)
    {
        member=Guid.Empty;
        return Guid.TryParse(p.FindFirstValue("workspace_id"),out workspace)&&workspace!=Guid.Empty&&
            Guid.TryParse(p.FindFirstValue("membership_id"),out member)&&member!=Guid.Empty&&
            p.FindFirstValue("role")=="teacher"&&p.FindFirstValue("workspace_role")=="owner";
    }
    internal static bool ExactOrigin(HttpRequest r,bool statementMode=false)=>(r.Query.Count==0||statementMode&&r.Query.Count==1&&r.Query.Keys.Single()=="statements"&&r.Query.TryGetValue("statements",out var value)&&value.Count==1&&(value[0]=="true"||value[0]=="with-images"))&&r.Headers.Origin.Count==1&&
        r.Headers.Origin[0]==PracticeOwnerImportEndpoints.PrimarySite&&
        (!r.Headers.TryGetValue("Sec-Fetch-Site",out var site)||site.Count==1&&site[0]=="same-origin");
    private static async Task<bool> CurrentOwner(ClaimsPrincipal p,PlatformDbContext db,IAuthorizationService authorization,
        TimeProvider clock,CancellationToken ct)
    {
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var allowed=await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock,"workspace-owner");
        if(allowed)await tx.CommitAsync(ct);
        return allowed;
    }
    internal static int MetadataArchiveLimit(bool attributionOnly,bool currentBulkOnly,bool originalOccurrenceOnly=false)=>attributionOnly||currentBulkOnly||originalOccurrenceOnly?100:25;
    internal static async Task<PracticeBankMetadataBackfill.Loaded> LoadZipAsync(byte[] bytes,string dir,CancellationToken ct)
    {
        if(bytes.Length is <=0 or >MaxZipBytes)throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ARCHIVE_SIZE");
        using var buffer=new MemoryStream(bytes,writable:false);
        using var zip=new ZipArchive(buffer,ZipArchiveMode.Read,false);
        if(zip.Entries.Count is <3 or >MaxEntries)throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ARCHIVE_ENTRIES");
        var names=new HashSet<string>(StringComparer.Ordinal);long expanded=0;
        foreach(var entry in zip.Entries)
        {
            ct.ThrowIfCancellationRequested();
            var name=entry.FullName;var manifest=name=="manifest.json";
            if(!names.Add(name)||!manifest&&!Regex.IsMatch(name,@"\A(?:evidence/[0-9a-f]{64}\.json|captures/[0-9a-f]{64}\.(?:png|jpg|pdf|json|jsonl|b64|tsv)|pdfs/[0-9a-f]{64}\.pdf)\z"))
                throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ARCHIVE_PATH");
            var mode=(entry.ExternalAttributes>>16)&0xf000;
            if((mode!=0&&mode!=0x8000)||(entry.ExternalAttributes&0x410)!=0)
                throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ARCHIVE_PATH");
            long cap=manifest?4*1024*1024L:name.StartsWith("evidence/",StringComparison.Ordinal)?64*1024L:8*1024*1024L;
            if(entry.Length is <=0||entry.Length>cap||entry.CompressedLength<0||entry.CompressedLength>bytes.Length||
                (expanded+=entry.Length)>MaxExpanded)throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ARCHIVE_SIZE");
            var path=Path.Combine(dir,name);Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            await using var input=entry.Open();
            await using var output=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None,
                32768,FileOptions.Asynchronous|FileOptions.SequentialScan);
            await PracticeOwnerImportEndpoints.CopyBounded(input,output,entry.Length,ct);
            if(output.Length!=entry.Length)throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ARCHIVE_SIZE");
        }
        if(!names.Contains("manifest.json"))throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ARCHIVE_PATH");
        var loaded=await PracticeBankMetadataBackfill.LoadAsync(Path.Combine(dir,"manifest.json"),ct);
        var attributionOnly=loaded.Evidence.Values.SelectMany(x=>x).All(x=>x.Attribution is not null);
        var currentBulkOnly=loaded.Evidence.Values.SelectMany(x=>x).All(PracticeBankMetadataBackfill.IsCurrentBulkSource);
        var originalOccurrenceOnly=loaded.Evidence.Values.SelectMany(x=>x).All(PracticeBankMetadataBackfill.IsOriginalOccurrence);
        if(loaded.Manifest.Entries.Length>MetadataArchiveLimit(attributionOnly,currentBulkOnly,originalOccurrenceOnly))throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ARCHIVE_SIZE");
        var used=new HashSet<string>(StringComparer.Ordinal){"manifest.json"};
        foreach(var row in loaded.Manifest.Entries)
            foreach(var m in row.Memberships)
            {
                if(m.EvidenceFile!="evidence/"+m.EvidenceSha256+".json")
                    throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ARCHIVE_PATH");
                used.Add(m.EvidenceFile);
            }
        foreach(var evidence in loaded.Evidence.Values.SelectMany(x=>x))
        {
            if(evidence.CaptureFile!="captures/"+evidence.CaptureSha256+Path.GetExtension(evidence.CaptureFile))
                throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ARCHIVE_PATH");
            used.Add(evidence.CaptureFile);
            if(evidence.Filtered is {} proof){used.Add(proof.OriginalPdfFile);used.Add(proof.FilteredPdfFile);used.Add(proof.SourceObservationFile);}
            if(evidence.DirectPdf is {} direct)used.Add(direct.OriginalPdfFile);
            if(evidence.DirectPdfV3 is {} directV3){used.Add(directV3.Original.OriginalPdfFile);if(directV3.CaptureManifest is {} mixed)used.Add(mixed.ReceiptFile);}
            if(evidence.Homogeneous is {} homogeneous){used.Add(homogeneous.OriginalPdfFile);used.Add(homogeneous.MapFile);used.Add(homogeneous.ReceiptFile);}
            else if(evidence.OriginalOccurrence is {} original){used.Add(original.ReceiptFile);used.Add(original.SourcePdfFile);used.Add(original.ReviewFile);used.Add(original.SelectionFile);}
            else if(evidence.CurrentSource is {} currentSource){used.Add(currentSource.WitnessFile);used.Add(currentSource.ObservationFile);if(currentSource.TextDescriptor?.SourcePdfFile is {} reexport)used.Add(reexport);if(currentSource.BulkDescriptor is {} bulk)used.Add(bulk.SourcePdfFile);if(currentSource.SlugDescriptor?.SourcePdfFile is {} slugOriginal)used.Add(slugOriginal);}
            else if(evidence.Attribution is {} attribution){used.Add(attribution.SourcePdfFile);used.Add(attribution.WitnessFile);if(attribution.ObservationFile is not null)used.Add(attribution.ObservationFile);if(attribution.NativeSelection is {} native)used.Add(native.SvgFile);if(attribution.PreservedSolutionAssets is {} preserved)used.Add(preserved.ShapeFile);if(attribution.MixedInlineSelection is {} mixedInline)used.Add(mixedInline.SelectionFile);if(attribution.NumberedTextSelection is {} numberedText)used.Add(numberedText.SelectionFile);if(attribution.FormulaProseSelection is {} formula)used.Add(formula.SelectionFile);if(attribution.ReviewedDescriptorSelection is {} descriptor)used.Add(descriptor.SelectionFile);if(attribution.CompactNonfigureSelection is {} compact){used.Add(compact.SelectionFile);used.Add(compact.CompactMapFile);}if(attribution.ConstructTextSelection is {} construct)used.Add(construct.SelectionFile);if(attribution.ComparisonFreshSelection is {} comparison){used.Add(comparison.SelectionFile);used.Add(comparison.OriginalMapFile);used.Add(comparison.FreshRowsFile);used.Add(comparison.FreshCompactFile);used.Add(comparison.FreshBadgeFile);}if(attribution.OfferFreshSelection is {} offer){used.Add(offer.OriginalMapFile);used.Add(offer.SvgPathMapFile);used.Add(offer.SvgFile);}}
            else if(evidence.DirectPdfV3?.CaptureManifest is null&&evidence.CaptureFile.EndsWith(".jsonl",StringComparison.Ordinal))throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ARCHIVE_PATH");
        }
        if(!names.SetEquals(used))throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ARCHIVE_PATH");
        return loaded;
    }
    private static Task<IResult> Plan(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,
        IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)
        =>Run(http,p,db,cfg,env,authorization,clock,signer,false,ct);
    private static Task<IResult> Apply(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,
        IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)
        =>Run(http,p,db,cfg,env,authorization,clock,signer,true,ct);
    private static async Task<IResult> Run(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,
        IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,bool apply,CancellationToken aborted)
    {
        if(!Actor(p,out var workspace,out var owner)||!ExactOrigin(http.Request)||
            !PracticeOwnerImportEndpoints.PrimaryBinding(cfg,env,workspace))return Results.Forbid();
        if(apply&&(!http.Request.Headers.TryGetValue(Header,out var tokens)||tokens.Count!=1||tokens[0] is not {Length:>0 and <=220}))
            return Error(400,"PRACTICE_BANK_METADATA_PLAN_REQUIRED");
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(aborted);timeout.CancelAfter(TimeSpan.FromMinutes(2));var ct=timeout.Token;
        try
        {
            if(!await CurrentOwner(p,db,authorization,clock,ct))return Results.Forbid();
            if(!(await db.Database.GetAppliedMigrationsAsync(ct)).Contains("20261227030000_PracticeOrderedTableAnswers"))
                return Error(409,"PRACTICE_BANK_METADATA_MIGRATION");
            if(http.Request.ContentLength is >MaxZipBytes)return Error(413,"PRACTICE_BANK_METADATA_ARCHIVE_SIZE");
            if(!string.Equals(http.Request.ContentType,"application/zip",StringComparison.OrdinalIgnoreCase))
                return Error(400,"PRACTICE_BANK_METADATA_ARCHIVE_TYPE");
            using var body=new MemoryStream();
            await PracticeOwnerImportEndpoints.CopyBounded(http.Request.Body,body,MaxZipBytes,ct);
            var bytes=body.ToArray();var digest=Convert.ToHexStringLower(SHA256.HashData(bytes));
            string? expected=null;
            if(apply&&!signer.Verify(http.Request.Headers[Header][0],workspace,owner,PlanBinding(digest),clock.GetUtcNow(),out expected))
                return Error(409,"PRACTICE_BANK_METADATA_PLAN_MISMATCH");
            var official=await PracticeOfficialFipiMembership.TryLoadAsync(bytes,ct);
            if(official is not null)
            {
                if(official.Request.WorkspaceId!=workspace)return Results.Forbid();
                var result=await PracticeOfficialFipiMembership.ExecuteAsync(db,official,apply,expected,token=>HttpWriteAuthorization.TeacherAsync(p,db,authorization,token,clock,"workspace-owner"),ct);
                if(apply)return Results.Ok(new{archiveSha256=digest,manifestSha256=result.ManifestDigest,result});
                var now=clock.GetUtcNow();return Results.Ok(new{archiveSha256=digest,manifestSha256=result.ManifestDigest,result,plan=signer.Create(workspace,owner,PlanBinding(digest),result.ManifestDigest,now),expiresAt=now.AddSeconds(PracticeImportPlanSigner.LifetimeSeconds)});
            }
            var selected=await PracticeReviewedSelectedBankMembership.TryLoadAsync(bytes,ct);
            if(selected is not null)
            {
                var result=await PracticeReviewedSelectedBankMembership.ExecuteAsync(db,workspace,selected,apply,expected,token=>HttpWriteAuthorization.TeacherAsync(p,db,authorization,token,clock,"workspace-owner"),ct);
                if(apply)return Results.Ok(new{archiveSha256=digest,manifestSha256=result.ManifestDigest,result});
                var now=clock.GetUtcNow();return Results.Ok(new{archiveSha256=digest,manifestSha256=result.ManifestDigest,result,plan=signer.Create(workspace,owner,PlanBinding(digest),result.ManifestDigest,now),expiresAt=now.AddSeconds(PracticeImportPlanSigner.LifetimeSeconds)});
            }
            var dir=Directory.CreateTempSubdirectory("tas-bank-metadata-");
            try
            {
                var loaded=await LoadZipAsync(bytes,dir.FullName,ct);
                if(loaded.Manifest.WorkspaceId!=workspace)return Results.Forbid();
                if(apply&&loaded.Digest!=expected)return Error(409,"PRACTICE_BANK_METADATA_PLAN_MISMATCH");
                var result=await PracticeBankMetadataBackfill.ExecuteAsync(db,loaded,apply,ct,
                    apply?token=>HttpWriteAuthorization.TeacherAsync(p,db,authorization,token,clock,"workspace-owner"):null);
                if(apply)return Results.Ok(new{archiveSha256=digest,manifestSha256=loaded.Digest,result});
                var now=clock.GetUtcNow();
                if(JsonSerializer.SerializeToUtf8Bytes(result).Length>500_000)return Error(413,"PRACTICE_BANK_METADATA_ARCHIVE_SIZE");
                return Results.Ok(new{archiveSha256=digest,manifestSha256=loaded.Digest,result,
                    plan=signer.Create(workspace,owner,PlanBinding(digest),loaded.Digest,now),
                    expiresAt=now.AddSeconds(PracticeImportPlanSigner.LifetimeSeconds)});
            }
            finally{dir.Delete(true);}
        }
        catch(PracticeImportRejected error)
        {
            if(error.Message is "PRACTICE_BANK_METADATA_OWNER_REVOKED" or "PRACTICE_FIPI_MEMBERSHIP_OWNER_REVOKED" or "PRACTICE_SELECTED_BANK_OWNER_REVOKED" or "PRACTICE_SELECTED_BANK_IDENTITY")return Results.Forbid();
            return Error(error.Message switch {
                "PRACTICE_SELECTED_BANK_STALE" or "PRACTICE_SELECTED_BANK_STALE_BANK" or "PRACTICE_SELECTED_BANK_PLAN_MISMATCH" or "PRACTICE_SELECTED_BANK_REPLAY_MISMATCH" or "PRACTICE_SELECTED_BANK_AMBIGUOUS_CURRENT" or "PRACTICE_SELECTED_BANK_AMBIGUOUS_SOURCE" or "PRACTICE_SELECTED_BANK_BANK_LABEL"=>409,
                "PRACTICE_FIPI_MEMBERSHIP_STALE" or "PRACTICE_FIPI_MEMBERSHIP_PLAN_MISMATCH" or "PRACTICE_FIPI_MEMBERSHIP_REPLAY_MISMATCH" or "PRACTICE_FIPI_MEMBERSHIP_AMBIGUOUS_CURRENT" or "PRACTICE_FIPI_MEMBERSHIP_AMBIGUOUS_SOURCE" or "PRACTICE_FIPI_MEMBERSHIP_BANK_ALREADY_PRESENT"=>409,
                "PRACTICE_BANK_METADATA_STALE" or "PRACTICE_BANK_METADATA_SNAPSHOT_CONFLICT" or "PRACTICE_BANK_METADATA_BANK_LABEL_CONFLICT" or "PRACTICE_BANK_METADATA_FILTERED_CURRENT_CONTENT_MISMATCH" or "PRACTICE_BANK_METADATA_AMBIGUOUS_FILTERED_OCCURRENCE" or "PRACTICE_BANK_METADATA_MIXED_PROOF_TYPES" or "PRACTICE_BANK_METADATA_DIRECT_PDF_CURRENT_CONTENT_MISMATCH" or "PRACTICE_BANK_METADATA_DIRECT_PDF_DOWNGRADE" or "PRACTICE_BANK_METADATA_DIRECT_PDF_V3_DOWNGRADE" or "PRACTICE_BANK_METADATA_DIRECT_PDF_V3_CURRENT_CONTENT_MISMATCH" or "PRACTICE_BANK_METADATA_HOMOGENEOUS_CURRENT_CONTENT_MISMATCH" or "PRACTICE_BANK_METADATA_HOMOGENEOUS_MAP_CONFLICT" =>409,
                "PRACTICE_BANK_METADATA_ATTRIBUTION_CURRENT_SCOPE" or "PRACTICE_BANK_METADATA_ATTRIBUTION_CURRENT_STATEMENT" or "PRACTICE_BANK_METADATA_ATTRIBUTION_PRIOR_PROOF" or "PRACTICE_BANK_METADATA_ATTRIBUTION_KNOWN_BANK" or "PRACTICE_BANK_METADATA_ATTRIBUTION_CORPUS_CONFLICT" or "PRACTICE_BANK_METADATA_ATTRIBUTION_HOMOGENEOUS_MAP_CONFLICT"=>409,
                "PRACTICE_BANK_METADATA_ATTRIBUTION_BATCH" or "PRACTICE_BANK_METADATA_ARCHIVE_SIZE" or "PRACTICE_ARCHIVE_SIZE"=>413,_=>400},error.Message);
        }
        catch(BadHttpRequestException e) when(e.StatusCode==413){return Error(413,"PRACTICE_BANK_METADATA_ARCHIVE_SIZE");}
        catch(JsonException){return Error(400,"PRACTICE_BANK_METADATA_ARCHIVE_INVALID");}
        catch(InvalidDataException){return Error(400,"PRACTICE_BANK_METADATA_ARCHIVE_INVALID");}
        catch(IOException) when(!aborted.IsCancellationRequested){return Error(400,"PRACTICE_BANK_METADATA_ARCHIVE_INVALID");}
        catch(OperationCanceledException) when(!aborted.IsCancellationRequested){return Error(503,"PRACTICE_BANK_METADATA_UNAVAILABLE");}
    }
}
