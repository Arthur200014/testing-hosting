using TestingHosting.Platform.Homework;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using TestingHosting.Platform.IdentityAccess;
using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Configuration;
using Npgsql;
using TestingHosting.Platform.BackgroundJobs;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Classes;

public sealed class TeacherFileAsset
{
    public Guid Id { get; set; }
    public Guid WorkspaceId { get; set; }
    public Guid RequestId { get; set; }
    public DateTimeOffset? DeletedAt { get; set; }
    public string? UploadTitle { get; set; }
    public string? PrimaryObjectKey { get; set; }
    public required string FileName { get; set; }
    public required string ContentType { get; set; }
    public required string Sha256 { get; set; }
    public long SizeBytes { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}
public sealed class TeacherFileContent
{
    public Guid FileId { get; set; }
    public Guid WorkspaceId { get; set; }
    public required byte[] Bytes { get; set; }
}
public sealed record FileDownload(byte[] Bytes, string ContentType, string FileName);
internal sealed record StudentLessonFileView(Guid FileId, string Title, string FileName, long SizeBytes, string ContentType);

// Legacy bytes remain in PostgreSQL. Opted-in new uploads use only private S3 for bytes.
public sealed class TeacherFileService(PlatformDbContext db, TimeProvider clock, IConfiguration? config = null,
    IVerifiedTeacherMaterialRead? privateMaterials = null, IPrimaryTeacherMaterialStore? primaryMaterials = null,
    ILogger<TeacherFileService>? logger = null)
{
    public const int MaxFileBytes = 5 * 1024 * 1024;
    public const long MaxWorkspaceBytes = 100 * 1024 * 1024;
    private const string StorageUnavailable = "Хранилище материалов пока недоступно.";
    private const string RequestConflict = "Этот запрос уже использован для другого файла.";
    public Task<(int Status, object? Value)> UploadAsync(Guid workspace, Guid requestId, string? fileName,
        string? title, Stream stream, long? contentLength, CancellationToken ct) =>
        UploadCoreAsync(workspace,requestId,fileName,title,stream,contentLength,null,null,ct);
    internal Task<(int Status, object? Value)> UploadOwnedAsync(ClaimsPrincipal p,Guid requestId,string? fileName,
        string? title,Stream stream,long? contentLength,IAuthorizationService authorization,CancellationToken ct) =>
        UploadCoreAsync(TeacherOperationalMutations.Workspace(p),requestId,fileName,title,stream,contentLength,p,authorization,ct);
    internal bool PrimarySelected(Guid workspace)
    {
        if (config?["Sa09PrimaryMaterial:Enabled"] != "true" &&
            config?["Sa09PrimaryMaterial:WritesEnabled"] != "true") return false;
        // A missing binding must not silently downgrade an opted-in deployment.
        return !Guid.TryParseExact(config?["Sa09MaterialProducer:WorkspaceId"], "D", out var bound) ||
            bound == Guid.Empty || bound == workspace;
    }

    private async Task<(int Status, object? Value)> UploadCoreAsync(Guid workspace, Guid requestId, string? fileName,
        string? title, Stream stream, long? contentLength,ClaimsPrincipal? principal,IAuthorizationService? authorization,CancellationToken ct)
    {
        var name = fileName?.Trim() ?? "";
        var caption = string.IsNullOrWhiteSpace(title) ? name : title.Trim();
        if (requestId == Guid.Empty || name.Length is < 1 or > 180 || name.Any(char.IsControl) ||
            name.Contains('/') || name.Contains('\\') || name is "." or ".." || caption.Length is < 1 or > 250)
            return (400, "Укажите название и корректное имя файла.");
        if (contentLength > MaxFileBytes) return (413, "Максимальный размер файла — 5 МБ.");
        await using var buffer = new MemoryStream();
        var chunk = new byte[8192];
        int read;
        while ((read = await stream.ReadAsync(chunk, ct)) != 0)
        {
            if (buffer.Length + read > MaxFileBytes) return (413, "Максимальный размер файла — 5 МБ.");
            await buffer.WriteAsync(chunk.AsMemory(0, read), ct);
        }
        var bytes = buffer.ToArray();
        var type = ContentType(name, bytes);
        if (type is null) return (400, "Поддерживаются PDF, PNG, JPEG и UTF-8 TXT с соответствующим содержимым.");
        var hash = Convert.ToHexString(SHA256.HashData(bytes));
        var asset = new TeacherFileAsset { Id=Guid.NewGuid(),WorkspaceId=workspace,RequestId=requestId,
            FileName=name,UploadTitle=caption,ContentType=type,SizeBytes=bytes.Length,Sha256=hash,CreatedAt=clock.GetUtcNow() };
        if (PrimarySelected(workspace))
        {
            // Validate/replay before any provider I/O. Both passes take the same short
            // authorization and quota fences; nothing in PostgreSQL remains held over S3.
            var preflight = await CommitUploadAsync(asset, bytes, principal, authorization, preflightOnly:true, ct);
            if (preflight.Status != 0) return preflight;
            if (primaryMaterials?.WritesTo(workspace) != true) return (503, StorageUnavailable);
            asset.PrimaryObjectKey = Sa09PrimaryMaterialStore.ObjectKey(workspace, requestId);
            var outcome = await primaryMaterials.PutVerifiedAsync(asset, bytes, ct);
            if (outcome != PrimaryMaterialWrite.Verified)
                return outcome == PrimaryMaterialWrite.Conflict ? (409, RequestConflict) : (503, StorageUnavailable);

            // There is no distributed transaction. If finalization loses the race,
            // keep the immutable object for retry or separately reviewed retention.
            try
            {
                var final = await CommitUploadAsync(asset, bytes, principal, authorization, preflightOnly:false, ct);
                if (final.Status is not (200 or 201))
                    logger?.LogWarning("SA09_PRIMARY_MATERIAL_FINALIZE_REJECTED");
                return final;
            }
            catch
            {
                logger?.LogWarning("SA09_PRIMARY_MATERIAL_FINALIZE_UNCONFIRMED");
                throw;
            }
        }

        return await CommitUploadAsync(asset, bytes, principal, authorization, preflightOnly:false, ct);
    }

    private async Task<(int Status, object? Value)> CommitUploadAsync(TeacherFileAsset asset, byte[] bytes,
        ClaimsPrincipal? principal, IAuthorizationService? authorization, bool preflightOnly, CancellationToken ct)
    {
        var workspace = asset.WorkspaceId;
        var scoped = false;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (principal is not null)
        {
            await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
            if (!await HttpWriteAuthorization.TeacherAsync(principal,db,authorization!,ct,clock)) return (403,null);
            scoped = await db.IsRestrictedTeacherAsync(principal,ct);
        }
        var key = "file-workspace:" + workspace.ToString("N");
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", ct);
        var prior = await db.TeacherFileAssets.AsNoTracking().SingleOrDefaultAsync(
            x => x.WorkspaceId == workspace && x.RequestId == asset.RequestId, ct);
        if (prior is not null)
        {
            var material = await db.TeacherMaterials.AsNoTracking()
                .SingleAsync(x => x.WorkspaceId == workspace && x.FileAssetId == prior.Id, ct);
            if (scoped && !await TeacherLibraryOwnership.Materials(principal!,db)
                    .AnyAsync(o=>o.ResourceId==material.Id,ct)) return (404,null);
            if (prior.DeletedAt is not null) return (410,"Файл был удалён. Выберите файл для новой загрузки.");
            return prior.FileName == asset.FileName && prior.Sha256 == asset.Sha256 &&
                (prior.UploadTitle ?? material.Title) == asset.UploadTitle
                ? (200, View(material, prior)) : (409, RequestConflict);
        }
        var used = await db.TeacherFileAssets.Where(x => x.WorkspaceId == workspace && x.DeletedAt == null)
            .SumAsync(x => (long?)x.SizeBytes, ct) ?? 0;
        // The homework reservation ledger shares this exact quota advisory.
        // Retained/uncertain bytes remain charged; no separate paid allocation.
        used += await NativeHomeworkAttachmentStore.UsedBytes(db,workspace,ct);
        if (used + bytes.Length > MaxWorkspaceBytes) return (409, "Достигнут лимит файлов пространства — 100 МБ.");
        if (preflightOnly) return (0, null);

        var item = new TeacherMaterial { Id=Guid.NewGuid(),WorkspaceId=workspace,Title=asset.UploadTitle!,Url="",
            FileAssetId=asset.Id,FileAsset=asset,CreatedAt=asset.CreatedAt };
        db.TeacherFileAssets.Add(asset);
        if (asset.PrimaryObjectKey is null)
            db.TeacherFileContents.Add(new() {FileId=asset.Id,WorkspaceId=workspace,Bytes=bytes});
        db.TeacherMaterials.Add(item);
        await db.SaveChangesAsync(ct);
        if (scoped) await TeacherLibraryOwnership.AddMaterial(principal!,db,item.Id,item.CreatedAt,ct);
        // Opt-in immutable candidate copy. The original, authorization and download remain authoritative.
        // On any configured binding failure the upload transaction is rolled back, never partially committed.
        if (asset.PrimaryObjectKey is null &&
            bool.TryParse(config?["Sa09MaterialProducer:Enabled"], out var enabled) && enabled)
        {
            if (!Guid.TryParse(config?["Sa09MaterialProducer:WorkspaceId"], out var copyWorkspace) ||
                copyWorkspace == Guid.Empty)
                return (503, "Хранилище материалов пока недоступно.");
            if (workspace == copyWorkspace)
            {
                if (!Guid.TryParse(config?["Sa09MaterialProducer:DeploymentId"], out var deployment) ||
                    tx.GetDbTransaction() is not NpgsqlTransaction npgsql ||
                    !await PostgresBackgroundJobQueue.EnqueueMaterialCopyInTransactionAsync(npgsql, workspace,
                        deployment, asset.Id, asset.SizeBytes, asset.Sha256,
                        config?["Sa09MaterialProducer:ObjectEndpoint"] ?? "",
                        config?["Sa09MaterialProducer:Bucket"] ?? "",
                        config?["Sa09MaterialProducer:Region"] ?? "", ct))
                    return (503, "Хранилище материалов пока недоступно.");
            }
        }
        await tx.CommitAsync(ct);
        return (201, View(item, asset));
    }
    private static TeacherMaterialView View(TeacherMaterial m, TeacherFileAsset f) =>
        new(m.Id,m.Title,m.Url,m.CreatedAt,f.Id,f.FileName,f.SizeBytes,f.ContentType,m.Revision);
    private static string? ContentType(string name, byte[] data)
    {
        if (data.Length == 0) return null;
        var ext=Path.GetExtension(name).ToLowerInvariant();
        if (ext==".pdf" && data.AsSpan().StartsWith("%PDF-"u8)) return "application/pdf";
        if (ext==".png" && data.AsSpan().StartsWith(new byte[]{137,80,78,71,13,10,26,10})) return "image/png";
        if ((ext is ".jpg" or ".jpeg") && data.Length>=3 && data[0]==255 && data[1]==216 && data[2]==255) return "image/jpeg";
        if (ext==".txt" && !data.Contains((byte)0))
            try { _=new UTF8Encoding(false,true).GetString(data); return "text/plain"; } catch (DecoderFallbackException) { }
        return null;
    }
    public async Task<FileDownload?> TeacherDownloadAsync(Guid workspace, Guid id, CancellationToken ct) =>
        await DownloadAsync(workspace, id, ct);
    internal async Task<FileDownload?> TeacherDownloadAuthorizedAsync(ClaimsPrincipal principal,
        IAuthorizationService authorization, Guid id, bool restricted, CancellationToken ct)
    {
        var workspace = TeacherOperationalMutations.Workspace(principal);
        var scoped = new TeacherEducationalScope(principal, db).Materials();
        IQueryable<TeacherMaterial>? allowed = restricted ? scoped : null;
        async Task<bool> RecheckNative(CancellationToken token)
        {
            // Access mode may have changed while waiting for the object. Reuse
            // the normal identity/session guard in a new transaction, never during S3.
            await using var tx = await db.Database.BeginTransactionAsync(token);
            await WorkspaceAccessEndpoints.LockEditsAsync(db,token);
            if (!await HttpWriteAuthorization.TeacherAsync(principal,db,authorization,token,clock)) return false;
            return !await db.IsRestrictedTeacherAsync(principal,token) ||
                await scoped.AnyAsync(m => m.WorkspaceId == workspace && m.FileAssetId == id, token);
        }
        return await DownloadAsync(workspace, id, ct, allowCanary:!restricted,
            authorizedMaterials:allowed, recheckRemote:RecheckNative);
    }

    private async Task<FileDownload?> DownloadAsync(Guid workspace, Guid id, CancellationToken ct,
        Func<CancellationToken, Task<bool>>? stillAuthorized = null, bool allowCanary = true,
        IQueryable<TeacherMaterial>? authorizedMaterials = null, Func<CancellationToken, Task<bool>>? recheckRemote = null)
    {
        var liveAsset = db.TeacherFileAssets.AsNoTracking().Where(f =>
            f.WorkspaceId == workspace && f.Id == id && f.DeletedAt == null);
        if (authorizedMaterials is not null)
            liveAsset = liveAsset.Where(f => authorizedMaterials.Any(m =>
                m.WorkspaceId == f.WorkspaceId && m.FileAssetId == f.Id));
        var asset = await liveAsset.SingleOrDefaultAsync(ct); // Never fetch bytes before choosing storage.
        if (asset is null) return null;
        if (asset.PrimaryObjectKey is not null)
        {
            var bytes = primaryMaterials is null ? null : await primaryMaterials.ReadVerifiedAsync(asset, ct);
            ct.ThrowIfCancellationRequested();
            if (stillAuthorized is not null && !await stillAuthorized(ct)) return null;
            if (recheckRemote is not null && !await recheckRemote(ct)) return null;
            if (!await liveAsset.AnyAsync(f => f.PrimaryObjectKey == asset.PrimaryObjectKey &&
                    f.SizeBytes == asset.SizeBytes && f.Sha256 == asset.Sha256, ct)) return null;
            if (bytes is null) throw new PrimaryMaterialUnavailableException();
            return new FileDownload(bytes, asset.ContentType, asset.FileName);
        }

        var preferCopy = allowCanary && privateMaterials?.AppliesTo(workspace, id) == true;
        if (preferCopy)
        {
            var bytes = await privateMaterials!.TryReadAsync(db, asset, ct);
            ct.ThrowIfCancellationRequested();
            // The permission and undeleted generation must still be valid after remote I/O.
            if (stillAuthorized is not null && !await stillAuthorized(ct)) return null;
            if (recheckRemote is not null && !await recheckRemote(ct)) return null;
            if (bytes is not null && await liveAsset.AnyAsync(f =>
                    f.SizeBytes == asset.SizeBytes && f.Sha256 == asset.Sha256, ct))
            {
                privateMaterials!.RecordServed(workspace, id, fromCopy: true);
                return new FileDownload(bytes, asset.ContentType, asset.FileName);
            }
        }

        if (stillAuthorized is not null && !await stillAuthorized(ct)) return null;
        var original = await (from f in liveAsset.Where(f => f.PrimaryObjectKey == null)
            join c in db.TeacherFileContents.AsNoTracking()
            on new {f.WorkspaceId,FileId=f.Id} equals new {c.WorkspaceId,c.FileId}
            select new FileDownload(c.Bytes,f.ContentType,f.FileName)).SingleOrDefaultAsync(ct);
        if (preferCopy && original is not null)
            privateMaterials!.RecordServed(workspace, id, fromCopy: false);
        return original;
    }

    private async Task<(Guid Workspace,Guid Member,Guid Student)?> StudentAsync(ClaimsPrincipal principal,CancellationToken ct)
    {
        if(!Guid.TryParse(principal.FindFirstValue("workspace_id"),out var workspace) ||
           !Guid.TryParse(principal.FindFirstValue("membership_id"),out var member) ||
           !Guid.TryParse(principal.FindFirstValue("sub"),out var student)) return null;
        return await db.WorkspaceStudentMemberships.AsNoTracking().AnyAsync(x=>x.WorkspaceId==workspace && x.Id==member &&
            x.StudentId==student && x.IsActive && x.Student.IsActive && x.Program.IsActive,ct) ? (workspace,member,student) : null;
    }
    private IQueryable<TeacherMaterial> Accessible(Guid workspace,Guid member)
    {
        var individual=db.TeacherClasses.Where(x=>x.WorkspaceId==workspace && !x.IsArchived && x.StudentMembershipId==member).Select(x=>x.Id);
        var groups=db.TeacherGroupClasses.Where(x=>x.WorkspaceId==workspace && !x.IsArchived && x.Members.Any(m=>m.MembershipId==member && m.IsApproved)).Select(x=>x.Id);
        var topics=db.TeacherClassTopics.Where(x=>x.WorkspaceId==workspace &&
            (x.IndividualClassId!=null && individual.Contains(x.IndividualClassId.Value) || x.GroupClassId!=null && groups.Contains(x.GroupClassId.Value))).Select(x=>x.Id);
        var lessons=db.Lessons.Where(x=>x.WorkspaceId==workspace && x.Participants.Any(p=>p.MembershipId==member) &&
            (x.IndividualClassId!=null && individual.Contains(x.IndividualClassId.Value) || x.GroupClassId!=null && groups.Contains(x.GroupClassId.Value))).Select(x=>x.Id);
        return db.TeacherMaterials.AsNoTracking().Where(x=>x.WorkspaceId==workspace && x.DeletedAt==null && x.FileAssetId!=null &&
            (db.TeacherClassMaterialLinks.Any(l=>l.WorkspaceId==workspace && l.MaterialId==x.Id &&
                (l.IndividualClassId!=null && individual.Contains(l.IndividualClassId.Value) || l.GroupClassId!=null && groups.Contains(l.GroupClassId.Value))) ||
             db.TeacherTopicMaterialLinks.Any(l=>l.WorkspaceId==workspace && l.MaterialId==x.Id && topics.Contains(l.TopicId)) ||
             db.TeacherLessonMaterialLinks.Any(l=>l.WorkspaceId==workspace && l.MaterialId==x.Id && lessons.Contains(l.LessonId))));
    }
    public async Task<List<TeacherMaterialView>?> StudentFilesAsync(ClaimsPrincipal principal,CancellationToken ct)
    {
        var identity=await StudentAsync(principal,ct);if(identity is null) return null;
        return await Accessible(identity.Value.Workspace,identity.Value.Member).OrderByDescending(x=>x.CreatedAt)
            .Select(x=>new TeacherMaterialView(x.Id,x.Title,x.Url,x.CreatedAt,x.FileAssetId,x.FileAsset!.FileName,x.FileAsset.SizeBytes,x.FileAsset.ContentType,x.Revision)).ToListAsync(ct);
    }
    internal async Task<List<StudentLessonFileView>?> StudentLessonFilesAsync(
        ClaimsPrincipal principal, Guid lessonId, CancellationToken ct)
    {
        var identity = await StudentAsync(principal, ct);
        if (identity is null) return null;
        var (workspace, member, _) = identity.Value;
        // An exact link alone is not authorization. Intersect with the same
        // access query used by the existing pupil download action.
        return await Accessible(workspace, member)
            .Where(x => x.FileAsset!.DeletedAt == null &&
                db.TeacherLessonMaterialLinks.Any(link => link.WorkspaceId == workspace &&
                    link.LessonId == lessonId && link.MaterialId == x.Id))
            .OrderBy(x => x.Title).ThenBy(x => x.Id).Take(100)
            .Select(x => new StudentLessonFileView(x.FileAssetId!.Value, x.Title, x.FileAsset!.FileName,
                x.FileAsset.SizeBytes, x.FileAsset.ContentType)).ToListAsync(ct);
    }

    // Metadata-only recheck for an already authorized file read. This deliberately
    // uses the identical current library ACL, not a Studio-specific entitlement.
    internal async Task<bool> StudentCanDownloadAsync(ClaimsPrincipal principal, Guid id, CancellationToken ct)
    {
        var identity = await StudentAsync(principal, ct);
        if (identity is null) return false;
        return await Accessible(identity.Value.Workspace, identity.Value.Member).AnyAsync(m =>
            m.FileAssetId == id && m.FileAsset!.DeletedAt == null, ct);
    }

    public async Task<FileDownload?> StudentDownloadAsync(ClaimsPrincipal principal,Guid id,CancellationToken ct,
        IAuthorizationService? authorization = null)
    {
        var identity=await StudentAsync(principal,ct);if(identity is null) return null;
        var (workspace,member,_)=identity.Value;
        if(!await Accessible(workspace,member).AnyAsync(x=>x.FileAssetId==id,ct)) return null;
        async Task<bool> IsCurrentSession(CancellationToken token)
        {
            // The request originally passed this policy. Check the same current browser
            // session after S3 I/O too; ordinary nonpersistent tokens keep policy compatibility.
            if (authorization is null ||
                !long.TryParse(principal.FindFirstValue("exp"), out var expiresAt) ||
                expiresAt <= clock.GetUtcNow().ToUnixTimeSeconds() ||
                !await db.Workspaces.AsNoTracking().AnyAsync(w => w.Id == workspace && w.IsActive, token))
                return false;
            return (await authorization.AuthorizeAsync(principal,null,"student")).Succeeded;
        }
        return await DownloadAsync(workspace,id,ct,async token =>
            await StudentAsync(principal,token) == identity &&
            await Accessible(workspace,member).AnyAsync(x=>x.FileAssetId==id,token),
            recheckRemote:IsCurrentSession);
    }
}
