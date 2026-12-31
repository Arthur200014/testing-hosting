using System.Buffers;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Studio;

internal static class StudioEndpoints
{
    private const int BodyLimit = 72 * 1024;
    private const string CorsPolicy = "studio-browser";
    private const string WriteLimit = "sa10-studio-writes";

    internal static void Register(WebApplicationBuilder builder)
    {
        builder.Services.AddCors(options => options.AddPolicy(CorsPolicy, policy =>
            policy.WithOrigins(StartupConfiguration.GetAllowedOrigins(builder.Configuration))
                .WithMethods("GET", "PUT", "POST").WithHeaders("Content-Type", "Authorization")));
        builder.Services.AddRateLimiter(options => options.AddConcurrencyLimiter(WriteLimit, limiter =>
        {
            limiter.PermitLimit = 8;
            limiter.QueueLimit = 0;
        }));
        // Register the bounded policy even when activation routes are disabled.
        // Endpoint mapping independently gates nonproduction/config, and hosted
        // test configuration can be supplied after builder registration.
        builder.Services.AddRateLimiter(options => options.AddConcurrencyLimiter(StudioLessonActivationEndpoints.ReadLimiter, limiter =>
        {
            limiter.PermitLimit = 12;
            limiter.QueueLimit = 0;
        }));
        builder.Services.AddRateLimiter(options => options.AddConcurrencyLimiter("sa10-studio-media-reads", limiter =>
        {
            limiter.PermitLimit = 4;
            limiter.QueueLimit = 0;
        }));
    }

    internal static void Map(WebApplication app)
    {
        StudioMediaEndpoints.Map(app);
        StudioGenerationEndpoints.Map(app);
        StudioCompositionEndpoints.Map(app);
        var studio = app.MapGroup("/api/v1/teacher/studio/lessons")
            .RequireAuthorization("teacher").RequireCors(CorsPolicy)
            .WithMetadata(RestrictedAccessPilot.Covered)
            .AddEndpointFilter(async (context, next) =>
            {
                context.HttpContext.Response.Headers.CacheControl = "no-store";
                return await next(context);
            });
        studio.MapGet("", List);
        studio.MapGet("/{id:guid}", Detail);
        studio.MapGet("/{id:guid}/versions/{version:int:min(1)}", Version);
        studio.MapPut("/{id:guid}/draft", Save)
            .WithMetadata(new RequestSizeLimitAttribute(BodyLimit)).RequireRateLimiting(WriteLimit);
        studio.MapPost("/{id:guid}/publish", Publish)
            .WithMetadata(new RequestSizeLimitAttribute(BodyLimit)).RequireRateLimiting(WriteLimit);
    }

