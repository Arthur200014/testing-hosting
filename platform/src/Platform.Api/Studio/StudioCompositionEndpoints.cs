using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Studio;

// Read-only composition. Teacher receives the same teacher-only candidate as
// the existing Studio editor; no creation, publication, grade, AI job or spend.
internal static partial class StudioCompositionEndpoints
{
    private const int SourceBodyLimit = 2048;
    private static IResult Error(int status, string code) => Results.Json(new { code }, statusCode: status);
    internal static void Map(WebApplication app)
    {
        var routes = app.MapGroup("/api/v1/teacher/studio/compositions")
            .RequireAuthorization("teacher").RequireCors("studio-browser")
            .WithMetadata(RestrictedAccessPilot.Covered)
            .AddEndpointFilter(async (context, next) =>
            {
                context.HttpContext.Response.Headers.CacheControl = "no-store";
                context.HttpContext.Response.Headers["X-Content-Type-Options"] = "nosniff";
                return await next(context);
            });
        routes.MapPost("/preview", Preview).WithMetadata(new RequestSizeLimitAttribute(StudioLessonDefinition.MaximumInputBytes))
            .RequireRateLimiting("sa10-studio-writes");
        routes.MapPost("/source-preview", SourcePreview).WithMetadata(new RequestSizeLimitAttribute(SourceBodyLimit))
            .RequireRateLimiting("sa10-studio-writes");
        routes.MapPost("/skill-source-preview", SkillSourcePreview).WithMetadata(new RequestSizeLimitAttribute(SourceBodyLimit))
            .RequireRateLimiting("sa10-studio-writes");
        MapProvenance(routes);
    }

