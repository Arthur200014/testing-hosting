using System.Text.Json;
using TestingHosting.Platform.Studio.Mechanics;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioMathSortTests
{
    private static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web);
    private sealed record FixtureCase(string Id, StudioMathSortDefinition Definition);

    [Fact]
    public void All_26_exact_reviewed_cards_accept_each_authored_set_and_decks_finish_in_any_order()
    {
        var fixtures = Fixtures();
        Assert.Equal(["solution-shapes", "power-structures", "equation-methods"], fixtures.Select(f => f.Id));
        Assert.Equal(26, fixtures.Sum(f => f.Definition.Cards.Length));
        foreach (var f in fixtures)
        {
            var d = f.Definition;
            Assert.Null(StudioMathSort.Validate(d));
            Assert.All(d.Buckets, b => Assert.Contains(d.Rules, r => r.AcceptedPlacements.Any(s => s.Contains(b.Id))));
            foreach (var rule in d.Rules)
                foreach (var accepted in rule.AcceptedPlacements)
                {
                    var state = Replay(d, [Place(rule.CardId, accepted.Reverse().ToArray())]);
                    var card = Find(state, rule.CardId);
                    Assert.Equal("placed", card.Phase);
                    Assert.Equal(d.Buckets.Where(b => accepted.Contains(b.Id)).Select(b => b.Id), card.PlacedBucketIds);
                    Assert.Equal(rule.Explanation, card.Feedback);
                    Assert.Null(card.Remediation);
                    Assert.Equal(0, state.Mistakes);
                    Assert.False(state.Completed);
                    Assert.Single(state.Cards, c => c.Phase == "placed");
                }

            // Many cards can share a bucket. No prescribed order between
            // unrelated cards, nor a one-to-one uniqueness restriction.
            var forward = d.Rules.Select(r => Place(r.CardId, r.AcceptedPlacements[0])).ToArray();
            var reverse = d.Rules.Reverse().Select(r => Place(r.CardId, r.AcceptedPlacements[0])).ToArray();
            foreach (var history in new[] { forward, reverse })
            {
                var ready = Replay(d, history);
                Assert.All(ready.Cards, c => Assert.Equal("placed", c.Phase));
                Assert.False(ready.Completed);
                var done = Replay(d, [.. history, Finish()]);
                Assert.True(done.Completed);
                Assert.Equal("finished", done.LastOutcome);
                Assert.Equal(d.Explanation, done.Feedback);
                Assert.Equal(d.Cards.Length + 1, done.Moves);
                Assert.Equal(0, done.Mistakes);
                Assert.Equal(0, done.HintsUsed);
            }
        }
    }

    [Fact]
    public void Multi_property_sort_requires_the_entire_set_and_independent_repair_before_placing_again()
    {
        var d = Fixtures().Single(f => f.Id == "power-structures").Definition;
        var a = d.Rules[0]; // 2^-9 * (2^7)^2: both nested and product.
        var b = d.Rules[1];
        Assert.Equal(["nested", "product"], a.AcceptedPlacements.Single());
        var wrong = Place(a.CardId, ["nested"]);
        var state = Replay(d, [wrong]);
        Assert.Equal("remedial", Find(state, a.CardId).Phase);
        Assert.Empty(Find(state, a.CardId).PlacedBucketIds);
        Assert.Equal(a.Correction.Prompt, Find(state, a.CardId).Remediation?.Prompt);
        Assert.Equal("unplaced", Find(state, b.CardId).Phase);
        Assert.Equal(1, state.Mistakes);

        var bCorrect = Place(b.CardId, b.AcceptedPlacements[0]);
        var whileRemedial = Replay(d, [wrong, bCorrect]);
        Assert.Equal("remedial", Find(whileRemedial, a.CardId).Phase);
        Assert.Equal(a.Hint, Find(whileRemedial, a.CardId).Feedback);
        Assert.Equal("placed", Find(whileRemedial, b.CardId).Phase);
        Assert.Null(StudioMathSort.Replay(d, [wrong, bCorrect, Place(a.CardId, a.AcceptedPlacements[0])]));

        var hint = new StudioMathSortCommand(Guid.NewGuid(), "hint", a.CardId);
        var wrongChoice = a.Correction.Choices.Single(c => c.Id != a.Correction.CorrectChoiceId && c.Label == "9");
        var wrongRepair = Correct(a.CardId, wrongChoice.Id);
        var repair = Correct(a.CardId, a.Correction.CorrectChoiceId);
        var afterWrong = Replay(d, [wrong, bCorrect, hint, wrongRepair]);
        Assert.Equal("remedial", Find(afterWrong, a.CardId).Phase);
        Assert.Equal(2, Find(afterWrong, a.CardId).Mistakes);
        Assert.Equal(2, afterWrong.Mistakes);
        Assert.Equal(1, afterWrong.HintsUsed);
        var repaired = Replay(d, [wrong, bCorrect, hint, wrongRepair, repair]);
        Assert.Equal("unplaced", Find(repaired, a.CardId).Phase);
        Assert.Null(Find(repaired, a.CardId).Remediation);
        Assert.Empty(Find(repaired, a.CardId).PlacedBucketIds);
        Assert.Contains("заново распредели", Find(repaired, a.CardId).Feedback);
        Assert.Equal("placed", Find(repaired, b.CardId).Phase);

        var aCorrect = Place(a.CardId, ["product", "nested"]);
        var placed = Replay(d, [wrong, bCorrect, hint, wrongRepair, repair, aCorrect]);
        Assert.Equal("placed", Find(placed, a.CardId).Phase);
        Assert.Equal(["nested", "product"], Find(placed, a.CardId).PlacedBucketIds);
        Assert.Equal("placed", Find(placed, b.CardId).Phase);
        Assert.False(placed.Completed);
        Assert.Equal(2, placed.Mistakes);
        Assert.Equal(1, placed.HintsUsed);
        var premature = Replay(d, [wrong, bCorrect, hint, wrongRepair, repair, aCorrect, Finish()]);
        Assert.False(premature.Completed);
        Assert.Equal("wrong", premature.LastOutcome);
        Assert.Equal(3, premature.Mistakes);
        Assert.Equal(2, Find(premature, a.CardId).Mistakes); // early finish is not a card error
    }

    [Fact]
    public void Explicit_alternative_methods_allow_only_one_reviewed_basket_not_arbitrary_multiple_or_unlisted_method()
    {
        var d = Fixtures().Single(f => f.Id == "equation-methods").Definition;
        var square = d.Rules.Single(r => r.CardId == "card-04");
        Assert.Equal(3, square.AcceptedPlacements.Length);
        Assert.Equal(new[] { "discriminant", "factor", "square" }, square.AcceptedPlacements.SelectMany(s => s).Order());
        foreach (var accepted in square.AcceptedPlacements)
            Assert.Equal("placed", Find(Replay(d, [Place(square.CardId, accepted)]), square.CardId).Phase);

        Assert.Null(StudioMathSort.Replay(d, [Place(square.CardId, ["square", "factor"])]));
        var wrong = Replay(d, [Place(square.CardId, ["linear"])]);
        Assert.Equal("remedial", Find(wrong, square.CardId).Phase);
        Assert.Equal(1, wrong.Mistakes);
        var linear = d.Rules[0];
        Assert.Equal("remedial", Find(Replay(d, [Place(linear.CardId, ["discriminant"])]), linear.CardId).Phase);
    }

    [Fact]
    public void Exact_operation_retry_is_idempotent_by_value_and_cannot_rewrite_or_skip_cards()
    {
        var d = Fixtures()[1].Definition;
        var a = d.Rules[0];
        var first = Place(a.CardId, a.AcceptedPlacements[0]);
        var retry = first with { BucketIds = first.BucketIds!.ToArray() };
        var current = Replay(d, [first, retry]);
        Assert.Equal(1, current.Moves);
        Assert.Equal("placed", Find(current, a.CardId).Phase);
        // Same mathematical set in different order is allowed for independent
        // moves, but a reused operation ID requires exact payload identity.
        Assert.Null(StudioMathSort.Replay(d, [first, first with { BucketIds = first.BucketIds!.Reverse().ToArray() }]));
        Assert.Null(StudioMathSort.Replay(d, [first, Place(a.CardId, a.AcceptedPlacements[0])]));
        Assert.Null(StudioMathSort.Replay(d, [first, new StudioMathSortCommand(Guid.NewGuid(), "hint", a.CardId)]));
        Assert.Null(StudioMathSort.Replay(d, [first with { OperationId = Guid.Empty }]));
        Assert.Null(StudioMathSort.Replay(d, [first with { CardId = "forged" }]));
        Assert.Null(StudioMathSort.Replay(d, [first with { BucketIds = ["forged"] }]));
        Assert.Null(StudioMathSort.Replay(d, [first with { BucketIds = ["nested", "nested"] }]));
        Assert.Null(StudioMathSort.Replay(d, [first with { ChoiceId = "fake" }]));
        Assert.Null(StudioMathSort.Replay(d, [Correct(a.CardId, a.Correction.CorrectChoiceId)]));
        Assert.Null(StudioMathSort.Replay(d, [Finish() with { CardId = a.CardId }]));

        StudioMathSortCommand[] path = [.. d.Rules.Select(r => Place(r.CardId, r.AcceptedPlacements[0])), Finish()];
        var done = Replay(d, [.. path, path[0], path[^1]]);
        Assert.True(done.Completed);
        Assert.Equal(path.Length, done.Moves);
        Assert.Null(StudioMathSort.Replay(d, [.. path, Finish()]));
    }

    [Fact]
    public void Strict_admission_rejects_bad_placement_modes_unknown_rules_and_decorative_baskets()
    {
        var decks = Fixtures();
        var all = decks[1].Definition;
        var one = decks[2].Definition;
        var first = all.Rules[0];
        StudioMathSortDefinition Replace(StudioSortRule r) => all with { Rules = [r, .. all.Rules.Skip(1)] };

        Assert.Equal("invalid_sort_definition", StudioMathSort.Validate(all with { Mode = "anything" }));
        Assert.Equal("invalid_sort_bucket", StudioMathSort.Validate(all with { Buckets = [..all.Buckets, new("dup", all.Buckets[0].Label, "Критерий")] }));
        Assert.Equal("invalid_sort_card", StudioMathSort.Validate(all with { Cards = [..all.Cards.SkipLast(1), new("dup", all.Cards[0].Label)] }));
        Assert.Equal("invalid_sort_rule", StudioMathSort.Validate(Replace(first with { CardId = "forged" })));
        Assert.Equal("invalid_sort_rule", StudioMathSort.Validate(Replace(first with { AcceptedPlacements = [["nested"], ["product"]] })));
        Assert.Equal("invalid_sort_placement", StudioMathSort.Validate(Replace(first with { AcceptedPlacements = [["forged"]] })));
        Assert.Equal("invalid_sort_placement", StudioMathSort.Validate(Replace(first with { AcceptedPlacements = [["nested", "nested"]] })));
        var eq = one.Rules[0];
        Assert.Equal("invalid_sort_placement", StudioMathSort.Validate(one with
        { Rules = [eq with { AcceptedPlacements = [["linear"], ["linear"]] }, ..one.Rules.Skip(1)] }));
        Assert.Equal("invalid_sort_placement", StudioMathSort.Validate(one with
        { Rules = [eq with { AcceptedPlacements = [["linear", "factor"]] }, ..one.Rules.Skip(1)] }));
        Assert.Equal("invalid_sort_correction", StudioMathSort.Validate(Replace(first with
        { Correction = first.Correction with { Prompt = all.Cards[0].Label } })));
        Assert.Equal("invalid_sort_correction", StudioMathSort.Validate(Replace(first with
        { Correction = first.Correction with { CorrectChoiceId = "missing" } })));
        Assert.Equal("invalid_sort_correction", StudioMathSort.Validate(Replace(first with
        { Correction = first.Correction with { Prompt = "<svg/>" } })));
        Assert.Equal("degenerate_sort", StudioMathSort.Validate(all with
        { Buckets = [.. all.Buckets, new("unused", "Ненужная корзина", "Лишний реквизит")] }));
        Assert.Equal("degenerate_sort", StudioMathSort.Validate(all with
        { Rules = all.Rules.Select(r => r with { AcceptedPlacements = [["nested", "product", "quotient"]] }).ToArray() }));
    }

    [Fact]
    public void Learner_projection_reveals_no_private_keys_and_only_the_current_card_correction()
    {
        var d = Fixtures()[1].Definition;var a=d.Rules[0];var b=d.Rules[1];
        var initial=Replay(d,[]);
        Assert.Equal(d.Mode,initial.Mode);
        Assert.Equal(d.Buckets,initial.Buckets);
        Assert.All(initial.Cards,c=>{Assert.Null(c.Remediation);Assert.Null(c.Feedback);Assert.Empty(c.PlacedBucketIds);});
        var first = Place(a.CardId, ["nested"]);
        var wrong=Replay(d,[first]);
        Assert.Equal(a.Correction.Prompt,Find(wrong,a.CardId).Remediation?.Prompt);
        Assert.Null(Find(wrong,b.CardId).Remediation);
        var repaired=Replay(d,[first,Correct(a.CardId,a.Correction.CorrectChoiceId)]);
        Assert.Null(Find(repaired,a.CardId).Remediation);
        foreach (var state in new[] { initial, wrong, repaired })
        {
            var raw=JsonSerializer.Serialize(state,Wire);
            foreach (var key in new[] {"rules","acceptedPlacements","correctChoiceId","explanation","points","score","evidence"})
                Assert.DoesNotContain("\""+key+"\"",raw);
            Assert.NotEqual(d.Explanation,state.Feedback);
        }
    }

    [Fact]
    public void Bounded_hints_never_sort_a_card_and_exact_history_limit_is_enforced()
    {
        var d=Fixtures()[0].Definition;
        var hints=Enumerable.Range(0,StudioMathSort.MaximumMoves).Select(_=>new StudioMathSortCommand(Guid.NewGuid(),"hint",d.Cards[0].Id)).ToArray();
        var state=Replay(d,hints);
        Assert.Equal(StudioMathSort.MaximumMoves,state.HintsUsed);
        Assert.Equal(StudioMathSort.MaximumMoves,state.Moves);
        Assert.All(state.Cards,c=>Assert.Equal("unplaced",c.Phase));
        Assert.False(state.Completed);
        Assert.Null(StudioMathSort.Replay(d,[..hints,Finish()]));
        Assert.Null(StudioMathSort.Replay(d,[new StudioMathSortCommand(Guid.NewGuid(),"hint",d.Cards[0].Id,ChoiceId:"a")]));
    }

    private static StudioSortCardState Find(StudioMathSortState state,string id)=>state.Cards.Single(c=>c.Id==id);
    private static StudioMathSortState Replay(StudioMathSortDefinition d,IReadOnlyList<StudioMathSortCommand?> commands)
        => Assert.IsType<StudioMathSortState>(StudioMathSort.Replay(d,commands));
    private static StudioMathSortCommand Place(string card,string[] buckets)=>new(Guid.NewGuid(),"place",card,buckets.ToArray());
    private static StudioMathSortCommand Correct(string card,string choice)=>new(Guid.NewGuid(),"correct",card,ChoiceId:choice);
    private static StudioMathSortCommand Finish()=>new(Guid.NewGuid(),"finish");

    internal static StudioMathSortDefinition ReviewedDefinition(string id)=>Fixtures().Single(x=>x.Id==id).Definition;

    private static FixtureCase[] Fixtures()
    {
        using var fixture=typeof(StudioMathSortTests).Assembly.GetManifestResourceStream("studio-math-sort.json")
            ?? throw new InvalidOperationException("Missing reviewed embedded sorting fixture.");
        using var json=JsonDocument.Parse(fixture);
        return json.RootElement.GetProperty("cases").Deserialize<FixtureCase[]>(Wire)
            ?? throw new InvalidOperationException("Missing reviewed sorting decks.");
    }
}
