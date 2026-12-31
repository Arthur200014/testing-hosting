using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Studio.Mechanics;

internal sealed record StudioSortBucket(string Id, string Label, string Criterion);
internal sealed record StudioSortCard(string Id, string Label);
internal sealed record StudioSortChoice(string Id, string Label);
internal sealed record StudioSortCorrection(
    string Prompt, StudioSortChoice[] Choices, string CorrectChoiceId, string Hint, string Explanation);
internal sealed record StudioSortRule(
    string CardId, string[][] AcceptedPlacements, string Hint, string Explanation,
    StudioSortCorrection Correction);
internal sealed record StudioMathSortDefinition(
    int Version, string Title, string Instruction, string Mode,
    StudioSortBucket[] Buckets, StudioSortCard[] Cards, StudioSortRule[] Rules, string Explanation);
internal sealed record StudioMathSortCommand(
    [property: JsonRequired] Guid OperationId, [property: JsonRequired] string? Kind,
    string? CardId = null, string[]? BucketIds = null, string? ChoiceId = null);

// Buckets and original cards are the intentional student deck. A remedial
// card is disclosed only when needed; no placement map or correction key.
internal sealed record StudioSortRemediation(string Prompt, StudioSortChoice[] Choices);
internal sealed record StudioSortCardState(
    string Id, string Label, string Phase, string[] PlacedBucketIds,
    StudioSortRemediation? Remediation, int Mistakes, string? Feedback);
internal sealed record StudioMathSortState(
    string Title, string Instruction, string Mode, StudioSortBucket[] Buckets,
    StudioSortCardState[] Cards, int Moves, int Mistakes, int HintsUsed,
    string? LastOutcome, string? Feedback, bool Completed);

/// <summary>
/// Many-to-one mathematical classification, not a matching quiz. "all"
/// requires the exact set of every applicable authored property; "one-of"
/// accepts one explicitly reviewed alternative basket. Wrong placement opens
/// an independent conceptual repair for that card. Even after repair the
/// original card must be sorted again. Pure formative replay, no grade.
/// </summary>
internal static partial class StudioMathSort
{
    internal const int MaximumMoves = 80;
    internal const int MaximumCards = 16;
    internal const int MaximumBuckets = 6;
    private const int MaximumAlternatives = 6;
    private enum Phase { Unplaced, Remedial, Placed }

    private sealed class CardProgress
    {
        internal Phase Phase { get; set; }
        internal string[] Placed { get; set; } = [];
        internal int Mistakes { get; set; }
        internal string? Feedback { get; set; }
    }

