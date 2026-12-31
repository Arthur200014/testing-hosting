using System.Data;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.InteractiveLessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.Studio;

internal sealed record StudioActivationCommand(
    [property: JsonRequired] Guid OperationId,
    [property: JsonRequired] int ExpectedRevision,
    [property: JsonRequired] Guid? SessionId);

internal sealed record StudioActivationPointer(Guid LessonId, int Revision, Guid? SessionId);
internal sealed record StudioActivationReceipt(int Revision, Guid OperationId, Guid? SessionId, Guid Actor);

internal static class StudioLessonActivationEndpoints
{
    internal const int MaximumRevision = 10000;
    private const int BodyLimit = 1024;
    internal const string ReadLimiter = "sa10-studio-activation-reads";
    internal const string ScheduledCallMarker = "<meta name=\"tas-studio-call-composition\" content=\"1\">";
    // Existing isolated gate remains unchanged. Production additionally needs the explicit
    // scheduled composition rollout and the exact already-admitted video cabinet lane.
    internal static bool ProductionCallEnabled(IHostEnvironment env, IConfiguration config) =>
        env.IsProduction() && config.GetValue<bool>("Studio:LessonActivationEnabled") &&
        config.GetValue<bool>("Studio:ScheduledCallCompositionEnabled") &&
        config.GetValue<bool>("ReactCabinet:TeacherEnabled") && config.GetValue<bool>("ReactCabinet:StudentEnabled") &&
        VideoPreviewOptions.TryRead(env, config) is { ObservedCabinetOrigin: not null };
    internal static bool Enabled(IHostEnvironment env, IConfiguration config) =>
        !env.IsProduction() && config.GetValue<bool>("Studio:LessonActivationEnabled") || ProductionCallEnabled(env, config);
    internal static bool WorkspaceEnabled(IHostEnvironment env, IConfiguration config, Guid workspace) =>
        Enabled(env, config) && (!env.IsProduction() || VideoPreviewOptions.TryRead(env, config)?.Workspaces.Contains(workspace)==true);
    private static readonly JsonSerializerOptions Input = new(JsonSerializerDefaults.Web)
    {
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        PropertyNameCaseInsensitive = false,
        NumberHandling = JsonNumberHandling.Strict,
        AllowDuplicateProperties = false,
        MaxDepth = 4
    };

    internal static void Map(WebApplication app)
    {
        // Default off. Production accepts only the separately admitted scheduled-call lane.
        if (!Enabled(app.Environment, app.Configuration)) return;
        var teacher = app.MapGroup("/api/v1/teacher/lessons/{lessonId:guid}/studio-active-material")
            .RequireAuthorization("teacher").RequireCors("studio-browser")
            .WithMetadata(RestrictedAccessPilot.Covered);
        teacher.MapGet("", (Guid lessonId, ClaimsPrincipal p, HttpContext h, PlatformDbContext db, IConfiguration config,
            TimeProvider clock, CancellationToken ct) => Handle(lessonId, "teacher", p, h, db, config, clock, null, ct)).RequireRateLimiting(ReadLimiter);
        teacher.MapPut("", Write).WithMetadata(new RequestSizeLimitAttribute(BodyLimit)).RequireRateLimiting("sa10-studio-writes");
        app.MapGet("/api/v1/student/lessons/{lessonId:guid}/studio-active-material",
            (Guid lessonId, ClaimsPrincipal p, HttpContext h, PlatformDbContext db, IConfiguration config,
                TimeProvider clock, CancellationToken ct) => Handle(lessonId, "student", p, h, db, config, clock, null, ct))
            .RequireAuthorization("student").RequireCors("studio-browser").RequireRateLimiting(ReadLimiter);
    }

