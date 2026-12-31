using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Studio;

internal sealed record StudioAssignmentInput(
    [property: JsonRequired] Guid StudioLessonId,
    [property: JsonRequired] int Version,
    [property: JsonRequired] string? ClassKind,
    [property: JsonRequired] Guid ClassId,
    [property: JsonRequired] Guid RecipientMembershipId,
    Guid? LessonId);
internal sealed record StudioAttemptAnswerInput([property: JsonRequired] string? BlockId, [property: JsonRequired] JsonElement Value);
internal sealed record StudioMazeReplayInput([property: JsonRequired] StudioMazeCommand?[]? Commands);
internal sealed record StudioGameReplayInput<TCommand>([property: JsonRequired] TCommand?[]? Commands) where TCommand : class;
internal sealed record StudioSaveAttemptInput(
    [property: JsonRequired] Guid OperationId,
    [property: JsonRequired] int ExpectedRevision,
    [property: JsonRequired] StudioAttemptAnswerInput?[]? Answers,
    [property: JsonRequired] bool Submit);

internal static class StudioPersonalEndpoints
{
    private const int BodyLimit = 16 * 1024;
    private const string TeacherPath = "/api/v1/teacher/studio/assignments";
    private const string StudentPath = "/api/v1/student/studio/assignments";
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
        var teachers = app.MapGroup(TeacherPath).RequireAuthorization("teacher").RequireCors("studio-browser")
            .WithMetadata(RestrictedAccessPilot.Covered).AddEndpointFilter(NoStore);
        teachers.MapGet("", TeacherList);
        teachers.MapGet("/{id:guid}", TeacherDetail);
        teachers.MapPut("/{id:guid}", Assign).WithMetadata(new RequestSizeLimitAttribute(BodyLimit))
            .RequireRateLimiting("sa10-studio-writes");
        var students = app.MapGroup(StudentPath).RequireAuthorization("student").RequireCors("studio-browser")
            .AddEndpointFilter(NoStore);
        students.MapGet("", StudentList);
        students.MapGet("/{id:guid}", StudentDetail);
        students.MapPost("/{id:guid}/attempt", Save).WithMetadata(new RequestSizeLimitAttribute(BodyLimit))
            .RequireRateLimiting("sa10-studio-writes");
        students.MapPost("/{id:guid}/maze/{blockId}", ReplayMaze)
            .WithMetadata(new RequestSizeLimitAttribute(BodyLimit)).RequireRateLimiting("sa10-studio-writes");
        students.MapGet("/{id:guid}/maze/{blockId}/progress", ReadMazeProgress);
        students.MapPost("/{id:guid}/maze/{blockId}/progress", SaveMazeProgress)
            .WithMetadata(new RequestSizeLimitAttribute(BodyLimit)).RequireRateLimiting("sa10-studio-writes");
        students.MapGet("/{id:guid}/games/{gameType}/{blockId}/progress", ReadGame);
        students.MapPost("/{id:guid}/games/{gameType}/{blockId}/progress", SaveGame)
            .WithMetadata(new RequestSizeLimitAttribute(BodyLimit)).RequireRateLimiting("sa10-studio-writes");
        StudioBankAssessmentEndpoints.Map(teachers,students);
        Knowledge.StudioReviewedKnowledgeEndpoints.Map(teachers);
    }

    private static async ValueTask<object?> NoStore(EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        context.HttpContext.Response.Headers.CacheControl = "no-store";
        return await next(context);
    }

    private static async Task<IResult> Assign(Guid id, HttpRequest http, ClaimsPrincipal p, PlatformDbContext db,
        IAuthorizationService authorization, TimeProvider clock, CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(p) is not { } actor) return Results.Forbid();
        var body = await ReadBody<StudioAssignmentInput>(http, ct);
        if (body.Error is { } error) return error;
        if (body.Value is not { } input || id == Guid.Empty || input.StudioLessonId == Guid.Empty ||
            input.Version is < 1 or > StudioLessonStore.VersionLimit || input.ClassKind is not ("individual" or "group") ||
            input.ClassId == Guid.Empty || input.RecipientMembershipId == Guid.Empty || input.LessonId == Guid.Empty)
            return BadRequest();

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var connection = (NpgsqlConnection)db.Database.GetDbConnection();
        var pg = (NpgsqlTransaction)tx.GetDbTransaction();
        var strictClassChecked = !actor.Owner && await db.IsRestrictedWorkspaceAsync(actor.Workspace, ct);
        try
        {
            if (strictClassChecked)
            {
                var scope = RestrictedTeacherClassWrite.FromClaims(p, actor.Workspace, input.ClassId, input.ClassKind);
                await RestrictedTeacherClassWrite.RequireAsync(connection, pg, scope, clock, ct);
            }
            else
            {
                if (!await HttpWriteAuthorization.TeacherAsync(p, db, authorization, ct, clock))
                    return Results.Forbid();
                await RestrictedTeacherClassWrite.LockClassAsync(connection, pg, actor.Workspace,
                    input.ClassId, input.ClassKind, ct);
            }
            await RestrictedTeacherClassWrite.RequireParticipantsAsync(connection, pg, actor.Workspace,
                input.ClassId, input.ClassKind, [input.RecipientMembershipId], ct);
        }
        catch (HubException e) when (e.Message == "ACCESS_DENIED") { return Results.NotFound(); }

        var recipient = await StudioPersonalStore.ResolveRecipient(db, actor.Workspace, input.RecipientMembershipId, ct);
        if (recipient is not { } student || input.LessonId is { } lesson &&
            !await StudioPersonalStore.IsScheduledRosterMember(db, actor.Workspace, lesson, input.ClassKind,
                input.ClassId, input.RecipientMembershipId, student, ct)) return Results.NotFound();

        var version = await StudioLessonStore.ReadVersion(db, actor, input.StudioLessonId, input.Version, ct);
        if (version is null) return Results.NotFound();
        if (StudioDeliveryDocument.Read(version.Json) is not { } validated) return Unavailable();
        if (!StudioMediaPolicy.TryPins(validated, out var mediaPins)) return Unavailable();
        if (mediaPins.Length > 0 && !actor.Owner && !strictClassChecked)
        {
            // Media references deliberately use strict class scope in every
            // workspace. Hold the grant row through issuance, not merely an EF
            // existence check that could race a concurrent owner revocation.
            try
            {
                var mediaScope = RestrictedTeacherClassWrite.FromClaims(p, actor.Workspace, input.ClassId, input.ClassKind);
                await RestrictedTeacherClassWrite.RequireAsync(connection, pg, mediaScope, clock, ct);
            }
            catch (HubException e) when (e.Message == "ACCESS_DENIED") { return Results.NotFound(); }
        }
        if (!await StudioMediaPolicy.AttachedToClass(connection, pg, actor.Workspace, input.ClassKind, input.ClassId, validated, ct))
            return Results.Conflict(new { code = "attach_class_materials_first" });
        var now = Timestamp(clock);
        if (await StudioPersonalStore.InsertAssignment(db, actor, id, input, student, now, ct) == 1)
        {
            await tx.CommitAsync(ct);
            return Results.Created(TeacherPath + "/" + id.ToString("D"),
                new StudioAssignment(id, input.StudioLessonId, input.Version, input.ClassKind, input.ClassId,
                    input.RecipientMembershipId, input.LessonId, now));
        }
        var previous = await StudioPersonalStore.ReadTeacher(db, actor, id, ct);
        if (previous is null || !await ClassBoardAccess.CanAccessAsync(p, "teacher", previous.ClassKind, previous.ClassId, db, ct))
            return Results.NotFound();
        return previous.StudioLessonId == input.StudioLessonId && previous.Version == input.Version &&
            previous.ClassKind == input.ClassKind && previous.ClassId == input.ClassId &&
            previous.RecipientMembershipId == input.RecipientMembershipId && previous.RecipientStudentId == student &&
            previous.LessonId == input.LessonId ? Results.Ok(previous.View()) :
            Results.Conflict(new { code = "assignment_conflict" });
    }

    private static async Task<IResult> TeacherList(string classKind, Guid classId, int? offset, Guid? studioLessonId,
        ClaimsPrincipal p, PlatformDbContext db, CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(p) is not { } actor) return Results.Forbid();
        if (classKind is not ("individual" or "group") || classId == Guid.Empty || studioLessonId == Guid.Empty || !ValidOffset(offset))
            return BadRequest();
        if (!await ClassBoardAccess.CanAccessAsync(p, "teacher", classKind, classId, db, ct))
            return Results.NotFound();
        return Page(await StudioPersonalStore.ListTeacher(db, actor, classKind, classId, offset ?? 0, ct, studioLessonId), offset ?? 0);
    }

    private static async Task<IResult> TeacherDetail(Guid id, ClaimsPrincipal p, PlatformDbContext db, IAuthorizationService authorization,
        IHostEnvironment environment,IConfiguration configuration,TimeProvider clock,CancellationToken ct)
    {
        if (StudioTeacher.FromClaims(p) is not { } actor) return Results.Forbid();
        var row = await StudioPersonalStore.ReadTeacher(db, actor, id, ct);
        if (row is null || !await ClassBoardAccess.CanAccessAsync(p, "teacher", row.ClassKind, row.ClassId, db, ct))
            return Results.NotFound();
        var attempt = await StudioPersonalStore.ReadAttempt(db, actor.Workspace, row, ct);
        var nativeGames=StudioFormativeGameSummary.GateEnabled(environment.EnvironmentName,configuration.GetValue<bool>("Studio:GameSummaryEnabled"))
            ?await StudioFormativeGameSummary.Read(db,p,actor,row,authorization,clock,ct):null;
        return Results.Ok(new { assignment = row.View(), title = row.Title, attempt = attempt?.View(), nativeGames });
    }

    private static async Task<IResult> StudentList(int? offset, ClaimsPrincipal p, PlatformDbContext db, CancellationToken ct)
    {
        if (!StudentScope(p, out var w, out var member, out var student)) return Results.Unauthorized();
        if (!ValidOffset(offset)) return BadRequest();
        return Page(await StudioPersonalStore.ListStudent(db, w, member, student, offset ?? 0, ct), offset ?? 0);
    }

    private static async Task<IResult> StudentDetail(Guid id, ClaimsPrincipal p, PlatformDbContext db, CancellationToken ct)
    {
        if (!StudentScope(p, out var w, out var member, out var student)) return Results.Unauthorized();
        var row = await StudioPersonalStore.ReadStudent(db, w, member, student, id, ct);
        if (row is null || !await ClassBoardAccess.CanAccessAsync(p, "student", row.ClassKind, row.ClassId, db, ct))
            return Results.NotFound();
        if (StudioDeliveryDocument.Read(row.Document) is not { } validated) return Unavailable();
        var attempt = await StudioPersonalStore.ReadAttempt(db, w, row, ct);
        return Results.Ok(new { row.Id, row.Title, row.Version, document = StudioDeliveryDocument.StudentView(validated),
            attempt = attempt?.View() });
    }

    // Read-only, formative checking against the same immutable assignment
    // revision. Maze moves have no independent writer or official grade.
    private static async Task<IResult> ReplayMaze(Guid id, string blockId, HttpRequest http,
        ClaimsPrincipal p, PlatformDbContext db, CancellationToken ct)
    {
        if (!StudentScope(p, out var w, out var member, out var student)) return Results.Unauthorized();
        if (id == Guid.Empty || blockId.Length is < 1 or > 64 ||
            blockId.Any(c => !char.IsAsciiLetterOrDigit(c) && c is not ('_' or '-'))) return BadRequest();
        var body = await ReadBody<StudioMazeReplayInput>(http, ct);
        if (body.Error is { } error) return error;
        if (body.Value?.Commands is not {Length: <= StudioGameRegistry.MaximumMoves} commands) return BadRequest();
        var row = await StudioPersonalStore.ReadStudent(db, w, member, student, id, ct);
        if (row is null || !await ClassBoardAccess.CanAccessAsync(p, "student", row.ClassKind, row.ClassId, db, ct))
            return Results.NotFound();
        if (await StudioPersonalStore.ReadAttempt(db, w, row, ct) is { SubmittedAt: not null })
            return Results.Conflict(new { code = "already_submitted" });
        if (StudioDeliveryDocument.Read(row.Document) is not { } validated) return Unavailable();
        // Neither the caller's document nor a caller-selected rubric is trusted.
        var block = validated.GetProperty("pages").EnumerateArray()
            .SelectMany(page => page.GetProperty("blocks").EnumerateArray())
            .SingleOrDefault(item => item.GetProperty("id").ValueEquals(blockId) && item.GetProperty("type").ValueEquals("maze"));
        if (block.ValueKind == JsonValueKind.Undefined) return Results.NotFound();
        var state = StudioGameRegistry.Replay(block, commands);
        return state is null ? Results.BadRequest(new { code = "invalid_maze_history" }) : Results.Ok(state);
    }

    private static bool ValidGameId(Guid id, string blockId) => id != Guid.Empty && blockId.Length is >= 1 and <= 64 &&
        char.IsAsciiLetterOrDigit(blockId[0]) && blockId.All(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-');

    private static JsonElement GameBlock<TCommand, TState>(JsonElement validated, string blockId,
        StudioGameAdapter<TCommand, TState> adapter) where TCommand : class where TState : class
        => validated.GetProperty("pages").EnumerateArray()
            .SelectMany(page => page.GetProperty("blocks").EnumerateArray())
            .SingleOrDefault(item => item.GetProperty("id").ValueEquals(blockId) &&
                item.GetProperty("type").ValueEquals(adapter.Type) &&
                item.GetProperty("version").TryGetInt32(out var version) && version == adapter.Version);

    private static Task<IResult> ReadMazeProgress(Guid id, string blockId, ClaimsPrincipal p,
        PlatformDbContext db, CancellationToken ct)
        => ReadGameProgress(id, blockId, p, db, StudioFormativeGameAdapters.Maze, ct);

    private static Task<IResult> SaveMazeProgress(Guid id, string blockId, HttpRequest http,
        ClaimsPrincipal p, PlatformDbContext db, TimeProvider clock, CancellationToken ct)
        => SaveGameProgress(id, blockId, http, p, db, clock, StudioFormativeGameAdapters.Maze, ct);

    private static Task<IResult> ReadGame(Guid id, string gameType, string blockId, ClaimsPrincipal p,
        PlatformDbContext db, CancellationToken ct) => gameType switch
    {
        "maze" => ReadGameProgress(id, blockId, p, db, StudioFormativeGameAdapters.Maze, ct),
        "error-detective" => ReadGameProgress(id, blockId, p, db, StudioFormativeGameAdapters.Detective, ct),
        "safe-quest" => ReadGameProgress(id, blockId, p, db, StudioFormativeGameAdapters.SafeQuest, ct),
        "paper-factory" => ReadGameProgress(id, blockId, p, db, StudioFormativeGameAdapters.PaperFactory, ct),
        "proof-bridge" => ReadGameProgress(id, blockId, p, db, StudioFormativeGameAdapters.ProofBridge, ct),
        "math-sort" => ReadGameProgress(id, blockId, p, db, StudioFormativeGameAdapters.MathSort, ct),
        _ => Task.FromResult(Results.NotFound())
    };

    private static Task<IResult> SaveGame(Guid id, string gameType, string blockId, HttpRequest http,
        ClaimsPrincipal p, PlatformDbContext db, TimeProvider clock, CancellationToken ct) => gameType switch
    {
        "maze" => SaveGameProgress(id, blockId, http, p, db, clock, StudioFormativeGameAdapters.Maze, ct),
        "error-detective" => SaveGameProgress(id, blockId, http, p, db, clock, StudioFormativeGameAdapters.Detective, ct),
        "safe-quest" => SaveGameProgress(id, blockId, http, p, db, clock, StudioFormativeGameAdapters.SafeQuest, ct),
        "paper-factory" => SaveGameProgress(id, blockId, http, p, db, clock, StudioFormativeGameAdapters.PaperFactory, ct),
        "proof-bridge" => SaveGameProgress(id, blockId, http, p, db, clock, StudioFormativeGameAdapters.ProofBridge, ct),
        "math-sort" => SaveGameProgress(id, blockId, http, p, db, clock, StudioFormativeGameAdapters.MathSort, ct),
        _ => Task.FromResult(Results.NotFound())
    };

    private static async Task<IResult> ReadGameProgress<TCommand, TState>(Guid id, string blockId, ClaimsPrincipal p,
        PlatformDbContext db, StudioGameAdapter<TCommand, TState> adapter, CancellationToken ct)
        where TCommand : class where TState : class
    {
        if (!StudentScope(p, out var w, out var member, out var student)) return Results.Unauthorized();
        if (!ValidGameId(id, blockId)) return BadRequest();
        var row = await StudioPersonalStore.ReadStudent(db, w, member, student, id, ct);
        if (row is null || !await ClassBoardAccess.CanAccessAsync(p, "student", row.ClassKind, row.ClassId, db, ct))
            return Results.NotFound();
        if (StudioDeliveryDocument.Read(row.Document) is not { } validated) return Unavailable();
        var block = GameBlock(validated, blockId, adapter);
        if (block.ValueKind == JsonValueKind.Undefined) return Results.NotFound();
        if(await StudioSchemaReadiness.Games(db,ct)!=StudioSchemaReadiness.State.Ready)
            return Results.Json(new {code="formative_game_schema_unavailable"},statusCode:503);
        var stored = await StudioFormativeGameStore.Read(db, w, row, blockId, ct);
        var history = stored is null ? [] : stored.Read<TCommand>();
        if (history is null || adapter.Replay(block, history) is not { } state || adapter.Moves(state) != history.Length)
            return Unavailable();
        return Results.Ok(new { commands = history, state });
    }

    private static async Task<IResult> SaveGameProgress<TCommand, TState>(Guid id, string blockId, HttpRequest http,
        ClaimsPrincipal p, PlatformDbContext db, TimeProvider clock, StudioGameAdapter<TCommand, TState> adapter, CancellationToken ct)
        where TCommand : class where TState : class
    {
        if (!StudentScope(p, out var w, out var member, out var student)) return Results.Unauthorized();
        if (!ValidGameId(id, blockId)) return BadRequest();
        var body = await ReadBody<StudioGameReplayInput<TCommand>>(http, ct);
        if (body.Error is { } error) return error;
        if (body.Value?.Commands is not { Length: > 0 and <= StudioGameRegistry.MaximumMoves } commands) return BadRequest();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (!await HttpWriteAuthorization.LockStudentAsync(p, db, w, clock, ct)) return Results.Unauthorized();
        var row = await StudioPersonalStore.ReadStudent(db, w, member, student, id, ct);
        if (row is null) return Results.NotFound();
        try
        {
            var connection = (NpgsqlConnection)db.Database.GetDbConnection();
            var pg = (NpgsqlTransaction)tx.GetDbTransaction();
            await RestrictedTeacherClassWrite.LockClassAsync(connection, pg, w, row.ClassId, row.ClassKind, ct);
            await RestrictedTeacherClassWrite.RequireParticipantsAsync(connection, pg, w, row.ClassId, row.ClassKind, [member], ct);
        }
        catch (HubException e) when (e.Message == "ACCESS_DENIED") { return Results.NotFound(); }
        if (!await StudioPersonalStore.LockAssignment(db, w, row, ct)) return Results.NotFound();
        if (await StudioPersonalStore.ReadAttempt(db, w, row, ct) is { SubmittedAt: not null })
            return Results.Conflict(new { code = "already_submitted" });
        if (StudioDeliveryDocument.Read(row.Document) is not { } validated) return Unavailable();
        var block = GameBlock(validated, blockId, adapter);
        if (block.ValueKind == JsonValueKind.Undefined) return Results.NotFound();
        if(await StudioSchemaReadiness.Games(db,ct)!=StudioSchemaReadiness.State.Ready)
            return Results.Json(new {code="formative_game_schema_unavailable"},statusCode:503);
        var stored = await StudioFormativeGameStore.Read(db, w, row, blockId, ct);
        var history = stored is null ? [] : stored.Read<TCommand>();
        if (history is null || adapter.Replay(block, history) is not { } current || adapter.Moves(current) != history.Length)
            return Unavailable();
        var kind = StudioFormativeGameStore.Classify(history, commands, adapter.OperationId, adapter.SameCommand);
        if (kind == StudioGameAppend.Invalid) return BadRequest();
        if (kind == StudioGameAppend.Conflict) return Results.Conflict(new { code = adapter.RevisionConflictCode });
        if (kind == StudioGameAppend.Retry) return Results.Ok(current);
        if (adapter.Replay(block, commands) is not { } state || adapter.Moves(state) != commands.Length)
            return Results.BadRequest(new { code = adapter.InvalidHistoryCode });
        await StudioFormativeGameStore.Save(db, w, row, blockId, commands.Select(c => c!).ToArray(), stored, Timestamp(clock), ct);
        await tx.CommitAsync(ct);
        return Results.Ok(state);
    }

    private static async Task<IResult> Save(Guid id, HttpRequest http, ClaimsPrincipal p, PlatformDbContext db,
        TimeProvider clock, CancellationToken ct)
    {
        if (!StudentScope(p, out var w, out var member, out var student)) return Results.Unauthorized();
        var body = await ReadBody<StudioSaveAttemptInput>(http, ct);
        if (body.Error is { } error) return error;
        if (body.Value is not { } input || id == Guid.Empty || input.OperationId == Guid.Empty ||
            input.ExpectedRevision is < 0 or > StudioDeliveryDocument.MaximumRevision ||
            input.Answers is not { Length: <= StudioDeliveryDocument.MaxAnswers }) return BadRequest();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        // Same transaction as the write, even outside the restricted pilot.
        if (!await HttpWriteAuthorization.LockStudentAsync(p, db, w, clock, ct)) return Results.Unauthorized();
        var row = await StudioPersonalStore.ReadStudent(db, w, member, student, id, ct);
        if (row is null) return Results.NotFound();
        var connection = (NpgsqlConnection)db.Database.GetDbConnection();
        var pg = (NpgsqlTransaction)tx.GetDbTransaction();
        try
        {
            await RestrictedTeacherClassWrite.LockClassAsync(connection, pg, w, row.ClassId, row.ClassKind, ct);
            await RestrictedTeacherClassWrite.RequireParticipantsAsync(connection, pg, w, row.ClassId,
                row.ClassKind, [member], ct);
        }
        catch (HubException e) when (e.Message == "ACCESS_DENIED") { return Results.NotFound(); }

        if (StudioDeliveryDocument.Read(row.Document) is not { } validated) return Unavailable();
        if (!StudioDeliveryDocument.TryNormalize(validated, input.Answers, input.Submit, out var answers, out var score))
            return Results.BadRequest(new { code = "invalid_answers" });
        if (!await StudioPersonalStore.LockAssignment(db, w, row, ct)) return Results.NotFound();
        var previous = await StudioPersonalStore.ReadAttempt(db, w, row, ct);
        var revision = previous?.Revision ?? 0;
        if (previous is { } same && same.LastOperationId == input.OperationId)
        {
            // Only exact last-operation retry is successful. A stale (or modified)
            // retry cannot perform a second write or change a finalized score.
            var matches = revision == input.ExpectedRevision + 1 && same.SubmittedAt.HasValue == input.Submit &&
                StudioDeliveryDocument.ReadAnswers(same.Answers).SequenceEqual(answers);
            return matches ? Results.Ok(same.View()) : Conflict("operation_conflict", revision);
        }
        if (previous?.SubmittedAt is not null) return Conflict("already_submitted", revision);
        if (revision != input.ExpectedRevision) return Conflict("revision_conflict", revision);
        if (revision >= StudioDeliveryDocument.MaximumRevision) return Conflict("revision_limit", revision);
        var attempt = await StudioPersonalStore.Save(db, w, row, previous, input, answers, score, Timestamp(clock), ct);
        await tx.CommitAsync(ct);
        return Results.Ok(attempt);
    }

    // A retry reads the same microsecond timestamp that PostgreSQL persisted.
    private static DateTimeOffset Timestamp(TimeProvider clock)
    {
        var ticks = clock.GetUtcNow().UtcTicks;
        return new DateTimeOffset(ticks - ticks % TimeSpan.TicksPerMicrosecond, TimeSpan.Zero);
    }

    private static bool ValidOffset(int? offset) => offset is null or >= 0 and <= StudioPersonalStore.MaxOffset;
    private static IResult Page<T>(List<T> rows, int offset)
    {
        int? nextOffset = rows.Count > StudioPersonalStore.PageSize && offset + StudioPersonalStore.PageSize <= StudioPersonalStore.MaxOffset
            ? offset + StudioPersonalStore.PageSize : null;
        return Results.Ok(new { items = rows.Take(StudioPersonalStore.PageSize).ToArray(), nextOffset });
    }
    private static bool StudentScope(ClaimsPrincipal p, out Guid workspace, out Guid member, out Guid student)
    {
        workspace = member = student = Guid.Empty;
        return p.FindFirstValue("role") == "student" &&
            Guid.TryParse(p.FindFirstValue("workspace_id"), out workspace) && workspace != Guid.Empty &&
            Guid.TryParse(p.FindFirstValue("membership_id"), out member) && member != Guid.Empty &&
            Guid.TryParse(p.FindFirstValue("sub"), out student) && student != Guid.Empty;
    }

    private static IResult BadRequest() => Results.BadRequest(new { code = "invalid_request" });
    private static IResult Unavailable() => Results.Conflict(new { code = "version_unavailable" });
    private static IResult Conflict(string code, int revision) => Results.Conflict(new { code, currentRevision = revision });
    private static IResult TooLarge() => Results.Json(new { code = "request_too_large" }, statusCode: 413);

    private static async Task<(T? Value, IResult? Error)> ReadBody<T>(HttpRequest http, CancellationToken ct) where T : class
    {
        if (http.ContentLength > BodyLimit) return (null, TooLarge());
        if (!http.HasJsonContentType()) return (null, Results.Json(new { code = "json_required" }, statusCode: 415));
        var buffer = new byte[BodyLimit + 1];
        try
        {
            var read = await http.Body.ReadAtLeastAsync(buffer, buffer.Length, false, ct);
            return read > BodyLimit ? (null, TooLarge()) : (JsonSerializer.Deserialize<T>(buffer.AsSpan(0, read), Input), null);
        }
        catch (JsonException) { return (null, BadRequest()); }
        catch (BadHttpRequestException e) when (e.StatusCode == 413) { return (null, TooLarge()); }
    }
}
