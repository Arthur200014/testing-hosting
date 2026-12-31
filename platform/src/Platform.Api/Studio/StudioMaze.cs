using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Studio;

internal static partial class StudioDocument
{
    // One finite main path and one explicit correction room per question. This
    // narrower graph is intentional: unknown mechanics stay outside the v1 registry.
    private static StudioDocumentIssue? ValidateMaze(JsonElement block, string path)
    {
        var config = block.GetProperty("config");
        var p = path + ".config";
        if ((Shape(config, p, ["label", "start", "nodes"]) ??
            Text(config.GetProperty("label"), p + ".label", 140)) is { } configError) return configError;
        var start = ReadText(config.GetProperty("start"));
        var nodes = config.GetProperty("nodes");
        if (!Count(nodes, 3, 17) || start is null) return Issue("invalid_maze_graph", p);
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var questions = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        var corrections = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        string? finish = null;
        var i = 0;
        foreach (var node in nodes.EnumerateArray())
        {
            var n = $"{p}.nodes[{i++}]";
            if (node.ValueKind != JsonValueKind.Object || !node.TryGetProperty("kind", out var kindValue))
                return Issue("shape", n);
            var kind = ReadText(kindValue);
            if (kind == "question")
            {
                if (!node.TryGetProperty("answerKind", out var answerKindValue)) return Issue("missing_field", n + ".answerKind");
                var answerKind = ReadText(answerKindValue);
                if (answerKind is not ("numeric" or "choice")) return Issue("invalid_maze_answer_kind", n);
                if ((Shape(node, n, answerKind == "numeric"
                    ? ["id", "kind", "prompt", "answerKind", "next", "wrong"]
                    : ["id", "kind", "prompt", "answerKind", "options", "next", "wrong"]) ??
                    Id(node.GetProperty("id"), n + ".id", ids) ??
                    Text(node.GetProperty("prompt"), n + ".prompt", 1000)) is { } invalid) return invalid;
                if (answerKind == "choice")
                {
                    var options = node.GetProperty("options");
                    if (!Count(options, 2, 6)) return Issue("limit", n + ".options");
                    var optionIds = new HashSet<string>(StringComparer.Ordinal);
                    var labels = new HashSet<string>(StringComparer.Ordinal);
                    var j = 0;
                    foreach (var option in options.EnumerateArray())
                    {
                        var op = $"{n}.options[{j++}]";
                        if ((Shape(option, op, ["id", "label"]) ??
                            Id(option.GetProperty("id"), op + ".id", optionIds) ??
                            Text(option.GetProperty("label"), op + ".label", 200)) is { } bad) return bad;
                        if (!labels.Add(option.GetProperty("label").GetString()!.Trim()))
                            return Issue("duplicate_label", op + ".label");
                    }
                }
                questions.Add(node.GetProperty("id").GetString()!, node);
            }
            else if (kind == "correction")
            {
                if ((Shape(node, n, ["id", "kind", "text", "returnTo"]) ??
                    Id(node.GetProperty("id"), n + ".id", ids) ??
                    Text(node.GetProperty("text"), n + ".text", 600)) is { } invalid) return invalid;
                corrections.Add(node.GetProperty("id").GetString()!, node);
            }
            else if (kind == "finish")
            {
                if ((Shape(node, n, ["id", "kind", "text"]) ??
                    Id(node.GetProperty("id"), n + ".id", ids) ??
                    Text(node.GetProperty("text"), n + ".text", 600)) is { } invalid) return invalid;
                if (finish is not null) return Issue("invalid_maze_graph", p);
                finish = node.GetProperty("id").GetString()!;
            }
            else return Issue("invalid_maze_node", n);
        }
        if (questions.Count is < 1 or > 8 || questions.Count != corrections.Count || finish is null)
            return Issue("invalid_maze_graph", p);
        var visited = new HashSet<string>(StringComparer.Ordinal);
        var remedies = new HashSet<string>(StringComparer.Ordinal);
        var current = start;
        while (questions.TryGetValue(current, out var q))
        {
            if (!visited.Add(current) ||
                ReadText(q.GetProperty("wrong")) is not { } wrong ||
                !remedies.Add(wrong) || !corrections.TryGetValue(wrong, out var correction) ||
                ReadText(correction.GetProperty("returnTo")) != current ||
                ReadText(q.GetProperty("next")) is not { } next)
                return Issue("invalid_maze_graph", p);
            current = next;
        }
        if (current != finish || visited.Count != questions.Count || remedies.Count != corrections.Count)
            return Issue("invalid_maze_graph", p);

        var r = path + ".rubric";
        var rubric = block.GetProperty("rubric");
        if (Shape(rubric, r, ["answers"]) is { } rubricError) return rubricError;
        var answers = rubric.GetProperty("answers");
        if (!Count(answers, questions.Count, questions.Count)) return Issue("limit", r + ".answers");
        var seen = new HashSet<string>(StringComparer.Ordinal);
        i = 0;
        foreach (var answer in answers.EnumerateArray())
        {
            var a = $"{r}.answers[{i++}]";
            if (answer.ValueKind != JsonValueKind.Object || !answer.TryGetProperty("nodeId", out var answerNode) ||
                ReadText(answerNode) is not { } nodeId || !questions.TryGetValue(nodeId, out var node) || !seen.Add(nodeId))
                return Issue("invalid_reference", a + ".nodeId");
            if (node.GetProperty("answerKind").ValueEquals("numeric"))
            {
                if (Shape(answer, a, ["nodeId", "kind", "correctAnswer", "tolerance"]) is { } invalid) return invalid;
                if (ReadText(answer.GetProperty("kind")) != "numeric" ||
                    !InRange(answer.GetProperty("correctAnswer"), -MaxMagnitude, MaxMagnitude, out _) ||
                    !InRange(answer.GetProperty("tolerance"), 0, MaxMagnitude, out _))
                    return Issue("invalid_maze_rubric", a);
            }
            else
            {
                if (Shape(answer, a, ["nodeId", "kind", "correctChoice"]) is { } invalid) return invalid;
                if (ReadText(answer.GetProperty("kind")) != "choice" ||
                    ReadText(answer.GetProperty("correctChoice")) is not { } key ||
                    !node.GetProperty("options").EnumerateArray().Any(option => option.GetProperty("id").ValueEquals(key)))
                    return Issue("invalid_maze_rubric", a);
            }
        }
        return null;
    }
}