    private static async Task<IResult> Write(Guid lessonId, ClaimsPrincipal p, HttpContext http, PlatformDbContext db,
        IConfiguration config, TimeProvider clock, CancellationToken ct)
    {
        http.Response.Headers.CacheControl = "private, no-store";
        if (http.Request.ContentLength > BodyLimit) return Results.StatusCode(413);
        if (!http.Request.HasJsonContentType()) return Results.StatusCode(415);
        StudioActivationCommand? command;
        try
        {
            var bytes = new byte[BodyLimit + 1]; var count = 0;
            while (count < bytes.Length)
            {
                var n = await http.Request.Body.ReadAsync(bytes.AsMemory(count), ct);
                if (n == 0) break;
                count += n;
            }
            if (count > BodyLimit) return Results.StatusCode(413);
            command = JsonSerializer.Deserialize<StudioActivationCommand>(bytes.AsSpan(0, count), Input);
        }
        catch (JsonException) { return Invalid(); }
        catch (BadHttpRequestException e) when (e.StatusCode == 413) { return Results.StatusCode(413); }
        if (!Valid(command)) return Invalid();
        return await Handle(lessonId, "teacher", p, http, db, config, clock, command, ct);
    }

    internal static bool Valid(StudioActivationCommand? command) => command is not null &&
        command.OperationId != Guid.Empty && command.ExpectedRevision is >= 0 and < MaximumRevision &&
        command.SessionId != Guid.Empty;

    internal static bool Matches(StudioActivationReceipt receipt, StudioActivationCommand command, Guid actor) =>
        receipt.OperationId == command.OperationId && receipt.Actor == actor &&
        receipt.Revision == command.ExpectedRevision + 1 && receipt.SessionId == command.SessionId;

