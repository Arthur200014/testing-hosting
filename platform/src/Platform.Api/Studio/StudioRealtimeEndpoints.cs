using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.RateLimiting;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.InteractiveLessons;
using TestingHosting.Platform.Persistence;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.Studio;

internal sealed record StudioLaunchInput(
    [property: JsonRequired] Guid StudioLessonId,
    [property: JsonRequired] int Version,
    [property: JsonRequired] string? Mode,
    [property: JsonRequired] string? ClassKind,
    [property: JsonRequired] Guid ClassId,
    [property: JsonRequired] Guid[]? ParticipantIds,
    Guid? LessonId);

internal static class StudioSessionAccess
{
    // Studio is a new feature with strict assigned-class scope even in legacy
    // workspaces. This deliberately does not amend existing class/board policy.
    internal static async Task<StudioSessionBinding?> Read(ClaimsPrincipal p, string role, Guid workspace,
        Guid member, Session session, PlatformDbContext db, InteractiveJournal journal, CancellationToken ct)
    {
        if (!StudioLiveSessionStore.IsNamespace(session.MaterialId) || workspace == Guid.Empty || member == Guid.Empty ||
            !await ClassResourceAccess.CanAccessAssignedAsync(p, role, session.ClassKind, session.ClassId, db, ct))
            return null;
        var binding = await journal.GetStudioBinding(workspace, session.Id, ct);
        if (binding is null || !StudioLiveSessionStore.Matches(session, binding)) return null;
        return role switch
        {
            "teacher" when p.FindFirstValue("workspace_role") == "owner" || binding.CreatorMembership == member => binding,
            "student" when binding.Recipients.Any(x => x.MembershipId == member) => binding,
            _ => null
        };
    }
}

internal static class StudioRealtimeEndpoints
{
    private const int BodyLimit = 8192;
    private static readonly JsonSerializerOptions Input = new(JsonSerializerDefaults.Web)
    {
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        PropertyNameCaseInsensitive = false,
        NumberHandling = JsonNumberHandling.Strict,
        AllowDuplicateProperties = false,
        MaxDepth = 8
    };

    internal static void Map(WebApplication app)
    {
        var teacher = app.MapGroup("/api/v1/teacher/studio/sessions").RequireAuthorization("teacher")
            .RequireCors("studio-browser").WithMetadata(RestrictedAccessPilot.Covered).AddEndpointFilter(NoStore);
        teacher.MapGet("", TeacherList);
        teacher.MapGet("/{id:guid}", TeacherDetail);
        teacher.MapPut("/{id:guid}", Create).WithMetadata(new RequestSizeLimitAttribute(BodyLimit))
            .RequireRateLimiting("sa10-studio-writes");
        teacher.MapPut("/{id:guid}/end", End).RequireRateLimiting("sa10-studio-writes");
        var pupil = app.MapGroup("/api/v1/student/studio/sessions").RequireAuthorization("student")
            .RequireCors("studio-browser").AddEndpointFilter(NoStore);
        pupil.MapGet("", StudentList);
        pupil.MapGet("/{id:guid}", StudentDetail);
        StudioLessonActivationEndpoints.Map(app);
    }

    private static async ValueTask<object?> NoStore(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        context.HttpContext.Response.Headers.CacheControl = "no-store";
        return await next(context);
    }

