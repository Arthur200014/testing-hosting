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

    private static JsonElement Geometry3DConfig(JsonElement config) => JsonSerializer.SerializeToElement(new
    {
        label = config.GetProperty("label").GetString(),
        vertices = config.GetProperty("vertices").EnumerateArray().Select(v => new
        {
            label = v.GetProperty("label").GetString(),
            x = v.GetProperty("x").GetDouble(), y = v.GetProperty("y").GetDouble(), z = v.GetProperty("z").GetDouble()
        }).ToArray(),
        edges = config.GetProperty("edges").EnumerateArray().Select(e => new
        {
            @from = (int)e.GetProperty("from").GetDouble(), to = (int)e.GetProperty("to").GetDouble()
        }).ToArray()
    }, Wire);

    private static JsonElement ProofPracticeConfig(JsonElement config)
    {
        var steps = config.GetProperty("steps").EnumerateArray().Select(step =>
        {
            var visible = new Dictionary<string, string?>
            {
                ["id"] = step.GetProperty("id").GetString(), ["label"] = step.GetProperty("label").GetString()
            };
            if (step.TryGetProperty("hint", out var hint)) visible["hint"] = hint.GetString();
            return visible;
        }).ToArray();
        return JsonSerializer.SerializeToElement(new
        {
            given = config.GetProperty("given").GetString(), goal = config.GetProperty("goal").GetString(), steps
        }, Wire);
    }

    private static JsonElement MatchingConfig(JsonElement config) => JsonSerializer.SerializeToElement(new
    {
        prompt = config.GetProperty("prompt").GetString(),
        pairs = config.GetProperty("pairs").EnumerateArray().Select(p => new
        {
            id = p.GetProperty("id").GetString(), left = p.GetProperty("left").GetString(), right = p.GetProperty("right").GetString()
        }).ToArray()
    }, Wire);

    private static JsonElement BlockConfig(string type, JsonElement config) => type switch
    {
        "theory" => JsonSerializer.SerializeToElement(new { text = config.GetProperty("text").GetString() }, Wire),
        // The game config is strictly typed and validated; its sealed rubric is a sibling, never part of config.
        "maze" => config.Clone(),
        "safe-quest" => StudioDocument.SafeQuestPublicConfig(config),
        "paper-factory" => StudioDocument.PaperFactoryPublicConfig(config),
        "math-sort" => JsonSerializer.SerializeToElement(new
        {
            title = config.GetProperty("title").GetString(),
            mode = config.GetProperty("mode").GetString(),
            cardCount = config.GetProperty("cards").GetArrayLength(),
            bucketCount = config.GetProperty("buckets").GetArrayLength()
        }),
        "proof-bridge" => JsonSerializer.SerializeToElement(new
        {
            title = config.GetProperty("title").GetString(),
            claimCount = config.GetProperty("claims").GetArrayLength(),
            goalCount = config.GetProperty("goalIds").GetArrayLength()
        }, Wire),
        "error-detective" => JsonSerializer.SerializeToElement(new
        {
            title = config.GetProperty("title").GetString(), caseCount = config.GetProperty("cases").GetArrayLength()
        }, Wire),
        "numeric-question" => JsonSerializer.SerializeToElement(new { prompt = config.GetProperty("prompt").GetString() }, Wire),
        "graph" => GraphConfig(config),
        "geometry" => GeometryConfig(config),
        "geometry-3d" => Geometry3DConfig(config),
        "proof-practice" => ProofPracticeConfig(config),
        "matching" => MatchingConfig(config),
        // Public descriptor never includes storage lookup metadata: pupil uses the exact pinned assignment/block route.
        "media" => JsonSerializer.SerializeToElement(new { label = config.GetProperty("label").GetString(), contentType = config.GetProperty("contentType").GetString() }, Wire),
        "drawing" => JsonSerializer.SerializeToElement(new { label = config.GetProperty("label").GetString(), prompt = config.GetProperty("prompt").GetString(), grid = config.GetProperty("grid").GetBoolean() }, Wire),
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
