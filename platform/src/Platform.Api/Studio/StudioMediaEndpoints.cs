using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.RateLimiting;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.InteractiveLessons;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Studio;

internal static class StudioMediaEndpoints
{
    internal static void Map(WebApplication app)
    {
        // Metadata for an explicitly selected existing library file, not a new catalog.
        app.MapGet("/api/v1/teacher/studio/media/{fileId:guid}/reference", Reference)
            .RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered)
            .RequireCors("studio-browser");
        app.MapGet("/api/v1/teacher/studio/sessions/{id:guid}/blocks/{blockId}/content", TeacherContent)
            .RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered)
            .RequireCors("studio-browser").RequireRateLimiting("sa10-studio-media-reads");
        app.MapGet("/api/v1/student/studio/assignments/{id:guid}/blocks/{blockId}/content", StudentContent)
            .RequireAuthorization("student").RequireCors("studio-browser").RequireRateLimiting("sa10-studio-media-reads");
    }

    private static void Headers(HttpResponse response)
    {
        response.Headers.CacheControl = "no-store";
        response.Headers["X-Content-Type-Options"] = "nosniff";
    }
    private static IResult Unavailable() => Results.Json(new { code = "material_unavailable" }, statusCode: 503);

    private static async Task<IResult> Reference(Guid fileId, ClaimsPrincipal p, PlatformDbContext db,
        HttpResponse response, CancellationToken ct)
    {
        Headers(response);
        if (StudioTeacher.FromClaims(p) is null) return Results.Forbid();
        var reference = await StudioMediaPolicy.Reference(p, db, fileId, ct);
        return reference is null ? Results.NotFound() : Results.Ok(reference);
    }

    private static async Task<IResult> TeacherContent(Guid id, string blockId, ClaimsPrincipal p,
        PlatformDbContext db, InteractiveJournal journal, TeacherFileService files,
        IAuthorizationService authorization, HttpResponse response, CancellationToken ct)
    {
        Headers(response);
        if (StudioTeacher.FromClaims(p) is not { } actor) return Results.Forbid();
        var session = await journal.Get(actor.Workspace, id, ct);
        if (session is null || await StudioSessionAccess.Read(p, "teacher", actor.Workspace, actor.Membership,
                session, db, journal, ct) is not { } binding || StudioDeliveryDocument.Read(binding.Document) is not { } document ||
            StudioMediaPolicy.Find(document, blockId) is not { } pin) return Results.NotFound();
        // This author/owner still needs their own current library permission.
        var reference = await StudioMediaPolicy.Reference(p, db, pin.FileId, ct);
        if (reference is null || reference.Sha256 != pin.Sha256 || reference.ContentType != pin.ContentType) return Results.NotFound();
        FileDownload? file;
        try { file = await files.TeacherDownloadAuthorizedAsync(p, authorization, pin.FileId, restricted: true, ct); }
        catch (PrimaryMaterialUnavailableException) { return Unavailable(); }
        if (file is null || !(await authorization.AuthorizeAsync(p, null, "teacher")).Succeeded ||
            await StudioSessionAccess.Read(p, "teacher", actor.Workspace, actor.Membership, session, db, journal, ct) is null ||
            await StudioMediaPolicy.Reference(p, db, pin.FileId, ct) is not { } current ||
            current.Sha256 != pin.Sha256 || current.ContentType != pin.ContentType) return Results.NotFound();
        return StudioMediaPolicy.Matches(pin, file) ? Results.File(file.Bytes, file.ContentType, file.FileName) : Unavailable();
    }

    private static async Task<IResult> StudentContent(Guid id, string blockId, ClaimsPrincipal p,
        PlatformDbContext db, TeacherFileService files, IAuthorizationService authorization,
        HttpResponse response, CancellationToken ct)
    {
        Headers(response);
        if (p.FindFirstValue("role") != "student" ||
            !Guid.TryParse(p.FindFirstValue("workspace_id"), out var workspace) || workspace == Guid.Empty ||
            !Guid.TryParse(p.FindFirstValue("membership_id"), out var membership) || membership == Guid.Empty ||
            !Guid.TryParse(p.FindFirstValue("sub"), out var student) || student == Guid.Empty) return Results.Unauthorized();
        var assignment = await StudioPersonalStore.ReadStudent(db, workspace, membership, student, id, ct);
        if (assignment is null || !await ClassResourceAccess.CanAccessAssignedAsync(p, "student", assignment.ClassKind, assignment.ClassId, db, ct) ||
            StudioDeliveryDocument.Read(assignment.Document) is not { } document || StudioMediaPolicy.Find(document, blockId) is not { } pin)
            return Results.NotFound();
        // Never translate a Studio assignment into a storage grant. Invoke the
        // same current student identity and normal material ACL used in the library,
        // which rechecks before returning remote bytes. Recheck assignment/class too.
        FileDownload? file;
        try { file = await files.StudentDownloadAsync(p, pin.FileId, ct, authorization); }
        catch (PrimaryMaterialUnavailableException) { return Unavailable(); }
        if (file is null || !(await authorization.AuthorizeAsync(p, null, "student")).Succeeded ||
            !await files.StudentCanDownloadAsync(p, pin.FileId, ct) ||
            !await ClassResourceAccess.CanAccessAssignedAsync(p, "student", assignment.ClassKind, assignment.ClassId, db, ct) ||
            await StudioPersonalStore.ReadStudent(db, workspace, membership, student, id, ct) is null) return Results.NotFound();
        return StudioMediaPolicy.Matches(pin, file) ? Results.File(file.Bytes, file.ContentType, file.FileName) : Unavailable();
    }
}