    private static async Task<IResult> Handle(Guid lessonId, string role, ClaimsPrincipal p, HttpContext http,
        PlatformDbContext db, IConfiguration config, TimeProvider clock, StudioActivationCommand? command, CancellationToken ct)
    {
        http.Response.Headers.CacheControl = "private, no-store";
        http.Response.Headers["Referrer-Policy"] = "no-referrer";
        var workspace = InteractiveEndpoints.Workspace(p); var member = InteractiveEndpoints.Member(p);
        if (workspace == Guid.Empty || member == Guid.Empty) return Results.Forbid();
        if (lessonId == Guid.Empty) return Invalid();
        var env = http.RequestServices.GetRequiredService<IHostEnvironment>();
        if (!WorkspaceEnabled(env, config, workspace)) return Results.NotFound();

        using var budget = CancellationTokenSource.CreateLinkedTokenSource(ct);
        budget.CancelAfter(TimeSpan.FromSeconds(5)); var token = budget.Token;
        try
        {
            // Production requires the ordinary video lane's exact current authorization too.
            // No provider join/token, or Studio identifier masquerading as a scheduled lesson.
            if (env.IsProduction())
            {
                var lane = http.RequestServices.GetService<ILessonVideoPreviewLane>();
                var origin = lane?.ObservedCabinetOrigin;
                if (lane is null || !lane.Allows(workspace) || origin is null || origin != LessonVideoPreviewCabinet.ReadOrigin(env, config) || !http.Request.IsHttps ||
                    !string.Equals(http.Request.Host.Value, origin.Authority, StringComparison.OrdinalIgnoreCase)) return Results.NotFound();
                var auth = http.RequestServices.GetRequiredService<IAuthorizationService>();
                var mediaAccess = LessonCallAccessPolicy.TryCreate(db, auth, p, role);
                if (mediaAccess is null || await mediaAccess.ResolveAsync(mediaAccess.Actor, lessonId, token) is null) return Results.NotFound();
            }
            // Resolve typed class from the authoritative lesson, never the request.
            var lesson = await db.Lessons.AsNoTracking().Where(x => x.WorkspaceId == workspace && x.Id == lessonId &&
                x.CompletedAt == null).Select(x => new { x.IndividualClassId, x.GroupClassId }).SingleOrDefaultAsync(token);
            if (lesson is null || lesson.IndividualClassId.HasValue == lesson.GroupClassId.HasValue) return Results.NotFound();
            var classKind = lesson.IndividualClassId.HasValue ? "individual" : "group";
            var classId = (lesson.IndividualClassId ?? lesson.GroupClassId)!.Value;
            if (!await ClassResourceAccess.CanAccessAssignedAsync(p, role, classKind, classId, db, token)) return Results.NotFound();

            await using var connection = new NpgsqlConnection(StartupConfiguration.GetConnectionString(config));
            await connection.OpenAsync(token);
            await using var tx = await connection.BeginTransactionAsync(IsolationLevel.ReadCommitted, token);
            var teacher = role == "teacher";
            var owner = p.FindFirstValue("workspace_role") == "owner";
            if (teacher)
                await RestrictedTeacherClassWrite.RequireAsync(connection, tx,
                    RestrictedTeacherClassWrite.FromClaims(p, workspace, classId, classKind), clock, token);
            else
            {
                await RealtimeWriteIdentity.RequireStudentAsync(connection, tx,
                    RealtimeWriteIdentity.FromClaims(p, workspace), clock, token);
                await RestrictedTeacherClassWrite.LockClassAsync(connection, tx, workspace, classId, classKind, token);
                await RestrictedTeacherClassWrite.RequireParticipantsAsync(connection, tx, workspace, classId, classKind, [member], token);
            }

            // Serialize only writes for this exact lesson. Shared read lock prevents
            // a concurrent completion/class change from altering the read scope.
            await using (var q = Scoped(connection, tx, workspace, lessonId, """
                SELECT 1 FROM platform."Lessons" l
                WHERE l."WorkspaceId"=@w AND l."Id"=@lesson AND l."CompletedAt" IS NULL
                  AND ((@kind='individual' AND l."IndividualClassId"=@class AND l."GroupClassId" IS NULL)
                    OR (@kind='group' AND l."GroupClassId"=@class AND l."IndividualClassId" IS NULL))
                """ + (command is null ? " FOR SHARE OF l" : " FOR UPDATE OF l")))
            {
                q.Parameters.AddWithValue("kind", classKind); q.Parameters.AddWithValue("class", classId);
                if (await q.ExecuteScalarAsync(token) is null) return Results.NotFound();
            }
            if (!teacher)
            {
                await using var participant = Scoped(connection, tx, workspace, lessonId, """
                    SELECT 1 FROM platform."LessonParticipants"
                    WHERE "WorkspaceId"=@w AND "LessonId"=@lesson AND "MembershipId"=@member FOR SHARE
                    """);
                participant.Parameters.AddWithValue("member", member);
                if (await participant.ExecuteScalarAsync(token) is null) return Results.NotFound();
            }

            var latest = await Read(connection, tx, workspace, lessonId, null, token);
            if (command is not null)
            {
                var replay = await Read(connection, tx, workspace, lessonId, command.OperationId, token);
                if (replay is not null)
                {
                    if (!Matches(replay, command, member)) return Results.Conflict(new { code = "operation_conflict" });
                    // A previously accepted operation must never overwrite a later choice.
                    // Return the current authorized pointer, not a stale replay.
                }
                else
                {
                    if ((latest?.Revision ?? 0) != command.ExpectedRevision) return Results.Conflict(new { code = "revision_conflict" });
                    if (command.SessionId is Guid target &&
                        !await CanSeeSession(connection, tx, workspace, lessonId, classKind, classId, target, member, true, owner, token))
                        return Results.NotFound();
                    var next = command.ExpectedRevision + 1;
                    await using var insert = Scoped(connection, tx, workspace, lessonId, """
                        INSERT INTO platform."StudioLessonActivations"
                          (workspace_id,lesson_id,revision,operation_id,session_id,actor_membership_id,activated_at)
                        VALUES(@w,@lesson,@revision,@operation,@session,@actor,@at)
                        """);
                    insert.Parameters.AddWithValue("revision", next);
                    insert.Parameters.AddWithValue("operation", command.OperationId);
                    insert.Parameters.AddWithValue("session", NpgsqlDbType.Uuid, (object?)command.SessionId ?? DBNull.Value);
                    insert.Parameters.AddWithValue("actor", member);
                    insert.Parameters.AddWithValue("at", clock.GetUtcNow());
                    if (await insert.ExecuteNonQueryAsync(token) != 1) throw new InvalidOperationException("Activation receipt missing.");
                    latest = new(next, command.OperationId, command.SessionId, member);
                }
            }

            // Never disclose another learner's or restricted teacher's studio room.
            // Ended/revoked material projects board without erasing activation history.
            var visible = latest?.SessionId is Guid active &&
                await CanSeeSession(connection, tx, workspace, lessonId, classKind, classId, active, member, teacher, owner, token)
                ? (Guid?)active : null;
            var result = new StudioActivationPointer(lessonId, latest?.Revision ?? 0, visible);
            await tx.CommitAsync(token);
            return Results.Ok(result);
        }
        catch (HubException) { return Results.NotFound(); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return Results.StatusCode(503); }
        catch (NpgsqlException) { return Results.StatusCode(503); }
    }

