using System.Globalization;
using System.IO.Compression;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Net.Http.Headers;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// Primary-site, existing owner/session only. No tenant selector, no source URL
// retrieval, no ambient credentials. A short-lived stateless receipt binds both
// the exact ZIP and validated manifest to the authenticated workspace/member.
internal sealed class PracticeImportPlanSigner
{
    private readonly byte[] key=RandomNumberGenerator.GetBytes(32);
    internal const int LifetimeSeconds=600;
    internal string Create(Guid workspace,Guid member,string archive,string manifest,DateTimeOffset now,bool authorReview=false,bool sourceRegistration=false,bool placementReview=false)
    {
        var expires=now.ToUnixTimeSeconds()+LifetimeSeconds;
        var body=FormattableString.Invariant($"{expires}:{archive}:{manifest}");
        return body+":"+Mac(workspace,member,body,authorReview,sourceRegistration,placementReview);
    }
    private string Mac(Guid workspace,Guid member,string body,bool authorReview,bool sourceRegistration,bool placementReview)=> Convert.ToHexStringLower(HMACSHA256.HashData(key,
        Encoding.UTF8.GetBytes(FormattableString.Invariant($"{(placementReview?"tas-practice-curriculum-placement-v1":sourceRegistration?"tas-practice-user-source-register-v1":authorReview?"tas-practice-author-register-v2":"tas-practice-import-v1")}:{workspace:D}:{member:D}:{body}"))));
    internal bool Verify(string? token,Guid workspace,Guid member,string archive,DateTimeOffset now,out string? manifest,bool authorReview=false,bool sourceRegistration=false,bool placementReview=false)
    {
        manifest=null;
        if(token is null||token.Length>220||!PracticeAssetRef.ValidDigest(archive))return false;
        var parts=token.Split(':');
        if(parts.Length!=4||!long.TryParse(parts[0],NumberStyles.None,CultureInfo.InvariantCulture,out var expires)||
            expires<now.ToUnixTimeSeconds()||expires>now.ToUnixTimeSeconds()+LifetimeSeconds||
            parts[1]!=archive||!PracticeAssetRef.ValidDigest(parts[2])||!PracticeAssetRef.ValidDigest(parts[3]))return false;
        var body=string.Join(':',parts.Take(3));
        if(!CryptographicOperations.FixedTimeEquals(Convert.FromHexString(parts[3]),Convert.FromHexString(Mac(workspace,member,body,authorReview,sourceRegistration,placementReview))))return false;
        manifest=parts[2];return true;
    }
}

internal sealed record PracticeImportArchiveLoaded(string ArchiveDigest,PracticeImportLoaded Content);

internal static partial class PracticeOwnerImportEndpoints
{
    internal const int MaxZipBytes=8*1024*1024;
    internal const int MaxManifestBytes=16*1024*1024;
    internal const int MaxExpandedBytes=24*1024*1024;
    internal const int MaxAssetBytes=1024*1024;
    // Aggregate per-upload budget follows the existing bounded ZIP size; the
    // 1 MiB individual-asset check and expanded ZIP limit remain intact.
    internal const int MaxArchiveAssetBytes=MaxZipBytes;
    // Default matches the provisioned 1 GB private practice storage budget.
    // Operators can align this with actual paid capacity, without changing
    // per-archive/per-file integrity and authorization constraints.
    internal const long MaxTotalPracticeAssetBytes=1_000_000_000L;
    internal static long ConfiguredPracticeAssetBudget(IConfiguration config)
    {
        var configured=config["PracticeStorage:MaxTotalAssetBytes"];
        return long.TryParse(configured,NumberStyles.None,CultureInfo.InvariantCulture,out var bytes)
            &&bytes>0&&bytes<=9_007_199_254_740_991L?bytes:MaxTotalPracticeAssetBytes;
    }
    internal const int MaxEntries=512;
    private const int BodyLimit=MaxZipBytes+32768;
    internal const string PrimarySite="https://arthur200014-testing-hosting-8c4e.twc1.net";
    private const string PlanHeader="X-Practice-Plan";
    private static IResult Error(int status,string code)=>Results.Json(new {code},statusCode:status);

