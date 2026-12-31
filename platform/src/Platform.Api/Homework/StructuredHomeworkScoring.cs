using System.Text;
using System.Text.Json;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Homework;

// The answer snapshot is loaded by the caller from the pinned, tenant-scoped
// PracticeTaskAnswers row. Never accept a rubric or score from a student.
internal sealed record StructuredHomeworkScore(bool? Correct, string Kind);

internal static class StructuredHomeworkScoring
{
    internal const int ShortAnswerLimit = 1000;
    internal const int ManualAnswerLimit = 8000;

    private static bool Missing(JsonElement value) =>
        value.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null;

    private static string Canonical(string text,bool foldDecimalSeparator) =>
        PracticeEndpoints.NormalizeScalarAnswer(text,foldDecimalSeparator);

    // The existing Practice check compares exact accepted spellings after NFC,
    // boundary whitespace and Unicode-minus normalization. Do not equate
    // fractions, decimals, algebraic expressions or option numbers that the
    // bank did not accept explicitly (e.g. "01" is not necessarily "1").
    private static bool StoredText(string? value) =>
        value is { Length: <= ShortAnswerLimit } && !string.IsNullOrWhiteSpace(value)
        && !value.Any(char.IsControl) && WellFormed(value);

    private static bool WellFormed(string value)
    {
        for (var i = 0; i < value.Length; i++)
        {
            if (value[i] == '\uFFFD') return false;
            if (char.IsHighSurrogate(value[i]))
            {
                if (++i >= value.Length || !char.IsLowSurrogate(value[i])) return false;
            }
            else if (char.IsLowSurrogate(value[i])) return false;
        }
        return true;
    }

    private static InvalidOperationException BrokenRubric() =>
        new("The pinned practice answer is unavailable or invalid.");

    private static ArgumentException BadAnswer() =>
        new("Invalid structured homework answer.");

    private static PracticeImportAnswer ReadRubric(PracticePrivateAnswer rubric)
    {
        PracticeImportAnswer? stored;
        PracticeOrderedTableSpec? publicSpec;
        if (rubric is null || string.IsNullOrWhiteSpace(rubric.AnswerJson)) throw BrokenRubric();
        try
        {
            stored = JsonSerializer.Deserialize<PracticeImportAnswer>(rubric.AnswerJson, PracticeEndpoints.JsonOptions);
            publicSpec = rubric.AnswerSpecJson is { } spec
                ? JsonSerializer.Deserialize<PracticeOrderedTableSpec>(spec, PracticeEndpoints.JsonOptions)
                : null;
        }
        catch (JsonException)
        {
            throw BrokenRubric();
        }
        if (stored is null || stored.Kind != rubric.AnswerKind) throw BrokenRubric();

        if (stored.Kind == PracticeOrderedTable.Kind)
        {
            if (stored.Spec != publicSpec || stored.Accepted is not null || stored.Choices is not null ||
                !PracticeOrderedTable.ValidAccepted(publicSpec, stored.AcceptedTables))
                throw BrokenRubric();
            return stored;
        }

        if (stored.Spec is not null || publicSpec is not null || stored.AcceptedTables is not null)
            throw BrokenRubric();

        if (stored.Kind == "manual")
        {
            if (stored.Accepted is { Length: > 0 } || stored.Choices is { Length: > 0 })
                throw BrokenRubric();
            return stored;
        }

        if (stored.Kind is not ("exact" or "choice") ||
            stored.Accepted is not { Length: >= 1 and <= 100 } ||
            stored.Accepted.Any(value => !StoredText(value)) ||
            stored.Accepted.Distinct(StringComparer.Ordinal).Count() != stored.Accepted.Length)
            throw BrokenRubric();

        if (stored.Kind == "choice")
        {
            if (stored.Choices is not { Length: >= 2 and <= 100 } ||
                stored.Choices.Any(value => !StoredText(value)) ||
                stored.Choices.Distinct(StringComparer.Ordinal).Count() != stored.Choices.Length ||
                stored.Accepted.Any(value => !stored.Choices.Contains(value, StringComparer.Ordinal)))
                throw BrokenRubric();
        }
        else if (stored.Choices is { Length: > 0 })
            throw BrokenRubric();

        return stored;
    }

    internal static StructuredHomeworkScore Score(PracticePrivateAnswer rubric, JsonElement answer, JsonElement rows,bool foldExactDecimalSeparator=false)
    {
        // Validate the private snapshot even for blanks so missing/corrupt
        // source material cannot be disguised as an incorrect pupil answer.
        var stored = ReadRubric(rubric);
        var kind = stored.Kind;
        var hasScalar = !Missing(answer);
        var hasRows = !Missing(rows);
        if (hasScalar && hasRows) throw BadAnswer();

        if (kind == PracticeOrderedTable.Kind)
        {
            if (hasScalar) throw BadAnswer();
            if (!hasRows || rows.ValueKind == JsonValueKind.Array && rows.GetArrayLength() == 0)
                return new(null, kind);
            if (!PracticeOrderedTable.TryReadRows(rows, out var cells) ||
                cells.Length > stored.Spec!.MaxRows ||
                cells.Any(row => row.Length != stored.Spec.Columns))
                throw BadAnswer();

            // A correctly shaped empty grid is a blank, not an accepted
            // solution. An incomplete nonempty grid is a wrong attempt, not
            // a failure that prevents submitting the rest of the homework.
            if (cells.All(row => row.All(string.IsNullOrWhiteSpace)))
                return new(null, kind);
            if (!PracticeOrderedTable.TryNormalize(stored.Spec, cells, true, out var normalized))
                return new(false, kind);
            return new(PracticeOrderedTable.Matches(stored.Spec, stored.AcceptedTables!, normalized), kind);
        }

        if (hasRows) throw BadAnswer();
        if (!hasScalar) return new(null, kind);
        if (answer.ValueKind != JsonValueKind.String) throw BadAnswer();

        string? submitted;
        try
        {
            submitted = answer.GetString();
        }
        catch (Exception ex) when (ex is InvalidOperationException or JsonException)
        {
            throw BadAnswer();
        }

        var limit = kind == "manual" ? ManualAnswerLimit : ShortAnswerLimit;
        if (submitted is null || submitted.Length > limit || !WellFormed(submitted) ||
            submitted.Any(c => char.IsControl(c) && (kind != "manual" || c is not ('\r' or '\n' or '\t'))))
            throw BadAnswer();

        if (string.IsNullOrWhiteSpace(submitted) || kind == "manual")
            return new(null, kind);

        var comparison = kind == "exact" && rubric.Exam == "ЕГЭ" && rubric.Subject == "Русский язык"
            ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        // The new Studio formative lane explicitly uses Practice's current
        // exact scalar policy. Preserve existing native homework decisions by
        // default until compatibility of prior accepted spellings is reviewed.
        var fold=foldExactDecimalSeparator&&kind=="exact";
        return new(stored.Accepted!.Any(value => string.Equals(Canonical(value,fold), Canonical(submitted,fold), comparison)), kind);
    }
}
