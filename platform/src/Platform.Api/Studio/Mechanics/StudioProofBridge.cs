using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Studio.Mechanics;

internal sealed record StudioBridgeClaim(string Id, string Label);
internal sealed record StudioBridgeReason(string Id, string Label);

// The private authored edge is a conjunction of already justified premises,
// one admissible theorem/reason, and one consequent. No general theorem prover.
internal sealed record StudioBridgeRule(
    string Id, string ClaimId, string ReasonId, string[] PremiseIds, string Hint);
internal sealed record StudioProofBridgeDefinition(
    int Version, string Title, string Statement,
    StudioBridgeClaim[] Claims, StudioBridgeReason[] Reasons,
    string[] GivenIds, string[] GoalIds, StudioBridgeRule[] Rules, string Explanation);
internal sealed record StudioProofBridgeCommand(
    [property: JsonRequired] Guid OperationId,
    [property: JsonRequired] string? Kind,
    string? ClaimId = null, string? ReasonId = null, string[]? PremiseIds = null);
internal sealed record StudioBridgePlacedStep(string ClaimId, string ReasonId, string[] PremiseIds);

// All claim and theorem cards are intentionally visible in this guided
// exercise. Private rule edges and final explanation are never serialized
// wholesale into a learner state; successful steps reveal only their own edge.
internal sealed record StudioProofBridgeState(
    string Title, string Statement, StudioBridgeClaim[] Claims, StudioBridgeReason[] Reasons,
    string[] GivenIds, string[] GoalIds, StudioBridgePlacedStep[] Steps, string[] EstablishedIds,
    int Moves, int Mistakes, int HintsUsed, string? LastOutcome, string? Feedback, bool Completed);

/// <summary>
/// A bounded authored proof-construction mechanic: make a verified chain of
/// claims from given facts and theorem cards. The private dependency graph
/// supports any valid topological order and alternative authored derivations.
/// This is guided practice; it does not assess arbitrary open proofs or marks.
/// </summary>
internal static partial class StudioProofBridge
{
    internal const int MaximumMoves = 80;
    internal const int MaximumPremises = 6;
    private const int MaximumClaims = 32;
    private const int MaximumReasons = 24;
    private const int MaximumRules = 48;

    internal static string? Validate(StudioProofBridgeDefinition? definition)
    {
        if (definition is null || definition.Version != 1 || !Text(definition.Title, 140) ||
            !Text(definition.Statement, 1600) || !Text(definition.Explanation, 1600) ||
            definition.Claims is not { Length: >= 3 and <= MaximumClaims } ||
            definition.Reasons is not { Length: >= 2 and <= MaximumReasons } ||
            definition.Rules is not { Length: >= 1 and <= MaximumRules } ||
            !DistinctIds(definition.GivenIds, 1, 8) || !DistinctIds(definition.GoalIds, 1, 4))
            return "invalid_bridge_definition";

        var claims = new HashSet<string>(StringComparer.Ordinal);
        var claimLabels = new HashSet<string>(StringComparer.Ordinal);
        foreach (var claim in definition.Claims)
            if (claim is null || !Id(claim.Id) || !Text(claim.Label, 300) ||
                !claims.Add(claim.Id) || !claimLabels.Add(claim.Label.Trim()))
                return "invalid_bridge_claim";

        var reasons = new HashSet<string>(StringComparer.Ordinal);
        var reasonLabels = new HashSet<string>(StringComparer.Ordinal);
        foreach (var reason in definition.Reasons)
            if (reason is null || !Id(reason.Id) || !Text(reason.Label, 300) ||
                !reasons.Add(reason.Id) || !reasonLabels.Add(reason.Label.Trim()))
                return "invalid_bridge_reason";

        var givens = definition.GivenIds.ToHashSet(StringComparer.Ordinal);
        if (!givens.IsSubsetOf(claims) || !definition.GoalIds.All(id => claims.Contains(id) && !givens.Contains(id)))
            return "invalid_bridge_reference";

        var ids = new HashSet<string>(StringComparer.Ordinal);
        var semanticEdges = new HashSet<string>(StringComparer.Ordinal);
        var outgoing = claims.ToDictionary(id => id, _ => new HashSet<string>(StringComparer.Ordinal), StringComparer.Ordinal);
        var incoming = claims.ToDictionary(id => id, _ => new HashSet<string>(StringComparer.Ordinal), StringComparer.Ordinal);
        foreach (var rule in definition.Rules)
        {
            if (rule is null || !Id(rule.Id) || !ids.Add(rule.Id) || !Id(rule.ClaimId) || !Id(rule.ReasonId) ||
                !claims.Contains(rule.ClaimId) || givens.Contains(rule.ClaimId) || !reasons.Contains(rule.ReasonId) ||
                !Text(rule.Hint, 500) || !DistinctIds(rule.PremiseIds, 1, MaximumPremises) ||
                !rule.PremiseIds.All(p => p != rule.ClaimId && claims.Contains(p)))
                return "invalid_bridge_rule";
            var key = rule.ClaimId + "\0" + rule.ReasonId + "\0" +
                string.Join("\0", rule.PremiseIds.Order(StringComparer.Ordinal));
            if (!semanticEdges.Add(key)) return "duplicate_bridge_rule";
            foreach (var premise in rule.PremiseIds)
            {
                outgoing[premise].Add(rule.ClaimId);
                incoming[rule.ClaimId].Add(premise);
            }
        }

        // Even alternative edges must form one finite acyclic union. A node
        // can't be established by circular reasoning, directly or indirectly.
        var indegree = incoming.ToDictionary(pair => pair.Key, pair => pair.Value.Count, StringComparer.Ordinal);
        var ready = new Queue<string>(claims.Where(id => indegree[id] == 0));
        var visited = 0;
        while (ready.TryDequeue(out var current))
        {
            visited++;
            foreach (var next in outgoing[current])
                if (--indegree[next] == 0) ready.Enqueue(next);
        }
        if (visited != claims.Count) return "cyclic_bridge";

        // Hyperedge reachability requires *every* premise, not any one.
        var reachable = new HashSet<string>(givens, StringComparer.Ordinal);
        bool changed;
        do
        {
            changed = false;
            foreach (var rule in definition.Rules)
                if (rule.PremiseIds.All(reachable.Contains)) changed |= reachable.Add(rule.ClaimId);
        } while (changed);
        if (!reachable.SetEquals(claims)) return "unreachable_bridge_claim";

        // Do not admit decorative derived cards with no relation to the goal.
        var relevant = definition.GoalIds.ToHashSet(StringComparer.Ordinal);
        var ancestors = new Queue<string>(relevant);
        while (ancestors.TryDequeue(out var id))
            foreach (var premise in incoming[id])
                if (relevant.Add(premise)) ancestors.Enqueue(premise);
        if (claims.Any(id => !givens.Contains(id) && !relevant.Contains(id))) return "irrelevant_bridge_claim";
        return null;
    }