    [GeneratedRegex(@"\Aassets/[0-9a-f]{64}\.(?:png|jpg|txt|ods)\z",RegexOptions.CultureInvariant)]
    private static partial Regex AssetName();

    internal static void Map(WebApplication app)
    {
        var owner=app.MapGroup("/api/v1/teacher/practice/import")
            .RequireAuthorization("workspace-owner").WithMetadata(RestrictedAccessPilot.Covered)
            .AddEndpointFilter(async (c,next)=>{
                var h=c.HttpContext.Response.Headers;
                h.CacheControl="no-store";h["X-Content-Type-Options"]="nosniff";h["Cross-Origin-Resource-Policy"]="same-origin";
                return await next(c);
            });
        // Stream exactly one multipart file manually. The bearer is supplied by
        // the existing browser session owner, not cookie auth; exact same-origin
        // is independently required by the handler. No form model binding.
        owner.MapPost("/plan",Plan).WithMetadata(new RequestSizeLimitAttribute(BodyLimit)).RequireRateLimiting("file-uploads");
        owner.MapPost("/apply",Apply).WithMetadata(new RequestSizeLimitAttribute(BodyLimit)).RequireRateLimiting("file-uploads");
        owner.MapPost("/source/plan",SourcePlan).WithMetadata(new RequestSizeLimitAttribute(SourceBodyLimit)).RequireRateLimiting("file-uploads");
        owner.MapPost("/source/apply",SourceApply).WithMetadata(new RequestSizeLimitAttribute(SourceBodyLimit)).RequireRateLimiting("file-uploads");
        owner.MapPost("/placements/plan",PlacementPlan).WithMetadata(new RequestSizeLimitAttribute(BodyLimit)).RequireRateLimiting("file-uploads");
        owner.MapPost("/placements/apply",PlacementApply).WithMetadata(new RequestSizeLimitAttribute(BodyLimit)).RequireRateLimiting("file-uploads");
        owner.MapGet("/audit",Audit).RequireRateLimiting("practice-bank-audit");
        owner.MapGet("/fingerprints",Fingerprints).RequireRateLimiting("practice-bank-audit");
    }

    private static bool Actor(ClaimsPrincipal p,out Guid workspace,out Guid member)
    {
        member=Guid.Empty;
        return Guid.TryParse(p.FindFirstValue("workspace_id"),out workspace)&&workspace!=Guid.Empty&&
            Guid.TryParse(p.FindFirstValue("membership_id"),out member)&&member!=Guid.Empty&&
            p.FindFirstValue("role")=="teacher"&&p.FindFirstValue("workspace_role")=="owner";
    }
    internal static bool PrimaryBinding(IConfiguration c,IWebHostEnvironment e,Guid w)=>
        e.IsProduction()&&c["BoardPrototype:HostedOrigin"]==PrimarySite&&string.IsNullOrEmpty(c["StagingPilotGate:Origin"])&&
        Guid.TryParseExact(c["Sa09MaterialProducer:WorkspaceId"],"D",out var configured)&&configured==w&&w!=Guid.Empty;

    private static bool ExactOrigin(HttpRequest r)=>r.Query.Count==0&&r.Headers.Origin.Count==1&&
        string.Equals(r.Headers.Origin[0],PrimarySite,StringComparison.Ordinal)&&
        // The API is bearer-only. Reject cross-site requests even if a future
        // browser transport accidentally attaches an ambient credential.
        (!r.Headers.TryGetValue("Sec-Fetch-Site",out var fetchSite)||fetchSite.Count==1&&fetchSite[0]=="same-origin");

