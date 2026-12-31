using System.Buffers;
using System.Globalization;
using System.Numerics;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Studio;

internal sealed record StudioDocumentIssue(string Code, string Path);

/// <summary>Allowlisted, inert Studio v1 document. No HTML, URLs, assets or executable expressions.</summary>
internal static partial class StudioDocument
{
    internal const int MaximumUtf8Bytes = 64 * 1024;
    private const int MaxPages = 16;
    private const int MaxPageBlocks = 24;
    private const int MaxBlocks = 128;
    private const double MaxMagnitude = 1_000_000_000;

    private delegate StudioDocumentIssue? ValidateBlock(JsonElement block, string path);

    private static readonly IReadOnlyDictionary<(string Type, int Version), ValidateBlock> Registry =
        new Dictionary<(string, int), ValidateBlock>
        {
            [("theory", 1)] = ValidateTheory,
            [("numeric-question", 1)] = ValidateQuestion,
            [("graph", 1)] = ValidateGraph,
            [("geometry", 1)] = ValidateGeometry,
            [("geometry-3d", 1)] = ValidateGeometry3D,
            [("proof-practice", 1)] = ValidateProofPractice,
            [("matching", 1)] = ValidateMatching,
            [("drawing", 1)] = ValidateDrawing,
            [("media", 1)] = ValidateMedia,
            [("maze", 1)] = ValidateMaze,
            [("error-detective", 1)] = ValidateDetective,
            [("safe-quest", 1)] = ValidateSafeQuest,
            [("paper-factory", 1)] = ValidatePaperFactory,
            [("proof-bridge", 1)] = ValidateProofBridge,
            [("math-sort", 1)] = ValidateMathSort,
        };

    // Stable diagnostics contain only fixed field names and array offsets, never supplied text/keys.
    internal static IReadOnlyList<StudioDocumentIssue> Validate(JsonElement document)
    {
        var issue = ValidateDocument(document);
        return issue is null ? [] : [issue];
    }

    private static StudioDocumentIssue? ValidateDocument(JsonElement document)
    {
        if (document.ValueKind == JsonValueKind.Undefined) return Issue("shape", "$");
        if (Shape(document, "$", ["schemaVersion", "title", "pages"]) is { } shape) return shape;
        if (!IsV1(document.GetProperty("schemaVersion"))) return Issue("unsupported_version", "$.schemaVersion");
        if (Text(document.GetProperty("title"), "$.title", 140) is { } title) return title;
        var pages = document.GetProperty("pages");
        if (!Count(pages, 1, MaxPages)) return Issue("limit", "$.pages");
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var pageIndex = 0;
        var total = 0;
        var drawings = 0;
        var materials = 0;
        foreach (var page in pages.EnumerateArray())
        {
            var path = $"$.pages[{pageIndex++}]";
            if (Shape(page, path, ["id", "blocks"]) is { } pageShape) return pageShape;
            if (Id(page.GetProperty("id"), path + ".id", ids) is { } pageId) return pageId;
            var blocks = page.GetProperty("blocks");
            if (!Count(blocks, 1, MaxPageBlocks) || (total += blocks.GetArrayLength()) > MaxBlocks)
                return Issue("limit", path + ".blocks");
            var blockIndex = 0;
            foreach (var block in blocks.EnumerateArray())
            {
                var blockPath = $"{path}.blocks[{blockIndex++}]";
                if (block.ValueKind != JsonValueKind.Object) return Issue("shape", blockPath);
                if (!block.TryGetProperty("type", out var typeValue) || typeValue.ValueKind != JsonValueKind.String)
                    return Issue("unknown_type", blockPath + ".type");
                // ValueEquals avoids allocating or decoding an attacker-supplied type string.
                var type = typeValue.ValueEquals("theory") ? "theory" :
                    typeValue.ValueEquals("numeric-question") ? "numeric-question" :
                    typeValue.ValueEquals("graph") ? "graph" :
                    typeValue.ValueEquals("geometry") ? "geometry" :
                    typeValue.ValueEquals("geometry-3d") ? "geometry-3d" :
                    typeValue.ValueEquals("proof-practice") ? "proof-practice" :
                    typeValue.ValueEquals("matching") ? "matching" :
                    typeValue.ValueEquals("drawing") ? "drawing" :
                    typeValue.ValueEquals("media") ? "media" :
                    typeValue.ValueEquals("maze") ? "maze" :
                    typeValue.ValueEquals("error-detective") ? "error-detective" :
                    typeValue.ValueEquals("safe-quest") ? "safe-quest" :
                    typeValue.ValueEquals("proof-bridge") ? "proof-bridge" :
                    typeValue.ValueEquals("math-sort") ? "math-sort" :
                    typeValue.ValueEquals("paper-factory") ? "paper-factory" : string.Empty;
                if (type == "drawing" && ++drawings > 4) return Issue("limit", blockPath);
                if (type == "media" && ++materials > StudioMediaContract.MaximumBlocks) return Issue("limit", blockPath);
                if (!Registry.TryGetValue((type, 1), out var validator)) return Issue("unknown_type", blockPath + ".type");
                var required = type is "numeric-question" or "maze" or "error-detective" or "safe-quest" or "proof-bridge" or "paper-factory" or "math-sort" ? new[] { "id", "type", "version", "config", "rubric" } :
                    ["id", "type", "version", "config"];
                if (Shape(block, blockPath, required) is { } blockShape) return blockShape;
                if (!IsV1(block.GetProperty("version"))) return Issue("unsupported_version", blockPath + ".version");
                if (Id(block.GetProperty("id"), blockPath + ".id", ids) is { } blockId) return blockId;
                if (validator(block, blockPath) is { } invalidBlock) return invalidBlock;
            }
        }
        return EncodeCanonical(document).WrittenCount > MaximumUtf8Bytes ? Issue("limit", "$") : null;
    }

