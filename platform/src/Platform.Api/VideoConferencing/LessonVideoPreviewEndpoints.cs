using System.Security.Claims;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.VideoConferencing;

internal static class LessonVideoPreviewEndpoints
{
    private sealed record CallSummary(Guid Id, int Generation);
    private sealed record Discovery(bool Available, bool CanStart, CallSummary? Session);
    private static readonly Discovery Unavailable = new(false, false, null);

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    private sealed record JoinBody(Guid SessionId, int ExpectedGeneration);

    internal static void Map(WebApplication app)
    {
        foreach (var role in new[] { "teacher", "student" })
        {
            var route = app.MapGroup($"/api/v1/{role}/lessons/{{lessonId:guid}}/video-call")
                .RequireAuthorization(role).RequireRateLimiting("sa08-video-preview")
                .WithMetadata(RestrictedAccessPilot.Covered);
            route.MapGet("", (Guid lessonId, HttpContext http, PlatformDbContext db, IAuthorizationService auth, CancellationToken ct) =>
                RunAsync(http, db, auth, role, lessonId, true, async (lane, policy, scope, _) =>
                {
                    var active = await FindAsync(lane, scope, ct);
                    if (active is null)
                    {
                        var ready = await lane.IsProviderReadyAsync(ct);
                        return Results.Ok(new Discovery(ready, role == "teacher" && ready, null));
                    }

                    if (active.State == CallSessionState.Provisioning)
                        return Results.Ok(new Discovery(true, false, null));
                    if (active.State != CallSessionState.Active ||
                        await lane.Store.IsParticipantRevokedAsync(active.WorkspaceId, active.Id, policy.Actor.MemberId, ct) ||
                        !await lane.HasRoomAsync(active.ProviderRoomId, ct))
                        return Results.Ok(Unavailable);
                    return Results.Ok(new Discovery(true, false, new(active.Id, active.Generation)));
                }, ct));

            if (role == "teacher")
            {
                route.MapPost("", (Guid lessonId, HttpContext http, PlatformDbContext db, IAuthorizationService auth, CancellationToken ct) =>
                    RunAsync(http, db, auth, role, lessonId, false, async (lane, policy, scope, calls) =>
                    {
                        var existing = await FindAsync(lane, scope, ct);
                        if (existing is not null)
                        {
                            if (existing.State == CallSessionState.Provisioning) return Results.Conflict();
                            if (existing.State != CallSessionState.Active || !await lane.HasRoomAsync(existing.ProviderRoomId, ct))
                                return Unready();
                            return Results.Ok(new CallSummary(existing.Id, existing.Generation));
                        }
                        if (!await lane.IsProviderReadyAsync(ct)) return Unready();
                        var created = await calls.CreateAsync(policy.Actor, new(lessonId, Key(lessonId)), ct);
                        if (!await policy.CanJoinAsync(policy.Actor, created, ct)) return Results.NotFound();
                        return Results.Ok(new CallSummary(created.Id, created.Generation));
                    }, ct));
            }

            route.MapPost("/join", (Guid lessonId, JoinBody request, HttpContext http, PlatformDbContext db,
                    IAuthorizationService auth, CancellationToken ct) =>
                RunAsync(http, db, auth, role, lessonId, false, async (lane, policy, scope, calls) =>
                {
                    if (request.SessionId == Guid.Empty || request.ExpectedGeneration < 1) return Results.BadRequest();
                    var selected = await FindAsync(lane, scope, ct);
                    // Never accept a different call, even if the actor also belongs to its class.
                    if (selected is null || selected.Id != request.SessionId) return Results.NotFound();
                    if (selected.State != CallSessionState.Active || selected.Generation != request.ExpectedGeneration)
                        return Results.Conflict();
                    var credential = await calls.JoinAsync(policy.Actor, new(selected.Id, request.ExpectedGeneration), ct);
                    // A missing/expired provider room cannot be resurrected by the browser.
                    return Results.Ok(new { url = lane.ClientOrigin.AbsoluteUri, credential.Token, credential.ExpiresAt });
                }, ct));
        }
    }

    private static string Key(Guid lessonId) => $"lesson-preview-v1:{lessonId:N}";

    private static async Task<CallSession?> FindAsync(ILessonVideoPreviewLane lane, CallLessonScope scope, CancellationToken ct)
    {
        var row = await lane.Store.FindByIdempotencyKeyAsync(scope.WorkspaceId, Key(scope.LessonId), ct);
        if (row is not null && (row.Scope != scope || row.ProviderKey != lane.Provider.Key))
            throw new CallAccessDeniedException();
        return row;
    }

