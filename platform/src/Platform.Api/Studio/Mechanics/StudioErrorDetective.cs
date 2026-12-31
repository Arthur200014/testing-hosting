using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Studio.Mechanics;

internal sealed record StudioDetectiveChoice(string Id, string Label);
internal sealed record StudioDetectiveCase(
    string Id,
    string Statement,
    StudioDetectiveChoice[] Steps,
    StudioDetectiveChoice[] ErrorTypes,
    string RepairPrompt,
    StudioDetectiveChoice[] RepairTokens);

// A published teacher artifact can eventually hold this separately. Never
// serialize these fields into a student view before their reveal boundary.
internal sealed record StudioDetectiveRubric(
    string CaseId,
    string ErrorStepId,
    string ErrorTypeId,
    string[][] AcceptedRepairs,
    string FindHint,
    string ClassifyHint,
    string RepairHint,
    string Explanation);
internal sealed record StudioDetectiveDefinition(
    int Version,
    string Title,
    StudioDetectiveCase[] Cases,
    StudioDetectiveRubric[] Rubrics);

internal sealed record StudioDetectiveCommand(
    [property: JsonRequired] Guid OperationId,
    [property: JsonRequired] string? CaseId,
    [property: JsonRequired] string? Kind,
    string? Choice = null,
    string[]? TokenIds = null);

// This is the complete, stage-gated student projection; no teacher definition
// or authoritative mark, student identity, rubric, answer map or BKT evidence.
internal sealed record StudioDetectiveState(
    string Title,
    string? CaseId,
    string Phase,
    string Prompt,
    string? Statement,
    string? IdentifiedStep,
    string? DiagnosedError,
    StudioDetectiveChoice[] Choices,
    StudioDetectiveChoice[] Tokens,
    string[] CompletedCases,
    int Moves,
    int Mistakes,
    int HintsUsed,
    string? LastOutcome,
    string? Feedback,
    bool Completed);

/// <summary>
/// A private, version-pinned formative mechanic. Pure replay accepts raw actions
/// only: find a false mathematical step, identify why, then construct an ordered
/// replacement with mathematical tokens. No endpoint, persistence or official grade.
/// </summary>
internal static partial class StudioErrorDetective
{
    internal const int MaximumMoves = 80;
    internal const int MaximumCases = 8;
    private const int MaximumRepairTokens = 12;
    private const int MaximumTokenPool = 16;

    private enum Stage { Find, Classify, Repair, Review, Finished }

