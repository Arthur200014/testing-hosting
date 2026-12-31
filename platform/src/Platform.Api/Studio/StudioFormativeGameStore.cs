using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Studio;

internal enum StudioGameAppend { Invalid, Retry, Append, Conflict }
internal sealed record StudioFormativeProgress(StudioMazeCommand[] Commands, StudioMazeState State);

internal static class StudioFormativeGameStore
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = false,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        MaxDepth = 8, AllowDuplicateProperties = false
    };
    internal sealed record Stored(int Revision, string Commands)
    {
        internal StudioMazeCommand[]? Read() => Read<StudioMazeCommand>();

        internal TCommand[]? Read<TCommand>() where TCommand : class
        {
            try
            {
                var items = JsonSerializer.Deserialize<TCommand[]>(Commands, Json);
                return items is { Length: > 0 and <= StudioGameRegistry.MaximumMoves } &&
                    items.Length == Revision && items.All(x => x is not null) ? items : null;
            }
            catch (JsonException) { return null; }
        }
    }

    // The full bounded prefix gives an exact retry even after a lost response.
    // A caller cannot erase an incorrect move, fork, append two, or replay a
    // changed UUID. Only the server's canonical reducer computes the result.
    internal static StudioGameAppend Classify(StudioMazeCommand[] persisted, StudioMazeCommand?[] submitted)
        => Classify(persisted, submitted, command => command.OperationId, (left, right) => left == right);

    internal static StudioGameAppend Classify<TCommand>(TCommand[] persisted, TCommand?[] submitted,
        Func<TCommand, Guid> operation, Func<TCommand, TCommand, bool> equal) where TCommand : class
    {
        if (submitted.Length > StudioGameRegistry.MaximumMoves || submitted.Any(c => c is null || operation(c) == Guid.Empty) ||
            submitted.Select(c => operation(c!)).Distinct().Count() != submitted.Length) return StudioGameAppend.Invalid;
        if (submitted.Length == 0) return StudioGameAppend.Invalid;
        if (submitted.Length < persisted.Length) return StudioGameAppend.Conflict;
        for (var i = 0; i < persisted.Length; i++)
            if (!equal(persisted[i], submitted[i]!)) return StudioGameAppend.Conflict;
        if (submitted.Length == persisted.Length) return StudioGameAppend.Retry;
        return submitted.Length == persisted.Length + 1 ? StudioGameAppend.Append : StudioGameAppend.Conflict;
    }

    internal static Task<Stored?> Read(PlatformDbContext db, Guid w, StudioPersonalStore.AssignmentRow a,
        string blockId, CancellationToken ct) => db.Database.SqlQuery<Stored>($"""
            SELECT revision AS "Revision", commands::text AS "Commands"
            FROM platform."StudioFormativeGames" WHERE workspace_id={w} AND assignment_id={a.Id}
              AND recipient_membership_id={a.RecipientMembershipId} AND recipient_student_id={a.RecipientStudentId}
              AND studio_lesson_id={a.StudioLessonId} AND published_version={a.Version} AND block_id={blockId}
            """).SingleOrDefaultAsync(ct);

    internal static async Task Save<TCommand>(PlatformDbContext db, Guid w, StudioPersonalStore.AssignmentRow a,
        string blockId, TCommand[] commands, Stored? previous, DateTimeOffset now, CancellationToken ct) where TCommand : class
    {
        var payload = JsonSerializer.Serialize(commands, Json);
        var written = previous is null
            ? await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."StudioFormativeGames" (workspace_id, assignment_id, recipient_membership_id,
                    recipient_student_id, studio_lesson_id, published_version, block_id, revision, commands, created_at, updated_at)
                VALUES ({w}, {a.Id}, {a.RecipientMembershipId}, {a.RecipientStudentId}, {a.StudioLessonId}, {a.Version},
                    {blockId}, {commands.Length}, CAST({payload} AS jsonb), {now}, {now})
                """, ct)
            : await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."StudioFormativeGames" SET revision={commands.Length}, commands=CAST({payload} AS jsonb), updated_at={now}
                WHERE workspace_id={w} AND assignment_id={a.Id} AND block_id={blockId} AND revision={previous.Revision}
                  AND recipient_membership_id={a.RecipientMembershipId} AND recipient_student_id={a.RecipientStudentId}
                  AND studio_lesson_id={a.StudioLessonId} AND published_version={a.Version}
                """, ct);
        if (written != 1) throw new InvalidOperationException("Formative game did not commit a single revision.");
    }
}