    private static NpgsqlCommand Scoped(NpgsqlConnection connection, NpgsqlTransaction tx, Guid workspace, Guid lesson, string sql)
    {
        var q = new NpgsqlCommand(sql, connection, tx);
        q.Parameters.AddWithValue("w", workspace); q.Parameters.AddWithValue("lesson", lesson);
        return q;
    }

    private static async Task<StudioActivationReceipt?> Read(NpgsqlConnection connection, NpgsqlTransaction tx,
        Guid workspace, Guid lesson, Guid? operation, CancellationToken ct)
    {
        await using var q = Scoped(connection, tx, workspace, lesson, """
            SELECT revision,operation_id,session_id,actor_membership_id FROM platform."StudioLessonActivations"
            WHERE workspace_id=@w AND lesson_id=@lesson AND (@operation IS NULL OR operation_id=@operation)
            ORDER BY revision DESC LIMIT 1
            """);
        q.Parameters.AddWithValue("operation", NpgsqlDbType.Uuid, (object?)operation ?? DBNull.Value);
        await using var r = await q.ExecuteReaderAsync(ct);
        return await r.ReadAsync(ct) ? new(r.GetInt32(0), r.GetGuid(1), r.IsDBNull(2) ? null : r.GetGuid(2), r.GetGuid(3)) : null;
    }

    private static async Task<bool> CanSeeSession(NpgsqlConnection connection, NpgsqlTransaction tx, Guid workspace,
        Guid lesson, string kind, Guid classId, Guid session, Guid member, bool teacher, bool owner, CancellationToken ct)
    {
        await using var q = Scoped(connection, tx, workspace, lesson, """
            SELECT 1 FROM platform."StudioInteractiveSessionBindings" b
            JOIN platform."InteractiveSessions" i ON i.workspace_id=b.workspace_id AND i.id=b.session_id
            WHERE b.workspace_id=@w AND b.scheduled_lesson_id=@lesson AND b.session_id=@session
              AND b.ended_at IS NULL AND i.mode IN ('shared','teacher-led')
              AND i.material_id='studio:'||replace(b.studio_lesson_id::text,'-','') AND i.material_version=b.published_version
              AND ((@kind='individual' AND i.individual_class_id=@class) OR (@kind='group' AND i.group_class_id=@class))
              AND ((@teacher AND (@owner OR b.creator_membership_id=@member)) OR (NOT @teacher AND EXISTS (
                SELECT 1 FROM platform."StudioInteractiveSessionRecipients" r
                WHERE r.workspace_id=b.workspace_id AND r.session_id=b.session_id AND r.membership_id=@member)))
            FOR SHARE OF b
            """);
        q.Parameters.AddWithValue("session", session); q.Parameters.AddWithValue("kind", kind);
        q.Parameters.AddWithValue("class", classId); q.Parameters.AddWithValue("member", member);
        q.Parameters.AddWithValue("teacher", teacher); q.Parameters.AddWithValue("owner", owner);
        return await q.ExecuteScalarAsync(ct) is not null;
    }

    private static IResult Invalid() => Results.BadRequest(new { code = "invalid_request" });
}
