using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Net.Http.Headers;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// A source descriptor is an owner-registered original, not an assertion of an
// official published bank. Page extraction is independently reviewed offline;
// the service verifies the exact original bytes and immutable descriptor.
internal sealed record PracticeSourcePdfDescriptor(string Schema,string PdfSha256,long PdfBytes,int PhysicalPages,string SourceKind,string Representation,
    string Title,string Edition,string Publisher,string? Author,string Exam,string Subject,string SourceIndexKind,int SourceIndexEntryCount,string SourceIndexSha256,string SourceIndexRootSha256,string IndependentSourceReviewSha256,string Reviewer,string IndependentReviewer,bool OfficialFipiPerCardIdentityVerified,int? SourceKeyIndexEntryCount=null,string? SourceKeyIndexSha256=null,string? SourceKeyIndexRootSha256=null,PracticeOfficialPublicSourceMetadata? OfficialPublic=null)
{
    internal const string Version="tas-user-provided-source-pdf-v1";
    [JsonIgnore] internal string BankId=>(SourceKind==PracticeOfficialPublicProof.SourceKind?PracticeOfficialPublicProof.BankPrefix:"user-pdf-sha256:")+PdfSha256;
    private static bool Text(string? s,int max)=>s is {Length:>0}&&s.Length<=max&&s==s.Trim()&&!s.Any(char.IsControl);
    [JsonIgnore] internal bool IsValid=>Schema==Version&&PracticeAssetRef.ValidDigest(PdfSha256)&&PdfBytes is >0 and <=PracticeSourcePdfRef.MaxBytes&&PhysicalPages is >0 and <=3000&&
        Representation is "image-scan" or "native-pdf"&&Text(Title,220)&&Text(Edition,80)&&Text(Publisher,150)&&(Author is null||Text(Author,150))&&
        (SourceKind==PracticeOfficialPublicProof.SourceKind?PracticeOfficialPublicProof.ValidDescriptorScope(this):OfficialPublic is null&&(SourceKind==PracticeAuthorialNativeProof.SourceKind?PracticeAuthorialNativeProof.ValidDescriptorScope(this):
         (SourceKind is "author-collection" or "exam-project")&&
         (Exam==PracticeMathBlueprint.Profile2027Exam&&Subject==PracticeMathBlueprint.Subject&&SourceIndexKind!=PracticeOgeProjectProof.IndexKind||PracticeOgeProjectProof.IsTrack(Exam,Subject)&&SourceKind=="exam-project"&&Representation=="native-pdf"&&SourceIndexKind==PracticeOgeProjectProof.IndexKind)&&
         (Representation=="image-scan"?SourceIndexKind=="scan-page-image-v1"&&SourceIndexEntryCount==PhysicalPages:(SourceIndexKind=="native-example-v1"||SourceIndexKind==PracticeOgeProjectProof.IndexKind&&SourceIndexEntryCount==25)&&SourceIndexEntryCount is >0 and <=20000)))&&PracticeAssetRef.ValidDigest(SourceIndexSha256)&&PracticeAssetRef.ValidDigest(SourceIndexRootSha256)&&PracticeAssetRef.ValidDigest(IndependentSourceReviewSha256)&&
        new[]{PdfSha256,SourceIndexSha256,SourceIndexRootSha256,IndependentSourceReviewSha256}.Distinct(StringComparer.Ordinal).Count()==4&&
        (Representation=="image-scan"?SourceKeyIndexEntryCount is >0 and <=10000&&PracticeAssetRef.ValidDigest(SourceKeyIndexSha256)&&PracticeAssetRef.ValidDigest(SourceKeyIndexRootSha256)&&new[]{PdfSha256,SourceIndexSha256,SourceIndexRootSha256,IndependentSourceReviewSha256,SourceKeyIndexSha256,SourceKeyIndexRootSha256}.Distinct(StringComparer.Ordinal).Count()==6:SourceKeyIndexEntryCount is null&&SourceKeyIndexSha256 is null&&SourceKeyIndexRootSha256 is null)&&Text(Reviewer,120)&&Text(IndependentReviewer,120)&&!string.Equals(Reviewer,IndependentReviewer,StringComparison.OrdinalIgnoreCase)&&!OfficialFipiPerCardIdentityVerified;
}
internal static partial class PracticeOwnerImportEndpoints
{
    private const int SourceDescriptorLimit=64*1024;
    private const int SourceBodyLimit=PracticeSourcePdfRef.MaxBytes+SourceDescriptorLimit+32768;
    private const string SourceMigration="20270101010000_PracticeSourceCorpora";
    private static readonly JsonSerializerOptions SourceJson=new(JsonSerializerDefaults.Web){UnmappedMemberHandling=JsonUnmappedMemberHandling.Disallow};
    private sealed record SourceUpload(PracticeSourcePdfDescriptor Descriptor,string DescriptorDigest,string DescriptorJson,string File);
    private sealed record SourceRow(long Bytes,string Digest,DateTimeOffset? VerifiedAt);
    private static bool SourceSame(SourceRow row,SourceUpload upload)=>row.Bytes==upload.Descriptor.PdfBytes&&row.Digest==upload.DescriptorDigest;
    private static async Task<SourceRow?> SourceRowAsync(PlatformDbContext db,Guid w,string sha,CancellationToken ct)=>await db.Database.SqlQuery<SourceRow>($"""
      SELECT size_bytes AS "Bytes",descriptor_sha256 AS "Digest",verified_at AS "VerifiedAt" FROM platform."PracticeSourceCorpora" WHERE workspace_id={w} AND pdf_sha256={sha}
      """).SingleOrDefaultAsync(ct);
    private static async Task<bool> SourceReady(PlatformDbContext db,CancellationToken ct)=>(await db.Database.GetAppliedMigrationsAsync(ct)).Contains(SourceMigration,StringComparer.Ordinal);
    private static async Task SourceLock(PlatformDbContext db,Guid w,CancellationToken ct)
    {var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);}
    private static async Task<SourceUpload> ReadSourceUpload(HttpRequest request,string directory,CancellationToken ct)
    {
        if(request.ContentLength is >SourceBodyLimit)throw new PracticeImportRejected("PRACTICE_ARCHIVE_SIZE");
        if(!MediaTypeHeaderValue.TryParse(request.ContentType,out var media)||!string.Equals(media.MediaType.Value,"multipart/form-data",StringComparison.OrdinalIgnoreCase))throw new PracticeImportRejected("PRACTICE_SOURCE_UPLOAD");
        var boundary=HeaderUtilities.RemoveQuotes(media.Boundary).Value;if(string.IsNullOrEmpty(boundary)||boundary.Length>128)throw new PracticeImportRejected("PRACTICE_SOURCE_UPLOAD");
        var reader=new MultipartReader(boundary,request.Body){HeadersCountLimit=8,HeadersLengthLimit=8192,BodyLengthLimit=PracticeSourcePdfRef.MaxBytes+1L};
        var path=Path.Combine(directory,"original.pdf");byte[]? descriptor=null;var file=false;
        while(await reader.ReadNextSectionAsync(ct) is {} section)
        {
            if(!ContentDispositionHeaderValue.TryParse(section.ContentDisposition,out var content)||content.DispositionType.Value!="form-data")throw new PracticeImportRejected("PRACTICE_SOURCE_UPLOAD");
            var name=HeaderUtilities.RemoveQuotes(content.Name).Value;
            if(name=="file"&&!file&&(content.FileName.HasValue||content.FileNameStar.HasValue)){
                await using var target=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None,32768,FileOptions.Asynchronous|FileOptions.SequentialScan);
                await CopyBounded(section.Body,target,PracticeSourcePdfRef.MaxBytes,ct);file=true;
            }else if(name=="descriptor"&&descriptor is null){using var data=new MemoryStream();await CopyBounded(section.Body,data,SourceDescriptorLimit,ct);descriptor=data.ToArray();}
            else throw new PracticeImportRejected("PRACTICE_SOURCE_UPLOAD");
        }
        if(!file||descriptor is null||descriptor.Length==0)throw new PracticeImportRejected("PRACTICE_SOURCE_UPLOAD");
        PracticeSourcePdfDescriptor? d;try{
            using var doc=JsonDocument.Parse(descriptor,new JsonDocumentOptions{MaxDepth=8});
            if(doc.RootElement.ValueKind!=JsonValueKind.Object||doc.RootElement.EnumerateObject().Select(v=>v.Name).Distinct(StringComparer.OrdinalIgnoreCase).Count()!=doc.RootElement.EnumerateObject().Count())throw new JsonException();
            d=JsonSerializer.Deserialize<PracticeSourcePdfDescriptor>(descriptor,SourceJson);
        }catch(JsonException){throw new PracticeImportRejected("PRACTICE_SOURCE_DESCRIPTOR");}
        if(d is null||!d.IsValid)throw new PracticeImportRejected("PRACTICE_SOURCE_DESCRIPTOR");
        await using var input=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read,32768,FileOptions.Asynchronous|FileOptions.SequentialScan);
        if(input.Length!=d.PdfBytes||!await SourcePdfMagic(input,ct))throw new PracticeImportRejected("PRACTICE_SOURCE_PDF");
        input.Position=0;var sha=Convert.ToHexStringLower(await SHA256.HashDataAsync(input,ct));if(sha!=d.PdfSha256)throw new PracticeImportRejected("PRACTICE_SOURCE_PDF");
        var digest=Convert.ToHexStringLower(SHA256.HashData(descriptor));if(PracticeOfficialPublicProof.IsSource(d)&&!PracticeOfficialPublicProof.ApprovedDescriptor(d,digest))throw new PracticeImportRejected("PRACTICE_SOURCE_DESCRIPTOR");return new(d,digest,System.Text.Encoding.UTF8.GetString(descriptor),path);
    }
    internal static async Task<bool> SourcePdfMagic(Stream input,CancellationToken ct)
    {
        if(!input.CanSeek||input.Length<16||input.Length>PracticeSourcePdfRef.MaxBytes)return false;
        input.Position=0;var head=new byte[8];await input.ReadExactlyAsync(head,ct);if(!head.AsSpan().StartsWith("%PDF-"u8))return false;
        var b=new byte[(int)Math.Min(input.Length,1024)];input.Position=input.Length-b.Length;await input.ReadExactlyAsync(b,ct);return b.AsSpan().LastIndexOf("%%EOF"u8)>=0;
    }
    private static PracticeImportRejected SourceConflict()=>new("PRACTICE_SOURCE_DESCRIPTOR_CONFLICT");
    private static async Task<IResult> SourcePlan(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,[Microsoft.AspNetCore.Mvc.FromServices] IPracticeSourcePdfStore store,IConfiguration config,IWebHostEnvironment env,IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken aborted)
    {
        if(!Actor(p,out var w,out var member)||!ExactOrigin(http.Request)||!PrimaryBinding(config,env,w))return Results.Forbid();
        using var lifetime=CancellationTokenSource.CreateLinkedTokenSource(aborted);lifetime.CancelAfter(TimeSpan.FromSeconds(60));var ct=lifetime.Token;
        try{
            if(!await CurrentOwner(p,db,authorization,clock,ct))return Results.Forbid();if(!await SourceReady(db,ct))return Error(409,"PRACTICE_IMPORT_MIGRATION_REQUIRED");
            var temp=Directory.CreateTempSubdirectory("tas-source-pdf-");try{
                var u=await ReadSourceUpload(http.Request,temp.FullName,ct);var prior=await SourceRowAsync(db,w,u.Descriptor.PdfSha256,ct);if(prior is not null&&!SourceSame(prior,u))throw SourceConflict();
                var current=await PracticeImport.ReadAssetBudgetAsync(db,w,[],ConfiguredPracticeAssetBudget(config),ct);var budget=PracticeImport.CalculateAssetBudget(current.ExistingBytes,prior is null?u.Descriptor.PdfBytes:0,ConfiguredPracticeAssetBudget(config));
                var now=clock.GetUtcNow();var verified=prior?.VerifiedAt is not null;var canApply=verified||budget.Fits&&store.WritesTo(w);
                return Results.Ok(new{source=u.Descriptor,descriptorSha256=u.DescriptorDigest,bankId=u.Descriptor.BankId,alreadyRegistered=verified,assetBudget=budget,storageWritable=store.WritesTo(w),canApply,plan=canApply?signer.Create(w,member,u.Descriptor.PdfSha256,u.DescriptorDigest,now,sourceRegistration:true):null,expiresAt=now.AddSeconds(PracticeImportPlanSigner.LifetimeSeconds)});
            }finally{temp.Delete(true);}
        }catch(PracticeImportRejected ex){return SourceRejected(ex);}catch(BadHttpRequestException ex)when(ex.StatusCode==413){return Error(413,"PRACTICE_ARCHIVE_SIZE");}catch(InvalidDataException){return Error(400,"PRACTICE_SOURCE_UPLOAD");}catch(IOException)when(!aborted.IsCancellationRequested){return Error(400,"PRACTICE_SOURCE_UPLOAD");}catch(OperationCanceledException)when(!aborted.IsCancellationRequested){return Error(503,"PRACTICE_SOURCE_UNAVAILABLE");}
    }
    private static IResult SourceRejected(PracticeImportRejected ex)=>ex.Message switch{
        "PRACTICE_SOURCE_DESCRIPTOR_CONFLICT"=>Error(409,ex.Message),"PRACTICE_ARCHIVE_SIZE"=>Error(413,ex.Message),_=>Error(400,ex.Message)};
    private static async Task<IResult> SourceApply(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,[Microsoft.AspNetCore.Mvc.FromServices] IPracticeSourcePdfStore store,IConfiguration config,IWebHostEnvironment env,IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken aborted)
    {
        if(!Actor(p,out var w,out var member)||!ExactOrigin(http.Request)||!PrimaryBinding(config,env,w))return Results.Forbid();
        if(!http.Request.Headers.TryGetValue(PlanHeader,out var tokens)||tokens.Count!=1||tokens[0] is not {Length:>0 and <=220})return Error(400,"PRACTICE_IMPORT_PLAN_REQUIRED");
        using var lifetime=CancellationTokenSource.CreateLinkedTokenSource(aborted);lifetime.CancelAfter(TimeSpan.FromMinutes(3));var ct=lifetime.Token;
        try{
            if(!await CurrentOwner(p,db,authorization,clock,ct))return Results.Forbid();if(!await SourceReady(db,ct))return Error(409,"PRACTICE_IMPORT_MIGRATION_REQUIRED");
            var temp=Directory.CreateTempSubdirectory("tas-source-pdf-");try{
                var u=await ReadSourceUpload(http.Request,temp.FullName,ct);var d=u.Descriptor;var r=new PracticeSourcePdfRef(w,d.PdfSha256,d.PdfBytes);
                if(!signer.Verify(tokens[0],w,member,d.PdfSha256,clock.GetUtcNow(),out var manifest,sourceRegistration:true)||manifest!=u.DescriptorDigest)return Error(409,"PRACTICE_SOURCE_PLAN_MISMATCH");
                bool replay;await using(var tx=await db.Database.BeginTransactionAsync(ct)){
                    await SourceLock(db,w,ct);if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock,"workspace-owner"))return Results.Forbid();
                    var prior=await SourceRowAsync(db,w,d.PdfSha256,ct);if(prior is not null&&!SourceSame(prior,u))throw SourceConflict();replay=prior?.VerifiedAt is not null;
                    if(!replay&&!store.WritesTo(w))return Error(503,"PRACTICE_SOURCE_UNAVAILABLE");
                    if(prior is null){var current=await PracticeImport.ReadAssetBudgetAsync(db,w,[],ConfiguredPracticeAssetBudget(config),ct);if(!PracticeImport.CalculateAssetBudget(current.ExistingBytes,d.PdfBytes,ConfiguredPracticeAssetBudget(config)).Fits)return Error(409,"PRACTICE_SOURCE_BUDGET");
                        await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeSourceCorpora"(workspace_id,pdf_sha256,size_bytes,descriptor_sha256,descriptor,registered_by,reserved_at) VALUES({w},{d.PdfSha256},{d.PdfBytes},{u.DescriptorDigest},CAST({u.DescriptorJson} AS jsonb),{member},{clock.GetUtcNow()})""",ct);
                    }await tx.CommitAsync(ct);
                }
                // No DB transaction spans provider I/O; any exact reservation is
                // counted against the existing quota until verified or explicitly
                // handled by a future owner retention policy. Never delete on error.
                if(replay){if(!await store.ReadVerifiedAsync(r,ct))return Error(503,"PRACTICE_SOURCE_UNAVAILABLE");}
                else{await using var bytes=new FileStream(u.File,FileMode.Open,FileAccess.Read,FileShare.Read,32768,FileOptions.Asynchronous|FileOptions.SequentialScan);if(await store.PutVerifiedAsync(r,bytes,ct)!=PracticeAssetWrite.Verified)return Error(503,"PRACTICE_SOURCE_UNAVAILABLE");}
                await using(var tx=await db.Database.BeginTransactionAsync(ct)){
                    await SourceLock(db,w,ct);if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock,"workspace-owner"))return Results.Forbid();var prior=await SourceRowAsync(db,w,d.PdfSha256,ct);if(prior is null||!SourceSame(prior,u))throw SourceConflict();
                    if(prior.VerifiedAt is null){var changed=await db.Database.ExecuteSqlInterpolatedAsync($"""UPDATE platform."PracticeSourceCorpora" SET verified_at={clock.GetUtcNow()} WHERE workspace_id={w} AND pdf_sha256={d.PdfSha256} AND descriptor_sha256={u.DescriptorDigest} AND verified_at IS NULL""",ct);if(changed!=1)throw SourceConflict();}await tx.CommitAsync(ct);
                }
                return Results.Ok(new{source=d,descriptorSha256=u.DescriptorDigest,bankId=d.BankId,alreadyRegistered=replay,originalBytesVerified=true});
            }finally{temp.Delete(true);}
        }catch(PracticeImportRejected ex){return SourceRejected(ex);}catch(BadHttpRequestException ex)when(ex.StatusCode==413){return Error(413,"PRACTICE_ARCHIVE_SIZE");}catch(InvalidDataException){return Error(400,"PRACTICE_SOURCE_UPLOAD");}catch(IOException)when(!aborted.IsCancellationRequested){return Error(400,"PRACTICE_SOURCE_UPLOAD");}catch(OperationCanceledException)when(!aborted.IsCancellationRequested){return Error(503,"PRACTICE_SOURCE_UNAVAILABLE");}
    }
}