    private static async Task<IResult> List(ClaimsPrincipal p, PlatformDbContext db, CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(p) is not { } actor) return Results.Forbid();
        return Results.Ok(await StudioLessonStore.List(db, actor, ct));
    }

    private static async Task<IResult> Detail(Guid id, ClaimsPrincipal p, PlatformDbContext db, CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(p) is not { } actor) return Results.Forbid();
        var draft = await StudioLessonStore.Read(db, actor, id, false, ct);
        return draft is null ? Results.NotFound() : Results.Ok(draft.ToDetail());
    }

    private static async Task<IResult> Version(Guid id, int version, ClaimsPrincipal p, PlatformDbContext db,
        CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(p) is not { } actor) return Results.Forbid();
        var stored = await StudioLessonStore.ReadVersion(db, actor, id, version, ct);
        return stored is null ? Results.NotFound() : Results.Ok(stored.ToVersion());
    }

    private static async Task<IResult> Save(Guid id, HttpRequest http, ClaimsPrincipal p, PlatformDbContext db,
        IAuthorizationService authorization, TimeProvider clock, CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(p) is not { } actor) return Results.Forbid();
        if (id == Guid.Empty) return BadRequest();
        var payload = await ReadBody(http, ct);
        if (payload.Error is { } failed) return failed;
        using var root = payload.Document!;
        if (!TryRequest(root.RootElement, saving: true, out var expected, out var document)) return BadRequest();
        var validated = Validate(document);
        if (validated is not null) return validated;
        var json = StudioDocument.CanonicalJson(document);
        var title = document.GetProperty("title").GetString()!;
        var now = clock.GetUtcNow();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (!await HttpWriteAuthorization.TeacherAsync(p, db, authorization, ct, clock)) return Results.Forbid();
        if (expected == 0) await StudioLessonStore.LockWorkspaceCreate(db, actor, ct);
        var stored = await StudioLessonStore.Read(db, actor, id, true, ct);
        if (stored is null)
        {
            if (expected != 0) return Results.NotFound();
            if (await StudioLessonStore.Count(db, actor, ct) >= StudioLessonStore.LessonLimit)
                return Results.Conflict(new { code = "lesson_limit" });
            // A UUID already used by another teacher in this workspace is not disclosed.
            if (await StudioLessonStore.Insert(db, actor, id, title, json, now, ct) != 1)
                return Results.NotFound();
            if (!await StudioMediaPolicy.TeacherAllowed(p, db, actor.Workspace, document, ct))
                return Results.Conflict(new { code = "material_unavailable" });
            await tx.CommitAsync(ct);
            return Results.Created($"/api/v1/teacher/studio/lessons/{id:D}",
                new StudioLessonDetail(id, title, 1, null, now, document.Clone()));
        }
        if ((stored.DraftRevision == expected || stored.DraftRevision == (long)expected + 1) &&
            await StudioLessonStore.IsSame(db, actor, id, json, ct))
        {
            // Same content is a no-op; a lost response can be retried on the same UUID.
            return Results.Ok(stored.ToDetail());
        }
        if (stored.DraftRevision != expected || stored.DraftRevision == int.MaxValue)
            return Conflict(stored.DraftRevision);
        if (!await StudioMediaPolicy.TeacherAllowed(p, db, actor.Workspace, document, ct))
            return Results.Conflict(new { code = "material_unavailable" });
        if (await StudioLessonStore.Update(db, actor, id, expected, title, json, now, ct) != 1)
            return Conflict(stored.DraftRevision);
        await tx.CommitAsync(ct);
        return Results.Ok(new StudioLessonDetail(id, title, expected + 1, stored.LatestVersion, now, document.Clone()));
    }

    private static async Task<IResult> Publish(Guid id, HttpRequest http, ClaimsPrincipal p, PlatformDbContext db,
        IAuthorizationService authorization, TimeProvider clock, CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(p) is not { } actor) return Results.Forbid();
        if (id == Guid.Empty) return BadRequest();
        var payload = await ReadBody(http, ct);
        if (payload.Error is { } failed) return failed;
        using var root = payload.Document!;
        if (!TryRequest(root.RootElement, saving: false, out var revision, out _)) return BadRequest();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await WorkspaceAccessEndpoints.LockReadsAsync(db,ct);
        if (!await HttpWriteAuthorization.TeacherAsync(p, db, authorization, ct, clock)) return Results.Forbid();
        var draft = await StudioLessonStore.Read(db, actor, id, true, ct);
        if (draft is null) return Results.NotFound();
        var existing = await StudioLessonStore.ReadPublishedDraft(db, actor, id, revision, ct);
        if (existing is not null) return Results.Ok(existing.ToVersion());
        if (draft.DraftRevision != revision) return Conflict(draft.DraftRevision);
        if (draft.LatestVersion >= StudioLessonStore.VersionLimit) return Results.Conflict(new { code = "version_limit" });
        // Revalidate the persisted version against the registry before publication.
        using var draftDocument = JsonDocument.Parse(draft.Json);
        var invalid = Validate(draftDocument.RootElement);
        if (invalid is not null) return invalid;
        if (!await StudioMediaPolicy.TeacherAllowed(p, db, actor.Workspace, draftDocument.RootElement, ct))
            return Results.Conflict(new { code = "material_unavailable" });
        // An explicitly reviewed composition is bound to this exact revision.
        // Never relabel a manually edited document as sourced; no receipt exists
        // for its new revision. For new publication of a sourced draft, recheck
        // live source metadata (not the original bytes) while preserving old
        // published versions and their historical receipts.
        var provenanceSchema=await StudioSchemaReadiness.Provenance(db,ct);
        if(provenanceSchema==StudioSchemaReadiness.State.Partial)
            return Results.Json(new {code="composition_schema_unavailable"},statusCode:503);
        var receipt=provenanceSchema==StudioSchemaReadiness.State.Ready?
            await StudioCompositionProvenanceStore.Read(db,actor,id,revision,ct):null;
        if (receipt is not null)
        {
            if (!receipt.MatchesDocument(draft.Json)) return Results.Conflict(new { code="composition_changed" });
            var pins=receipt.Pins();
            if (pins.Any(x=>x.Kind is "private-source" or StudioLessonDefinition.PdfTranscriptKind)) await TeacherMaterialManagement.LockAsync(db,actor.Workspace,ct);
            if (!await StudioCompositionEndpoints.RecheckPins(pins,p,actor,db,ct))
                return Results.Conflict(new { code="composition_source_unavailable" });
        }
        var version = await StudioLessonStore.Publish(db, actor, draft, clock.GetUtcNow(), ct);
        await tx.CommitAsync(ct);
        return Results.Ok(version.ToVersion());
    }

    private static IResult BadRequest() => Results.BadRequest(new { code = "invalid_request" });
    private static IResult Conflict(int currentRevision) => Results.Conflict(new { code = "revision_conflict", currentRevision });
    private static IResult InvalidDocument(IReadOnlyList<StudioDocumentIssue> issues) =>
        Results.BadRequest(new { code = "invalid_document", issues });

    private static IResult? Validate(JsonElement document)
    {
        IReadOnlyList<StudioDocumentIssue> issues;
        try { issues = StudioDocument.Validate(document); }
        catch (InvalidOperationException)
        {
            // A deferred string decode can fail for invalid UTF-16 escapes.
            return InvalidDocument([new StudioDocumentIssue("invalid_text", "$")]);
        }
        return issues.Count == 0 ? null : InvalidDocument(issues);
    }

    private static bool TryRequest(JsonElement root, bool saving, out int revision, out JsonElement document)
    {
        revision = -1;
        document = default;
        if (root.ValueKind != JsonValueKind.Object) return false;
        try
        {
            foreach (var field in root.EnumerateObject())
            {
                if (field.NameEquals("expectedRevision") && revision == -1 &&
                    field.Value.ValueKind == JsonValueKind.Number && field.Value.TryGetInt32(out var parsed) &&
                    parsed >= (saving ? 0 : 1)) revision = parsed;
                else if (saving && field.NameEquals("document") && document.ValueKind == JsonValueKind.Undefined)
                    document = field.Value;
                else return false;
            }
        }
        catch (InvalidOperationException) { return false; }
        return revision >= 0 && (!saving || document.ValueKind != JsonValueKind.Undefined);
    }

    private static async Task<(JsonDocument? Document, IResult? Error)> ReadBody(HttpRequest request, CancellationToken ct)
    {
        static IResult TooLarge() => Results.Json(new { code = "request_too_large" }, statusCode: 413);
        if (request.ContentLength > BodyLimit) return (null, TooLarge());
        if (!request.HasJsonContentType())
            return (null, Results.Json(new { code = "json_required" }, statusCode: 415));
        var bytes = ArrayPool<byte>.Shared.Rent(8192);
        using var body = new MemoryStream();
        try
        {
            while (true)
            {
                var read = await request.Body.ReadAsync(bytes.AsMemory(0, 8192), ct);
                if (read == 0) break;
                if (body.Length + read > BodyLimit) return (null, TooLarge());
                body.Write(bytes, 0, read);
            }
            // Parse a copy owned by the JsonDocument; never retain pooled request bytes.
            return (JsonDocument.Parse(body.ToArray(), new JsonDocumentOptions { MaxDepth = 20 }), null);
        }
        catch (JsonException) { return (null, BadRequest()); }
        catch (BadHttpRequestException e) when (e.StatusCode == 413) { return (null, TooLarge()); }
        finally { ArrayPool<byte>.Shared.Return(bytes, clearArray: true); }
    }
}
