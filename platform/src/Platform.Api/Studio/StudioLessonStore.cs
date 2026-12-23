using System.Security.Claims;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Studio;

internal readonly record struct StudioTeacher(Guid Workspace, Guid Membership, bool Owner)
{
    internal static StudioTeacher? FromClaims(ClaimsPrincipal p) =>
        Guid.TryParse(p.FindFirstValue("workspace_id"), out var workspace) && workspace != Guid.Empty &&
        Guid.TryParse(p.FindFirstValue("membership_id"), out var membership) && membership != Guid.Empty &&
        p.FindFirstValue("workspace_role") is "owner" or "teacher"
            ? new(workspace, membership, p.FindFirstValue("workspace_role") == "owner") : null;
}

internal sealed record StudioLessonSummary(Guid Id, string Title, int DraftRevision, int? LatestVersion,
    DateTimeOffset UpdatedAt);
internal sealed record StudioLessonDetail(Guid Id, string Title, int DraftRevision, int? LatestVersion,
    DateTimeOffset UpdatedAt, JsonElement Document);
internal sealed record StudioLessonVersion(Guid Id, int Version, int SourceDraftRevision,
    DateTimeOffset PublishedAt, JsonElement Document);

// Standalone workspace-scoped storage, with no writes to the older teaching material
// catalog, interactive journal, or results. Only endpoints with a locked teacher
// identity call the mutating methods, inside a DB transaction.
internal static class StudioLessonStore
{
    internal const int LessonLimit = 100;
    internal const int VersionLimit = 40;
    internal sealed record DraftRow(Guid Id, string Title, int DraftRevision, int? LatestVersion,
        DateTimeOffset UpdatedAt, string Json)
    {
        internal StudioLessonDetail ToDetail() => new(Id, Title, DraftRevision, LatestVersion,
            UpdatedAt, JsonSerializer.Deserialize<JsonElement>(Json));
    }
    internal sealed record VersionRow(Guid Id, int Version, int SourceDraftRevision, DateTimeOffset PublishedAt,
        string Json)
    {
        internal StudioLessonVersion ToVersion() => new(Id, Version, SourceDraftRevision, PublishedAt,
            JsonSerializer.Deserialize<JsonElement>(Json));
    }

    internal static Task<List<StudioLessonSummary>> List(PlatformDbContext db, StudioTeacher actor, CancellationToken ct) =>
        db.Database.SqlQuery<StudioLessonSummary>($"""
            SELECT id AS "Id", title AS "Title", draft_revision AS "DraftRevision",
                   latest_version AS "LatestVersion", updated_at AS "UpdatedAt"
            FROM platform."StudioLessons"
            WHERE workspace_id={actor.Workspace} AND ({actor.Owner} OR creator_membership_id={actor.Membership})
            ORDER BY updated_at DESC, id LIMIT {LessonLimit}
            """).ToListAsync(ct);

    internal static async Task<DraftRow?> Read(PlatformDbContext db, StudioTeacher actor, Guid id, bool lockRow,
        CancellationToken ct)
    {
        // EF may wrap queries for SingleOrDefaultAsync. Materialize the at-most-one
        // row query directly to retain PostgreSQL's FOR UPDATE semantics.
        var query = lockRow ? db.Database.SqlQuery<DraftRow>($"""
            SELECT id AS "Id", title AS "Title", draft_revision AS "DraftRevision",
                   latest_version AS "LatestVersion", updated_at AS "UpdatedAt", draft_document::text AS "Json"
            FROM platform."StudioLessons"
            WHERE workspace_id={actor.Workspace} AND id={id}
              AND ({actor.Owner} OR creator_membership_id={actor.Membership}) FOR UPDATE
            """) : db.Database.SqlQuery<DraftRow>($"""
            SELECT id AS "Id", title AS "Title", draft_revision AS "DraftRevision",
                   latest_version AS "LatestVersion", updated_at AS "UpdatedAt", draft_document::text AS "Json"
            FROM platform."StudioLessons"
            WHERE workspace_id={actor.Workspace} AND id={id}
              AND ({actor.Owner} OR creator_membership_id={actor.Membership})
            """);
        return (await query.ToListAsync(ct)).SingleOrDefault();
    }

    internal static Task LockWorkspaceCreate(PlatformDbContext db, StudioTeacher actor, CancellationToken ct)
    {
        var key = "tas-studio:create:" + actor.Workspace.ToString("D");
        return db.Database.ExecuteSqlInterpolatedAsync($"""
            SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))
            """, ct);
    }