    internal static string? Validate(StudioMathSortDefinition? definition)
    {
        if (definition is null || definition.Version != 1 || definition.Mode is not ("all" or "one-of") ||
            !Text(definition.Title, 140) || !Text(definition.Instruction, 1000) || !Text(definition.Explanation, 1600) ||
            definition.Buckets is not { Length: >= 2 and <= MaximumBuckets } ||
            definition.Cards is not { Length: >= 4 and <= MaximumCards } ||
            definition.Rules is null || definition.Rules.Length != definition.Cards.Length)
            return "invalid_sort_definition";

        var buckets = new HashSet<string>(StringComparer.Ordinal);
        var bucketLabels = new HashSet<string>(StringComparer.Ordinal);
        foreach (var bucket in definition.Buckets)
            if (bucket is null || !Id(bucket.Id) || !Text(bucket.Label, 140) || !Text(bucket.Criterion, 400) ||
                !buckets.Add(bucket.Id) || !bucketLabels.Add(bucket.Label.Trim()))
                return "invalid_sort_bucket";

        var cards = new Dictionary<string, StudioSortCard>(StringComparer.Ordinal);
        var cardLabels = new HashSet<string>(StringComparer.Ordinal);
        foreach (var card in definition.Cards)
            if (card is null || !Id(card.Id) || !Text(card.Label, 600) ||
                !cards.TryAdd(card.Id, card) || !cardLabels.Add(card.Label.Trim()))
                return "invalid_sort_card";

        var ruleIds = new HashSet<string>(StringComparer.Ordinal);
        var allPatterns = new HashSet<string>(StringComparer.Ordinal);
        var bucketUse = buckets.ToDictionary(id => id, _ => new HashSet<string>(StringComparer.Ordinal), StringComparer.Ordinal);
        foreach (var rule in definition.Rules)
        {
            if (rule is null || !Id(rule.CardId) || !cards.TryGetValue(rule.CardId, out var card) ||
                !ruleIds.Add(rule.CardId) || !Text(rule.Hint, 500) || !Text(rule.Explanation, 800) ||
                rule.AcceptedPlacements is not { Length: >= 1 and <= MaximumAlternatives } ||
                definition.Mode == "all" && rule.AcceptedPlacements.Length != 1)
                return "invalid_sort_rule";

            var patterns = new HashSet<string>(StringComparer.Ordinal);
            foreach (var set in rule.AcceptedPlacements)
            {
                if (!UniqueIds(set, 1, definition.Mode == "one-of" ? 1 : MaximumBuckets) ||
                    !set.All(buckets.Contains) || !patterns.Add(SetKey(set)))
                    return "invalid_sort_placement";
                foreach (var id in set) bucketUse[id].Add(rule.CardId);
            }
            allPatterns.Add(string.Join("\u0001", patterns.Order(StringComparer.Ordinal)));

            var correction = rule.Correction;
            if (correction is null || !Text(correction.Prompt, 600) ||
                correction.Prompt.Trim() == card.Label.Trim() || !Text(correction.Hint, 500) ||
                !Text(correction.Explanation, 800) ||
                correction.Choices is not { Length: >= 2 and <= 6 })
                return "invalid_sort_correction";
            var choices = new HashSet<string>(StringComparer.Ordinal);
            var labels = new HashSet<string>(StringComparer.Ordinal);
            foreach (var option in correction.Choices)
                if (option is null || !Id(option.Id) || !Text(option.Label, 200) ||
                    !choices.Add(option.Id) || !labels.Add(option.Label.Trim()))
                    return "invalid_sort_correction";
            if (!Id(correction.CorrectChoiceId) || !choices.Contains(correction.CorrectChoiceId))
                return "invalid_sort_correction";
        }

        // Every basket is actually used. At least one basket serves multiple
        // cards and not every card has the identical answer pattern: this
        // prevents a disguised one-to-one matcher or decorative classification.
        if (bucketUse.Values.Any(uses => uses.Count == 0) || !bucketUse.Values.Any(uses => uses.Count > 1) ||
            allPatterns.Count < 2)
            return "degenerate_sort";
        return null;
    }