    private static async Task<IResult> Create(Guid id, HttpRequest http, ClaimsPrincipal p, PlatformDbContext db,
        InteractiveJournal journal, CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(p) is not { } actor) return Results.Forbid();
        if (id == Guid.Empty) return Invalid();
        var body = await ReadBody(http, ct);
        if (body.Error is { } error) return error;
        var input = body.Input;
        if (input is null || input.StudioLessonId == Guid.Empty || input.Version is < 1 or > StudioLessonStore.VersionLimit ||
            input.Mode is not ("teacher-led" or "shared") || input.ClassKind is not ("individual" or "group") ||
            input.ClassId == Guid.Empty || input.LessonId == Guid.Empty ||
            input.ParticipantIds is not { Length: >= 1 and <= StudioLiveSessionStore.MaximumParticipants } members ||
            members.Any(x => x == Guid.Empty) || members.Distinct().Count() != members.Length)
            return Invalid();
        if (!await ClassResourceAccess.CanAccessAssignedAsync(p, "teacher", input.ClassKind, input.ClassId, db, ct))
            return Results.NotFound();
        // Fast scoped existence check avoids revealing a room ID before the
        // caller's selected lesson/version has itself been authorized. The
        // journal repeats it under the transaction's actual writer locks.
        if (await StudioLessonStore.ReadVersion(db, actor, input.StudioLessonId, input.Version, ct) is null)
            return Results.NotFound();
        var request = new CreateRequest(id, StudioLiveSessionStore.MaterialId(input.StudioLessonId), input.Version,
            input.Mode, input.ClassKind, input.ClassId, members);
        try
        {
            var scope = RestrictedTeacherClassWrite.FromClaims(p, actor.Workspace, input.ClassId, input.ClassKind);
            var launch = new StudioLaunchBinding(input.StudioLessonId, input.Version, actor.Membership, actor.Owner, input.LessonId);
            var session = await journal.Create(actor.Workspace, request, members, ct, scope, launch);
            return await Describe(p, "teacher", actor.Workspace, actor.Membership, session, db, journal, ct);
        }
        catch (HubException e) when (e.Message == "ACCESS_DENIED") { return Results.NotFound(); }
        catch (HubException e) when (e.Message == "ATTACH_CLASS_MATERIALS_FIRST")
        { return Results.Conflict(new { code = "attach_class_materials_first" }); }
        catch (HubException) { return Results.Conflict(new { code = "session_conflict" }); }
    }

    private static async Task<IResult> End(Guid id, ClaimsPrincipal p, PlatformDbContext db,
        InteractiveJournal journal, CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(p) is not { } actor) return Results.Forbid();
        if (id == Guid.Empty) return Invalid();
        var session = await journal.Get(actor.Workspace, id, ct);
        if (session is null || !StudioLiveSessionStore.IsNamespace(session.MaterialId) ||
            !await ClassResourceAccess.CanAccessAssignedAsync(p, "teacher", session.ClassKind, session.ClassId, db, ct))
            return Results.NotFound();
        try
        {
            var scope = RestrictedTeacherClassWrite.FromClaims(p, actor.Workspace, session.ClassId, session.ClassKind);
            var endedAt = await journal.EndStudio(id, scope, ct);
            return Results.Ok(new { id, status = "ended", endedAt });
        }
        catch (HubException e) when (e.Message == "ACCESS_DENIED") { return Results.NotFound(); }
    }

    private static Task<IResult> TeacherDetail(Guid id, ClaimsPrincipal p, PlatformDbContext db,
        InteractiveJournal journal, CancellationToken ct) => Detail(id, p, "teacher", db, journal, ct);
    private static Task<IResult> StudentDetail(Guid id, ClaimsPrincipal p, PlatformDbContext db,
        InteractiveJournal journal, CancellationToken ct) => Detail(id, p, "student", db, journal, ct);

    private static async Task<IResult> Detail(Guid id, ClaimsPrincipal p, string role,
        PlatformDbContext db, InteractiveJournal journal, CancellationToken ct)
    {
        var w = InteractiveEndpoints.Workspace(p);
        var member = InteractiveEndpoints.Member(p);
        if (w == Guid.Empty || member == Guid.Empty) return Results.Forbid();
        var session = await journal.Get(w, id, ct);
        return session is null ? Results.NotFound() : await Describe(p, role, w, member, session, db, journal, ct);
    }

    private static async Task<IResult> Describe(ClaimsPrincipal p, string role, Guid workspace, Guid member,
        Session session, PlatformDbContext db, InteractiveJournal journal, CancellationToken ct)
    {
        var binding = await StudioSessionAccess.Read(p, role, workspace, member, session, db, journal, ct);
        if (binding is null) return Results.NotFound();
        if (StudioDeliveryDocument.Read(binding.Document) is not { } validated)
            return Results.Json(new { code = "version_unavailable" }, statusCode: 503);
        var publicDocument = StudioDeliveryDocument.StudentView(validated);
        // Distinct response shapes, no teacher-only assignment roster or sealed
        // document (including rubric) in the pupil response, even on a retry.
        if (role == "teacher")
            return Results.Ok(new { session.Id, binding.StudioLessonId, binding.Version, session.Mode, session.ClassKind,
                session.ClassId, lessonId = binding.ScheduledLessonId, document = publicDocument, binding.Status, binding.EndedAt,
                assignmentId = (Guid?)null, participantCount = binding.Recipients.Length, participantSlot = 0,
                participantAssignments = binding.Recipients });
        var own = binding.Recipients.Single(x => x.MembershipId == member);
        return Results.Ok(new { session.Id, binding.StudioLessonId, binding.Version, session.Mode, session.ClassKind,
            session.ClassId, lessonId = binding.ScheduledLessonId, document = publicDocument, binding.Status, binding.EndedAt,
            own.AssignmentId, participantCount = binding.Recipients.Length, participantSlot = own.Slot });
    }

    private static Task<IResult> TeacherList(string? classKind, Guid? classId, ClaimsPrincipal p,
        PlatformDbContext db, InteractiveJournal journal, CancellationToken ct) => List(classKind, classId, p, "teacher", db, journal, ct);
    private static Task<IResult> StudentList(string? classKind, Guid? classId, ClaimsPrincipal p,
        PlatformDbContext db, InteractiveJournal journal, CancellationToken ct) => List(classKind, classId, p, "student", db, journal, ct);
    private static async Task<IResult> List(string? classKind, Guid? classId, ClaimsPrincipal p, string role,
        PlatformDbContext db, InteractiveJournal journal, CancellationToken ct)
    {
        var w = InteractiveEndpoints.Workspace(p); var member = InteractiveEndpoints.Member(p);
        if (w == Guid.Empty || member == Guid.Empty) return Results.Forbid();
        Guid[] individual, groups;
        if (classId.HasValue || classKind is not null || role == "teacher")
        {
            if (classId is not Guid id || id == Guid.Empty || classKind is not ("individual" or "group")) return Invalid();
            if (!await ClassResourceAccess.CanAccessAssignedAsync(p, role, classKind, id, db, ct)) return Results.NotFound();
            individual = classKind == "individual" ? [id] : [];
            groups = classKind == "group" ? [id] : [];
        }
        else
        {
            var allowed = await ClassResourceAccess.ListAssignedAsync(p, role, db, ct);
            individual = allowed.Where(x => x.Kind == "individual").Select(x => x.Id).ToArray();
            groups = allowed.Where(x => x.Kind == "group").Select(x => x.Id).ToArray();
        }
        var result = await journal.ListStudio(w, role, member, p.FindFirstValue("workspace_role") == "owner", individual, groups, ct);
        return Results.Ok(result);
    }

    private static IResult Invalid() => Results.BadRequest(new { code = "invalid_request" });
    private static async Task<(StudioLaunchInput? Input, IResult? Error)> ReadBody(HttpRequest request, CancellationToken ct)
    {
        static IResult TooLarge() => Results.Json(new { code = "request_too_large" }, statusCode: 413);
        if (request.ContentLength > BodyLimit) return (null, TooLarge());
        if (!request.HasJsonContentType()) return (null, Results.Json(new { code = "json_required" }, statusCode: 415));
        var bytes = new byte[BodyLimit + 1];
        try
        {
            var count = 0;
            while (count < bytes.Length)
            {
                var n = await request.Body.ReadAsync(bytes.AsMemory(count), ct);
                if (n == 0) break;
                count += n;
            }
            if (count > BodyLimit) return (null, TooLarge());
            return (JsonSerializer.Deserialize<StudioLaunchInput>(bytes.AsSpan(0, count), Input), null);
        }
        catch (JsonException) { return (null, Invalid()); }
        catch (BadHttpRequestException e) when (e.StatusCode == 413) { return (null, TooLarge()); }
    }
}
