using System.Text.Json;
using System.Text.Json.Serialization;
using TestingHosting.Platform.Studio.Mechanics;

namespace TestingHosting.Platform.Studio;

internal sealed record StudioBridgeConfig(string Title, string Statement, StudioBridgeClaim[] Claims,
    StudioBridgeReason[] Reasons, string[] GivenIds, string[] GoalIds);
internal sealed record StudioBridgeRubric(StudioBridgeRule[] Rules, string Explanation);

// The student publication only identifies the exercise and public card bounds.
// A scoped, authorized game read exposes the current deck and justified steps.
internal static partial class StudioDocument
{
    private static readonly JsonSerializerOptions BridgeJson = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = false,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        RespectRequiredConstructorParameters = true,
        AllowDuplicateProperties = false,
        MaxDepth = 8
    };

    internal static StudioProofBridgeDefinition? ReadBridgeDefinition(JsonElement block)
    {
        if (block.ValueKind != JsonValueKind.Object || !block.TryGetProperty("type", out var type) ||
            type.ValueKind != JsonValueKind.String || !type.ValueEquals("proof-bridge") ||
            !block.TryGetProperty("version", out var version) || version.ValueKind != JsonValueKind.Number ||
            !version.TryGetInt32(out var v) || v != 1 || !block.TryGetProperty("config", out var config) ||
            !block.TryGetProperty("rubric", out var rubric)) return null;
        try
        {
            var c = config.Deserialize<StudioBridgeConfig>(BridgeJson);
            var r = rubric.Deserialize<StudioBridgeRubric>(BridgeJson);
            if (c is null || r is null) return null;
            return new(v, c.Title, c.Statement, c.Claims, c.Reasons, c.GivenIds, c.GoalIds, r.Rules, r.Explanation);
        }
        catch (JsonException) { return null; }
        catch (InvalidOperationException) { return null; }
    }

    private static StudioDocumentIssue? ValidateProofBridge(JsonElement block, string path)
    {
        if ((Shape(block.GetProperty("config"), path + ".config",
             ["title", "statement", "claims", "reasons", "givenIds", "goalIds"]) ??
             Shape(block.GetProperty("rubric"), path + ".rubric", ["rules", "explanation"])) is { } malformed)
            return malformed;
        if (ReadBridgeDefinition(block) is not { } definition)
            return Issue("invalid_bridge_definition", path);
        var issue = StudioProofBridge.Validate(definition);
        return issue is null ? null : Issue(issue, path);
    }
}