    private static StudioDocumentIssue? ValidateMedia(JsonElement block, string path)
    {
        var config = block.GetProperty("config");
        path += ".config";
        if ((Shape(config,path,["label","contentType","fileId","sha256"]) ??
            Text(config.GetProperty("label"),path+".label",140)) is { } invalid) return invalid;
        if (!StudioMediaContract.AllowedType(ReadText(config.GetProperty("contentType")))) return Issue("invalid_media_type",path+".contentType");
        if (!StudioMediaContract.FileId(ReadText(config.GetProperty("fileId")),out _)) return Issue("invalid_file_reference",path+".fileId");
        return StudioMediaContract.Digest(ReadText(config.GetProperty("sha256"))) ? null : Issue("invalid_digest",path+".sha256");
    }

    private static StudioDocumentIssue? ValidateDrawing(JsonElement block, string path)
    {
        var config = block.GetProperty("config");
        path += ".config";
        return Shape(config,path,["label","prompt","grid"]) ??
            Text(config.GetProperty("label"),path+".label",140) ??
            Text(config.GetProperty("prompt"),path+".prompt",1000) ??
            (config.GetProperty("grid").ValueKind is JsonValueKind.True or JsonValueKind.False ? null : Issue("shape",path+".grid"));
    }

    private static StudioDocumentIssue? ValidateTheory(JsonElement block, string path)
    {
        var config = block.GetProperty("config");
        return Shape(config, path + ".config", ["text"]) ??
            Text(config.GetProperty("text"), path + ".config.text", 8000);
    }

    private static StudioDocumentIssue? ValidateQuestion(JsonElement block, string path)
    {
        var config = block.GetProperty("config");
        if ((Shape(config, path + ".config", ["prompt"]) ??
            Text(config.GetProperty("prompt"), path + ".config.prompt", 2000)) is { } prompt) return prompt;
        var rubric = block.GetProperty("rubric");
        if (Shape(rubric, path + ".rubric", ["correctAnswer", "tolerance"]) is { } rubricShape) return rubricShape;
        return InRange(rubric.GetProperty("correctAnswer"), -MaxMagnitude, MaxMagnitude, out _) ?
            InRange(rubric.GetProperty("tolerance"), 0, MaxMagnitude, out _) ? null :
                Issue("invalid_number", path + ".rubric.tolerance") :
            Issue("invalid_number", path + ".rubric.correctAnswer");
    }

    // Server attempts use only this version's sealed rubric, never a client-computed score.
    internal static bool MatchesNumericRubric(double answer, JsonElement rubric)
    {
        if (!double.IsFinite(answer) || Math.Abs(answer) > MaxMagnitude || (answer != 0 && Math.Abs(answer) < 1e-12) ||
            Shape(rubric, "$.rubric", ["correctAnswer", "tolerance"]) is not null ||
            !InRange(rubric.GetProperty("correctAnswer"), -MaxMagnitude, MaxMagnitude, out var correct) ||
            !InRange(rubric.GetProperty("tolerance"), 0, MaxMagnitude, out var tolerance))
            return false;
        if (tolerance == 0) return answer == correct;
        // The v1 contract is binary64 on the wire, with decimal-distance grading
        // over each value's shortest round-tripping form. Compare at a common
        // decimal scale without floating epsilon or fixed-width rounding.
        return BigInteger.Abs(ScaleDecimal(answer) - ScaleDecimal(correct)) <= ScaleDecimal(tolerance);
    }

