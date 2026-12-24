using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using TestingHosting.Platform.Homework;

namespace TestingHosting.Platform.AI;

internal sealed record AiGradeEnqueue(int Status, Guid? RequestId, string? Code);
internal sealed record AiGradeStatus(Guid Id, string State, Guid SubmissionId, int RubricVersion,
    string PromptVersion, string EvaluatorVersion, string Provider, string Model, string InputSha256,
    string RubricSha256, NumericHomeworkEvidence? Evidence, DateTimeOffset CreatedAt, DateTimeOffset? CompletedAt);

// A child receives only this bounded input. The gateway deliberately omits a
// nonnumeric/oversized answer, so arbitrary pupil text and identity are not
// copied outside the authoritative homework row. Its exact SHA256 still pins
// provenance. A missing numeric answer means manual review, never wrong/zero.
internal sealed record AiNumericWork([property: JsonRequired] string? NumericAnswer,
    [property: JsonRequired] NumericHomeworkRubric Rubric);
internal sealed record AiNumericResult([property: JsonRequired] NumericHomeworkEvidence Evidence,
    [property: JsonRequired] int InputTokens, [property: JsonRequired] int OutputTokens,
    [property: JsonRequired] long CostMicros);

internal static class AiGatewayContract
{
    internal const string Kind = "sa11.homework.grade.v1";
    internal const string Evaluator = NumericHomeworkEvaluator.Version;
    internal const string PromptVersion = "homework-numeric-evidence-v1";
    internal const string Provider = "local-deterministic";
    internal const string Model = "numeric-v1";
    internal const int MaximumInputBytes = 8192;
    internal const int MaximumOutputBytes = 8192;
    internal const int DailyLimit = 50;
    internal const int OutstandingLimit = 4;
    // This immutable specification identifies the local evaluator contract;
    // there is no natural-language prompt sent to an LLM in this version.
    private const string PromptSpec = "SA11 numeric-v1: exact rational answer and tolerance; malformed or omitted answer requires teacher review; no final grade, no tools, no network, zero external usage.";
    internal static readonly string PromptSha256 = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(PromptSpec)));
    internal static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = false,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        AllowDuplicateProperties = false,
        NumberHandling = JsonNumberHandling.Strict,
        MaxDepth = 8
    };

    internal static bool NumericText(string value) => value.Length is >= 1 and <= 128 &&
        Encoding.UTF8.GetByteCount(value) <= 512 && value.All(c => char.IsWhiteSpace(c) ||
            c is >= '0' and <= '9' or '+' or '-' or '−' or '.' or ',' or '/');

    internal static AiNumericWork Prepare(string exactAnswer, NumericHomeworkRubric rubric)
    {
        if (!NumericHomeworkEvaluator.TryNormalizeRubric(rubric, out var validated) || validated != rubric)
            throw new ArgumentException("Expected canonical rubric.", nameof(rubric));
        return new(NumericText(exactAnswer) ? exactAnswer : null, rubric);
    }

    internal static bool Valid(AiNumericWork? work) => work is not null &&
        (work.NumericAnswer is null || NumericText(work.NumericAnswer)) &&
        NumericHomeworkEvaluator.TryNormalizeRubric(work.Rubric, out var normalized) && work.Rubric == normalized;

    internal static AiNumericResult Evaluate(AiNumericWork work)
    {
        if (!Valid(work)) throw new InvalidOperationException("Invalid local numeric request.");
        return new(NumericHomeworkEvaluator.EvaluateNumeric(work.NumericAnswer ?? "", work.Rubric), 0, 0, 0);
    }

    // Validate the child response with the same pure mathematical contract. A
    // caller never receives an unchecked provider score or arbitrary prose.
    internal static bool ValidResult(AiNumericWork work, AiNumericResult? result) =>
        result is not null && result.InputTokens == 0 && result.OutputTokens == 0 && result.CostMicros == 0 &&
        result.Evidence is not null && Valid(work) && result.Evidence == Evaluate(work).Evidence;

    internal static bool Plausible(NumericHomeworkEvidence? evidence) => evidence is not null &&
        evidence.EvaluatorVersion == Evaluator && (evidence.Outcome switch
        {
            "match" => evidence.SuggestedScorePercent == 100 && evidence.MessageCode == "within_tolerance" &&
                evidence.NormalizedAnswer is { Length: >= 1 and <= 128 } a && NumericText(a),
            "mismatch" => evidence.SuggestedScorePercent == 0 && evidence.MessageCode == "outside_tolerance" &&
                evidence.NormalizedAnswer is { Length: >= 1 and <= 128 } a && NumericText(a),
            "manual_review" => evidence.SuggestedScorePercent is null && evidence.NormalizedAnswer is null &&
                evidence.MessageCode == "unrecognized_numeric_answer",
            _ => false
        });

    private static bool Exact(JsonElement value, params string[] fields)
    {
        if (value.ValueKind != JsonValueKind.Object || value.EnumerateObject().Count() != fields.Length) return false;
        return fields.All(field => value.TryGetProperty(field, out _));
    }

    internal static AiNumericWork? ReadWork(string json) => ReadWork(Encoding.UTF8.GetBytes(json));
    internal static AiNumericWork? ReadWork(ReadOnlyMemory<byte> json)
    {
        if (json.Length is < 1 or > MaximumInputBytes) return null;
        try
        {
            using var doc = JsonDocument.Parse(json, new JsonDocumentOptions { MaxDepth = 8 });
            if (!Exact(doc.RootElement, "numericAnswer", "rubric") ||
                !Exact(doc.RootElement.GetProperty("rubric"), "schemaVersion", "kind", "expectedAnswer", "tolerance")) return null;
            var result = JsonSerializer.Deserialize<AiNumericWork>(json.Span, Wire);
            return Valid(result) ? result : null;
        }
        catch (JsonException) { return null; }
    }

    internal static AiNumericResult? ReadResult(ReadOnlyMemory<byte> json)
    {
        if (json.Length is < 1 or > MaximumOutputBytes) return null;
        try
        {
            using var doc = JsonDocument.Parse(json, new JsonDocumentOptions { MaxDepth = 8 });
            if (!Exact(doc.RootElement, "evidence", "inputTokens", "outputTokens", "costMicros") ||
                !Exact(doc.RootElement.GetProperty("evidence"), "evaluatorVersion", "outcome", "normalizedAnswer", "suggestedScorePercent", "messageCode")) return null;
            return JsonSerializer.Deserialize<AiNumericResult>(json.Span, Wire);
        }
        catch (JsonException) { return null; }
    }

    // Read exactly until EOF, never allocate beyond the specified hard bound.
    // The local child protocol does not accept a stream of commands.
    internal static async Task<byte[]> ReadBoundedAsync(Stream stream, int maximum, CancellationToken ct)
    {
        if (maximum is < 1 or > MaximumInputBytes) throw new ArgumentOutOfRangeException(nameof(maximum));
        var buffer = new byte[maximum + 1];
        var length = 0;
        while (length < buffer.Length)
        {
            var read = await stream.ReadAsync(buffer.AsMemory(length), ct);
            if (read == 0) return buffer[..length];
            length += read;
        }
        throw new InvalidDataException("Local worker data exceeds bound.");
    }
}