    private static IResult Unready() => Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
    private static async Task<IResult> RunAsync(
        HttpContext http, PlatformDbContext db, IAuthorizationService auth, string role, Guid lessonId, bool discovery,
        Func<ILessonVideoPreviewLane, LessonCallAccessPolicy, CallLessonScope, CallSessionCoordinator, Task<IResult>> action,
        CancellationToken ct)
    {
        http.Response.Headers.CacheControl = "private, no-store";
        http.Response.Headers["Referrer-Policy"] = "no-referrer";
        IResult UnavailableResult() => discovery ? Results.Ok(Unavailable) : Unready();
        var lane = http.RequestServices.GetService<ILessonVideoPreviewLane>();
        if (lane is null) return UnavailableResult(); // No media client or call-store pool in a disabled host.
        var policy = LessonCallAccessPolicy.TryCreate(db, auth, http.User, role);
        if (policy is null) return Results.NotFound();
        if (!lane.Allows(policy.Actor.WorkspaceId)) return UnavailableResult();
        var scope = await policy.ResolveAsync(policy.Actor, lessonId, ct);
        if (scope is null) return Results.NotFound();

        try
        {
            if (!await lane.IsStoreReadyAsync(ct)) return UnavailableResult();
            var calls = new CallSessionCoordinator(lane.Provider, lane.JoinProvider, lane.Store, policy,
                http.RequestServices.GetRequiredService<TimeProvider>(), TimeSpan.FromSeconds(90));
            return await action(lane, policy, scope, calls);
        }
        catch (Exception e) when (e is CallAccessDeniedException or CallSessionNotFoundException)
        {
            return Results.NotFound();
        }
        catch (Exception e) when (e is CallGenerationMismatchException or CallSessionConflictException)
        {
            return Results.Conflict();
        }
        catch (Exception e) when (e is VideoProviderUnavailableException or VideoProviderCapabilityException or
            InvalidJoinCredentialException or NpgsqlException or TimeoutException)
        {
            return UnavailableResult(); // No provider response, endpoint, or DB details.
        }
    }
}

internal sealed class LessonCallAccessPolicy(
    PlatformDbContext db, IAuthorizationService authorization, ClaimsPrincipal principal, string role, Guid user, CallActor actor)
    : ICallAccessPolicy
{
    internal CallActor Actor { get; } = actor;

    internal static LessonCallAccessPolicy? TryCreate(PlatformDbContext db, IAuthorizationService auth, ClaimsPrincipal p, string role)
    {
        if (role is not ("teacher" or "student") || p.Identity?.IsAuthenticated != true || p.FindFirstValue("role") != role ||
            !Guid.TryParse(p.FindFirstValue("workspace_id"), out var workspace) || workspace == Guid.Empty ||
            !Guid.TryParse(p.FindFirstValue("membership_id"), out var member) || member == Guid.Empty ||
            !Guid.TryParse(p.FindFirstValue("sub"), out var user) || user == Guid.Empty ||
            // No legacy compatibility token gets a paid-surface preview grant.
            !Guid.TryParse(p.FindFirstValue("jti"), out var session) || session == Guid.Empty ||
            (role == "student" && p.FindFirstValue("credential_stamp") is not { Length: 64 }))
            return null;

        return new(db, auth, p, role, user, new(workspace, member,
            role == "teacher" ? VideoParticipantRole.Teacher : VideoParticipantRole.Student));
    }

    public Task<CallLessonScope?> ResolveAuthorizedCreateScopeAsync(CallActor subject, Guid lessonId, CancellationToken ct) =>
        subject.Role == VideoParticipantRole.Teacher ? ResolveAsync(subject, lessonId, ct) : Task.FromResult<CallLessonScope?>(null);

    public async Task<bool> CanJoinAsync(CallActor subject, CallSession session, CancellationToken ct) =>
        session.Scope == await ResolveAsync(subject, session.LessonId, ct);

    public Task<bool> CanManageAsync(CallActor subject, CallSession session, CancellationToken ct) =>
        Task.FromResult(false); // No end or rollover until the provider can enforce it.

    public Task<bool> CanRevokeParticipantAsync(CallActor subject, CallSession session, Guid member, CancellationToken ct) =>
        Task.FromResult(false);

    internal async Task<CallLessonScope?> ResolveAsync(CallActor subject, Guid lessonId, CancellationToken ct)
    {
        if (subject != Actor || lessonId == Guid.Empty || !(await authorization.AuthorizeAsync(principal, null, role)).Succeeded)
            return null;
        var restricted = role == "teacher" && await db.IsRestrictedTeacherAsync(principal, ct);
        var lessons = restricted ? new TeacherEducationalScope(principal, db).Lessons()
            : db.Lessons.AsNoTracking().Where(l => l.WorkspaceId == Actor.WorkspaceId);
        var lesson = await lessons.SingleOrDefaultAsync(l => l.Id == lessonId && l.CompletedAt == null && l.Participants.Any() && (role == "teacher" ||
            l.Participants.Any(p => p.WorkspaceId == Actor.WorkspaceId && p.MembershipId == Actor.MemberId &&
                p.StudentId == user && p.Membership.ProgramId == p.ProgramId)), ct);
        var scope = lesson is null ? null : CallLessonScope.FromLesson(lesson, Actor.WorkspaceId);
        if (scope is null) return null;
        var kind = scope.ClassKind == CallClassKind.Individual ? "individual" : "group";
        var visible = restricted
            ? await ClassResourceAccess.CanAccessAssignedAsync(principal, role, kind, scope.ClassId, db, ct)
            : await ClassResourceAccess.CanAccessAsync(principal, role, kind, scope.ClassId, db, ct);
        return visible ? scope : null;
    }
}
