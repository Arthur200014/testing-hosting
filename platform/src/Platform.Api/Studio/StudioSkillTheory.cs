using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Studio;

internal sealed record StudioSkillTheoryRow(Guid Id, string Title, string Exam, string Subject, string Category,
    string Provider, string SourceId, string? SourceUrl, string ContentDigest, string TheoryJson, bool HasImportReceipt);
internal sealed record StudioSkillTheoryBlock(int BlockIndex, string Text, string BlockSha256, int Score = 0);
internal sealed record StudioSkillTheoryIndex(StudioSkillTheoryRow Source, IReadOnlyList<StudioSkillTheoryBlock> Blocks, int UnsupportedBlocks);

// Reuse existing PracticeSkill theory, not a second catalog or a claimed
// methodical approval. PracticeImport enforces stable identity and refuses
// conflicting skill content_digest; the schema has no numeric skill revision
// or independently reviewed-by flag. Exact stored content and block digests
// are therefore the pins. Explicit teacher selection/review remains mandatory.
internal static class StudioSkillTheory
{
    internal const int MaximumTheoryBytes = 256 * 1024;
    internal const int MaximumBlocks = 1024;
    internal const int MaximumResults = 20;

    internal static async Task<StudioSkillTheoryIndex?> Read(PlatformDbContext db, StudioTeacher actor,
        Guid skillId, string? expectedContentDigest, CancellationToken ct)
    {
        var digest = expectedContentDigest ?? "";
        // Bounded exact workspace lookup; no arbitrary URL, provider call,
        // cross-workspace search, file read or pupil data. Receipt existence
        // is provenance evidence for the provider, not a claim of per-skill review.
        var row = await db.Database.SqlQuery<StudioSkillTheoryRow>($"""
            SELECT k.id AS "Id",k.title AS "Title",k.exam AS "Exam",k.subject AS "Subject",k.category AS "Category",
              k.provider AS "Provider",k.source_id AS "SourceId",k.source_url AS "SourceUrl",k.content_digest AS "ContentDigest",
              k.theory::text AS "TheoryJson",EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" r
                WHERE r.workspace_id=k.workspace_id AND r.provider=k.provider) AS "HasImportReceipt"
            FROM platform."PracticeSkills" k WHERE k.workspace_id={actor.Workspace} AND k.id={skillId}
              AND ({digest}='' OR k.content_digest={digest}) AND k.subject='Математика'
              AND octet_length(k.theory::text)<={MaximumTheoryBytes}
            """).SingleOrDefaultAsync(ct);
        return row is null ? null : Create(actor.Workspace, row);
    }

    internal static StudioSkillTheoryIndex? Create(Guid workspace, StudioSkillTheoryRow row)
    {
        if (workspace == Guid.Empty || row.Id == Guid.Empty || row.Subject != "Математика" || !row.HasImportReceipt ||
            row.Provider.Length is < 1 or > 100 || row.SourceId.Length is < 1 or > 300 ||
            string.IsNullOrWhiteSpace(row.Provider) || string.IsNullOrWhiteSpace(row.SourceId) ||
            row.Provider.Any(char.IsControl) || row.SourceId.Any(char.IsControl) ||
            !IsDigest(row.ContentDigest)) return null;
        // Source-converted skills need an existing recorded HTTPS provenance.
        // Explicit TAS-authored skills may omit it. No URL is fetched.
        if (row.SourceUrl is { } source && (!Uri.TryCreate(source, UriKind.Absolute, out var u) ||
            u.Scheme != Uri.UriSchemeHttps || u.UserInfo.Length != 0)) return null;
        if (row.SourceUrl is null && row.Provider != "tas-original") return null;
        if (PracticeImport.StableId(workspace, row.Provider, "skill", row.SourceId) != row.Id ||
            System.Text.Encoding.UTF8.GetByteCount(row.TheoryJson) > MaximumTheoryBytes) return null;
        try
        {
            using var json = JsonDocument.Parse(row.TheoryJson, new JsonDocumentOptions { MaxDepth = 8 });
            var theory = json.RootElement;
            if (theory.ValueKind != JsonValueKind.Array || theory.GetArrayLength() is < 1 or > MaximumBlocks) return null;
            var blocks = new List<StudioSkillTheoryBlock>(); int unsupported = 0, index = 0;
            foreach (var block in theory.EnumerateArray())
            {
                // No flattening or guessing mathematical/image blocks. Report
                // omission and demand explicit review of each selected text fragment.
                if (block.ValueKind == JsonValueKind.Object && block.TryGetProperty("type", out var type) && type.ValueEquals("text") &&
                    block.TryGetProperty("text", out var text) && text.ValueKind == JsonValueKind.String &&
                    !block.EnumerateObject().Any(p => p.Name is not ("type" or "text") && p.Value.ValueKind != JsonValueKind.Null) &&
                    text.GetString() is { } value && StudioLessonDefinition.SafeTheory(value))
                {
                    blocks.Add(new(index, value, StudioLessonDefinition.Hash(StudioDocument.CanonicalPracticeBankJson(block))));
                }
                else unsupported++;
                index++;
            }
            return blocks.Count == 0 ? null : new(row, blocks, unsupported);
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or ArgumentException) { return null; }
    }

    internal static bool IsDigest(string value) => value.Length == 64 && value.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f');

    internal static IReadOnlyList<StudioSkillTheoryBlock> Search(StudioSkillTheoryIndex index, string query, int offset)
    {
        if (query.Length > 200 || offset is < 0 or >= MaximumBlocks) return [];
        var tokens = StudioPrivateSource.Tokens(query);
        if (tokens.Count == 0) return string.IsNullOrWhiteSpace(query)
            ? index.Blocks.Skip(offset).Take(MaximumResults).ToArray() : [];
        return index.Blocks.Select(block => block with { Score = StudioPrivateSource.Tokens(block.Text).Count(tokens.Contains) })
            .Where(x => x.Score > 0).OrderByDescending(x => x.Score).ThenBy(x => x.BlockIndex)
            .Skip(offset).Take(MaximumResults).ToArray();
    }
}
