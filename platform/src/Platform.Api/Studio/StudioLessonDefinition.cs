using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace TestingHosting.Platform.Studio;

internal sealed record StudioCompositionStep(string Id, int Minutes, string Kind, JsonElement Content);
internal sealed record StudioCompositionPlan(string Title, int Minutes, IReadOnlyList<StudioCompositionStep> Steps, string DefinitionSha256);
internal sealed record StudioCompositionPin(string StepId, string Kind, Guid SourceId, int? Revision, string Sha256, int? ChunkIndex = null, string? Grading = null, int? BlockIndex = null, string? BlockSha256 = null, string? ContentType = null, string? ExtractionVersion = null, string? TranscriptSha256 = null, int? DeclaredPages = null, string? ReviewStatus = null);
internal sealed record StudioCompositionFragment(JsonElement Document, StudioCompositionPin Pin);
internal sealed record StudioCompositionResult(JsonElement Document, string DefinitionSha256, string DocumentSha256, int Minutes, IReadOnlyList<StudioCompositionPin> SourcePins);

// Model-free plan compiler. Its output is the existing teacher Studio v1 document,
// never a new executable format. External references are resolved by the authenticated
// endpoint, not by accepting a client-supplied external document, rubric or owner.
// An explicit local authored native-game block is validated as the native teacher schema.
internal static class StudioLessonDefinition
{
    internal const int MaximumInputBytes = 32 * 1024;
    internal const int MaximumSteps = 16;
    internal const string PdfTranscriptKind="teacher-pdf-transcript";
    internal const string PdfTranscriptStatus="teacher-transcript-unverified";
    internal const int MaximumPdfTranscriptCharacters=8000;
    internal const int MaximumPdfDeclaredPages=8;
    internal const int MaximumPdfSources=2;
    private static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web);
    internal static string Hash(string text) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(text)));
    internal static bool Shape(JsonElement element, params string[] fields) => element.ValueKind == JsonValueKind.Object &&
        element.EnumerateObject().Select(p => p.Name).Order(StringComparer.Ordinal).SequenceEqual(fields.Order(StringComparer.Ordinal), StringComparer.Ordinal);
    internal static bool Integer(JsonElement element, int min, int max, out int value)
    {
        value = 0;
        return element.ValueKind == JsonValueKind.Number && element.TryGetInt32(out value) && value >= min && value <= max;
    }
    internal static bool GuidField(JsonElement element, out Guid value)
    {
        value = Guid.Empty;
        return element.ValueKind == JsonValueKind.String && element.TryGetGuid(out value) && value != Guid.Empty;
    }
    internal static bool Digest(JsonElement element) => element.ValueKind == JsonValueKind.String &&
        element.GetString() is { Length: 64 } digest && digest.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f');
    private static bool StepId(JsonElement e) => e.ValueKind == JsonValueKind.String && e.GetString() is { Length: >= 1 and <= 48 } id &&
        char.IsAsciiLetterOrDigit(id[0]) && id.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_');
    internal static JsonElement Theory(string text, string title = "Урок") => JsonSerializer.SerializeToElement(new
    {
        schemaVersion = 1, title, pages = new[] { new { id = "page", blocks = new[] { new { id = "theory", type = "theory", version = 1, config = new { text } } } } }
    }, Wire);
    internal static bool SafeTheory(string text) => !text.EnumerateRunes().Any(r =>
        Rune.GetUnicodeCategory(r) is System.Globalization.UnicodeCategory.Format or System.Globalization.UnicodeCategory.Surrogate)
        && StudioDocument.Validate(Theory(text)).Count == 0;

    internal static bool TryRead(ReadOnlyMemory<byte> bytes, out StudioCompositionPlan? plan, out string? issue)
    {
        plan = null; issue = "invalid_lesson_definition";
        if (bytes.Length is < 1 or > MaximumInputBytes) return false;
        try
        {
            using var json = JsonDocument.Parse(bytes, new JsonDocumentOptions { MaxDepth = 12 });
            var root = json.RootElement;
            if (!Shape(root, "schemaVersion", "title", "minutes", "steps") ||
                !Integer(root.GetProperty("schemaVersion"), 1, 1, out _) ||
                root.GetProperty("title").ValueKind != JsonValueKind.String ||
                root.GetProperty("title").GetString() is not { } title ||
                !Integer(root.GetProperty("minutes"), 1, 240, out var minutes) ||
                StudioDocument.Validate(Theory("Проверка", title)).Count != 0) return false;
            var rows = root.GetProperty("steps");
            if (rows.ValueKind != JsonValueKind.Array || rows.GetArrayLength() is < 1 or > MaximumSteps) return false;
            var steps = new List<StudioCompositionStep>();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            var pdfSources=new HashSet<(Guid Id,int Revision,string Sha)>();
            foreach (var row in rows.EnumerateArray())
            {
                if (row.ValueKind != JsonValueKind.Object || !row.TryGetProperty("id", out var rawId) || !StepId(rawId) ||
                    !seen.Add(rawId.GetString()!) || !row.TryGetProperty("minutes", out var duration) ||
                    !Integer(duration, 1, 240, out var stepMinutes) || !row.TryGetProperty("kind", out var k) ||
                    k.ValueKind != JsonValueKind.String) return false;
                string? kind = k.GetString();
                switch (kind)
                {
                    case "theory" when Shape(row, "id", "minutes", "kind", "text") &&
                        row.GetProperty("text").ValueKind == JsonValueKind.String &&
                        row.GetProperty("text").GetString() is { } text && SafeTheory(text): break;
                    case "template" when Shape(row, "id", "minutes", "kind", "spec") &&
                        StudioGenerationTemplate.TryNormalizeRequest(Encoding.UTF8.GetBytes(row.GetProperty("spec").GetRawText()), out _, out _, out _): break;
                    case "native-game" when StudioNativeGameStage.ValidAuthoredStep(row): break;
                    case "native-game-version" when StudioNativeGameStage.ValidPublishedStep(row): break;
                    case "practice-task" when Shape(row, "id", "minutes", "kind", "taskId", "revision") &&
                        GuidField(row.GetProperty("taskId"), out _) && Integer(row.GetProperty("revision"), 1, int.MaxValue, out _): break;
                    case "studio-version" when Shape(row, "id", "minutes", "kind", "lessonId", "version") &&
                        GuidField(row.GetProperty("lessonId"), out _) && Integer(row.GetProperty("version"), 1, StudioLessonStore.VersionLimit, out _): break;
                    case "skill-theory" when Shape(row, "id", "minutes", "kind", "skillId", "contentDigest", "blockIndex", "blockSha256") &&
                        GuidField(row.GetProperty("skillId"), out _) && Digest(row.GetProperty("contentDigest")) &&
                        Integer(row.GetProperty("blockIndex"), 0, StudioSkillTheory.MaximumBlocks - 1, out _) && Digest(row.GetProperty("blockSha256")): break;
                    case PdfTranscriptKind when Shape(row,"id","minutes","kind","materialId","revision","fileSha256","text","transcriptSha256","declaredPages") &&
                        GuidField(row.GetProperty("materialId"),out var pdfId) && Integer(row.GetProperty("revision"),1,int.MaxValue,out var pdfRevision) &&
                        Digest(row.GetProperty("fileSha256")) && Digest(row.GetProperty("transcriptSha256")) &&
                        Integer(row.GetProperty("declaredPages"),1,MaximumPdfDeclaredPages,out _) &&
                        row.GetProperty("text").ValueKind==JsonValueKind.String && row.GetProperty("text").GetString() is {Length:<=MaximumPdfTranscriptCharacters} transcript &&
                        SafeTheory(transcript) && Hash(transcript)==row.GetProperty("transcriptSha256").GetString():
                        pdfSources.Add((pdfId,pdfRevision,row.GetProperty("fileSha256").GetString()!));
                        if(pdfSources.Count>MaximumPdfSources)return false;
                        break;
                    case "private-source" when Shape(row, "id", "minutes", "kind", "materialId", "revision", "fileSha256", "chunkIndex") &&
                        GuidField(row.GetProperty("materialId"), out _) && Integer(row.GetProperty("revision"), 1, int.MaxValue, out _) &&
                        Digest(row.GetProperty("fileSha256")) && Integer(row.GetProperty("chunkIndex"), 0, StudioPrivateSource.MaximumChunks - 1, out _): break;
                    default: return false;
                }
                steps.Add(new(rawId.GetString()!, stepMinutes, kind!, row.Clone()));
            }
            if (steps.Sum(x => x.Minutes) != minutes) return false;
            // Canonical document math uses finite numbers. Only bounded typed fields
            // and existing admitted template specs reach this canonicalization.
            plan = new(title, minutes, steps, Hash(StudioDocument.CanonicalJson(root)));
            issue = null; return true;
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or ArgumentException or FormatException) { return false; }
    }

    // The delegate must be backed by a workspace-authorized, exact version
    // resolver. The result remains teacher-only and is never published here.
    internal static async Task<(StudioCompositionResult? Result, string? Issue)> CompileAsync(StudioCompositionPlan plan,
        Func<StudioCompositionStep, CancellationToken, Task<StudioCompositionFragment?>> resolve, CancellationToken ct)
    {
        var pages = new List<object>(); var pins = new List<StudioCompositionPin>(); var blockCounter = 0;
        try
        {
            foreach (var step in plan.Steps)
            {
                ct.ThrowIfCancellationRequested();
                JsonElement fragment;
                if (step.Kind == "theory") fragment = Theory(step.Content.GetProperty("text").GetString()!);
                else if (step.Kind == "template")
                {
                    if (!StudioGenerationTemplate.TryGenerate(Encoding.UTF8.GetBytes(step.Content.GetProperty("spec").GetRawText()), out var generated, out _))
                        return (null, "invalid_template");
                    fragment = generated!.Document;
                }
                else if (step.Kind == "native-game")
                {
                    if (StudioNativeGameStage.AuthoredFragment(step) is not { } native) return (null, "invalid_native_game");
                    fragment = native;
                }
                else
                {
                    var found = await resolve(step, ct);
                    if (found is null) return (null, "source_unavailable");
                    if (step.Kind == "native-game-version" ? !StudioNativeGameStage.MatchesResolved(step, found) : !PinMatches(step, found.Pin))
                        return (null, "source_unavailable");

                    // Defense in depth: no resolver may replace the explicit
                    // teacher-submitted transcript by guessed/extracted text.
                    if(step.Kind==PdfTranscriptKind&&StudioDocument.CanonicalJson(found.Document)!=
                        StudioDocument.CanonicalJson(Theory(step.Content.GetProperty("text").GetString()!)))return (null,"invalid_fragment");
                    pins.Add(found.Pin); fragment = found.Document;
                }
                if (StudioDocument.Validate(fragment).Count != 0) return (null, "invalid_fragment");
                foreach (var page in fragment.GetProperty("pages").EnumerateArray())
                {
                    if (pages.Count >= 16) return (null, "composition_limit");
                    var blocks = new List<object>();
                    foreach (var block in page.GetProperty("blocks").EnumerateArray())
                    {
                        if (++blockCounter > 128) return (null, "composition_limit");
                        if (block.GetProperty("type").ValueEquals("media")) return (null, "unsupported_media");
                        if (step.Kind is "practice-task" or "private-source" or "skill-theory" or PdfTranscriptKind && !block.GetProperty("type").ValueEquals("theory"))
                            return (null, "invalid_fragment");
                        // Remap only the global page/block IDs. Intrinsic geometry,
                        // matching and proof identifiers are local to their block.
                        var values = block.EnumerateObject().ToDictionary(p => p.Name, p => (object?)p.Value.Clone(), StringComparer.Ordinal);
                        values["id"] = $"block-{blockCounter}";
                        blocks.Add(values);
                    }
                    pages.Add(new { id = $"page-{pages.Count + 1}", blocks });
                }
            }
            var output = JsonSerializer.SerializeToElement(new { schemaVersion = 1, title = plan.Title, pages }, Wire);
            if (StudioDocument.Validate(output).Count != 0) return (null, "invalid_composition");
            return (new(output, plan.DefinitionSha256, Hash(StudioDocument.CanonicalJson(output)), plan.Minutes, pins), null);
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or ArgumentException or FormatException)
        {
            return (null, "invalid_composition");
        }
    }

    private static bool PinMatches(StudioCompositionStep step, StudioCompositionPin pin)
    {
        if (pin.StepId != step.Id || pin.Kind != step.Kind) return false;
        // The only assertion about a PDF transcript is that this exact text was
        // supplied/reviewed by a teacher and this exact source PDF was available.
        // Never allow a resolver or client to claim verified automatic extraction.
        if(step.Kind==PdfTranscriptKind)return pin.SourceId==step.Content.GetProperty("materialId").GetGuid() &&
            pin.Revision==step.Content.GetProperty("revision").GetInt32() && pin.Sha256==step.Content.GetProperty("fileSha256").GetString() &&
            pin.ContentType=="application/pdf"&&pin.ExtractionVersion is null&&pin.ChunkIndex is null&&
            pin.BlockIndex is null&&pin.BlockSha256 is null&&pin.Grading is null&&pin.ReviewStatus==PdfTranscriptStatus&&
            pin.TranscriptSha256==step.Content.GetProperty("transcriptSha256").GetString()&&pin.DeclaredPages==step.Content.GetProperty("declaredPages").GetInt32();
        if(pin.TranscriptSha256 is not null||pin.DeclaredPages is not null||pin.ReviewStatus is not null)return false;
        if(pin.ContentType is not null||pin.ExtractionVersion is not null)return false;
        if (step.Kind == "skill-theory") return pin.SourceId == step.Content.GetProperty("skillId").GetGuid() &&
            pin.Revision is null && pin.ChunkIndex is null && pin.Sha256 == step.Content.GetProperty("contentDigest").GetString() &&
            pin.BlockIndex == step.Content.GetProperty("blockIndex").GetInt32() && pin.BlockSha256 == step.Content.GetProperty("blockSha256").GetString();
        if (pin.BlockIndex is not null || pin.BlockSha256 is not null) return false;
        var field = step.Kind switch { "practice-task" => "taskId", "studio-version" => "lessonId", "private-source" => "materialId", _ => "" };
        if (field == "" || step.Content.GetProperty(field).GetGuid() != pin.SourceId ||
            step.Content.GetProperty(step.Kind == "studio-version" ? "version" : "revision").GetInt32() != pin.Revision ||
            pin.Sha256.Length != 64 || !pin.Sha256.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f')) return false;
        return step.Kind == "private-source" ? pin.Sha256 == step.Content.GetProperty("fileSha256").GetString() &&
            pin.ChunkIndex == step.Content.GetProperty("chunkIndex").GetInt32() : pin.ChunkIndex is null;
    }
}