    private static async Task<bool> CurrentOwner(ClaimsPrincipal p,PlatformDbContext db,IAuthorizationService authorization,
        TimeProvider clock,CancellationToken ct)
    {
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var allowed=await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock,"workspace-owner");
        if(allowed)await tx.CommitAsync(ct);
        return allowed;
    }
    private static async Task<bool> Migrated(PlatformDbContext db,CancellationToken ct)
    {
        var migrations=await db.Database.GetAppliedMigrationsAsync(ct);
        return migrations.Contains("20261227000000_PracticeCatalog",StringComparer.Ordinal)&&
            migrations.Contains("20261227030000_PracticeOrderedTableAnswers",StringComparer.Ordinal)&&migrations.Contains(SourceMigration,StringComparer.Ordinal)&&migrations.Contains(PracticeCurriculumPlacement.Migration,StringComparer.Ordinal)&&migrations.Contains("20270101030000_PracticeOgeProjectPlacement",StringComparer.Ordinal);
    }

    private static async Task<byte[]> ReadArchive(HttpRequest request,CancellationToken ct)
    {
        if(request.ContentLength is >BodyLimit)throw new PracticeImportRejected("PRACTICE_ARCHIVE_SIZE");
        if(!MediaTypeHeaderValue.TryParse(request.ContentType,out var media)||
           !string.Equals(media.MediaType.Value,"multipart/form-data",StringComparison.OrdinalIgnoreCase))
            throw new PracticeImportRejected("PRACTICE_ARCHIVE_UPLOAD");
        var boundary=HeaderUtilities.RemoveQuotes(media.Boundary).Value;
        if(string.IsNullOrEmpty(boundary)||boundary.Length>128)throw new PracticeImportRejected("PRACTICE_ARCHIVE_UPLOAD");
        var reader=new MultipartReader(boundary,request.Body){
            HeadersCountLimit=8,HeadersLengthLimit=8192,BodyLengthLimit=MaxZipBytes+1L
        };
        var section=await reader.ReadNextSectionAsync(ct);
        if(section is null||!ContentDispositionHeaderValue.TryParse(section.ContentDisposition,out var content)||
           content.DispositionType.Value!="form-data"||HeaderUtilities.RemoveQuotes(content.Name).Value!="file"||
           !(content.FileName.HasValue||content.FileNameStar.HasValue))throw new PracticeImportRejected("PRACTICE_ARCHIVE_UPLOAD");
        using var buffer=new MemoryStream();
        await CopyBounded(section.Body,buffer,MaxZipBytes,ct);
        if(buffer.Length==0||await reader.ReadNextSectionAsync(ct) is not null)throw new PracticeImportRejected("PRACTICE_ARCHIVE_UPLOAD");
        return buffer.ToArray();
    }
    internal static async Task CopyBounded(Stream from,Stream to,long cap,CancellationToken ct)
    {
        var buffer=new byte[32768];long total=0;
        while(true)
        {
            var n=await from.ReadAsync(buffer,ct);if(n==0)break;
            total+=n;if(total>cap)throw new PracticeImportRejected("PRACTICE_ARCHIVE_SIZE");
            await to.WriteAsync(buffer.AsMemory(0,n),ct);
        }
    }

    // Extract into an exclusively created caller-owned temporary directory,
    // never a persisted path. Exact canonical entries only; no directory
    // entries, traversal, symbolic links, Windows reparse points or duplicate
    // names. Check declared sizes and actual bytes independently.
    internal static async Task<PracticeImportArchiveLoaded> LoadZipAsync(byte[] bytes,string dir,CancellationToken ct)
    {
        if(bytes.Length is <=0 or >MaxZipBytes)throw new PracticeImportRejected("PRACTICE_ARCHIVE_SIZE");
        using var stream=new MemoryStream(bytes,writable:false);
        using var archive=new ZipArchive(stream,ZipArchiveMode.Read,false);
        if(archive.Entries.Count is <1 or >MaxEntries)throw new PracticeImportRejected("PRACTICE_ARCHIVE_ENTRY_LIMIT");
        var names=new HashSet<string>(StringComparer.Ordinal);long expanded=0,assets=0;
        foreach(var entry in archive.Entries)
        {
            ct.ThrowIfCancellationRequested();
            var name=entry.FullName;var manifest=name=="manifest.json";
            if(!names.Add(name)||!manifest&&!AssetName().IsMatch(name))
                throw new PracticeImportRejected("PRACTICE_ARCHIVE_ENTRY_REJECTED");
            var mode=(entry.ExternalAttributes>>16)&0xf000;
            if((mode!=0&&mode!=0x8000)||(entry.ExternalAttributes&0x410)!=0)
                throw new PracticeImportRejected("PRACTICE_ARCHIVE_ENTRY_REJECTED");
            var cap=manifest?MaxManifestBytes:MaxAssetBytes;
            if(entry.Length is <=0||entry.Length>cap||entry.CompressedLength<0||entry.CompressedLength>bytes.Length||
                (expanded+=entry.Length)>MaxExpandedBytes||!manifest&&(assets+=entry.Length)>MaxArchiveAssetBytes)
                throw new PracticeImportRejected("PRACTICE_ARCHIVE_SIZE");
            // Canonical regex ensures this path is exactly two components and
            // under our random private directory. No path supplied by client is
            // ever used for a file other than these explicitly permitted names.
            if(!manifest)Directory.CreateDirectory(Path.Combine(dir,"assets"));
            var path=manifest?Path.Combine(dir,"manifest.json"):Path.Combine(dir,"assets",name[7..]);
            await using var input=entry.Open();
            await using var output=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None,
                32768,FileOptions.Asynchronous|FileOptions.SequentialScan);
            await CopyBounded(input,output,entry.Length,ct);
            if(output.Length!=entry.Length)throw new PracticeImportRejected("PRACTICE_ARCHIVE_SIZE");
        }
        if(!names.Contains("manifest.json"))throw new PracticeImportRejected("PRACTICE_ARCHIVE_ENTRY_REJECTED");
        var loaded=await PracticeImport.LoadAsync(Path.Combine(dir,"manifest.json"),ct);
        var used=loaded.Manifest.Assets.Select(a=>a.File).ToHashSet(StringComparer.Ordinal);used.Add("manifest.json");
        if(loaded.Manifest.Assets.Any(a=>a.File!="assets/"+a.Id+PracticeAssetRef.Extension(a.MediaType)))
            throw new PracticeImportRejected("PRACTICE_ARCHIVE_MANIFEST_MISMATCH");
        if(!names.SetEquals(used)||loaded.Summary.AssetBytes!=assets||loaded.Summary.AssetBytes>MaxArchiveAssetBytes||
           loaded.Summary.Quarantined!=0)throw new PracticeImportRejected("PRACTICE_ARCHIVE_MANIFEST_MISMATCH");
        return new(Convert.ToHexStringLower(SHA256.HashData(bytes)),loaded);
    }

    private static async Task<IResult> Plan(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IPracticeAssetStore store,
        IConfiguration config,IWebHostEnvironment env,IAuthorizationService authorization,TimeProvider clock,
        PracticeImportPlanSigner signer,CancellationToken aborted)
    {
        if(!Actor(p,out var workspace,out var owner)||!ExactOrigin(http.Request)||!PrimaryBinding(config,env,workspace))
            return Results.Forbid();
        using var lifetime=CancellationTokenSource.CreateLinkedTokenSource(aborted);lifetime.CancelAfter(TimeSpan.FromSeconds(45));
        try
        {
            if(!await CurrentOwner(p,db,authorization,clock,lifetime.Token))return Results.Forbid();
            if(!await Migrated(db,lifetime.Token))return Error(409,"PRACTICE_IMPORT_MIGRATION_REQUIRED");
            var zip=await ReadArchive(http.Request,lifetime.Token);
            var temp=Directory.CreateTempSubdirectory("tas-practice-");
            try
            {
                var loaded=await LoadZipAsync(zip,temp.FullName,lifetime.Token);
                if(!await PracticeImport.AssetSchemaReadyAsync(db,loaded.Content,lifetime.Token))return Error(409,"PRACTICE_IMPORT_MIGRATION_REQUIRED");
                // Advisory read-only preview. Applying the same ZIP rechecks
                // the budget under the catalog transaction lock; a racing
                // import cannot consume the capacity reported by this plan.
                var assetBudget=await PracticeImport.ReadAssetBudgetAsync(db,workspace,loaded.Content.Manifest.Assets,
                    ConfiguredPracticeAssetBudget(config),lifetime.Token);
                var receipt=await PracticeImport.ReadReceiptDigestAsync(db,workspace,loaded.Content,lifetime.Token);
                var exactRetry=receipt==loaded.Content.Digest;
                var insertOnly=loaded.Content.Manifest.InsertOnly==true;
                var isUserSource=PracticeUserPdfProof.IsUser(loaded.Content.Manifest);
                var registrationRequired=!exactRetry&&(isUserSource?!await PracticeUserPdfProof.RegisteredAsync(db,workspace,loaded.Content,lifetime.Token):PracticeAuthorCorpusProof.IsV2(loaded.Content.Manifest)&&!await PracticeAuthorCorpusProof.RegisteredAsync(db,workspace,loaded.Content,lifetime.Token));
                if(!exactRetry)
                {
                    if(receipt is not null)return Error(409,"PRACTICE_IMPORT_SNAPSHOT_CONFLICT");
                    if(insertOnly)await PracticeImport.RequireInsertOnlyAsync(db,workspace,loaded.Content.Manifest,lifetime.Token);
                    await PracticeAuthorPdfProvenance.RequireFreshAsync(db,workspace,loaded.Content,lifetime.Token,reviewPlan:registrationRequired);
                    await PracticeUserPdfProof.RequireFreshAsync(db,workspace,loaded.Content,lifetime.Token,reviewPlan:registrationRequired);
                    // Preview a new snapshot without authorizing any loss of
                    // already-confirmed bank memberships. Apply repeats the
                    // same guard under the catalog lock.
                    await PracticeImport.RequireRepairedBankPreservationAsync(db,workspace,loaded.Content.Manifest.Source.Provider,
                        loaded.Content.Manifest.Tasks,lifetime.Token);
                    await PracticeReviewedSelectedBankMembership.RequireNoAliasImport(db,workspace,loaded.Content.Manifest.Source.Provider,loaded.Content.Manifest.Tasks,lifetime.Token);
                    await PracticeReviewedClassification.RequireOrdinaryImportPreservationAsync(db,workspace,loaded.Content.Manifest.Source.Provider,loaded.Content.Manifest.Tasks,lifetime.Token);
                    await PracticeReviewedSolutions.RequireOrdinaryImportPreservationAsync(db,workspace,loaded.Content.Manifest.Source.Provider,loaded.Content.Manifest.Tasks,lifetime.Token);
                    await PracticeCatalogSuppression.GuardImports(db,workspace,loaded.Content.Manifest.Source.Provider,loaded.Content.Manifest.Tasks,lifetime.Token);
                }
                if(exactRetry){await PracticeAuthorPdfProvenance.VerifyReplayAsync(db,workspace,loaded.Content,lifetime.Token);await PracticeUserPdfProof.VerifyReplayAsync(db,workspace,loaded.Content,lifetime.Token);}
                var budgetAllowsApply=exactRetry||loaded.Content.Summary.AssetBytes==0||assetBudget.Fits;
                var now=clock.GetUtcNow();
                return Results.Ok(new{archiveSha256=loaded.ArchiveDigest,manifestSha256=loaded.Content.Digest,
                    plan=signer.Create(workspace,owner,loaded.ArchiveDigest,loaded.Content.Digest,now,registrationRequired),authorReviewRegistrationRequired=registrationRequired,
                    expiresAt=now.AddSeconds(PracticeImportPlanSigner.LifetimeSeconds),
                    summary=loaded.Content.Summary,assetsWritable=exactRetry||loaded.Content.Summary.AssetBytes==0||store.WritesTo(workspace),
                    assetBudget,budgetAllowsApply,exactRetry,insertOnly,insertTaskCount=insertOnly?(int?)(exactRetry?0:loaded.Content.Summary.Tasks):null,
                    maxAssetBytes=MaxArchiveAssetBytes,maxSingleAssetBytes=MaxAssetBytes,maxTotalPracticeAssetBytes=ConfiguredPracticeAssetBudget(config)});
            }
            finally{temp.Delete(true);}
        }
        catch(PracticeImportRejected ex){return Rejected(ex);}
        catch(BadHttpRequestException ex) when(ex.StatusCode==413){return Error(413,"PRACTICE_ARCHIVE_SIZE");}
        catch(InvalidDataException){return Error(400,"PRACTICE_ARCHIVE_INVALID");}
        catch(IOException) when(!aborted.IsCancellationRequested){return Error(400,"PRACTICE_ARCHIVE_INVALID");}
        catch(OperationCanceledException) when(!aborted.IsCancellationRequested){return Error(503,"PRACTICE_IMPORT_UNAVAILABLE");}
    }
    private static async Task<IResult> Apply(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IPracticeAssetStore store,
        IConfiguration config,IWebHostEnvironment env,IAuthorizationService authorization,TimeProvider clock,
        PracticeImportPlanSigner signer,CancellationToken aborted)
    {
        if(!Actor(p,out var workspace,out var owner)||!ExactOrigin(http.Request)||!PrimaryBinding(config,env,workspace))
            return Results.Forbid();
        if(!http.Request.Headers.TryGetValue(PlanHeader,out var tokens)||tokens.Count!=1||tokens[0] is not {Length:>0 and <=220})
            return Error(400,"PRACTICE_IMPORT_PLAN_REQUIRED");
        using var lifetime=CancellationTokenSource.CreateLinkedTokenSource(aborted);lifetime.CancelAfter(TimeSpan.FromMinutes(4));
        try
        {
            if(!await CurrentOwner(p,db,authorization,clock,lifetime.Token))return Results.Forbid();
            if(!await Migrated(db,lifetime.Token))return Error(409,"PRACTICE_IMPORT_MIGRATION_REQUIRED");
            var zip=await ReadArchive(http.Request,lifetime.Token);
            var digest=Convert.ToHexStringLower(SHA256.HashData(zip));
            var registration=signer.Verify(tokens[0],workspace,owner,digest,clock.GetUtcNow(),out var manifest,authorReview:true);
            if(!registration&&!signer.Verify(tokens[0],workspace,owner,digest,clock.GetUtcNow(),out manifest))
                return Error(409,"PRACTICE_IMPORT_PLAN_MISMATCH");
            var temp=Directory.CreateTempSubdirectory("tas-practice-");
            try
            {
                var loaded=await LoadZipAsync(zip,temp.FullName,lifetime.Token);
                if(loaded.Content.Digest!=manifest)return Error(409,"PRACTICE_IMPORT_PLAN_MISMATCH");
                if(registration){var replay=PracticeUserPdfProof.IsUser(loaded.Content.Manifest)?await PracticeUserPdfProof.RegisterAsync(db,workspace,owner,loaded.Content,ct=>HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock,"workspace-owner"),lifetime.Token):await PracticeAuthorCorpusProof.RegisterAsync(db,workspace,owner,loaded.Content,ct=>HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock,"workspace-owner"),lifetime.Token);return Results.Ok(new{archiveSha256=digest,manifestSha256=manifest,summary=loaded.Content.Summary,authorReviewRegistered=true,registrationAlreadyCommitted=replay});}
                // Recheck the live owner session inside the import transaction.
                // This guard is invoked before receipt resolution or any S3/DB write.
                var result=await PracticeImport.ApplyAsync(db,store,workspace,loaded.Content,MaxArchiveAssetBytes,lifetime.Token,
                    authorize:ct=>HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock,"workspace-owner"),
                    maxTotalAssetBytes:ConfiguredPracticeAssetBudget(config));
                return Results.Ok(new{archiveSha256=digest,manifestSha256=manifest,summary=result});
            }
            finally{temp.Delete(true);}
        }
        catch(PracticeImportRejected ex){return Rejected(ex);}
        catch(BadHttpRequestException ex) when(ex.StatusCode==413){return Error(413,"PRACTICE_ARCHIVE_SIZE");}
        catch(InvalidDataException){return Error(400,"PRACTICE_ARCHIVE_INVALID");}
        catch(IOException) when(!aborted.IsCancellationRequested){return Error(400,"PRACTICE_ARCHIVE_INVALID");}
        catch(OperationCanceledException) when(!aborted.IsCancellationRequested){return Error(503,"PRACTICE_IMPORT_UNAVAILABLE");}
    }
    private static IResult Rejected(PracticeImportRejected ex)=>ex.Message switch{
        "PRACTICE_IMPORT_OWNER_REVOKED"=>Results.Forbid(),
        "PRACTICE_IMPORT_MIGRATION_REQUIRED" or "PRACTICE_IMPORT_INSERT_ONLY_EXISTING_TASK" or "PRACTICE_IMPORT_INSERT_ONLY_OCCUPIED_POSITION" or
        "PRACTICE_USER_SOURCE_ORIGINAL_REGISTRATION_REQUIRED" or "PRACTICE_USER_SOURCE_REVIEW_REGISTRATION_REQUIRED" or "PRACTICE_USER_SOURCE_REVIEW_REGISTRATION_CONFLICT" or "PRACTICE_USER_SOURCE_DUPLICATE_CONDITION" or "PRACTICE_USER_SOURCE_REPLAY_MISMATCH" or "PRACTICE_AUTHOR_CORPUS_CORPUS_CONFLICT" or "PRACTICE_AUTHOR_CORPUS_REGISTRATION_CONFLICT" or "PRACTICE_AUTHOR_CORPUS_REGISTRATION_REQUIRED" or "PRACTICE_AUTHOR_PDF_CORPUS_REGISTRATION_REQUIRED" or "PRACTICE_AUTHOR_CORPUS_REPLAY_MISMATCH" or "PRACTICE_AUTHOR_PDF_BANK_CONFLICT" or "PRACTICE_AUTHOR_PDF_DUPLICATE_CONDITION" or "PRACTICE_AUTHOR_PDF_REPLAY_MISMATCH" or "PRACTICE_IMPORT_REPAIRED_ALIAS_CONFLICT" or "PRACTICE_IMPORT_REPAIRED_BANK_REGRESSION" or "PRACTICE_IMPORT_SNAPSHOT_CONFLICT"=>Error(409,ex.Message),
        "PRACTICE_ARCHIVE_SIZE" or "PRACTICE_IMPORT_BUDGET_REJECTED"=>Error(413,ex.Message),
        "PRACTICE_IMPORT_PRIVATE_STORE_UNAVAILABLE" or "PRACTICE_IMPORT_PRIVATE_STORE_READ_FAILED" or
         "PRACTICE_IMPORT_PRIVATE_STORE_WRITE_FAILED" or
        "PRACTICE_IMPORT_PRIVATE_STORE_WRITE_ACCESS_DENIED" or "PRACTICE_IMPORT_PRIVATE_STORE_SIGNATURE_REJECTED" or
        "PRACTICE_IMPORT_PRIVATE_STORE_READ_ACCESS_DENIED" or "PRACTICE_IMPORT_PRIVATE_STORE_TIMEOUT" or
        "PRACTICE_IMPORT_PRIVATE_STORE_INTEGRITY" or "PRACTICE_IMPORT_PRIVATE_STORE_OTHER"=>Error(503,ex.Message),
        _=>Error(400,ex.Message)};
}
