using System.Text.Json;
using System.Text.Json.Serialization;
using TestingHosting.Platform.Studio.Mechanics;

namespace TestingHosting.Platform.Studio;

internal sealed record StudioDetectiveConfig(string Title, StudioDetectiveCase[] Cases);
internal sealed record StudioDetectiveRubrics(StudioDetectiveRubric[] Cases);

// Exact, additive Studio document v1 admission. Future repair prompts and
// all rubrics remain private; the student receives only title and case count.
internal static partial class StudioDocument
{
    private static readonly JsonSerializerOptions DetectiveJson = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = false,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        RespectRequiredConstructorParameters = true,
        AllowDuplicateProperties = false,
        MaxDepth = 8
    };

    internal static StudioDetectiveDefinition? ReadDetectiveDefinition(JsonElement block)
    {
        if (block.ValueKind != JsonValueKind.Object || !block.TryGetProperty("type", out var type) ||
            type.ValueKind != JsonValueKind.String || !type.ValueEquals("error-detective") || !block.TryGetProperty("version", out var version) ||
            version.ValueKind != JsonValueKind.Number || !version.TryGetInt32(out var v) || v != 1 || !block.TryGetProperty("config", out var config) ||
            !block.TryGetProperty("rubric", out var rubric)) return null;
        try
        {
            var c = config.Deserialize<StudioDetectiveConfig>(DetectiveJson);
            var r = rubric.Deserialize<StudioDetectiveRubrics>(DetectiveJson);
            if (c is null || r is null) return null;
            return new(v, c.Title, c.Cases, r.Cases);
        }
        catch (JsonException) { return null; }
        catch (InvalidOperationException) { return null; }
    }

    private static StudioDocumentIssue? ValidateDetective(JsonElement block, string path)
    {
        if ((Shape(block.GetProperty("config"), path + ".config", ["title", "cases"]) ??
            Shape(block.GetProperty("rubric"), path + ".rubric", ["cases"])) is { } malformed)
            return malformed;
        if (ReadDetectiveDefinition(block) is not { } definition)
            return Issue("invalid_detective_definition", path);
        var issue = StudioErrorDetective.Validate(definition);
        return issue is null ? null : Issue(issue, path);
    }
}
