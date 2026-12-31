using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Studio;

// Teacher-only immutable receipts, keyed to one exact native draft revision.
// A published version already has an immutable source_draft_revision FK.
// No raw uploaded files, answer keys beyond native teacher document, or learner
// response / delivery payloads are added. Normal editor saves never copy receipts.
internal static class StudioCompositionProvenanceStore
{
    internal const int ReceiptLimit = 200;
    private static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web);
    internal sealed record Row(Guid LessonId, int DraftRevision, string DefinitionJson, string DefinitionSha256,
        string DocumentSha256, string PinsJson, Guid ReviewedByMembershipId, DateTimeOffset ReviewedAt)
    {
        internal IReadOnlyList<StudioCompositionPin> Pins() => JsonSerializer.Deserialize<StudioCompositionPin[]>(PinsJson, Wire)!;
        internal object Response(int? version) => new { LessonId, DraftRevision, version,
            definition=JsonSerializer.Deserialize<JsonElement>(DefinitionJson), DefinitionSha256, DocumentSha256,
            sourcePins=Pins(), ReviewedByMembershipId, ReviewedAt };
        internal bool Matches(StudioCompositionResult result) => DefinitionSha256 == result.DefinitionSha256 &&
            DocumentSha256 == result.DocumentSha256 && Pins().SequenceEqual(result.SourcePins);
        internal bool MatchesDocument(string document)
        {
            using var json=JsonDocument.Parse(document);
            return DocumentSha256 == StudioLessonDefinition.Hash(StudioDocument.CanonicalJson(json.RootElement));
        }
    }

    internal static Task<Row?> Read(PlatformDbContext db, StudioTeacher actor, Guid lesson, int revision, CancellationToken ct) =>
        db.Database.SqlQuery<Row>($"""
            SELECT r.lesson_id AS "LessonId", r.draft_revision AS "DraftRevision", r.definition::text AS "DefinitionJson",
                r.definition_sha256 AS "DefinitionSha256", r.document_sha256 AS "DocumentSha256", r.source_pins::text AS "PinsJson",
                r.reviewed_by_membership_id AS "ReviewedByMembershipId", r.reviewed_at AS "ReviewedAt"
            FROM platform."StudioCompositionProvenance" r JOIN platform."StudioLessons" l
                ON l.workspace_id=r.workspace_id AND l.id=r.lesson_id
            WHERE r.workspace_id={actor.Workspace} AND r.lesson_id={lesson} AND r.draft_revision={revision}
                AND ({actor.Owner} OR l.creator_membership_id={actor.Membership})
            """).SingleOrDefaultAsync(ct);

    internal static Task<int> Count(PlatformDbContext db, StudioTeacher actor, Guid lesson, CancellationToken ct) =>
        db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."StudioCompositionProvenance"
            WHERE workspace_id={actor.Workspace} AND lesson_id={lesson}
            """).SingleAsync(ct);

    internal static Task<int> Insert(PlatformDbContext db, StudioTeacher actor, Guid lesson, int revision,
        string definition, StudioCompositionResult result, DateTimeOffset now, CancellationToken ct)
    {
        var pins=JsonSerializer.Serialize(result.SourcePins,Wire);
        return db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."StudioCompositionProvenance" (workspace_id,lesson_id,draft_revision,definition,
                definition_sha256,document_sha256,source_pins,reviewed_by_membership_id,reviewed_at)
            VALUES ({actor.Workspace},{lesson},{revision},CAST({definition} AS jsonb),{result.DefinitionSha256},
                {result.DocumentSha256},CAST({pins} AS jsonb),{actor.Membership},{now})
            """,ct);
    }
}
