using System.Text.Json;
using System.Text.Json.Serialization;
using TestingHosting.Platform.Studio.Mechanics;

namespace TestingHosting.Platform.Studio;

internal sealed record StudioSortConfig(string Title, string Instruction, string Mode,
    StudioSortBucket[] Buckets, StudioSortCard[] Cards);
internal sealed record StudioSortRubric(StudioSortRule[] Rules, string Explanation);

internal static partial class StudioDocument
{
    private static readonly JsonSerializerOptions SortJson = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = false,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        RespectRequiredConstructorParameters = true,
        AllowDuplicateProperties = false,
        MaxDepth = 8
    };

    internal static StudioMathSortDefinition? ReadSortDefinition(JsonElement block)
    {
        if (block.ValueKind != JsonValueKind.Object || !block.TryGetProperty("type", out var type) ||
            type.ValueKind != JsonValueKind.String || !type.ValueEquals("math-sort") ||
            !block.TryGetProperty("version", out var version) || version.ValueKind != JsonValueKind.Number ||
            !version.TryGetInt32(out var v) || v != 1 || !block.TryGetProperty("config", out var config) ||
            !block.TryGetProperty("rubric", out var rubric)) return null;
        try
        {
            var c = config.Deserialize<StudioSortConfig>(SortJson);
            var r = rubric.Deserialize<StudioSortRubric>(SortJson);
            return c is null || r is null ? null : new(v,c.Title,c.Instruction,c.Mode,c.Buckets,c.Cards,r.Rules,r.Explanation);
        }
        catch (JsonException) { return null; }
        catch (InvalidOperationException) { return null; }
    }

    private static StudioDocumentIssue? ValidateMathSort(JsonElement block, string path)
    {
        if ((Shape(block.GetProperty("config"), path+".config", ["title","instruction","mode","buckets","cards"]) ??
             Shape(block.GetProperty("rubric"), path+".rubric", ["rules","explanation"])) is { } malformed)
            return malformed;
        var issue = StudioMathSort.Validate(ReadSortDefinition(block));
        return issue is null ? null : Issue(issue,path);
    }
}