    // Structural admission, not a proof of mathematical truth. Authored content
    // must pass a separate verification before it can ever be published.
    internal static string? Validate(StudioDetectiveDefinition? definition)
    {
        if (definition is null || definition.Version != 1 || !Text(definition.Title, 140) ||
            definition.Cases is null || definition.Cases.Length is < 1 or > MaximumCases ||
            definition.Rubrics is null || definition.Rubrics.Length != definition.Cases.Length)
            return "invalid_detective_definition";

        var cases = new Dictionary<string, StudioDetectiveCase>(StringComparer.Ordinal);
        foreach (var item in definition.Cases)
        {
            if (item is null || !Id(item.Id) || !Text(item.Statement, 1600) ||
                !Choices(item.Steps, 2, 6, 480) || !Choices(item.ErrorTypes, 2, 6, 200) ||
                !Text(item.RepairPrompt, 800) || !Choices(item.RepairTokens, 3, MaximumTokenPool, 100) ||
                !cases.TryAdd(item.Id, item))
                return "invalid_detective_case";
        }

        var rubricIds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var rubric in definition.Rubrics)
        {
            if (rubric is null || !Id(rubric.CaseId) || !cases.TryGetValue(rubric.CaseId, out var item) ||
                !rubricIds.Add(rubric.CaseId) ||
                !item.Steps.Any(step => step.Id == rubric.ErrorStepId) ||
                !item.ErrorTypes.Any(type => type.Id == rubric.ErrorTypeId) ||
                rubric.AcceptedRepairs is null || rubric.AcceptedRepairs.Length is < 1 or > 3 ||
                !Text(rubric.FindHint, 500) || !Text(rubric.ClassifyHint, 500) ||
                !Text(rubric.RepairHint, 500) || !Text(rubric.Explanation, 1200))
                return "invalid_detective_rubric";

            var accepted = new HashSet<string>(StringComparer.Ordinal);
            foreach (var repair in rubric.AcceptedRepairs)
            {
                if (!ValidRepair(item, repair) || !accepted.Add(string.Join("\0", repair)))
                    return "invalid_detective_repair";
            }
        }
        return null;
    }

    /// <summary>
    /// Replay the ordered, authoritative input history for one immutable game
    /// definition. Exact operations are idempotent by value, including token order.
    /// No state transition on invalid ID, skip, forged option, or conflicting replay.
    /// </summary>
    internal static StudioDetectiveState? Replay(StudioDetectiveDefinition? definition,
        IReadOnlyList<StudioDetectiveCommand?>? commands)
    {
        if (definition is null || Validate(definition) is not null ||
            commands is null || commands.Count > MaximumMoves) return null;

        var rubrics = definition.Rubrics.ToDictionary(r => r.CaseId, StringComparer.Ordinal);
        var seen = new Dictionary<Guid, StudioDetectiveCommand>();
        var solved = new List<string>();
        var caseIndex = 0;
        var stage = Stage.Find;
        var mistakes = 0;
        var hints = 0;
        string? outcome = null, feedback = null;

        foreach (var command in commands)
        {
            if (command is null || command.OperationId == Guid.Empty) return null;
            if (seen.TryGetValue(command.OperationId, out var previous))
            {
                if (!SameCommand(previous, command)) return null;
                continue;
            }

            if (stage == Stage.Finished) return null;
            var item = definition.Cases[caseIndex];
            var rubric = rubrics[item.Id];
            if (command.CaseId != item.Id) return null;

            if (command.Kind == "hint")
            {
                if (command.Choice is not null || command.TokenIds is not null || stage == Stage.Review)
                    return null;
                hints++;
                feedback = Hint(stage, rubric);
                outcome = "hint";
            }
            else if (stage == Stage.Review)
            {
                if (command.Kind != "continue" || command.Choice is not null || command.TokenIds is not null)
                    return null;
                caseIndex++;
                stage = caseIndex == definition.Cases.Length ? Stage.Finished : Stage.Find;
                outcome = "continued";
                feedback = null;
            }
            else
            {
                bool correct;
                switch (stage)
                {
                    case Stage.Find:
                        if (command.Kind != "find" || command.TokenIds is not null ||
                            !item.Steps.Any(step => step.Id == command.Choice)) return null;
                        correct = command.Choice == rubric.ErrorStepId;
                        break;
                    case Stage.Classify:
                        if (command.Kind != "classify" || command.TokenIds is not null ||
                            !item.ErrorTypes.Any(type => type.Id == command.Choice)) return null;
                        correct = command.Choice == rubric.ErrorTypeId;
                        break;
                    case Stage.Repair:
                        if (command.Kind != "repair" || command.Choice is not null ||
                            !ValidRepair(item, command.TokenIds)) return null;
                        correct = rubric.AcceptedRepairs.Any(sequence =>
                            sequence.SequenceEqual(command.TokenIds!, StringComparer.Ordinal));
                        break;
                    default:
                        return null;
                }

                if (!correct)
                {
                    mistakes++;
                    outcome = "wrong";
                    feedback = Hint(stage, rubric);
                }
                else
                {
                    outcome = "correct";
                    switch (stage)
                    {
                        case Stage.Find:
                            stage = Stage.Classify;
                            feedback = "Ошибка найдена. Определи её математическую причину.";
                            break;
                        case Stage.Classify:
                            stage = Stage.Repair;
                            feedback = "Причина определена. Теперь собери исправленный шаг.";
                            break;
                        case Stage.Repair:
                            stage = Stage.Review;
                            solved.Add(item.Id);
                            feedback = rubric.Explanation;
                            break;
                    }
                }
            }

            // Do not retain an aliased token array even within the replay.
            seen.Add(command.OperationId, command with { TokenIds = command.TokenIds?.ToArray() });
        }

        if (stage == Stage.Finished)
            return new(definition.Title, null, "finished", "Расследование завершено.", null, null, null,
                [], [], solved.ToArray(), seen.Count, mistakes, hints, outcome, null, true);

        var current = definition.Cases[caseIndex];
        var currentRubric = rubrics[current.Id];
        return new(definition.Title, current.Id, Phase(stage), Prompt(stage, current), current.Statement,
            stage == Stage.Find ? null : current.Steps.Single(step => step.Id == currentRubric.ErrorStepId).Label,
            stage is Stage.Repair or Stage.Review
                ? current.ErrorTypes.Single(type => type.Id == currentRubric.ErrorTypeId).Label : null,
            stage switch { Stage.Find => current.Steps.ToArray(), Stage.Classify => current.ErrorTypes.ToArray(), _ => [] },
            stage == Stage.Repair ? current.RepairTokens.ToArray() : [],
            solved.ToArray(), seen.Count, mistakes, hints, outcome, feedback, false);
    }

    private static string Hint(Stage stage, StudioDetectiveRubric rubric) => stage switch
    {
        Stage.Find => rubric.FindHint,
        Stage.Classify => rubric.ClassifyHint,
        Stage.Repair => rubric.RepairHint,
        _ => throw new InvalidOperationException("Hints are not available after the case is solved.")
    };

    private static string Phase(Stage stage) => stage switch
    {
        Stage.Find => "find",
        Stage.Classify => "classify",
        Stage.Repair => "repair",
        Stage.Review => "review",
        _ => "finished"
    };

    private static string Prompt(Stage stage, StudioDetectiveCase item) => stage switch
    {
        Stage.Find => "Найди одну математически неверную строку. Проверки в черновике оценивай по исходному условию.",
        Stage.Classify => "Определи тип найденной ошибки.",
        Stage.Repair => item.RepairPrompt,
        Stage.Review => "Изучи объяснение и переходи к следующему делу.",
        _ => "Расследование завершено."
    };

    internal static bool SameCommand(StudioDetectiveCommand left, StudioDetectiveCommand right) =>
        left.OperationId == right.OperationId && left.CaseId == right.CaseId && left.Kind == right.Kind &&
        left.Choice == right.Choice && (left.TokenIds is null && right.TokenIds is null ||
        left.TokenIds is not null && right.TokenIds is not null &&
        left.TokenIds.SequenceEqual(right.TokenIds, StringComparer.Ordinal));

    private static bool ValidRepair(StudioDetectiveCase item, string[]? tokens) =>
        tokens is { Length: >= 2 and <= MaximumRepairTokens } &&
        tokens.Distinct(StringComparer.Ordinal).Count() == tokens.Length &&
        tokens.All(id => item.RepairTokens.Any(token => token.Id == id));

    private static bool Choices(StudioDetectiveChoice[]? choices, int min, int max, int labelLength)
    {
        if (choices is null || choices.Length < min || choices.Length > max) return false;
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var labels = new HashSet<string>(StringComparer.Ordinal);
        foreach (var choice in choices)
            if (choice is null || !Id(choice.Id) || !Text(choice.Label, labelLength) ||
                !ids.Add(choice.Id) || !labels.Add(choice.Label.Trim())) return false;
        return true;
    }

    private static bool Id(string? id) => id is not null && Identifier().IsMatch(id);

    private static bool Text(string? text, int limit)
    {
        if (string.IsNullOrWhiteSpace(text) || !text.Any(c => !char.IsWhiteSpace(c) && c != '\uFEFF') ||
            text.Length > limit || UnsafeText().IsMatch(text)) return false;
        for (var index = 0; index < text.Length; index++)
        {
            if (!char.IsSurrogate(text[index])) continue;
            if (!char.IsHighSurrogate(text[index]) || index + 1 == text.Length || !char.IsLowSurrogate(text[index + 1]))
                return false;
            index++;
        }
        return true;
    }

    [GeneratedRegex(@"\A[A-Za-z0-9][A-Za-z0-9_-]{0,63}\z", RegexOptions.CultureInvariant)]
    private static partial Regex Identifier();

    // Keep ordinary mathematical inequalities, but never HTML tags, active markup
    // or unrenderable control characters in an eventual student projection.
    [GeneratedRegex(@"[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]|<(?:(?:/?[A-Za-z][A-Za-z0-9:-]*)(?:[ \t\r\n][^<>]*)?/?>|[!?])",
        RegexOptions.CultureInvariant | RegexOptions.NonBacktracking)]
    private static partial Regex UnsafeText();
}
