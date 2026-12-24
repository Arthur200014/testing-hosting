using System.Text.Json;

namespace TestingHosting.Platform.Studio;

internal sealed record StudioAnswer(string BlockId, double Value);
internal sealed record StudioScore(int Points, int MaxPoints);

// A separate student wire projection, not the teacher DTO with a client-side
// visibility rule. Every supported config field is explicitly enumerated.
internal static class StudioDeliveryDocument
{
    private static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web);
    internal const int MaxAnswers = 128;
    internal const int MaximumRevision = 10000;

    internal static JsonElement? Read(string json)
    {
        var document = JsonSerializer.Deserialize<JsonElement>(json);
        return StudioDocument.Validate(document).Count == 0 ? document : null;
    }

    private static JsonElement GraphConfig(JsonElement config)
    {
        var result = new Dictionary<string, object?>
        {
            ["label"] = config.GetProperty("label").GetString(),
            ["points"] = config.GetProperty("points").EnumerateArray().Select(p => new
            {
                x = p.GetProperty("x").GetDouble(), y = p.GetProperty("y").GetDouble()
            }).ToArray()
        };
        if (config.TryGetProperty("parameter", out var parameter))
            result["parameter"] = new
            {
                label = parameter.GetProperty("label").GetString(),
                min = parameter.GetProperty("min").GetDouble(),
                max = parameter.GetProperty("max").GetDouble(),
                step = parameter.GetProperty("step").GetDouble(),
                initial = parameter.GetProperty("initial").GetDouble()
            };
        return JsonSerializer.SerializeToElement(result, Wire);
    }

    private static JsonElement GeometryConfig(JsonElement config) => JsonSerializer.SerializeToElement(new
    {
        label = config.GetProperty("label").GetString(),
        points = config.GetProperty("points").EnumerateArray().Select(p => new
        {
            id = p.GetProperty("id").GetString(), label = p.GetProperty("label").GetString(),
            x = p.GetProperty("x").GetDouble(), y = p.GetProperty("y").GetDouble()
        }).ToArray(),
        lines = config.GetProperty("lines").EnumerateArray().Select(l => new
        {
            @from = l.GetProperty("from").GetString(), to = l.GetProperty("to").GetString()
        }).ToArray(),
        circles = config.GetProperty("circles").EnumerateArray().Select(c => new
        {
            center = c.GetProperty("center").GetString(), radius = c.GetProperty("radius").GetDouble()
        }).ToArray()
    }, Wire);

    private static JsonElement BlockConfig(string type, JsonElement config) => type switch
    {
        "theory" => JsonSerializer.SerializeToElement(new { text = config.GetProperty("text").GetString() }, Wire),
        "numeric-question" => JsonSerializer.SerializeToElement(new { prompt = config.GetProperty("prompt").GetString() }, Wire),
        "graph" => GraphConfig(config),
        "geometry" => GeometryConfig(config),
        _ => throw new InvalidOperationException("Unsupported Studio delivery block.")
    };

    internal static JsonElement StudentView(JsonElement validatedDocument)
        => JsonSerializer.SerializeToElement(new
        {
            schemaVersion = 1,
            title = validatedDocument.GetProperty("title").GetString(),
            pages = validatedDocument.GetProperty("pages").EnumerateArray().Select(p => new
            {
                id = p.GetProperty("id").GetString(),
                blocks = p.GetProperty("blocks").EnumerateArray().Select(block =>
                {
                    var type = block.GetProperty("type").GetString()!;
                    return new
                    {
                        id = block.GetProperty("id").GetString(),
                        type,
                        version = 1,
                        config = BlockConfig(type, block.GetProperty("config"))
                    };
                }).ToArray()
            }).ToArray()
        }, Wire);

    internal static bool TryNormalize(JsonElement validatedDocument, StudioAttemptAnswerInput?[]? input,
        bool submit, out StudioAnswer[] answers, out StudioScore? score)
    {
        answers = [];
        score = null;
        if (input is null || input.Length > MaxAnswers) return false;
        var questions = validatedDocument.GetProperty("pages").EnumerateArray()
            .SelectMany(page => page.GetProperty("blocks").EnumerateArray())
            .Where(block => block.GetProperty("type").GetString() == "numeric-question")
            .ToDictionary(block => block.GetProperty("id").GetString()!,
                block => block.GetProperty("rubric"), StringComparer.Ordinal);
        if (submit && input.Length != questions.Count) return false;

        var normalized = new SortedDictionary<string, double>(StringComparer.Ordinal);
        var points = 0;
        foreach (var answer in input)
        {
            if (answer?.BlockId is not string blockId || !StudioDocument.TryNumericAnswer(answer.Value, out var value) ||
                !questions.TryGetValue(blockId, out var rubric) || !normalized.TryAdd(blockId, value == 0 ? 0 : value))
                return false;
            if (submit && StudioDocument.MatchesNumericRubric(value, rubric)) points++;
        }
        answers = normalized.Select(x => new StudioAnswer(x.Key, x.Value)).ToArray();
        if (submit) score = new(points, questions.Count);
        return true;
    }

    internal static string WriteAnswers(StudioAnswer[] answers) => JsonSerializer.Serialize(answers, Wire);
    internal static StudioAnswer[] ReadAnswers(string answers) => JsonSerializer.Deserialize<StudioAnswer[]>(answers, Wire)
        ?? throw new InvalidOperationException("Missing Studio answers.");
}