internal sealed record StudioMazeCommand([property: JsonRequired] Guid OperationId, [property: JsonRequired] string? NodeId,
    [property: JsonRequired] string? Kind, string? Answer = null);
internal sealed record StudioMazeState(string NodeId, bool Completed, string[] Solved, int Steps, string? LastResult);

/// <summary>Formative game registry. Commands contain raw answers only, never verdicts or score.
/// Replay is a bounded pure read operation over a sealed lesson. It does not write an official grade.</summary>
internal static partial class StudioGameRegistry
{
    internal const int MaximumMoves = 80;
    private delegate StudioMazeState? ReplayGame(JsonElement validatedBlock, StudioMazeCommand?[] commands);
    private static readonly IReadOnlyDictionary<(string Type, int Version), ReplayGame> Games =
        new Dictionary<(string, int), ReplayGame> { [("maze", 1)] = ReplayMaze };

    internal static StudioMazeState? Replay(JsonElement validatedBlock, StudioMazeCommand?[]? commands)
    {
        if (commands is null || commands.Length > MaximumMoves || validatedBlock.ValueKind != JsonValueKind.Object ||
            !validatedBlock.TryGetProperty("type", out var type) || !type.ValueEquals("maze") ||
            !validatedBlock.TryGetProperty("version", out var version) || !version.TryGetInt32(out var v) ||
            !Games.TryGetValue(("maze", v), out var replay)) return null;
        return replay(validatedBlock, commands);
    }

    private static StudioMazeState? ReplayMaze(JsonElement block, StudioMazeCommand?[] commands)
    {
        var nodes = block.GetProperty("config").GetProperty("nodes").EnumerateArray()
            .ToDictionary(n => n.GetProperty("id").GetString()!, StringComparer.Ordinal);
        var rubric = block.GetProperty("rubric").GetProperty("answers").EnumerateArray()
            .ToDictionary(n => n.GetProperty("nodeId").GetString()!, StringComparer.Ordinal);
        var current = block.GetProperty("config").GetProperty("start").GetString()!;
        var solved = new List<string>();
        var seen = new Dictionary<Guid, StudioMazeCommand>();
        string? outcome = null;
        foreach (var command in commands)
        {
            if (command is null || command.OperationId == Guid.Empty) return null;
            // An exact repeat is inert, even if delayed past a correction. A
            // reused operation id with different content fails closed.
            if (seen.TryGetValue(command.OperationId, out var prior))
            {
                if (command != prior) return null;
                continue;
            }
            if (command.NodeId != current) return null;
            var node = nodes[current];
            var kind = node.GetProperty("kind").GetString();
            if (kind == "correction")
            {
                if (command.Kind != "continue" || command.Answer is not null) return null;
                current = node.GetProperty("returnTo").GetString()!;
                outcome = "continued";
            }
            else if (kind == "question")
            {
                if (command.Kind != "answer" || command.Answer is not {Length: > 0 and <= 64} answer)
                    return null;
                var key = rubric[current];
                bool correct;
                if (node.GetProperty("answerKind").ValueEquals("numeric"))
                {
                    var normalized = answer.Trim().Replace(',', '.');
                    if (!NumericInput().IsMatch(normalized) ||
                        !double.TryParse(normalized, NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint,
                            CultureInfo.InvariantCulture, out var value) ||
                        !double.IsFinite(value) || Math.Abs(value) > 1e9 ||
                        value != 0 && Math.Abs(value) < 1e-12 ||
                        value == 0 && normalized.Any(c => c is >= '1' and <= '9')) return null;
                    var numericRubric = JsonSerializer.SerializeToElement(new
                    {
                        correctAnswer = key.GetProperty("correctAnswer").GetDouble(),
                        tolerance = key.GetProperty("tolerance").GetDouble()
                    });
                    correct = StudioDocument.MatchesNumericRubric(value, numericRubric);
                }
                else
                {
                    if (!node.GetProperty("options").EnumerateArray().Any(option => option.GetProperty("id").ValueEquals(answer)))
                        return null;
                    correct = key.GetProperty("correctChoice").ValueEquals(answer);
                }
                if (correct) solved.Add(current);
                current = node.GetProperty(correct ? "next" : "wrong").GetString()!;
                outcome = correct ? "correct" : "wrong";
            }
            else return null;
            seen.Add(command.OperationId, command);
        }
        return new(current, nodes[current].GetProperty("kind").ValueEquals("finish"), solved.ToArray(), seen.Count, outcome);
    }

    [GeneratedRegex(@"\A[-+]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)\z", RegexOptions.CultureInvariant)]
    private static partial Regex NumericInput();
}
