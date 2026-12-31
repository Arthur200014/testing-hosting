using System.Text.Json;
using TestingHosting.Platform.Studio.Mechanics;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioProofBridgeTests
{
    private static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web);
    private sealed record FixtureCase(string Id, StudioProofBridgeDefinition Definition, string[][] ReviewedPaths);

    [Fact]
    public void All_four_exact_reviewed_cases_admit_each_verified_topological_or_alternative_path()
    {
        var fixtures = Fixtures();
        Assert.Equal(["oge-24-1", "oge-24-3", "oge-24-5", "ege-17-25-a"], fixtures.Select(f => f.Id));
        Assert.Equal(33, fixtures.Sum(f => f.Definition.Rules.Length));
        foreach (var fixture in fixtures)
        {
            var definition = fixture.Definition;
            Assert.Null(StudioProofBridge.Validate(definition));
            var index = definition.Rules.ToDictionary(r => r.Id, StringComparer.Ordinal);
            var encountered = new HashSet<string>();
            foreach (var path in fixture.ReviewedPaths)
            {
                var moves = path.Select(id => Prove(index[id], reversePremises: true)).ToArray();
                var ready = Replay(definition, moves);
                Assert.False(ready.Completed);
                Assert.All(definition.GoalIds, goal => Assert.Contains(goal, ready.EstablishedIds));
                Assert.Equal(path.Length, ready.Steps.Length);
                Assert.Equal(0, ready.Mistakes);
                Assert.Equal(0, ready.HintsUsed);
                Assert.NotEqual(definition.Explanation, ready.Feedback);

                var done = Replay(definition, [.. moves, Finish()]);
                Assert.True(done.Completed);
                Assert.Equal("finished", done.LastOutcome);
                Assert.Equal(definition.Explanation, done.Feedback);
                Assert.Equal(path.Length + 1, done.Moves);
                foreach (var id in path) encountered.Add(id);

                // Replay confirms the resulting sequence is a genuine DAG
                // order, not a cursor forced through an arbitrary list.
                var established = definition.GivenIds.ToHashSet();
                foreach (var step in done.Steps)
                {
                    Assert.All(step.PremiseIds, p => Assert.Contains(p, established));
                    Assert.DoesNotContain(step.ClaimId, established);
                    established.Add(step.ClaimId);
                }
            }
            Assert.True(encountered.SetEquals(index.Keys), $"Fixture {fixture.Id} must exercise every verified edge.");
        }

        // The EGE exercise can finish the converse-median route without
        // proving the optional circumcircle branch, or take that branch.
        var ege = fixtures.Single(c => c.Id == "ege-17-25-a");
        var byId = ege.Definition.Rules.ToDictionary(r => r.Id);
        var direct = Replay(ege.Definition, [.. ege.ReviewedPaths[0].Select(i => Prove(byId[i])), Finish()]);
        var circular = Replay(ege.Definition, [.. ege.ReviewedPaths[2].Select(i => Prove(byId[i])), Finish()]);
        Assert.DoesNotContain("circle", direct.EstablishedIds);
        Assert.Contains("circle", circular.EstablishedIds);
        Assert.True(direct.Completed && circular.Completed);
    }

    [Fact]
    public void Premature_finish_and_missing_or_unproven_premises_never_establish_a_goal()
    {
        var d = Fixtures().Single(f => f.Id == "ege-17-25-a").Definition;
        var r = d.Rules.ToDictionary(x => x.Id);
        var early = Finish();
        var premature = Replay(d, [early]);
        Assert.False(premature.Completed);
        Assert.Equal("wrong", premature.LastOutcome);
        Assert.Contains("Докажи:", premature.Feedback);
        Assert.Empty(premature.Steps);
        var missingSelections = new StudioProofBridgeCommand(Guid.NewGuid(), "prove", "goal", "converse", []);
        var missing = Replay(d, [early, missingSelections]);
        Assert.Contains("Не хватает основания", missing.Feedback);
        Assert.Contains(d.Claims.Single(c => c.Id == "mid").Label.TrimEnd('.'), missing.Feedback);
        Assert.Contains(d.Claims.Single(c => c.Id == "half").Label.TrimEnd('.'), missing.Feedback);

        var d04 = Prove(r["d04"]);
        var unproven = Replay(d, [early, missingSelections, d04]);
        Assert.Contains("Сначала обоснуй", unproven.Feedback);
        Assert.DoesNotContain("goal", unproven.EstablishedIds);
        Assert.Empty(unproven.Steps);
        var hint = new StudioProofBridgeCommand(Guid.NewGuid(), "hint");
        var suggested = Replay(d, [early, missingSelections, d04, hint]);
        Assert.Equal(3, suggested.Mistakes);
        Assert.Equal(1, suggested.HintsUsed);
        Assert.Equal("hint", suggested.LastOutcome);
        Assert.Empty(suggested.Steps);

        // Independent ratio branch is allowed before proving the midpoint.
        var ratio = Prove(r["d02"]);
        var half = Prove(r["d03"]);
        var midpoint = Prove(r["d01"]);
        var wrongReason = new StudioProofBridgeCommand(Guid.NewGuid(), "prove", "goal", "area", ["mid", "half"]);
        var extras = new StudioProofBridgeCommand(Guid.NewGuid(), "prove", "goal", "converse", ["mid", "half", "given"]);
        var notYet = Replay(d, [early, missingSelections, d04, hint, ratio, half, midpoint, wrongReason, extras]);
        Assert.Equal(5, notYet.Mistakes);
        Assert.Equal(1, notYet.HintsUsed);
        Assert.Equal(3, notYet.Steps.Length);
        Assert.DoesNotContain("goal", notYet.EstablishedIds);
        Assert.Contains("Лишние предпосылки", notYet.Feedback);
        var repaired = Replay(d, [early, missingSelections, d04, hint, ratio, half, midpoint, wrongReason, extras,
            Prove(r["d04"]), Finish()]);
        Assert.True(repaired.Completed);
        Assert.Equal(5, repaired.Mistakes);
        Assert.Equal(1, repaired.HintsUsed);
    }

    [Fact]
    public void A_bridge_with_multiple_goals_requires_every_goal_not_just_one()
    {
        var original = Fixtures().Single(f => f.Id == "ege-17-25-a");
        // A hypothetical teacher requires both the right angle and its
        // circumcircle construction, reusing reviewed facts and rules.
        var d = original.Definition with { GoalIds = ["goal", "circle"] };
        Assert.Null(StudioProofBridge.Validate(d));
        var index = d.Rules.ToDictionary(r => r.Id);
        var direct = original.ReviewedPaths[0].Select(i => Prove(index[i])).ToArray();
        var premature = Finish();
        var partial = Replay(d, [.. direct, premature]);
        Assert.Contains("goal", partial.EstablishedIds);
        Assert.DoesNotContain("circle", partial.EstablishedIds);
        Assert.False(partial.Completed);
        Assert.Contains(d.Claims.Single(c => c.Id == "circle").Label.TrimEnd('.'), partial.Feedback);
        var hint = new StudioProofBridgeCommand(Guid.NewGuid(), "hint");
        var next = Replay(d, [.. direct, premature, hint]);
        Assert.Contains(d.Claims.Single(c => c.Id == "equal").Label.TrimEnd('.'), next.Feedback);
        var done = Replay(d, [.. direct, premature, hint, Prove(index["d05"]), Prove(index["d06"]), Finish()]);
        Assert.True(done.Completed);
        Assert.All(d.GoalIds, goal => Assert.Contains(goal, done.EstablishedIds));
    }

    [Fact]
    public void Exact_operation_retry_is_idempotent_by_value_and_cannot_rewrite_or_skip()
    {
        var f = Fixtures()[1];
        var d = f.Definition;
        var rule = d.Rules.Single(r => r.Id == "b01");
        var first = Prove(rule);
        var retry = first with { PremiseIds = first.PremiseIds!.ToArray() };
        var current = Replay(d, [first, retry]);
        Assert.Equal(1, current.Moves);
        Assert.Single(current.Steps);
        Assert.Equal(rule.PremiseIds, current.Steps[0].PremiseIds);
        Assert.Null(StudioProofBridge.Replay(d, [first, first with { PremiseIds = first.PremiseIds!.Reverse().ToArray() }]));
        Assert.Null(StudioProofBridge.Replay(d, [first, first with { ReasonId = "asa" }]));
        Assert.Null(StudioProofBridge.Replay(d, [first, Prove(rule)])); // same claim, new op
        Assert.Null(StudioProofBridge.Replay(d, [first with { OperationId = Guid.Empty }]));
        Assert.Null(StudioProofBridge.Replay(d, [first with { ClaimId = "forged" }]));
        Assert.Null(StudioProofBridge.Replay(d, [first with { ReasonId = "forged" }]));
        Assert.Null(StudioProofBridge.Replay(d, [first with { PremiseIds = ["forged"] }]));
        Assert.Null(StudioProofBridge.Replay(d, [first with { PremiseIds = ["par", "par"] }]));
        Assert.Null(StudioProofBridge.Replay(d, [Finish() with { ClaimId = "goal" }]));

        var rules = d.Rules.ToDictionary(r => r.Id);
        StudioProofBridgeCommand[] moves = [.. f.ReviewedPaths[0].Select(i => Prove(rules[i])), Finish()];
        var done = Replay(d, [.. moves, moves[0], moves[^1]]);
        Assert.True(done.Completed);
        Assert.Equal(moves.Length, done.Moves);
        Assert.Null(StudioProofBridge.Replay(d, [.. moves, Finish()]));
    }

    [Fact]
    public void Definition_fails_closed_for_circular_unreachable_or_decorative_graphs_and_invalid_keys()
    {
        var d = Fixtures().Single(f => f.Id == "ege-17-25-a").Definition;
        var edge = d.Rules.Single(r => r.Id == "d03");
        Assert.Equal("duplicate_bridge_rule", StudioProofBridge.Validate(d with
        { Rules = [.. d.Rules, edge with { Id = "duplicate", PremiseIds = edge.PremiseIds.Reverse().ToArray() }] }));
        // Even a graph with one valid path must not admit a circular
        // alternative dependency: ratio -> half -> ratio.
        Assert.Equal("cyclic_bridge", StudioProofBridge.Validate(d with
        { Rules = [.. d.Rules, new("cycle", "ratio", "substitution", ["half"], "Цикл")] }));
        Assert.Equal("unreachable_bridge_claim", StudioProofBridge.Validate(d with
        { Rules = d.Rules.Where(r => r.ClaimId != "half").ToArray() }));
        Assert.Equal("irrelevant_bridge_claim", StudioProofBridge.Validate(d with
        {
            Claims = [.. d.Claims, new("decoration", "Лишняя, не связанная с целью карточка")],
            Rules = [.. d.Rules, new("extra", "decoration", "median-def", ["medians"], "Нет связи с целью")]
        }));
        Assert.Equal("invalid_bridge_reference", StudioProofBridge.Validate(d with { GoalIds = ["medians"] }));
        Assert.Equal("invalid_bridge_reference", StudioProofBridge.Validate(d with { GivenIds = ["missing"] }));
        Assert.NotNull(StudioProofBridge.Validate(d with { GoalIds = ["goal", "goal"] }));
        Assert.NotNull(StudioProofBridge.Validate(d with { Reasons = [.. d.Reasons, new("dupe", d.Reasons[0].Label)] }));
        Assert.NotNull(StudioProofBridge.Validate(d with { Claims = [.. d.Claims, new("unsafe", "<svg/>")] }));
        Assert.NotNull(StudioProofBridge.Validate(d with
        { Rules = [.. d.Rules, new("unknown", "half", "missing", ["given"], "Неизвестный ключ")] }));
        Assert.NotNull(StudioProofBridge.Validate(d with { Rules = [.. d.Rules, new("self", "half", "substitution", ["half"], "Самоссылка")] }));
    }

    [Fact]
    public void Learner_projection_does_not_expose_private_edges_explanation_or_official_score()
    {
        var d = Fixtures()[0].Definition;
        var initial = Replay(d, []);
        Assert.Equal(d.Claims, initial.Claims);
        Assert.Equal(d.Reasons, initial.Reasons);
        Assert.Equal(d.GivenIds, initial.GivenIds);
        Assert.Equal(d.GoalIds, initial.GoalIds);
        Assert.Empty(initial.Steps);
        Assert.Null(initial.Feedback);
        var first = Prove(d.Rules.Single(r => r.Id == "a02"));
        var next = Replay(d, [first]);
        Assert.Single(next.Steps);
        var fields = JsonSerializer.SerializeToElement(next, Wire);
        foreach (var privateField in new[] { "rules", "ruleId", "explanation", "rubric", "points", "score", "evidence" })
            Assert.False(fields.TryGetProperty(privateField, out _));
        Assert.DoesNotContain(d.Explanation, next.Feedback ?? "");
    }

    [Fact]
    public void Histories_and_hints_are_bounded_and_do_not_create_new_proof_edges()
    {
        var d = Fixtures()[0].Definition;
        var hints = Enumerable.Range(0, StudioProofBridge.MaximumMoves)
            .Select(_ => new StudioProofBridgeCommand(Guid.NewGuid(), "hint")).ToArray();
        var state = Replay(d, hints);
        Assert.Equal(StudioProofBridge.MaximumMoves, state.Moves);
        Assert.Equal(StudioProofBridge.MaximumMoves, state.HintsUsed);
        Assert.Empty(state.Steps);
        Assert.False(state.Completed);
        Assert.Null(StudioProofBridge.Replay(d, [.. hints, Finish()]));
        Assert.Null(StudioProofBridge.Replay(d, [new StudioProofBridgeCommand(Guid.NewGuid(), "hint", ReasonId: "bisector")]));
    }

    private static StudioProofBridgeState Replay(StudioProofBridgeDefinition definition,
        IReadOnlyList<StudioProofBridgeCommand?> commands)
        => Assert.IsType<StudioProofBridgeState>(StudioProofBridge.Replay(definition, commands));

    private static StudioProofBridgeCommand Prove(StudioBridgeRule rule, bool reversePremises = false)
        => new(Guid.NewGuid(), "prove", rule.ClaimId, rule.ReasonId,
            reversePremises ? rule.PremiseIds.Reverse().ToArray() : rule.PremiseIds.ToArray());

    private static StudioProofBridgeCommand Finish() => new(Guid.NewGuid(), "finish");

    internal static StudioProofBridgeDefinition ReviewedDefinition(string id) => Fixtures().Single(f => f.Id == id).Definition;

    private static FixtureCase[] Fixtures()
    {
        // Embedded test-only exact source data: no dependency on checkout or
        // production bank, and no dynamic generated content.
        using var fixture = typeof(StudioProofBridgeTests).Assembly.GetManifestResourceStream("studio-proof-bridge.json")
            ?? throw new InvalidOperationException("Missing reviewed embedded proof bridge fixture.");
        using var doc = JsonDocument.Parse(fixture);
        return doc.RootElement.GetProperty("cases").Deserialize<FixtureCase[]>(Wire)
            ?? throw new InvalidOperationException("Missing proof bridge cases.");
    }
}
