using System.Text.Json;
using TestingHosting.Platform.Studio.Mechanics;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioErrorDetectiveTests
{
    [Fact]
    public void Reviewed_fixture_has_four_exercise_cases_and_structurally_valid_private_rubrics()
    {
        var definition = Fixture();
        Assert.Null(StudioErrorDetective.Validate(definition));
        Assert.Equal(new[] { "case-a", "case-b", "case-c", "case-d" }, definition.Cases.Select(x => x.Id));
        Assert.All(definition.Rubrics, rubric => Assert.NotEmpty(rubric.AcceptedRepairs));
    }

    [Fact]
    public void Public_projection_reveals_only_the_current_stage_and_never_rubric_keys()
    {
        var definition = Fixture();
        var rubric = definition.Rubrics[0];
        var find = Command("case-a", "find", choice: "l3");
        var classify = Command("case-a", "classify", choice: "c3");
        var repair = Command("case-a", "repair", tokens: ["t3", "t6", "t1"]);

        var intro = Replay(definition, []);
        Assert.Equal("find", intro.Phase);
        Assert.Null(intro.IdentifiedStep);
        Assert.Null(intro.DiagnosedError);
        Assert.Null(intro.Feedback);
        Assert.Equal(definition.Cases[0].Steps, intro.Choices);
        Assert.Empty(intro.Tokens);
        Assert.DoesNotContain("repairHint", JsonSerializer.Serialize(intro, new JsonSerializerOptions(JsonSerializerDefaults.Web)));

        var diagnose = Replay(definition, [find]);
        Assert.Equal("classify", diagnose.Phase);
        Assert.Equal(definition.Cases[0].Steps[2].Label, diagnose.IdentifiedStep);
        Assert.Null(diagnose.DiagnosedError);
        Assert.Empty(diagnose.Tokens);
        Assert.Equal(definition.Cases[0].ErrorTypes, diagnose.Choices);

        var fix = Replay(definition, [find, classify]);
        Assert.Equal("repair", fix.Phase);
        Assert.Equal(definition.Cases[0].ErrorTypes[2].Label, fix.DiagnosedError);
        Assert.Equal(definition.Cases[0].RepairTokens, fix.Tokens);
        Assert.Empty(fix.Choices);
        Assert.DoesNotContain(rubric.Explanation, fix.Feedback ?? "");

        var review = Replay(definition, [find, classify, repair]);
        Assert.Equal("review", review.Phase);
        Assert.Equal(rubric.Explanation, review.Feedback);
        Assert.Equal(["case-a"], review.CompletedCases);
        Assert.Empty(review.Choices);
        Assert.Empty(review.Tokens);

        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        foreach (var state in new[] { intro, diagnose, fix, review })
        {
            using var json = JsonDocument.Parse(JsonSerializer.Serialize(state, options));
            var properties = json.RootElement.EnumerateObject().Select(p => p.Name).ToArray();
            Assert.DoesNotContain("rubric", properties);
            Assert.DoesNotContain("rubrics", properties);
            Assert.DoesNotContain("acceptedRepairs", properties);
            Assert.DoesNotContain("errorStepId", properties);
            Assert.DoesNotContain("errorTypeId", properties);
            Assert.DoesNotContain("points", properties);
            Assert.DoesNotContain("score", properties);
            Assert.DoesNotContain("evidence", properties);
        }
    }

    [Fact]
    public void Finding_diagnosing_and_constructing_are_required_gates_with_hints_and_retries()
    {
        var definition = Fixture();
        var wrongLine = Command("case-a", "find", choice: "l1");
        var hint = Command("case-a", "hint");
        var line = Command("case-a", "find", choice: "l3");
        var wrongType = Command("case-a", "classify", choice: "c2");
        var type = Command("case-a", "classify", choice: "c3");
        var wrongRepair = Command("case-a", "repair", tokens: ["t3", "t2", "t1"]); // x≥-2
        var repair = Command("case-a", "repair", tokens: ["t3", "t6", "t1"]); // x>-2
        var after = Command("case-a", "continue");

        var find = Replay(definition, [wrongLine, hint, wrongLine]);
        Assert.Equal("find", find.Phase);
        Assert.Equal(1, find.Mistakes);
        Assert.Equal(1, find.HintsUsed);
        Assert.Equal(2, find.Moves);

        var classify = Replay(definition, [wrongLine, hint, line, wrongType]);
        Assert.Equal("classify", classify.Phase);
        Assert.Equal(2, classify.Mistakes);
        Assert.Equal(definition.Rubrics[0].ClassifyHint, classify.Feedback);

        var assembling = Replay(definition, [wrongLine, hint, line, wrongType, type, wrongRepair]);
        Assert.Equal("repair", assembling.Phase);
        Assert.Equal(3, assembling.Mistakes);
        Assert.Empty(assembling.CompletedCases);
        Assert.Equal(definition.Rubrics[0].RepairHint, assembling.Feedback);

        var next = Replay(definition, [wrongLine, hint, line, wrongType, type, wrongRepair,
            repair, repair with { TokenIds = repair.TokenIds!.ToArray() }, after, wrongRepair]);
        Assert.Equal("case-b", next.CaseId);
        Assert.Equal("find", next.Phase);
        Assert.Equal(["case-a"], next.CompletedCases);
        Assert.Equal(3, next.Mistakes);
        Assert.Equal(1, next.HintsUsed);
        Assert.Equal(8, next.Moves);
    }

    [Fact]
    public void Replay_rejects_skips_unlisted_options_wrong_scope_and_conflicting_repair_identity()
    {
        var definition = Fixture();
        var find = Command("case-a", "find", choice: "l3");
        var classify = Command("case-a", "classify", choice: "c3");
        var repair = Command("case-a", "repair", tokens: ["t3", "t6", "t1"]);
        Assert.Null(StudioErrorDetective.Replay(definition, [classify]));
        Assert.Null(StudioErrorDetective.Replay(definition, [find, repair]));
        Assert.Null(StudioErrorDetective.Replay(definition, [find, Command("case-a", "continue")]));
        Assert.Null(StudioErrorDetective.Replay(definition, [find with { CaseId = "case-b" }]));
        Assert.Null(StudioErrorDetective.Replay(definition, [find with { Choice = "unlisted" }]));
        Assert.Null(StudioErrorDetective.Replay(definition, [find with { OperationId = Guid.Empty }]));
        Assert.Null(StudioErrorDetective.Replay(definition, [find, classify, repair with { Choice = "x" }]));
        Assert.Null(StudioErrorDetective.Replay(definition, [find, classify, repair with { TokenIds = ["t3", "missing"] }]));
        Assert.Null(StudioErrorDetective.Replay(definition, [find, classify, repair with { TokenIds = ["t3", "t3"] }]));
        Assert.Null(StudioErrorDetective.Replay(definition, [find, classify, repair,
            repair with { TokenIds = ["t1", "t4", "t3"] }])); // equivalent math cannot alter past identity
        Assert.Null(StudioErrorDetective.Replay(definition, [find, classify, repair, Command("case-a", "hint")]));
        Assert.Null(StudioErrorDetective.Replay(definition,
            Enumerable.Repeat<StudioDetectiveCommand?>(find, StudioErrorDetective.MaximumMoves + 1).ToArray()));
        Assert.Null(StudioErrorDetective.Replay(definition, [null]));
    }

    [Fact]
    public void Mathematical_repair_with_either_accepted_order_completes_every_case_and_replay_stays_complete()
    {
        var definition = Fixture();
        var history = new List<StudioDetectiveCommand?>();
        foreach (var rubric in definition.Rubrics)
        {
            history.Add(Command(rubric.CaseId, "find", choice: rubric.ErrorStepId));
            history.Add(Command(rubric.CaseId, "classify", choice: rubric.ErrorTypeId));
            history.Add(Command(rubric.CaseId, "repair", tokens: rubric.AcceptedRepairs[^1]));
            history.Add(Command(rubric.CaseId, "continue"));
        }
        var state = Replay(definition, history);
        Assert.True(state.Completed);
        Assert.Equal("finished", state.Phase);
        Assert.Null(state.CaseId);
        Assert.Equal(definition.Cases.Select(item => item.Id), state.CompletedCases);
        Assert.Equal(16, state.Moves);
        Assert.Equal(0, state.Mistakes);
        Assert.Empty(state.Choices);
        Assert.Empty(state.Tokens);
        Assert.True(Replay(definition, [.. history, history[0]]).Completed);
        Assert.Null(StudioErrorDetective.Replay(definition, [.. history, Command("case-d", "continue")]));
    }

    [Fact]
    public void Structural_admission_rejects_unknown_versions_unsafe_or_ambiguous_authoring()
    {
        var definition = Fixture();
        var item = definition.Cases[0];
        var rubric = definition.Rubrics[0];
        StudioDetectiveDefinition ReplaceCase(StudioDetectiveCase value) =>
            definition with { Cases = [value, .. definition.Cases.Skip(1)] };
        StudioDetectiveDefinition ReplaceRubric(StudioDetectiveRubric value) =>
            definition with { Rubrics = [value, .. definition.Rubrics.Skip(1)] };

        Assert.NotNull(StudioErrorDetective.Validate(null));
        Assert.NotNull(StudioErrorDetective.Validate(definition with { Version = 2 }));
        Assert.NotNull(StudioErrorDetective.Validate(definition with { Cases = [] }));
        Assert.NotNull(StudioErrorDetective.Validate(definition with { Rubrics = [] }));
        Assert.NotNull(StudioErrorDetective.Validate(definition with { Cases = [item, item, .. definition.Cases.Skip(2)] }));
        Assert.NotNull(StudioErrorDetective.Validate(ReplaceCase(item with { Statement = "<img src=x>" })));
        Assert.NotNull(StudioErrorDetective.Validate(ReplaceCase(item with { Id = "bad/id" })));
        Assert.NotNull(StudioErrorDetective.Validate(ReplaceCase(item with { Steps = [item.Steps[0], item.Steps[0]] })));
        Assert.NotNull(StudioErrorDetective.Validate(ReplaceCase(item with { RepairTokens = [new("a", "Мало")] })));
        Assert.NotNull(StudioErrorDetective.Validate(ReplaceCase(item with {
            ErrorTypes = [new("a", "Повтор"), new("b", " Повтор ")]
        })));
        Assert.NotNull(StudioErrorDetective.Validate(ReplaceRubric(rubric with { ErrorStepId = "missing" })));
        Assert.NotNull(StudioErrorDetective.Validate(ReplaceRubric(rubric with { ErrorTypeId = "missing" })));
        Assert.NotNull(StudioErrorDetective.Validate(ReplaceRubric(rubric with { AcceptedRepairs = [] })));
        Assert.NotNull(StudioErrorDetective.Validate(ReplaceRubric(rubric with { AcceptedRepairs = [["t3", "t3"]] })));
        Assert.NotNull(StudioErrorDetective.Validate(ReplaceRubric(rubric with { AcceptedRepairs = [["t3", "absent"]] })));
        Assert.NotNull(StudioErrorDetective.Validate(ReplaceRubric(rubric with { AcceptedRepairs = [rubric.AcceptedRepairs[0], rubric.AcceptedRepairs[0]] })));
        Assert.NotNull(StudioErrorDetective.Validate(ReplaceRubric(rubric with { RepairHint = "<script>alert(1)</script>" })));
        Assert.Null(StudioErrorDetective.Replay(ReplaceRubric(rubric with { ErrorTypeId = "missing" }), []));
    }

    private static StudioDetectiveState Replay(StudioDetectiveDefinition definition, IReadOnlyList<StudioDetectiveCommand?> commands)
        => Assert.IsType<StudioDetectiveState>(StudioErrorDetective.Replay(definition, commands));

    private static StudioDetectiveCommand Command(string id, string kind, string? choice = null, string[]? tokens = null)
        => new(Guid.NewGuid(), id, kind, choice, tokens);

    private static StudioDetectiveDefinition Fixture()
    {
        // Tests use the exact checked-in, CI-only mathematical artifact. No
        // live PracticeBank lookup or official grade source, and no dynamic generation.
        for (var directory = new DirectoryInfo(AppContext.BaseDirectory); directory is not null; directory = directory.Parent)
        {
            var path = Path.Combine(directory.FullName, "platform", "test-fixtures", "studio-error-detective-oge.json");
            if (!File.Exists(path)) continue;
            using var json = JsonDocument.Parse(File.ReadAllText(path));
            return json.RootElement.GetProperty("definition").Deserialize<StudioDetectiveDefinition>(
                new JsonSerializerOptions(JsonSerializerDefaults.Web)
                {
                    PropertyNameCaseInsensitive = false
                }) ?? throw new InvalidOperationException("Missing error-detective definition");
        }
        throw new FileNotFoundException("The test expects the checked-in studio-error-detective-oge.json source fixture.");
    }
}