    internal static Task<int> Count(PlatformDbContext db, StudioTeacher actor, CancellationToken ct) =>
        db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."StudioLessons" WHERE workspace_id={actor.Workspace}
            """).SingleAsync(ct);

    internal static Task<int> Insert(PlatformDbContext db, StudioTeacher actor, Guid id, string title,
        string document, DateTimeOffset now, CancellationToken ct) => db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."StudioLessons" (workspace_id, id, creator_membership_id, title,
                draft_revision, draft_document, updated_at)
            VALUES ({actor.Workspace}, {id}, {actor.Membership}, {title}, 1, CAST({document} AS jsonb), {now})
            ON CONFLICT (workspace_id, id) DO NOTHING
            """, ct);

    internal static Task<bool> IsSame(PlatformDbContext db, StudioTeacher actor, Guid id,
        string doc, CancellationToken ct) => db.Database.SqlQuery<bool>($"""
            SELECT draft_document=CAST({doc} AS jsonb) AS "Value" FROM platform."StudioLessons"
            WHERE workspace_id={actor.Workspace} AND id={id}
              AND ({actor.Owner} OR creator_membership_id={actor.Membership})
            """).SingleAsync(ct);

    internal static Task<int> Update(PlatformDbContext db, StudioTeacher actor, Guid id, int expected,
        string title, string document, DateTimeOffset now, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."StudioLessons"
            SET title={title}, draft_document=CAST({document} AS jsonb), draft_revision=draft_revision+1, updated_at={now}
            WHERE workspace_id={actor.Workspace} AND id={id} AND draft_revision={expected}
              AND ({actor.Owner} OR creator_membership_id={actor.Membership})
            """, ct);

    internal static Task<VersionRow?> ReadVersion(PlatformDbContext db, StudioTeacher actor, Guid id, int version,
        CancellationToken ct) => db.Database.SqlQuery<VersionRow>($"""
            SELECT d.id AS "Id", v.version AS "Version", v.source_draft_revision AS "SourceDraftRevision",
                   v.published_at AS "PublishedAt", v.document::text AS "Json"
            FROM platform."StudioLessons" d JOIN platform."StudioLessonVersions" v
              ON v.workspace_id=d.workspace_id AND v.lesson_id=d.id
            WHERE d.workspace_id={actor.Workspace} AND d.id={id} AND v.version={version}
              AND ({actor.Owner} OR d.creator_membership_id={actor.Membership})
            """).SingleOrDefaultAsync(ct);

    internal static Task<VersionRow?> ReadPublishedDraft(PlatformDbContext db, StudioTeacher actor, Guid id,
        int revision, CancellationToken ct) => db.Database.SqlQuery<VersionRow>($"""
            SELECT d.id AS "Id", v.version AS "Version", v.source_draft_revision AS "SourceDraftRevision",
                   v.published_at AS "PublishedAt", v.document::text AS "Json"
            FROM platform."StudioLessons" d JOIN platform."StudioLessonVersions" v
              ON v.workspace_id=d.workspace_id AND v.lesson_id=d.id
            WHERE d.workspace_id={actor.Workspace} AND d.id={id} AND v.source_draft_revision={revision}
              AND ({actor.Owner} OR d.creator_membership_id={actor.Membership})
            """).SingleOrDefaultAsync(ct);

    internal static async Task<VersionRow> Publish(PlatformDbContext db, StudioTeacher actor, DraftRow draft,
        DateTimeOffset now, CancellationToken ct)
    {
        var version = (draft.LatestVersion ?? 0) + 1;
        var inserted = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."StudioLessonVersions" (workspace_id, lesson_id, version, source_draft_revision,
                document, publisher_membership_id, published_at)
            SELECT workspace_id, id, {version}, draft_revision, draft_document, {actor.Membership}, {now}
            FROM platform."StudioLessons"
            WHERE workspace_id={actor.Workspace} AND id={draft.Id} AND draft_revision={draft.DraftRevision}
              AND ({actor.Owner} OR creator_membership_id={actor.Membership})
            """, ct);
        var linked = await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."StudioLessons" SET latest_version={version}, updated_at={now}
            WHERE workspace_id={actor.Workspace} AND id={draft.Id} AND draft_revision={draft.DraftRevision}
              AND ({actor.Owner} OR creator_membership_id={actor.Membership})
            """, ct);
        if (inserted != 1 || linked != 1) throw new InvalidOperationException("Studio publish did not commit a single version.");
        return new(draft.Id, version, draft.DraftRevision, now, draft.Json);
    }
}