    internal static StudioProofBridgeState? Replay(StudioProofBridgeDefinition? definition,
        IReadOnlyList<StudioProofBridgeCommand?>? commands)
    {
        if (definition is null || Validate(definition) is not null ||
            commands is null || commands.Count > MaximumMoves) return null;
        var claims = definition.Claims.ToDictionary(c => c.Id, StringComparer.Ordinal);
        var reasons = definition.Reasons.ToDictionary(r => r.Id, StringComparer.Ordinal);
        var rules = definition.Rules.OrderBy(r => r.Id, StringComparer.Ordinal).ToArray();
        var established = definition.GivenIds.ToHashSet(StringComparer.Ordinal);
        var steps = new List<StudioBridgePlacedStep>();
        var seen = new Dictionary<Guid, StudioProofBridgeCommand>();
        var completed = false;
        int mistakes = 0, hints = 0;
        string? outcome = null, feedback = null;

        string ClaimText(string id) => claims[id].Label.TrimEnd().TrimEnd('.', ';', ':');
        string ListClaims(IEnumerable<string> ids) => string.Join("; ", ids.Select(ClaimText));
        bool GoalsReady() => definition.GoalIds.All(established.Contains);

        foreach (var command in commands)
        {
            if (command is null || command.OperationId == Guid.Empty) return null;
            if (seen.TryGetValue(command.OperationId, out var previous))
            {
                if (!SameCommand(previous, command)) return null;
                continue;
            }
            if (completed) return null;
            switch (command.Kind)
            {
                case "prove":
                    if (command.ClaimId is not { } target || !claims.ContainsKey(target) || established.Contains(target) ||
                        command.ReasonId is not { } reason || !reasons.ContainsKey(reason) ||
                        !DistinctIds(command.PremiseIds, 0, MaximumPremises) ||
                        !command.PremiseIds!.All(claims.ContainsKey))
                        return null;

                    var selected = command.PremiseIds!.ToHashSet(StringComparer.Ordinal);
                    var candidates = rules.Where(r => r.ClaimId == target && r.ReasonId == reason).ToArray();
                    var exact = candidates.FirstOrDefault(r => selected.SetEquals(r.PremiseIds));
                    if (exact is not null && exact.PremiseIds.All(established.Contains))
                    {
                        established.Add(target);
                        // Preserve the canonical author's premise order; the
                        // pupil may choose the same mathematical set in any order.
                        steps.Add(new(target, reason, exact.PremiseIds.ToArray()));
                        outcome = "correct";
                        feedback = GoalsReady()
                            ? "Все требуемые утверждения доказаны. Проверь цепочку и заверши мост."
                            : "Связь обоснована. Можно использовать новое утверждение в следующих шагах.";
                    }
                    else
                    {
                        mistakes++;
                        outcome = "wrong";
                        if (exact is not null)
                        {
                            feedback = "Сначала обоснуй недостающие утверждения: " +
                                ListClaims(exact.PremiseIds.Where(p => !established.Contains(p))) + ".";
                        }
                        else if (candidates.Length != 0)
                        {
                            // Pick a deterministic nearest authored edge for
                            // remedial feedback, not an arbitrary hidden solution.
                            var closest = candidates.OrderBy(r => r.PremiseIds.Count(p => !selected.Contains(p)) +
                                selected.Count(p => !r.PremiseIds.Contains(p, StringComparer.Ordinal))).First();
                            var missing = closest.PremiseIds.Where(p => !selected.Contains(p)).ToArray();
                            var extraneous = selected.Where(p => !closest.PremiseIds.Contains(p, StringComparer.Ordinal)).Order(StringComparer.Ordinal).ToArray();
                            feedback = (missing.Length > 0 ? "Не хватает основания: " + ListClaims(missing) + ". " : "") +
                                (extraneous.Length > 0 ? "Лишние предпосылки: " + ListClaims(extraneous) + ". " : "") +
                                closest.Hint;
                        }
                        else
                        {
                            var useful = rules.Where(r => r.ClaimId == target)
                                .OrderBy(r => r.PremiseIds.Count(p => !established.Contains(p))).First();
                            feedback = "Выбранное основание не обосновывает это утверждение. " + useful.Hint;
                        }
                    }
                    break;
                case "hint":
                    if (HasPayload(command)) return null;
                    hints++;
                    outcome = "hint";
                    var needed = definition.GoalIds.Where(id => !established.Contains(id)).ToHashSet(StringComparer.Ordinal);
                    var frontier = new Queue<string>(needed);
                    while (frontier.TryDequeue(out var pending))
                        foreach (var premise in rules.Where(r => r.ClaimId == pending).SelectMany(r => r.PremiseIds))
                            if (!established.Contains(premise) && needed.Add(premise)) frontier.Enqueue(premise);
                    var next = rules.FirstOrDefault(r => needed.Contains(r.ClaimId) &&
                        r.PremiseIds.All(established.Contains));
                    feedback = GoalsReady() ? "Все цели доказаны. Проверь цепочку и заверши мост."
                        : next is not null ? "Один из возможных шагов: " + ClaimText(next.ClaimId) + ". " + next.Hint
                        : throw new InvalidOperationException("Validated acyclic bridge has no reachable step.");
                    break;
                case "finish":
                    if (HasPayload(command)) return null;
                    if (!GoalsReady())
                    {
                        mistakes++;
                        outcome = "wrong";
                        feedback = "Мост ещё не завершён. Докажи: " +
                            ListClaims(definition.GoalIds.Where(id => !established.Contains(id))) + ".";
                    }
                    else
                    {
                        completed = true;
                        outcome = "finished";
                        feedback = definition.Explanation;
                    }
                    break;
                default:
                    return null;
            }
            seen.Add(command.OperationId, command with { PremiseIds = command.PremiseIds?.ToArray() });
        }

        return new(definition.Title, definition.Statement, definition.Claims.ToArray(), definition.Reasons.ToArray(),
            definition.GivenIds.ToArray(), definition.GoalIds.ToArray(), steps.ToArray(),
            definition.Claims.Where(c => established.Contains(c.Id)).Select(c => c.Id).ToArray(),
            seen.Count, mistakes, hints, outcome, feedback, completed);
    }

    internal static bool SameCommand(StudioProofBridgeCommand left, StudioProofBridgeCommand right)
        => left.OperationId == right.OperationId && left.Kind == right.Kind && left.ClaimId == right.ClaimId &&
            left.ReasonId == right.ReasonId && (left.PremiseIds is null && right.PremiseIds is null ||
            left.PremiseIds is not null && right.PremiseIds is not null &&
            left.PremiseIds.SequenceEqual(right.PremiseIds, StringComparer.Ordinal));

    private static bool HasPayload(StudioProofBridgeCommand command)
        => command.ClaimId is not null || command.ReasonId is not null || command.PremiseIds is not null;

    private static bool DistinctIds(string[]? ids, int minimum, int maximum)
        => ids is not null && ids.Length >= minimum && ids.Length <= maximum &&
            ids.All(Id) && ids.Distinct(StringComparer.Ordinal).Count() == ids.Length;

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