    internal static StudioMathSortState? Replay(StudioMathSortDefinition? definition,
        IReadOnlyList<StudioMathSortCommand?>? commands)
    {
        if (definition is null || Validate(definition) is not null ||
            commands is null || commands.Count > MaximumMoves) return null;
        var rules = definition.Rules.ToDictionary(r => r.CardId, StringComparer.Ordinal);
        var cards = definition.Cards.ToDictionary(c => c.Id, _ => new CardProgress(), StringComparer.Ordinal);
        var bucketIds = definition.Buckets.Select(b => b.Id).ToHashSet(StringComparer.Ordinal);
        var seen = new Dictionary<Guid, StudioMathSortCommand>();
        int mistakes = 0, hints = 0;
        bool completed = false;
        string? outcome = null, feedback = null;

        foreach (var command in commands)
        {
            if (command is null || command.OperationId == Guid.Empty) return null;
            if (seen.TryGetValue(command.OperationId, out var previous))
            {
                if (!SameCommand(previous, command)) return null;
                continue;
            }
            if (completed) return null;

            if (command.Kind == "finish")
            {
                if (command.CardId is not null || command.BucketIds is not null || command.ChoiceId is not null)
                    return null;
                var remaining = cards.Values.Count(c => c.Phase != Phase.Placed);
                if (remaining > 0)
                {
                    mistakes++;
                    outcome = "wrong";
                    feedback = $"Сортировка не завершена. Осталось распределить карточек: {remaining}.";
                }
                else
                {
                    completed = true;
                    outcome = "finished";
                    feedback = definition.Explanation;
                }
            }
            else
            {
                if (command.CardId is not { } id || !cards.TryGetValue(id, out var card) || card.Phase == Phase.Placed)
                    return null;
                var rule = rules[id];
                switch (command.Kind)
                {
                    case "place":
                        if (card.Phase != Phase.Unplaced || command.ChoiceId is not null ||
                            !UniqueIds(command.BucketIds, 1, definition.Mode == "one-of" ? 1 : MaximumBuckets) ||
                            !command.BucketIds!.All(bucketIds.Contains))
                            return null;
                        var selected = command.BucketIds!.ToHashSet(StringComparer.Ordinal);
                        if (rule.AcceptedPlacements.Any(selected.SetEquals))
                        {
                            card.Phase = Phase.Placed;
                            // Canonical basket order, independent of the order
                            // in which the pupil selected or moved the card.
                            card.Placed = definition.Buckets.Where(b => selected.Contains(b.Id)).Select(b => b.Id).ToArray();
                            outcome = "correct";
                            feedback = rule.Explanation;
                        }
                        else
                        {
                            card.Phase = Phase.Remedial;
                            mistakes++;
                            card.Mistakes++;
                            outcome = "wrong";
                            feedback = rule.Hint;
                        }
                        break;
                    case "correct":
                        if (card.Phase != Phase.Remedial || command.BucketIds is not null ||
                            command.ChoiceId is not { } choice || !rule.Correction.Choices.Any(c => c.Id == choice))
                            return null;
                        if (choice == rule.Correction.CorrectChoiceId)
                        {
                            card.Phase = Phase.Unplaced;
                            outcome = "correct";
                            feedback = rule.Correction.Explanation + " Теперь заново распредели исходную карточку.";
                        }
                        else
                        {
                            mistakes++;
                            card.Mistakes++;
                            outcome = "wrong";
                            feedback = rule.Correction.Hint;
                        }
                        break;
                    case "hint":
                        if (command.BucketIds is not null || command.ChoiceId is not null)
                            return null;
                        hints++;
                        outcome = "hint";
                        feedback = card.Phase == Phase.Remedial ? rule.Correction.Hint : rule.Hint;
                        break;
                    default:
                        return null;
                }
                card.Feedback = feedback;
            }
            seen.Add(command.OperationId, command with { BucketIds = command.BucketIds?.ToArray() });
        }

        var visible = definition.Cards.Select(c =>
        {
            var progress = cards[c.Id];
            var correction = rules[c.Id].Correction;
            return new StudioSortCardState(c.Id, c.Label, progress.Phase switch
            {
                Phase.Unplaced => "unplaced",
                Phase.Remedial => "remedial",
                _ => "placed"
            }, progress.Placed.ToArray(), progress.Phase == Phase.Remedial
                ? new StudioSortRemediation(correction.Prompt, correction.Choices.ToArray()) : null,
                progress.Mistakes, progress.Feedback);
        }).ToArray();
        return new(definition.Title, definition.Instruction, definition.Mode, definition.Buckets.ToArray(), visible,
            seen.Count, mistakes, hints, outcome, feedback, completed);
    }

    internal static bool SameCommand(StudioMathSortCommand left, StudioMathSortCommand right)
        => left.OperationId == right.OperationId && left.Kind == right.Kind && left.CardId == right.CardId &&
            left.ChoiceId == right.ChoiceId && (left.BucketIds is null && right.BucketIds is null ||
            left.BucketIds is not null && right.BucketIds is not null &&
            left.BucketIds.SequenceEqual(right.BucketIds, StringComparer.Ordinal));

    private static string SetKey(IEnumerable<string> values) => string.Join("\0", values.Order(StringComparer.Ordinal));
    private static bool UniqueIds(string[]? ids, int min, int max)
        => ids is not null && ids.Length >= min && ids.Length <= max && ids.All(Id) &&
            ids.Distinct(StringComparer.Ordinal).Count() == ids.Length;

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

    [GeneratedRegex(@"[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]|<(?:(?:/?[A-Za-z][A-Za-z0-9:-]*)(?:[ \t\r\n][^<>]*)?/?>|[!?])",
        RegexOptions.CultureInvariant | RegexOptions.NonBacktracking)]
    private static partial Regex UnsafeText();
}
