using System.Globalization;
using System.Text.Json;
using TestingHosting.Platform.Practice;
using TestingHosting.Platform.Studio;
using TestingHosting.Platform.Studio.Knowledge;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

// Read-only seam proof. The receipt and binding below are fabricated only in this test.
// No runtime code may interpret a Studio result as independent without actual attestation.
public sealed class StudioKnowledgeRehearsalTests
{
    private static readonly KnowledgeScope Learner = new(
        Guid.Parse("10000000-0000-0000-0000-000000000001"),
        Guid.Parse("20000000-0000-0000-0000-000000000001"));
    private static readonly Guid AttemptId = Guid.Parse("30000000-0000-0000-0000-000000000001");
    private static readonly Guid LastOperationId = Guid.Parse("40000000-0000-0000-0000-000000000001");
    private static readonly Guid AssignmentId = Guid.Parse("50000000-0000-0000-0000-000000000001");
    private static readonly KnowledgeSkillPin Skill = new("oge13-linear-negative", 1);

    // Rehearsal-only workspace/task identifiers, not a claimed binding in the real practice bank.
    private static readonly PracticeTaskPin BankPin = new(Guid.Parse("60000000-0000-0000-0000-000000000001"), 1);
    private static readonly PracticeTaskPin OtherBankPin = new(Guid.Parse("60000000-0000-0000-0000-000000000002"), 1);
    private static readonly RehearsalBinding Pinned = new(Learner, AssignmentId, 7, "question", BankPin, Skill);
    private static readonly BktParameters Parameters = new(0.20m, 0.10m, 0.20m, 0.10m);

    // Existing Studio v1 grades numbers. In this isolated copy of OGE-13.1,
    // a student types the option number; no new question block or runtime is registered.
    private const string Publication = """
        {"schemaVersion":1,"title":"Репетиция задачи OGE-13.1","pages":[{"id":"page","blocks":[
        {"id":"question","type":"numeric-question","version":1,
        "config":{"prompt":"Решите −3 − x < 4x + 7. Введите номер: 1) (−∞; −0,8), 2) (−2; +∞), 3) (−∞; −2), 4) (−0,8; +∞)."},
        "rubric":{"correctAnswer":2,"tolerance":0}}]}]}
        """;