    internal static bool TryNumericAnswer(JsonElement value, out double result) =>
        InRange(value, -MaxMagnitude, MaxMagnitude, out result);

    private static BigInteger ScaleDecimal(double value)
    {
        var raw = value.ToString("R", CultureInfo.InvariantCulture);
        var digits = raw.AsSpan();
        var negative = digits[0] == '-';
        if (negative) digits = digits[1..];
        var exponentAt = digits.IndexOfAny('e', 'E');
        var exponent = exponentAt < 0 ? 0 : int.Parse(digits[(exponentAt + 1)..], CultureInfo.InvariantCulture);
        if (exponentAt >= 0) digits = digits[..exponentAt];
        var point = digits.IndexOf('.');
        var fractionLength = point < 0 ? 0 : digits.Length - point - 1;
        var significand = BigInteger.Zero;
        foreach (var character in digits)
            if (character != '.') significand = significand * 10 + (character - '0');
        // ±1e9, minimum nonzero 1e-12, and binary64's shortest form (≤17 significant digits).
        var scaled = significand * BigInteger.Pow(10, 28 + exponent - fractionLength);
        return negative ? -scaled : scaled;
    }

    private static StudioDocumentIssue? ValidateGraph(JsonElement block, string path)
    {
        var config = block.GetProperty("config");
        if ((Shape(config, path + ".config", ["label", "points"], "parameter") ??
            Text(config.GetProperty("label"), path + ".config.label", 140)) is { } configIssue) return configIssue;
        var points = config.GetProperty("points");
        if (!Count(points, 2, 64)) return Issue("limit", path + ".config.points");
        var lastX = double.NegativeInfinity;
        var index = 0;
        foreach (var point in points.EnumerateArray())
        {
            var pointPath = $"{path}.config.points[{index++}]";
            if (Shape(point, pointPath, ["x", "y"]) is { } pointShape) return pointShape;
            if (!InRange(point.GetProperty("x"), -MaxMagnitude, MaxMagnitude, out var x))
                return Issue("invalid_number", pointPath + ".x");
            if (!InRange(point.GetProperty("y"), -MaxMagnitude, MaxMagnitude, out _))
                return Issue("invalid_number", pointPath + ".y");
            if (x <= lastX) return Issue("unordered_points", pointPath + ".x");
            lastX = x;
        }
        return config.TryGetProperty("parameter", out var parameter) ?
            ValidateParameter(parameter, path + ".config.parameter") : null;
    }

    private static StudioDocumentIssue? ValidateParameter(JsonElement value, string path)
    {
        if ((Shape(value, path, ["label", "min", "max", "step", "initial"]) ??
            Text(value.GetProperty("label"), path + ".label", 40)) is { } label) return label;
        if (!InRange(value.GetProperty("min"), -100, 100, out var min) ||
            !InRange(value.GetProperty("max"), -100, 100, out var max) ||
            !InRange(value.GetProperty("step"), 0, 200, out var step) ||
            !InRange(value.GetProperty("initial"), -100, 100, out var initial) ||
            min >= max || step <= 0 || initial < min || initial > max ||
            !IsStepCount((max - min) / step, 1) || !IsStepCount((initial - min) / step, 0))
            return Issue("invalid_parameter", path);
        return null;
    }

    private static bool IsStepCount(double steps, int minimum)
    {
        var nearest = Math.Round(steps);
        return nearest >= minimum && nearest <= 1000 && Math.Abs(steps - nearest) <= 1e-8;
    }

    private static StudioDocumentIssue? Shape(JsonElement value, string path, string[] required, string? optional = null)
    {
        if (value.ValueKind != JsonValueKind.Object) return Issue("shape", path);
        var fields = new HashSet<string>(StringComparer.Ordinal);
        foreach (var property in value.EnumerateObject())
        {
            string key;
            try { key = property.Name; }
            catch (InvalidOperationException) { return Issue("unexpected_field", path); }
            if (!required.Contains(key, StringComparer.Ordinal) && key != optional)
                return Issue("unexpected_field", path);
            if (!fields.Add(key)) return Issue("duplicate_field", path);
        }
        foreach (var key in required)
            if (!fields.Contains(key)) return Issue("missing_field", path + "." + key);
        return null;
    }

    private static StudioDocumentIssue? Id(JsonElement value, string path, HashSet<string> ids)
    {
        if (ReadText(value) is not { } id || !Identifier().IsMatch(id)) return Issue("invalid_id", path);
        return ids.Add(id) ? null : Issue("duplicate_id", path);
    }

