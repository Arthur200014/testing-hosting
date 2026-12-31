using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Studio;

/// <summary>Compact coordinates locate one immutable published mechanic and,
/// for native formative games, one already bounded scene. They are ordinals
/// into the sealed document, never a caller-assigned storage path or game key.</summary>
internal static partial class StudioAnnotationSurface
{
    internal const string Prefix = "studio:annotation:";

    internal static bool Valid(JsonElement pages, string surface, out bool dynamicScene)
    {
        dynamicScene = false;
        var match = SurfacePattern().Match(surface);
        if (!match.Success || !Index(match.Groups[1].Value, pages.GetArrayLength(), out var page)) return false;
        var blocks = pages[page].GetProperty("blocks");
        if (!Index(match.Groups[2].Value, blocks.GetArrayLength(), out var block)) return false;
        var item = blocks[block];
        if (!match.Groups[3].Success) return !item.GetProperty("type").ValueEquals("maze") && !item.GetProperty("type").ValueEquals("error-detective") && !item.GetProperty("type").ValueEquals("safe-quest") && !item.GetProperty("type").ValueEquals("proof-bridge") && !item.GetProperty("type").ValueEquals("paper-factory") && !item.GetProperty("type").ValueEquals("math-sort");
        dynamicScene = true;
        // One private proof board, no claim or rule IDs in shared surface keys.
        if (item.GetProperty("type").ValueEquals("proof-bridge") || item.GetProperty("type").ValueEquals("math-sort")) return Index(match.Groups[3].Value, 1, out _);
        var config = item.GetProperty("config");
        if(item.GetProperty("type").ValueEquals("paper-factory"))return config.TryGetProperty("orderCount",out var orders)&&orders.ValueKind==JsonValueKind.Number&&orders.TryGetInt32(out var count)&&count==5&&Index(match.Groups[3].Value,2*count+1,out _);
        // Only the pinned native game's scene collection counts. No arbitrary
        // caller-controlled IDs, keys, game results or rubric access in the wire.
        var collection = item.GetProperty("type").GetString() switch
        {
            "maze" => "nodes",
            "error-detective" => "cases",
            "safe-quest" => "pockets",
            _ => null
        };
        return collection is not null && config.TryGetProperty(collection,out var list) &&
            list.ValueKind==JsonValueKind.Array && Index(match.Groups[3].Value,collection=="pockets"?3*list.GetArrayLength()+1:list.GetArrayLength(),out _);
    }

    private static bool Index(string text,int bound,out int i) =>
        int.TryParse(text,NumberStyles.None,CultureInfo.InvariantCulture,out i) && i>=0 && i<bound;

    [GeneratedRegex(@"\Ap(0|[1-9][0-9]{0,2})\.b(0|[1-9][0-9]{0,2})(?:\.s(0|[1-9][0-9]{0,2}))?\z",RegexOptions.CultureInvariant)]
    private static partial Regex SurfacePattern();
}