    [Theory]
    [InlineData(2, 1)]
    [InlineData(3, 0)]
    public void Existing_server_grading_reaches_BKT_only_through_a_fabricated_trusted_receipt(int option, int points)
    {
        var row = GradeLocally(option, submit: true);
        Assert.Equal(points, row.View().Points);
        Assert.Equal("submitted", row.View().Status);

        var operation = RehearsalReceiptFor(row, Assistance.Independent);
        var evidence = Assert.IsType<KnowledgeEvidence>(ObserveFixture(Pinned, row, operation));
        var model = MakeModel();
        var once = model.Project(Learner, [evidence]);
        Assert.Equal(points == 1 ? 49m / 85m : 7m / 55m, once.BySkill[Skill].Probability, 25);
        Assert.Equal(once.BySkill[Skill], model.Project(Learner, [evidence, evidence]).BySkill[Skill]);
        var recommendation = Assert.Single(model.Rank(Learner, once, [AsTask(OtherBankPin)]));
        Assert.Equal(AsTask(OtherBankPin), recommendation.Task);
        Assert.Equal(points, row.View().Points); // The scorer/accepted result has not been mutated.
        Assert.DoesNotContain("correctAnswer", StudioDeliveryDocument.StudentView(ReadPublication()).GetRawText(),
            StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void Existing_result_alone_aggregate_or_unknown_assistance_cannot_be_promoted_to_independent_credit()
    {
        var row = GradeLocally(2, submit: true);
        Assert.Null(ObserveFixture(Pinned, row, null));
        Assert.Null(ObserveFixture(Pinned, row, RehearsalReceiptFor(row, Assistance.Unknown)));
        Assert.Null(ObserveFixture(Pinned, row with { MaxPoints = 2 }, RehearsalReceiptFor(row, Assistance.Independent)));
        var draft = GradeLocally(2, submit: false);
        Assert.Equal("draft", draft.View().Status);
        Assert.Null(ObserveFixture(Pinned, draft, RehearsalReceiptFor(draft, Assistance.Independent)));

        var assisted = Assert.IsType<KnowledgeEvidence>(
            ObserveFixture(Pinned, row, RehearsalReceiptFor(row, Assistance.Assisted)));
        Assert.Equal(KnowledgeObservation.Assisted, assisted.Observation);
        Assert.Equal(new SkillMastery(Parameters.Initial, 0), MakeModel().Project(Learner, [assisted]).BySkill[Skill]);
    }

    [Fact]
    public void Mismatched_scope_task_skill_version_or_receipt_never_produces_an_observation()
    {
        var row = GradeLocally(2, submit: true);
        var accurate = RehearsalReceiptFor(row, Assistance.Independent);
        Assert.Null(ObserveFixture(Pinned, row, accurate with { Attempt = Guid.NewGuid() }));
        Assert.Null(ObserveFixture(Pinned, row, accurate with { OperationId = Guid.NewGuid() }));
        Assert.Null(ObserveFixture(Pinned, row, accurate with { Sequence = 0 }));
        Assert.Null(ObserveFixture(Pinned, row, accurate with { Binding = Pinned with { Task = BankPin with { Revision = 2 } } }));
        Assert.Null(ObserveFixture(Pinned, row, accurate with { Binding = Pinned with { Skill = Skill with { Version = 2 } } }));
        Assert.Null(ObserveFixture(Pinned, row, accurate with { Binding = Pinned with { PublishedVersion = 8 } }));
        Assert.Null(ObserveFixture(Pinned, row, accurate with { Binding = Pinned with { Assignment = Guid.NewGuid() } }));
        Assert.Null(ObserveFixture(Pinned, row, accurate with
        {
            Binding = Pinned with { Scope = Learner with { LearnerMembershipId = Guid.NewGuid() } }
        }));
        Assert.Null(ObserveFixture(Pinned, row with { Points = 0 }, accurate)); // Contradicts pinned scoring.
    }

    private static StudioPersonalStore.AttemptRow GradeLocally(int option, bool submit)
    {
        Assert.True(StudioDeliveryDocument.TryNormalize(ReadPublication(),
            [new("question", JsonSerializer.SerializeToElement(option))], submit, out var answers, out var score));
        return new(AttemptId, 1, LastOperationId, StudioDeliveryDocument.WriteAnswers(answers),
            submit ? DateTimeOffset.UnixEpoch : null, score?.Points, score?.MaxPoints);
    }

    private static KnowledgeEvidence? ObserveFixture(RehearsalBinding expected,
        StudioPersonalStore.AttemptRow row, RehearsalReceipt? receipt)
    {
        // Test plumbing only: use explicitly fabricated receipt metadata and the
        // real server's finalized result format; never infer a receipt from it.
        if (receipt is null || receipt.Binding != expected || receipt.Attempt != row.Id ||
            receipt.OperationId == Guid.Empty || receipt.OperationId != row.LastOperationId || receipt.Sequence <= 0 ||
            receipt.Assistance == Assistance.Unknown || row.SubmittedAt is null || row.MaxPoints != 1)
            return null;
        var view = row.View();
        if (view.Answers is not [var answer] || answer.BlockId != expected.BlockId ||
            !StudioDeliveryDocument.TryNormalize(ReadPublication(),
                [new(answer.BlockId, JsonSerializer.SerializeToElement(answer.Value))], true, out _, out var verified) ||
            verified is not { MaxPoints: 1 } || verified.Points != row.Points)
            return null;
        return new(expected.Scope, receipt.OperationId, receipt.Sequence,
            expected.Skill, AsTask(expected.Task), receipt.Assistance == Assistance.Assisted
                ? KnowledgeObservation.Assisted
                : verified.Points == 1 ? KnowledgeObservation.IndependentCorrect : KnowledgeObservation.IndependentIncorrect);
    }

    private static JsonElement ReadPublication() =>
        StudioDeliveryDocument.Read(Publication) ?? throw new InvalidOperationException("Bad test publication");
    private static KnowledgeTaskPin AsTask(PracticeTaskPin pin) => new(pin.Id.ToString("D"),
        pin.Revision.ToString(CultureInfo.InvariantCulture));
    private static BayesianKnowledgeModel MakeModel() => new("synthetic-studio-rehearsal@1",
        [new(Skill, Parameters)], [new(AsTask(BankPin), Skill, 1), new(AsTask(OtherBankPin), Skill, 2)]);

    private enum Assistance { Unknown, Independent, Assisted }
    private sealed record RehearsalBinding(KnowledgeScope Scope, Guid Assignment, int PublishedVersion, string BlockId,
        PracticeTaskPin Task, KnowledgeSkillPin Skill);
    private sealed record RehearsalReceipt(RehearsalBinding Binding, Guid Attempt, Guid OperationId, long Sequence,
        Assistance Assistance);
    private static RehearsalReceipt RehearsalReceiptFor(StudioPersonalStore.AttemptRow row, Assistance assistance) =>
        new(Pinned, row.Id, row.LastOperationId, 1, assistance);
}