    private static StudioDocumentIssue? Text(JsonElement value, string path, int maximum)
    {
        if (ReadText(value) is not { } text || text.Length == 0 ||
            !text.Any(c => !char.IsWhiteSpace(c) && c != '\uFEFF') ||
            text.EnumerateRunes().Count() > maximum)
            return Issue("invalid_text", path);
        return UnsafeText().IsMatch(text) ? Issue("unsafe_text", path) : null;
    }

    private static string? ReadText(JsonElement value)
    {
        if (value.ValueKind != JsonValueKind.String) return null;
        try { return value.GetString(); }
        catch (InvalidOperationException) { return null; }
    }

    // Use after successful validation. Normalize key order, whitespace and numeric
    // lexemes before jsonb so an accepted document can be reopened after normalization.
    internal static string CanonicalJson(JsonElement document) =>
        Encoding.UTF8.GetString(EncodeCanonical(document).WrittenSpan);

    // Only the admitted Practice bank source/rubric and sidecar receipt
    // formats contain meaningful nullable properties. Keep null explicit in a
    // private digest (not omission/sentinel); the strict Studio document and
    // LessonDefinition callers still use CanonicalJson/EncodeCanonical default.
    internal static string CanonicalPracticeBankJson(JsonElement value) =>
        Encoding.UTF8.GetString(EncodeCanonical(value, allowNull: true).WrittenSpan);

    private static ArrayBufferWriter<byte> EncodeCanonical(JsonElement document, bool allowNull = false)
    {
        var buffer = new ArrayBufferWriter<byte>();
        using var writer = new Utf8JsonWriter(buffer, new JsonWriterOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
        WriteCanonical(writer, document, allowNull);
        writer.Flush();
        return buffer;
    }

    private static void WriteCanonical(Utf8JsonWriter writer, JsonElement value, bool allowNull)
    {
        switch (value.ValueKind)
        {
            case JsonValueKind.Object:
                writer.WriteStartObject();
                foreach (var property in value.EnumerateObject().OrderBy(property => property.Name, StringComparer.Ordinal))
                {
                    writer.WritePropertyName(property.Name);
                    WriteCanonical(writer, property.Value, allowNull);
                }
                writer.WriteEndObject();
                break;
            case JsonValueKind.Array:
                writer.WriteStartArray();
                foreach (var item in value.EnumerateArray()) WriteCanonical(writer, item, allowNull);
                writer.WriteEndArray();
                break;
            case JsonValueKind.String:
                writer.WriteStringValue(value.GetString());
                break;
            case JsonValueKind.Number:
                var number = value.GetDouble();
                writer.WriteNumberValue(number == 0 ? 0 : number);
                break;
            case JsonValueKind.True:
            case JsonValueKind.False:
                writer.WriteBooleanValue(value.GetBoolean());
                break;
            case JsonValueKind.Null when allowNull:
                writer.WriteNullValue();
                break;
            default:
                throw new InvalidOperationException("Unsupported Studio document scalar.");
        }
    }

    private static bool Count(JsonElement value, int min, int max) =>
        value.ValueKind == JsonValueKind.Array && value.GetArrayLength() >= min && value.GetArrayLength() <= max;
    private static bool InRange(JsonElement value, double min, double max, out double result)
    {
        result = default;
        if (value.ValueKind != JsonValueKind.Number || !value.TryGetDouble(out result) ||
            !double.IsFinite(result) || result < min || result > max)
            return false;
        if (result != 0) return Math.Abs(result) >= 1e-12;
        // Reject nonzero tokens that underflowed during binary64 parsing. Rewriting
        // one as zero would change the author's rubric or an exact pupil answer.
        foreach (var digit in value.GetRawText())
        {
            if (digit is 'e' or 'E') break;
            if (digit is >= '1' and <= '9') return false;
        }
        return true;
    }
    private static bool IsV1(JsonElement value) => InRange(value, 1, 1, out _);
    private static StudioDocumentIssue Issue(string code, string path) => new(code, path);

    [GeneratedRegex(@"\A[A-Za-z0-9][A-Za-z0-9_-]{0,63}\z", RegexOptions.CultureInvariant)]
    private static partial Regex Identifier();

    // Plain text, with ordinary mathematical < and > retained (no HTML tag syntax).
    [GeneratedRegex(@"[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]|<(?:(?:/?[A-Za-z][A-Za-z0-9:-]*)(?:[ \t\r\n][^<>]*)?/?>|[!?])",
        RegexOptions.CultureInvariant | RegexOptions.NonBacktracking)]
    private static partial Regex UnsafeText();
}
