using TestingHosting.Platform.Studio.Knowledge;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioKnowledgeTests
{
    private static readonly KnowledgeScope Learner = new(Guid.Parse("10000000-0000-0000-0000-000000000001"),
        Guid.Parse("20000000-0000-0000-0000-000000000001"));
    private static readonly KnowledgeSkillPin Linear = new("oge13-linear-negative", 1);
    private static readonly KnowledgeSkillPin Systems = new("oge13-system-intersection", 1);
    private static readonly KnowledgeTaskPin LinearA = new("OGE-13.1", "fixture-r1");
    private static readonly KnowledgeTaskPin LinearB = new("OGE-13.1.1", "fixture-r1");
    private static readonly KnowledgeTaskPin SystemA = new("OGE-13.3", "fixture-r1");
    private static readonly BktParameters Parameters = new(0.20m, 0.10m, 0.20m, 0.10m);
    private static readonly KnowledgeSkill[] Skills = [new(Linear, Parameters), new(Systems, Parameters)];
    private static readonly KnowledgeTask[] Tasks = [new(LinearB, Linear, 2), new(LinearA, Linear, 2), new(SystemA, Systems, 1)];

    [Fact]
    public void Correct_and_incorrect_answers_use_Bayes_then_one_learning_transition()
    {
        // With L=1/5, G=1/5, S=1/10: correct posterior=9/17, incorrect posterior=1/33.
        // Transition L'=posterior+(1-posterior)/10 gives 49/85 and 7/55.
        Assert.Equal(49m / 85m, BayesianKnowledgeModel.UpdateAfterIndependentAnswer(0.2m, Parameters, true), 25);
        Assert.Equal(7m / 55m, BayesianKnowledgeModel.UpdateAfterIndependentAnswer(0.2m, Parameters, false), 25);
        Assert.Equal(1m, BayesianKnowledgeModel.UpdateAfterIndependentAnswer(1m, Parameters, false));
        Assert.Equal(0.1m, BayesianKnowledgeModel.UpdateAfterIndependentAnswer(0m, Parameters, true));
    }

    [Fact]
    public void Independent_attempts_replay_in_committed_order_and_exact_retries_count_once()
    {
        var model = MakeModel();
        var correct = Evidence(1, KnowledgeObservation.IndependentCorrect);
        var incorrect = Evidence(2, KnowledgeObservation.IndependentIncorrect);
        var expected = model.Project(Learner, [correct, incorrect]).BySkill;
        var replay = model.Project(Learner, [incorrect, correct, correct, incorrect]).BySkill;
        Assert.Equal(expected[Linear], replay[Linear]);
        Assert.Equal(expected[Systems], replay[Systems]);
        Assert.Equal(2, replay[Linear].IndependentAttempts);
        // Given prior 49/85 after the correct answer, incorrect posterior=49/337.
        Assert.Equal(389m / 1685m, replay[Linear].Probability, 25);
        Assert.Equal(new SkillMastery(Parameters.Initial, 0), replay[Systems]);
    }

    [Theory]
    [InlineData("Assisted")]
    [InlineData("HintOpened")]
    [InlineData("Visited")]
    [InlineData("TimeSpent")]
    public void Non_evidence_never_changes_mastery(string observation)
    {
        var model = MakeModel();
        var assisted = Evidence(1, Enum.Parse<KnowledgeObservation>(observation));
        var none = model.Project(Learner, [assisted, assisted]).BySkill;
        Assert.Equal(new SkillMastery(Parameters.Initial, 0), none[Linear]);
        var independent = Evidence(2, KnowledgeObservation.IndependentCorrect);
        var mixed = model.Project(Learner, [assisted, independent]).BySkill;
        Assert.Equal(model.Project(Learner, [independent]).BySkill[Linear], mixed[Linear]);
    }

    [Fact]
    public void Does_not_conflate_foreign_workspaces_learners_skills_or_revisions()
    {
        var model = MakeModel();
        var evidence = Evidence(1, KnowledgeObservation.IndependentCorrect);
        Assert.Throws<ArgumentException>(() => model.Project(Learner, [
            evidence with { Scope = Learner with { WorkspaceId = Guid.NewGuid() } }
        ]));
        Assert.Throws<ArgumentException>(() => model.Project(Learner, [
            evidence with { Scope = Learner with { LearnerMembershipId = Guid.NewGuid() } }
        ]));
        Assert.Throws<ArgumentException>(() => model.Project(Learner, [
            evidence with { Skill = Linear with { Version = 2 } }
        ]));
        Assert.Throws<ArgumentException>(() => model.Project(Learner, [evidence with { Skill = Systems }]));
        Assert.Throws<ArgumentException>(() => model.Project(Learner, [
            evidence with { Task = LinearA with { Revision = "fixture-r2" } }
        ]));
    }

    [Fact]
    public void Conflicting_retries_cannot_convert_assistance_to_independent_credit_or_share_an_order()
    {
        var model = MakeModel();
        var assisted = Evidence(1, KnowledgeObservation.Assisted);
        Assert.Throws<ArgumentException>(() => model.Project(Learner, [
            assisted, assisted with { Observation = KnowledgeObservation.IndependentCorrect }
        ]));
        Assert.Throws<ArgumentException>(() => model.Project(Learner, [
            assisted, Evidence(2, KnowledgeObservation.IndependentCorrect) with { Sequence = 1 }
        ]));
        Assert.Throws<ArgumentException>(() => model.Project(Learner, [
            assisted with { Observation = (KnowledgeObservation)99 }
        ]));
        Assert.Throws<ArgumentException>(() => model.Project(Learner, [assisted with { Observation = default }]));
    }

    [Fact]
    public void Eligible_existing_pins_only_with_stable_ordinal_ties_and_lower_mastery_first()
    {
        var model = MakeModel();
        var eligible = new[] { LinearB, LinearA, LinearB, SystemA, new KnowledgeTaskPin("not-in-catalog", "r1"),
            LinearA with { Revision = "fixture-r2" } };
        var baseline = model.Project(Learner, []);
        Assert.Equal(new[] { SystemA, LinearA, LinearB }, model.Rank(Learner, baseline, eligible).Select(x => x.Task));
        Assert.Empty(model.Rank(Learner, baseline, []));
        var projected = model.Project(Learner, [Evidence(1, KnowledgeObservation.IndependentIncorrect)]);
        Assert.Equal(new[] { LinearA, LinearB, SystemA }, model.Rank(Learner, projected, eligible.Reverse()).Select(x => x.Task));
        Assert.Equal(new[] { LinearB }, model.Rank(Learner, projected, [LinearB]).Select(x => x.Task));
        Assert.Throws<ArgumentException>(() => new BayesianKnowledgeModel("r2", Skills, Tasks).Rank(Learner, projected, eligible));
        Assert.Throws<ArgumentException>(() => model.Rank(Learner with { LearnerMembershipId = Guid.NewGuid() }, projected, eligible));
    }

    [Fact]
    public void Model_rejects_unidentifiable_parameters_and_ambiguous_catalogue_pins()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => BayesianKnowledgeModel.UpdateAfterIndependentAnswer(
            -0.01m, Parameters, true));
        Assert.Throws<ArgumentOutOfRangeException>(() => BayesianKnowledgeModel.UpdateAfterIndependentAnswer(
            0.2m, Parameters with { Guess = 0.9m }, true));
        Assert.Throws<ArgumentOutOfRangeException>(() => BayesianKnowledgeModel.UpdateAfterIndependentAnswer(
            0.2m, Parameters with { Slip = 0m }, true));
        Assert.Throws<ArgumentException>(() => new BayesianKnowledgeModel("r1", Skills, [Tasks[0], Tasks[0]]));
        Assert.Throws<ArgumentException>(() => new BayesianKnowledgeModel("r1", [Skills[0], Skills[0]], []));
        Assert.Throws<ArgumentException>(() => new BayesianKnowledgeModel("r1", [Skills[0]], [Tasks[2]]));
    }

    private static BayesianKnowledgeModel MakeModel() => new("r1", Skills, Tasks);
    private static KnowledgeEvidence Evidence(int sequence, KnowledgeObservation observation) =>
        new(Learner, new Guid(sequence, 0, 0, new byte[8]), sequence, Linear, LinearA, observation);
}
