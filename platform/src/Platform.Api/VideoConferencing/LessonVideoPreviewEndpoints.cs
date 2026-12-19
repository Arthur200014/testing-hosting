using System.Security.Claims;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.VideoConferencing;

internal static class LessonVideoPreviewEndpoints
{
    private sealed record CallSummary(Guid Id, int Generation);
    private sealed record Discovery(bool Available, bool CanStart, CallSummary? Session,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? State = null,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] bool? CanEnd = null,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] bool? CanJoin = null);
    private sealed record LiveLesson(Guid LessonId, string Title, DateTimeOffset LessonAt);
    private sealed record StudentWorkspaceAssignment(Guid Id, string Title, string Prompt, DateTimeOffset AssignedAt,
        DateTimeOffset DeadlineAt, string? Answer, DateTimeOffset? SubmittedAt, int? ScorePercent,
        string? TeacherFeedback, DateTimeOffset? GradedAt);
    private sealed record StudentWorkspaceContent(Guid LessonId, IReadOnlyList<StudentLessonFileView> Materials,
        IReadOnlyList<StudentWorkspaceAssignment> Assignments);
    private sealed record CloseReceipt(string State, CallSummary Session);
    private static readonly Discovery Unavailable = new(false, false, null);

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    private sealed record SessionBody(Guid SessionId, int ExpectedGeneration);

    internal static void Map(WebApplication app)
    {
        // This is a distinct private pilot, not a public capability. An off,
        // misconfigured, or Production host does not map the new action at all.
        var settings = VideoPreviewOptions.TryRead(app.Environment, app.Configuration);
        var cabinetOrigin = settings is null ? null : LessonVideoPreviewCabinet.ReadOrigin(app.Environment, app.Configuration);
        if (cabinetOrigin is not null)
        {
            app.MapGet("/api/v1/student/live-lesson-calls", (HttpContext http, PlatformDbContext db,
                    IAuthorizationService auth, CancellationToken ct) => StudentLiveAsync(http, db, auth, cabinetOrigin, ct))
                .RequireHost(cabinetOrigin.Authority).RequireAuthorization("student")
                .RequireRateLimiting("sa08-student-live-lessons").WithMetadata(RestrictedAccessPilot.Covered);
            app.MapGet("/api/v1/student/lessons/{lessonId:guid}/workspace-content", (Guid lessonId, HttpContext http,
                    PlatformDbContext db, IAuthorizationService auth, TeacherFileService files,
                    NativeHomeworkService homework, CancellationToken ct) =>
                    StudentWorkspaceAsync(http, db, auth, cabinetOrigin, lessonId, files, homework, ct))
                .RequireHost(cabinetOrigin.Authority).RequireAuthorization("student")
                .RequireRateLimiting("sa08-student-live-lessons").WithMetadata(RestrictedAccessPilot.Covered);
        }
        var closeOrigin = settings is { OrdinaryCloseEnabled: true } ? cabinetOrigin : null;
        foreach (var role in new[] { "teacher", "student" })
        {
            var teacher = role == "teacher";
            var route = app.MapGroup($"/api/v1/{role}/lessons/{{lessonId:guid}}/video-call")
                .RequireAuthorization(role).RequireRateLimiting("sa08-video-preview")
                .WithMetadata(RestrictedAccessPilot.Covered);
            route.MapGet("", (Guid lessonId, HttpContext http, PlatformDbContext db, IAuthorizationService auth, CancellationToken ct) =>
            {
                var privateClose = IsPrivateAuthority(http, closeOrigin);
                return RunAsync(http, db, auth, role, lessonId, true, async (lane, policy, scope, lessonOpen, _, clock) =>
                {
                    var closingPilot = privateClose && lane.OrdinaryCloseEnabled && lane.ObservedProvider is not null;
                    var row = await FindAsync(lane, scope, ct);
                    if (row is null)
                    {
                        var ready = lessonOpen && await lane.IsProviderReadyAsync(ct);
                        return Results.Ok(closingPilot
                            ? new Discovery(ready, teacher && ready, null, ready ? "idle" : "unavailable", false, false)
                            : new Discovery(ready, teacher && ready, null));
                    }

                    if (row.State == CallSessionState.Provisioning)
                        return Results.Ok(closingPilot ? new Discovery(true, false, null, "starting", false, false)
                            : new Discovery(true, false, null));
                    if (closingPilot && row.State is (CallSessionState.Ending or CallSessionState.Ended))
                        return Results.Ok(new Discovery(true, false, Summary(row),
                            row.State == CallSessionState.Ended ? "ended" : "ending", false, false));
                    if (row.State != CallSessionState.Active ||
                        await lane.Store.IsParticipantRevokedAsync(row.WorkspaceId, row.Id, policy.Actor.MemberId, ct))
                        return Results.Ok(Unavailable);

                    if (!closingPilot)
                        return Results.Ok(await lane.HasRoomAsync(row.ProviderRoomId, ct)
                            ? new Discovery(true, false, Summary(row)) : Unavailable);
                    // Durable status stays useful without a media read on completed
                    // lessons. An authorized teacher can close an already-absent room.
                    var canJoin = lessonOpen && await CanReadProviderRoomAsync(lane, row, ct);
                    var canEnd = teacher;
                    return Results.Ok(new Discovery(canJoin || canEnd, false, Summary(row),
                        canJoin || canEnd ? "active" : "unavailable", canEnd, canJoin));
                }, ct, allowCompletedScope: privateClose);
            });

            if (teacher)
            {
                route.MapPost("", (Guid lessonId, HttpContext http, PlatformDbContext db, IAuthorizationService auth, CancellationToken ct) =>
                    RunAsync(http, db, auth, role, lessonId, false, async (lane, policy, scope, _, calls, clock) =>
                    {
                        var existing = await FindAsync(lane, scope, ct);
                        var observed = lane.ObservedProvider;
                        if (existing is not null && (existing.State != CallSessionState.Provisioning || observed is null))
                        {
                            if (existing.State == CallSessionState.Provisioning) return Results.Conflict();
                            if (existing.State != CallSessionState.Active || !await lane.HasRoomAsync(existing.ProviderRoomId, ct))
                                return Unready();
                            return Results.Ok(Summary(existing));
                        }
                        if (existing is null && !await lane.IsProviderReadyAsync(ct)) return Unready();
                        var created = observed is null
                            ? await calls.CreateAsync(policy.Actor, new(lessonId, LessonCallReservationKey.For(lessonId)), ct)
                            : await new ObservedCallLifecycle(observed, lane.Store, policy, clock)
                                .ProvisionOrObserveAsync(policy.Actor, lessonId, ct);
                        if (created.State != CallSessionState.Active) return Unready();
                        if (!await policy.CanJoinAsync(policy.Actor, created, ct)) return Results.NotFound();
                        return Results.Ok(Summary(created));
                    }, ct));
                if (closeOrigin is not null)
                {
                    route.MapPost("/end", (Guid lessonId, SessionBody request, HttpContext http, PlatformDbContext db,
                            IAuthorizationService auth, IHostApplicationLifetime host, CancellationToken ct) =>
                    {
                        if (!IsPrivateAuthority(http, closeOrigin)) return Task.FromResult<IResult>(Results.NotFound());
                        return RunAsync(http, db, auth, role, lessonId, false, async (lane, policy, scope, _, _, clock) =>
                        {
                            if (!lane.OrdinaryCloseEnabled || lane.ObservedProvider is not { } provider) return Results.NotFound();
                            if (request.SessionId == Guid.Empty || request.ExpectedGeneration < 1) return Results.BadRequest();
                            var row = await FindAsync(lane, scope, ct);
                            if (row is null || request.SessionId != row.Id) return Results.NotFound();
                            if (request.ExpectedGeneration != 1 || request.ExpectedGeneration != row.Generation) return Results.Conflict();

                            ct.ThrowIfCancellationRequested();
                            using var total = CancellationTokenSource.CreateLinkedTokenSource(host.ApplicationStopping);
                            total.CancelAfter(TimeSpan.FromSeconds(20));
                            using var attempt = CancellationTokenSource.CreateLinkedTokenSource(total.Token);
                            attempt.CancelAfter(TimeSpan.FromSeconds(17));
                            // Await in the same request scope. Once admitted, a browser
                            // disconnect is not a second command or a cancellation of the
                            // one server-owned bounded attempt. No background work.
                            var lifecycle = new ObservedCallLifecycle(provider, lane.Store,
                                new OrdinaryCloseAccess(policy, clock), clock);
                            try
                            {
                                var observed = await lifecycle.CloseAndConfirmAsync(policy.Actor,
                                    new(row.Id, request.ExpectedGeneration), attempt.Token, total.Token);
                                return observed.State switch
                                {
                                    CallSessionState.Ended => Results.Ok(new CloseReceipt("ended", Summary(observed))),
                                    CallSessionState.Ending => Results.Json(new CloseReceipt("ending", Summary(observed)),
                                        statusCode: StatusCodes.Status202Accepted),
                                    _ => UnknownClose()
                                };
                            }
                            catch (OperationCanceledException) when (attempt.IsCancellationRequested || total.IsCancellationRequested)
                            {
                                return UnknownClose();
                            }
                        }, ct, allowCompletedScope: true, closeResponse: true);
                    }).RequireHost(closeOrigin.Authority);
                }
            }

            route.MapPost("/join", (Guid lessonId, SessionBody request, HttpContext http, PlatformDbContext db,
                    IAuthorizationService auth, CancellationToken ct) =>
                RunAsync(http, db, auth, role, lessonId, false, async (lane, policy, scope, _, calls, _) =>
                {
                    if (request.SessionId == Guid.Empty || request.ExpectedGeneration < 1) return Results.BadRequest();
                    var selected = await FindAsync(lane, scope, ct);
                    // Never accept a different call, even if the actor also belongs to its class.
                    if (selected is null || selected.Id != request.SessionId) return Results.NotFound();
                    if (selected.State != CallSessionState.Active || selected.Generation != request.ExpectedGeneration)
                        return Results.Conflict();
                    var credential = await calls.JoinAsync(policy.Actor, new(selected.Id, request.ExpectedGeneration), ct);
                    return Results.Ok(new { url = lane.ClientOrigin.AbsoluteUri, credential.Token, credential.ExpiresAt });
                }, ct));
        }
    }

    private static async Task<IResult> StudentWorkspaceAsync(HttpContext http, PlatformDbContext db,
        IAuthorizationService auth, Uri origin, Guid lessonId, TeacherFileService files,
        NativeHomeworkService homework, CancellationToken ct)
    {
        http.Response.Headers.CacheControl = "private, no-store";
        http.Response.Headers["Referrer-Policy"] = "no-referrer";
        if (!IsPrivateStudentCabinet(http, origin)) return Results.NotFound();
        var lane = http.RequestServices.GetService<ILessonVideoPreviewLane>();
        var policy = LessonCallAccessPolicy.TryCreate(db, auth, http.User, "student");
        if (policy is null || lane is null || !lane.Allows(policy.Actor.WorkspaceId) ||
            lane.ObservedProvider is not null && !IsPrivateAuthority(http, lane.ObservedCabinetOrigin))
            return Results.NotFound();

        // Contents are independently available during a media-provider outage.
        // This is the same exact class/lesson/participant access as a join,
        // followed by the ordinary file and native-assignment ownership filters.
        using var budget = CancellationTokenSource.CreateLinkedTokenSource(ct);
        budget.CancelAfter(TimeSpan.FromSeconds(5));
        try
        {
            var token = budget.Token;
            if (await policy.ResolveAsync(policy.Actor, lessonId, token) is null) return Results.NotFound();
            var materials = await files.StudentLessonFilesAsync(http.User, lessonId, token);
            var assignments = await homework.StudentLessonAssignmentsAsync(http.User, lessonId, token);
            if (materials is null || assignments is null) return Results.NotFound();
            return Results.Ok(new StudentWorkspaceContent(lessonId, materials,
                assignments.Select(x => new StudentWorkspaceAssignment(x.Id, x.Title, x.Prompt,
                    x.AssignedAt, x.DeadlineAt, x.Answer, x.SubmittedAt, x.ScorePercent,
                    x.TeacherFeedback, x.GradedAt)).ToArray()));
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return Unready();
        }
        catch (Exception e) when (e is NpgsqlException or TimeoutException)
        {
            return Unready();
        }
    }

    private static bool IsPrivateStudentCabinet(HttpContext http, Uri origin) =>
        IsPrivateAuthority(http, origin) &&
        (!origin.Host.EndsWith(".twc1.net", StringComparison.Ordinal) || http.Items.ContainsKey(StagingPilotGate.Admitted));

    private static async Task<IResult> StudentLiveAsync(HttpContext http, PlatformDbContext db,
        IAuthorizationService auth, Uri origin, CancellationToken ct)
    {
        http.Response.Headers.CacheControl = "private, no-store";
        http.Response.Headers["Referrer-Policy"] = "no-referrer";
        if (!IsPrivateStudentCabinet(http, origin)) return Results.NotFound();
        var lane = http.RequestServices.GetService<ILessonVideoPreviewLane>();
        var policy = LessonCallAccessPolicy.TryCreate(db, auth, http.User, "student");
        if (policy is null) return Results.NotFound();
        if (lane is null || !lane.Allows(policy.Actor.WorkspaceId) ||
            lane.ObservedProvider is not null && !IsPrivateAuthority(http, lane.ObservedCabinetOrigin))
            return Results.Ok(Array.Empty<LiveLesson>());

        // The dashboard periodically discovers active rooms, but never returns a media
        // credential or bypasses the existing exact per-lesson membership/room checks.
        using var budget = CancellationTokenSource.CreateLinkedTokenSource(ct);
        budget.CancelAfter(TimeSpan.FromSeconds(5));
        try
        {
            var token = budget.Token;
            if (!await lane.IsStoreReadyAsync(token)) return Unready();
            var active = await lane.Store.FindActiveForLessonDiscoveryAsync(policy.Actor.WorkspaceId,
                policy.Actor.MemberId, lane.Provider.Key, token);
            if (active.Count == 0) return Results.Ok(Array.Empty<LiveLesson>());
            var own = await policy.OwnOpenLessonIdsAsync(active.Select(row => row.LessonId).Distinct().ToArray(), token);
            var results = new List<LiveLesson>(3);
            // Bound remote observations independently of the size of the active-call list.
            var roomChecks = 0;
            foreach (var row in active)
            {
                if (!own.Contains(row.LessonId) ||
                    row.IdempotencyKey != LessonCallReservationKey.For(row.LessonId) ||
                    row.Scope != await policy.ResolveAsync(policy.Actor, row.LessonId, token))
                    continue;
                if (++roomChecks > 4) break;
                if (!await lane.HasRoomAsync(row.ProviderRoomId, token)) continue;
                var lesson = await db.Lessons.AsNoTracking()
                    .Where(x => x.WorkspaceId == policy.Actor.WorkspaceId && x.Id == row.LessonId && x.CompletedAt == null)
                    .Select(x => new { x.Title, x.LessonAt }).SingleOrDefaultAsync(token);
                if (lesson is null) continue;
                var title = string.IsNullOrWhiteSpace(lesson.Title) ? "Занятие" : lesson.Title.Trim();
                results.Add(new(row.LessonId, title[..Math.Min(title.Length, 120)], lesson.LessonAt));
                if (results.Count == 3) break;
            }
            return Results.Ok(results);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return Unready();
        }
        catch (Exception e) when (e is VideoProviderUnavailableException or VideoProviderCapabilityException or NpgsqlException or TimeoutException)
        {
            return Unready();
        }
    }

    private static bool IsPrivateAuthority(HttpContext http, Uri? origin) =>
        origin is not null && http.Request.IsHttps &&
        string.Equals(http.Request.Host.Value, origin.Authority, StringComparison.OrdinalIgnoreCase);

    private static async Task<bool> CanReadProviderRoomAsync(ILessonVideoPreviewLane lane, CallSession row, CancellationToken ct)
    {
        try { return await lane.HasRoomAsync(row.ProviderRoomId, ct); }
        catch (VideoProviderUnavailableException) { return false; }
    }

    private static CallSummary Summary(CallSession row) => new(row.Id, row.Generation);

    private static async Task<CallSession?> FindAsync(ILessonVideoPreviewLane lane, CallLessonScope scope, CancellationToken ct)
    {
        var row = await lane.Store.FindByIdempotencyKeyAsync(scope.WorkspaceId, LessonCallReservationKey.For(scope.LessonId), ct);
        if (row is not null && (row.Scope != scope || row.ProviderKey != lane.Provider.Key))
            throw new CallAccessDeniedException();
        return row;
    }

    private static IResult Unready() => Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
    private static IResult UnknownClose() => Results.Json(new { state = "unknown" }, statusCode: StatusCodes.Status503ServiceUnavailable);

    private static async Task<IResult> RunAsync(
        HttpContext http, PlatformDbContext db, IAuthorizationService auth, string role, Guid lessonId, bool discovery,
        Func<ILessonVideoPreviewLane, LessonCallAccessPolicy, CallLessonScope, bool, CallSessionCoordinator, TimeProvider, Task<IResult>> action,
        CancellationToken ct, bool allowCompletedScope = false, bool closeResponse = false)
    {
        http.Response.Headers.CacheControl = "private, no-store";
        http.Response.Headers["Referrer-Policy"] = "no-referrer";
        IResult UnavailableResult() => discovery ? Results.Ok(Unavailable) : closeResponse ? UnknownClose() : Unready();
        var lane = http.RequestServices.GetService<ILessonVideoPreviewLane>();
        if (lane is null) return UnavailableResult();
        if (lane.ObservedProvider is not null && !IsPrivateAuthority(http, lane.ObservedCabinetOrigin))
            return closeResponse ? Results.NotFound() : UnavailableResult();
        if (closeResponse && (!lane.OrdinaryCloseEnabled || lane.ObservedProvider is null)) return Results.NotFound();
        var policy = LessonCallAccessPolicy.TryCreate(db, auth, http.User, role);
        if (policy is null) return Results.NotFound();
        if (!lane.Allows(policy.Actor.WorkspaceId)) return closeResponse ? Results.NotFound() : UnavailableResult();

        try
        {
            var clock = http.RequestServices.GetRequiredService<TimeProvider>();
            var scope = await policy.ResolveAsync(policy.Actor, lessonId, ct);
            var lessonOpen = scope is not null;
            if (scope is null && allowCompletedScope && lane.OrdinaryCloseEnabled && lane.ObservedProvider is not null)
                scope = closeResponse ? await policy.ResolveForOrdinaryCloseAsync(policy.Actor, lessonId, clock, ct)
                    : await policy.ResolveForObservedStatusAsync(policy.Actor, lessonId, ct);
            if (scope is null) return Results.NotFound();
            if (!await lane.IsStoreReadyAsync(ct)) return UnavailableResult();
            var calls = new CallSessionCoordinator(lane.Provider, lane.JoinProvider, lane.Store, policy, clock, TimeSpan.FromSeconds(90));
            return await action(lane, policy, scope, lessonOpen, calls, clock);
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
            return UnavailableResult();
        }
    }

    // Do not enable strong termination, rollover or revocation on the general
    // call policy. This path can only manage an existing ordinary call row.
    private sealed class OrdinaryCloseAccess(LessonCallAccessPolicy policy, TimeProvider clock) : ICallAccessPolicy
    {
        public Task<CallLessonScope?> ResolveAuthorizedCreateScopeAsync(CallActor actor, Guid lesson, CancellationToken ct) =>
            Task.FromResult<CallLessonScope?>(null);
        public Task<bool> CanJoinAsync(CallActor actor, CallSession session, CancellationToken ct) => Task.FromResult(false);
        public Task<bool> CanRevokeParticipantAsync(CallActor actor, CallSession session, Guid member, CancellationToken ct) =>
            Task.FromResult(false);
        public async Task<bool> CanManageAsync(CallActor actor, CallSession session, CancellationToken ct) =>
            session.Scope == await policy.ResolveForOrdinaryCloseAsync(actor, session.LessonId, clock, ct);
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

    internal async Task<HashSet<Guid>> OwnOpenLessonIdsAsync(Guid[] candidates, CancellationToken ct)
    {
        if (role != "student" || candidates.Length == 0) return [];
        var own = await db.Lessons.AsNoTracking().Where(l => l.WorkspaceId == Actor.WorkspaceId &&
            l.CompletedAt == null && candidates.Contains(l.Id) &&
            l.Participants.Any(p => p.WorkspaceId == Actor.WorkspaceId && p.MembershipId == Actor.MemberId &&
                p.StudentId == user && p.Membership.ProgramId == p.ProgramId))
            .Select(l => l.Id).ToArrayAsync(ct);
        return new HashSet<Guid>(own);
    }

    internal Task<CallLessonScope?> ResolveAsync(CallActor subject, Guid lessonId, CancellationToken ct) =>
        ResolveExactAsync(subject, lessonId, allowCompleted: false, null, ct);

    internal Task<CallLessonScope?> ResolveForObservedStatusAsync(CallActor subject, Guid lessonId, CancellationToken ct) =>
        ResolveExactAsync(subject, lessonId, allowCompleted: true, null, ct);

    internal Task<CallLessonScope?> ResolveForOrdinaryCloseAsync(CallActor subject, Guid lessonId, TimeProvider clock, CancellationToken ct) =>
        ResolveExactAsync(subject, lessonId, allowCompleted: true, clock, ct);

    // A teacher with the same exact current class/lesson rights may close a
    // call already in progress after attendance completion. This does not
    // grant historical start or join, nor does closing modify the lesson.
    private async Task<CallLessonScope?> ResolveExactAsync(CallActor subject, Guid lessonId, bool allowCompleted,
        TimeProvider? closeClock, CancellationToken ct)
    {
        if (subject != Actor || lessonId == Guid.Empty) return null;
        var authenticated = closeClock is null ? (await authorization.AuthorizeAsync(principal, null, role)).Succeeded
            : role == "teacher" && await ActiveTeacherSessionHandler.IsActiveAsync(db, principal, closeClock.GetUtcNow(), ct);
        if (!authenticated) return null;
        var restricted = role == "teacher" && await db.IsRestrictedTeacherAsync(principal, ct);
        var lessons = restricted ? new TeacherEducationalScope(principal, db).Lessons()
            : db.Lessons.AsNoTracking().Where(l => l.WorkspaceId == Actor.WorkspaceId);
        var lesson = await lessons.SingleOrDefaultAsync(l => l.Id == lessonId && (allowCompleted || l.CompletedAt == null) &&
            l.Participants.Any() && (role == "teacher" ||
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