    private static async Task<IResult> Preview(HttpRequest http, ClaimsPrincipal principal, PlatformDbContext db,
        TeacherFileService files, IAuthorizationService authorization, CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(principal) is not { } actor || PracticeActor.From(principal) is not { } practice ||
            practice.Role != "teacher" || actor.Workspace != practice.Workspace || actor.Membership != practice.Membership)
            return Results.Forbid();
        var body = await ReadBody(http, StudioLessonDefinition.MaximumInputBytes, ct);
        if (body.Error is { } error) return error;
        if (!StudioLessonDefinition.TryRead(body.Bytes!, out var plan, out var issue)) return Error(400, issue!);
        var compiled = await CompileAuthorized(plan!, principal, actor, practice, db, files, authorization, ct);
        return compiled.Result is null ? CompileFailure(compiled.Issue!) : Results.Ok(compiled.Result);
    }

    private static IResult CompileFailure(string issue) => issue == "forbidden" ? Results.Forbid() :
        Error(issue == "source_unavailable" ? 404 : 400, issue);

    private static async Task<(StudioCompositionResult? Result, string? Issue)> CompileAuthorized(StudioCompositionPlan plan,
        ClaimsPrincipal principal, StudioTeacher actor, PracticeActor practice, PlatformDbContext db,
        TeacherFileService files, IAuthorizationService authorization, CancellationToken ct,bool allowHistoricalReplay=false)
    {
        // Bound repeated source reads by the plan cap; no user-supplied path, URL,
        // workspace, credential or storage owner passes the controller. Repeated
        // excerpts of one PDF reuse its verified metadata during this request only.
        var verifiedPdfs=new Dictionary<(Guid Id,int Revision,string Sha),SourceFile>();
        async Task<StudioCompositionFragment?> Resolve(StudioCompositionStep step, CancellationToken token)
        {
            var content = step.Content;
            if (step.Kind == "practice-task")
            {
                if(content.TryGetProperty("placementId",out _))return null;
                var id = content.GetProperty("taskId").GetGuid(); var revision = content.GetProperty("revision").GetInt32();
                if(!allowHistoricalReplay&&!await PracticeCatalogSuppression.IsSelectable(db,practice.Workspace,[id],token))return null;
                var task = await PracticeEndpoints.ReadTask(db, practice, id, revision, token);
                return task is null ? null : PracticeFragment(step, task);
            }
            if (step.Kind == "native-game-version")
            {
                var id = content.GetProperty("lessonId").GetGuid(); var version = content.GetProperty("version").GetInt32();
                var stored = await StudioLessonStore.ReadVersion(db, actor, id, version, token);
                if (stored is null) return null;
                using var json = JsonDocument.Parse(stored.Json);
                return StudioNativeGameStage.PublishedFragment(step, json.RootElement);
            }
            if (step.Kind == "studio-version")
            {
                var id = content.GetProperty("lessonId").GetGuid(); var version = content.GetProperty("version").GetInt32();
                var stored = await StudioLessonStore.ReadVersion(db, actor, id, version, token);
                if (stored is null) return null;
                using var json = JsonDocument.Parse(stored.Json);
                var doc = json.RootElement.Clone();
                if (StudioDocument.Validate(doc).Count != 0) return null;
                return new(doc, new(step.Id, step.Kind, id, version, StudioLessonDefinition.Hash(StudioDocument.CanonicalJson(doc))));
            }
            if (step.Kind == "skill-theory")
            {
                var id = content.GetProperty("skillId").GetGuid();
                var digest = content.GetProperty("contentDigest").GetString();
                var index = content.GetProperty("blockIndex").GetInt32();
                var expectedBlockDigest = content.GetProperty("blockSha256").GetString();
                var source = await StudioSkillTheory.Read(db, actor, id, digest, token);
                var block = source?.Blocks.SingleOrDefault(x => x.BlockIndex == index && x.BlockSha256 == expectedBlockDigest);
                return source is null || block is null ? null : new(StudioLessonDefinition.Theory(block.Text),
                    new(step.Id, step.Kind, id, null, source.Source.ContentDigest, BlockIndex: index, BlockSha256: block.BlockSha256));
            }
            if(step.Kind==StudioLessonDefinition.PdfTranscriptKind)
            {
                var id=content.GetProperty("materialId").GetGuid();var revision=content.GetProperty("revision").GetInt32();
                var digest=content.GetProperty("fileSha256").GetString()!;var key=(id,revision,digest);
                if(!verifiedPdfs.TryGetValue(key,out var pdf))
                {
                    if(verifiedPdfs.Count>=StudioLessonDefinition.MaximumPdfSources)return null;
                    var verified=await VerifyPdfSource(principal,actor,db,files,authorization,id,revision,digest,token);
                    if(verified is null)return null;
                    pdf=verified;verifiedPdfs.Add(key,pdf);
                }
                // The text is an explicit teacher assertion, not extracted or
                // checked against the PDF. The original bytes never go to AI.
                return new(StudioLessonDefinition.Theory(content.GetProperty("text").GetString()!),
                    new(step.Id,step.Kind,id,revision,pdf.Sha256,ContentType:"application/pdf",
                        TranscriptSha256:content.GetProperty("transcriptSha256").GetString(),
                        DeclaredPages:content.GetProperty("declaredPages").GetInt32(),ReviewStatus:StudioLessonDefinition.PdfTranscriptStatus));
            }
            if (step.Kind == "private-source")
            {
                var id = content.GetProperty("materialId").GetGuid(); var revision = content.GetProperty("revision").GetInt32();
                var digest = content.GetProperty("fileSha256").GetString(); var index = content.GetProperty("chunkIndex").GetInt32();
                var source = await ReadSource(principal, actor, db, files, authorization, id, revision, digest, token);
                var chunk = source?.Chunks.SingleOrDefault(x => x.Index == index);
                return source is null || chunk is null ? null : new(StudioLessonDefinition.Theory(chunk.Text),
                    new(step.Id, step.Kind, id, revision, source.FileSha256, index));
            }
            return null;
        }
        var compiled = await StudioLessonDefinition.CompileAsync(plan!, Resolve, ct);
        if (compiled.Result is null) return compiled;
        // A provider or source read may have allowed time for session revocation.
        if (!(await authorization.AuthorizeAsync(principal, null, "teacher")).Succeeded) return (null, "forbidden");
        return await RecheckPins(compiled.Result.SourcePins, principal, actor, db, ct) ? compiled : (null, "source_unavailable");
    }

    internal static async Task<bool> RecheckPins(IReadOnlyList<StudioCompositionPin> pins, ClaimsPrincipal principal,
        StudioTeacher actor, PlatformDbContext db, CancellationToken ct)
    {
        // An earlier source can be revoked while a later source is resolving.
        // Refuse the whole composition rather than leak a now-inaccessible chunk.
        foreach (var pin in pins.Where(x => x.Kind == "private-source"))
        {
            if (pin.Revision is not int revision) return false;
            var current = await SourceMetadata(principal, actor, db, pin.SourceId, revision, ct);
            if (current is null || current.Sha256 != pin.Sha256) return false;
        }
        foreach(var pin in pins.Where(x=>x.Kind==StudioLessonDefinition.PdfTranscriptKind))
        {
            if(pin.Revision is not int revision||pin.ContentType!="application/pdf"||pin.ReviewStatus!=StudioLessonDefinition.PdfTranscriptStatus||
                pin.ExtractionVersion is not null||pin.ChunkIndex is not null||pin.Grading is not null||pin.BlockIndex is not null||pin.BlockSha256 is not null||
                pin.TranscriptSha256 is not {Length:64} transcript||!transcript.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f')||
                pin.DeclaredPages is not (>=1 and <=StudioLessonDefinition.MaximumPdfDeclaredPages))return false;
            var current=await SourceMetadata(principal,actor,db,pin.SourceId,revision,ct,contentType:"application/pdf");
            if(current is null||!IsPdfSource(current)||current.Sha256!=pin.Sha256)return false;
        }
        foreach (var pin in pins.Where(x => x.Kind == "studio-version"))
        {
            if (pin.Revision is not int version) return false;
            var stored=await StudioLessonStore.ReadVersion(db,actor,pin.SourceId,version,ct);
            if (stored is null) return false;
            using var json=JsonDocument.Parse(stored.Json);
            if (pin.Sha256!=StudioLessonDefinition.Hash(StudioDocument.CanonicalJson(json.RootElement))) return false;
        }
        foreach (var pin in pins.Where(x => x.Kind == "native-game-version"))
        {
            if (pin.Revision is not int version) return false;
            var stored=await StudioLessonStore.ReadVersion(db,actor,pin.SourceId,version,ct);
            if (stored is null) return false;
            using var json=JsonDocument.Parse(stored.Json);
            if (!StudioNativeGameStage.Recheck(pin,json.RootElement)) return false;
        }
        foreach (var pin in pins.Where(x => x.Kind == "practice-task"))
        {
            if (pin.Revision is not int revision || PracticeActor.From(principal) is not { } practice ||
                practice.Workspace!=actor.Workspace || practice.Membership!=actor.Membership || practice.Role!="teacher") return false;
            var task=await PracticeEndpoints.ReadTask(db,practice,pin.SourceId,revision,ct);
            if (task is null || PracticeFragment(new(pin.StepId,1,pin.Kind,default),task)?.Pin!=pin) return false;
        }
        foreach (var pin in pins.Where(x => x.Kind == "skill-theory"))
        {
            var current = await StudioSkillTheory.Read(db, actor, pin.SourceId, pin.Sha256, ct);
            if (current is null || !current.Blocks.Any(x => x.BlockIndex == pin.BlockIndex && x.BlockSha256 == pin.BlockSha256))
                return false;
        }
        return true;
    }

    // Deliberately display-only in Studio v1. Practice exact/choice and Studio
    // numeric rubrics have different contracts; do not copy answer keys or
    // manufacture equivalent scores. Until a versioned native-bank block is
    // implemented, reject omitted context, figures and non-text statements.
    internal static StudioCompositionFragment? PracticeFragment(StudioCompositionStep step, PracticeTaskRow task)
    {
        if (task.Subject != "Математика" || task.StimulusId is not null ||
            (task.Exam == "ОГЭ" && task.Number is >= 1 and <= 5) ||
            task.AnswerKind is not ("exact" or "manual") || task.AnswerSpecJson is not null) return null;
        using var root = JsonDocument.Parse(task.StatementJson);
        if (root.RootElement.ValueKind != JsonValueKind.Array || root.RootElement.GetArrayLength() is < 1 or > 32) return null;
        var parts = new List<string>();
        foreach (var block in root.RootElement.EnumerateArray())
        {
            if (block.ValueKind != JsonValueKind.Object || !block.TryGetProperty("type", out var type) || !type.ValueEquals("text") ||
                !block.TryGetProperty("text", out var text) || text.ValueKind != JsonValueKind.String ||
                block.EnumerateObject().Any(p => p.Name is not ("type" or "text") && p.Value.ValueKind != JsonValueKind.Null)) return null;
            parts.Add(text.GetString()!);
        }
        var statement = string.Join("\n", parts);
        if (!StudioLessonDefinition.SafeTheory(statement)) return null;
        return new(StudioLessonDefinition.Theory(statement), new(step.Id, step.Kind, task.Id, task.Revision,
            StudioLessonDefinition.Hash(StudioDocument.CanonicalPracticeBankJson(root.RootElement)), Grading: "native-practice"));
    }

    private sealed record SourceFile(Guid FileId, int Revision, string Sha256, long SizeBytes,string ContentType);
    private static async Task<SourceFile?> SourceMetadata(ClaimsPrincipal p, StudioTeacher actor, PlatformDbContext db,
        Guid material, int revision, CancellationToken ct,string? contentType="text/plain")
    {
        // Only the two preexisting native formats are readable by composition;
        // null is metadata-only, used to identify an authorized unsupported type.
        if(contentType is not (null or "text/plain" or "application/pdf"))return null;
        var maximum=contentType=="text/plain"?StudioPrivateSource.MaximumBytes:TeacherFileService.MaxFileBytes;
        var minimum=contentType=="application/pdf"?5:1;
        var scope = new TeacherEducationalScope(p, db).Materials();
        if (!actor.Owner)
        {
            // Explicit author grant, not just class membership, shared access or
            // legacy workspace visibility. No inference of ownership from file IDs.
            var owned = TeacherLibraryOwnership.Materials(p, db);
            scope = scope.Where(m => owned.Any(x => x.WorkspaceId == m.WorkspaceId && x.ResourceId == m.Id));
        }
        var stored = await scope.Where(m => m.WorkspaceId == actor.Workspace && m.Id == material && m.Revision == revision &&
                m.FileAssetId != null && m.FileAsset != null && (contentType==null||m.FileAsset.ContentType==contentType) &&
                m.FileAsset.SizeBytes >= minimum && m.FileAsset.SizeBytes <= maximum)
            .Select(m => new SourceFile(m.FileAssetId!.Value, m.Revision, m.FileAsset!.Sha256, m.FileAsset.SizeBytes,m.FileAsset.ContentType)).SingleOrDefaultAsync(ct);
        return stored is not null && StudioPrivateSource.NormalizeStoredDigest(stored.Sha256) is { } digest
            ? stored with { Sha256 = digest } : null;
    }
    private static async Task<StudioSourceIndex?> ReadSource(ClaimsPrincipal p, StudioTeacher actor, PlatformDbContext db,
        TeacherFileService files, IAuthorizationService authorization, Guid material, int revision, string? expectedSha, CancellationToken ct)
    {
        var meta = await SourceMetadata(p, actor, db, material, revision, ct);
        if (meta is null || (expectedSha is not null && meta.Sha256 != expectedSha)) return null;
        try
        {
            // Reuse the native authorized reader with strict material scope in
            // every workspace, even when legacy library access is broader.
            var data = await files.TeacherDownloadAuthorizedAsync(p, authorization, meta.FileId, restricted: true, ct);
            if (data is null || data.ContentType != "text/plain" || data.Bytes.LongLength != meta.SizeBytes) return null;
            if (!(await authorization.AuthorizeAsync(p, null, "teacher")).Succeeded ||
                await SourceMetadata(p, actor, db, material, revision, ct) != meta) return null;
            return StudioPrivateSource.Create(material, revision, data.Bytes, meta.Sha256);
        }
        catch (PrimaryMaterialUnavailableException) { return null; }
    }

    private static bool IsPdfSource(SourceFile file)=>file.ContentType=="application/pdf"&&file.SizeBytes is >=5 and <=TeacherFileService.MaxFileBytes;

    private static async Task<SourceFile?> VerifyPdfSource(ClaimsPrincipal p,StudioTeacher actor,PlatformDbContext db,
        TeacherFileService files,IAuthorizationService authorization,Guid material,int revision,string expectedSha,CancellationToken ct)
    {
        var meta=await SourceMetadata(p,actor,db,material,revision,ct,contentType:"application/pdf");
        if(meta is null||!IsPdfSource(meta)||meta.Sha256!=expectedSha)return null;
        try
        {
            // No PDF parser, rendering, links, OCR or external model here.
            // Only authenticate the already-selected native original file.
            var data=await files.TeacherDownloadAuthorizedAsync(p,authorization,meta.FileId,restricted:true,ct);
            if(data is null||data.ContentType!="application/pdf"||data.Bytes.LongLength!=meta.SizeBytes||
                !data.Bytes.AsSpan().StartsWith("%PDF-"u8)||Convert.ToHexStringLower(SHA256.HashData(data.Bytes))!=meta.Sha256)return null;
            if(!(await authorization.AuthorizeAsync(p,null,"teacher")).Succeeded||
                await SourceMetadata(p,actor,db,material,revision,ct,contentType:"application/pdf")!=meta)return null;
            return meta;
        }
        catch(PrimaryMaterialUnavailableException){return null;}
    }

    private static async Task<IResult> PdfTranscriptMetadata(JsonElement root,ClaimsPrincipal p,StudioTeacher actor,
        PlatformDbContext db,IAuthorizationService authorization,CancellationToken ct)
    {
        if(!StudioLessonDefinition.Shape(root,"materialId","revision","mode")||
            !root.GetProperty("mode").ValueEquals(StudioLessonDefinition.PdfTranscriptKind)||
            !StudioLessonDefinition.GuidField(root.GetProperty("materialId"),out var material)||
            !StudioLessonDefinition.Integer(root.GetProperty("revision"),1,int.MaxValue,out var revision))return Error(400,"invalid_source_request");
        var meta=await SourceMetadata(p,actor,db,material,revision,ct,contentType:null);
        if(meta is null)return Error(404,"source_unavailable");
        if(!(await authorization.AuthorizeAsync(p,null,"teacher")).Succeeded)return Results.Forbid();
        if(await SourceMetadata(p,actor,db,material,revision,ct,contentType:null)!=meta)return Error(404,"source_unavailable");
        if(!IsPdfSource(meta))return Error(422,"source_format_unsupported");
        // This is stored file metadata, not a parsing result or attestation
        // about page count, extracted content, text accuracy or review.
        return Results.Ok(new{materialId=material,revision,fileSha256=meta.Sha256,meta.ContentType,meta.SizeBytes,
            reviewStatus=StudioLessonDefinition.PdfTranscriptStatus,requiresTeacherReview=true});
    }

    private static async Task<IResult> SourcePreview(HttpRequest http, ClaimsPrincipal p, PlatformDbContext db,
        TeacherFileService files, IAuthorizationService authorization, CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(p) is not { } actor) return Results.Forbid();
        var body = await ReadBody(http, SourceBodyLimit, ct);
        if (body.Error is { } error) return error;
        try
        {
            using var json = JsonDocument.Parse(body.Bytes!, new JsonDocumentOptions { MaxDepth = 4 });
            var root = json.RootElement;
            if(root.ValueKind==JsonValueKind.Object&&root.TryGetProperty("mode",out _))
                return await PdfTranscriptMetadata(root,p,actor,db,authorization,ct);
            if (!(StudioLessonDefinition.Shape(root, "materialId", "revision", "query") ||
                StudioLessonDefinition.Shape(root, "materialId", "revision", "query", "offset")) ||
                !StudioLessonDefinition.GuidField(root.GetProperty("materialId"), out var material) ||
                !StudioLessonDefinition.Integer(root.GetProperty("revision"), 1, int.MaxValue, out var revision) ||
                root.GetProperty("query").ValueKind != JsonValueKind.String ||
                root.GetProperty("query").GetString() is not { Length: <= 200 } query || query.Any(char.IsControl))
                return Error(400, "invalid_source_request");
            int offset = 0;
            if (root.TryGetProperty("offset", out var page) && !StudioLessonDefinition.Integer(page, 0, StudioPrivateSource.MaximumChunks - 1, out offset))
                return Error(400, "invalid_source_request");
            var source = await ReadSource(p, actor, db, files, authorization, material, revision, null, ct);
            if (source is null)
            {
                // No token retrieval for authorized PDF originals. Explicit
                // manual transcript mode is separate; never parse PDF here.
                var pdf=await SourceMetadata(p,actor,db,material,revision,ct,contentType:"application/pdf");
                if(pdf is not null)
                {
                    if(!(await authorization.AuthorizeAsync(p,null,"teacher")).Succeeded)return Results.Forbid();
                    if(await SourceMetadata(p,actor,db,material,revision,ct,contentType:"application/pdf")==pdf)return Error(422,"source_format_unsupported");
                }
                return Error(404,"source_unavailable");
            }
            var chunks = StudioPrivateSource.Search(source, query, offset);
            return Results.Ok(new { source.MaterialId, source.Revision, source.FileSha256, chunks, offset,
                hasMore = chunks.Count > 0 && offset + chunks.Count < StudioPrivateSource.MaximumChunks && StudioPrivateSource.Search(source, query, offset + chunks.Count).Count > 0 });
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or ArgumentException)
        { return Error(400, "invalid_source_request"); }
    }

    private static async Task<IResult> SkillSourcePreview(HttpRequest http, ClaimsPrincipal p, PlatformDbContext db,
        IAuthorizationService authorization, CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(p) is not { } actor) return Results.Forbid();
        var body = await ReadBody(http, SourceBodyLimit, ct);
        if (body.Error is { } error) return error;
        try
        {
            using var json = JsonDocument.Parse(body.Bytes!, new JsonDocumentOptions { MaxDepth = 4 });
            var root = json.RootElement;
            if (!(StudioLessonDefinition.Shape(root, "skillId", "query") ||
                StudioLessonDefinition.Shape(root, "skillId", "query", "offset")) ||
                !StudioLessonDefinition.GuidField(root.GetProperty("skillId"), out var skillId) ||
                root.GetProperty("query").ValueKind != JsonValueKind.String ||
                root.GetProperty("query").GetString() is not { Length: <= 200 } query || query.Any(char.IsControl))
                return Error(400, "invalid_source_request");
            int offset = 0;
            if (root.TryGetProperty("offset", out var page) && !StudioLessonDefinition.Integer(page, 0, StudioSkillTheory.MaximumBlocks - 1, out offset))
                return Error(400, "invalid_source_request");
            var source = await StudioSkillTheory.Read(db, actor, skillId, null, ct);
            if (source is null) return Error(404, "source_unavailable");
            if (!(await authorization.AuthorizeAsync(p, null, "teacher")).Succeeded) return Results.Forbid();
            var chunks = StudioSkillTheory.Search(source, query, offset);
            var row = source.Source;
            return Results.Ok(new { skillId=row.Id, row.Title, row.Exam, row.Subject, row.Category, row.Provider, row.SourceId, row.SourceUrl,
                row.ContentDigest, reviewStatus="bank-imported", requiresTeacherReview=true, source.UnsupportedBlocks, chunks, offset,
                hasMore = chunks.Count > 0 && offset + chunks.Count < StudioSkillTheory.MaximumBlocks && StudioSkillTheory.Search(source, query, offset + chunks.Count).Count > 0 });
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or ArgumentException)
        { return Error(400, "invalid_source_request"); }
    }

    private static async Task<(byte[]? Bytes, IResult? Error)> ReadBody(HttpRequest http, int size, CancellationToken ct)
    {
        if (http.ContentLength > size) return (null, Error(413, "request_too_large"));
        if (!http.HasJsonContentType()) return (null, Error(415, "json_required"));
        var buffer = new byte[size + 1];
        try
        {
            var used = 0;
            while (used < buffer.Length)
            {
                var n = await http.Body.ReadAsync(buffer.AsMemory(used), ct);
                if (n == 0) break;
                used += n;
            }
            return used > size ? (null, Error(413, "request_too_large")) : (buffer[..used], null);
        }
        catch (BadHttpRequestException e) when (e.StatusCode == 413) { return (null, Error(413, "request_too_large")); }
    }
}
