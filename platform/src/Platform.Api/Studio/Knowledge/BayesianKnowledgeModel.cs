using System.Collections.Immutable;

namespace TestingHosting.Platform.Studio.Knowledge;

internal readonly record struct KnowledgeScope(Guid WorkspaceId, Guid LearnerMembershipId);
internal readonly record struct KnowledgeSkillPin(string SkillId, int Version);
internal readonly record struct KnowledgeTaskPin(string TaskId, string Revision);
internal sealed record KnowledgeSkill(KnowledgeSkillPin Pin, BktParameters Parameters);
internal sealed record KnowledgeTask(KnowledgeTaskPin Pin, KnowledgeSkillPin Skill, int LessonOrder);
internal sealed record BktParameters(decimal Initial, decimal Learn, decimal Guess, decimal Slip);

internal enum KnowledgeObservation
{
    Unspecified,
    IndependentCorrect,
    IndependentIncorrect,
    Assisted,
    HintOpened,
    Visited,
    TimeSpent
}

/// <summary>Trusted authored grading outcome, not a client request or a score event.</summary>
internal sealed record KnowledgeEvidence(
    KnowledgeScope Scope,
    Guid OperationId,
    long Sequence,
    KnowledgeSkillPin Skill,
    KnowledgeTaskPin Task,
    KnowledgeObservation Observation);

internal sealed record SkillMastery(decimal Probability, int IndependentAttempts);

internal sealed record KnowledgeProjection(
    KnowledgeScope Scope,
    string ModelRevision,
    ImmutableDictionary<KnowledgeSkillPin, SkillMastery> BySkill);

internal sealed record KnowledgeRecommendation(
    KnowledgeTaskPin Task,
    KnowledgeSkillPin Skill,
    decimal Mastery);

/// <summary>
/// Pure Bayesian knowledge tracing. Read an authoritative, committed evidence snapshot;
/// never save it, infer it from navigation, or return an official score.
/// One vetted primary skill per immutable task revision; no forgetting or fitted parameters.
/// </summary>
internal sealed class BayesianKnowledgeModel
{
    private readonly string modelRevision;
    private readonly ImmutableDictionary<KnowledgeSkillPin, BktParameters> skills;
    private readonly ImmutableDictionary<KnowledgeTaskPin, KnowledgeTask> tasks;

    public BayesianKnowledgeModel(string modelRevision, IEnumerable<KnowledgeSkill> skills, IEnumerable<KnowledgeTask> tasks)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(modelRevision);
        ArgumentNullException.ThrowIfNull(skills);
        ArgumentNullException.ThrowIfNull(tasks);

        this.modelRevision = modelRevision;
        var skillMap = ImmutableDictionary.CreateBuilder<KnowledgeSkillPin, BktParameters>();
        foreach (var skill in skills)
        {
            ValidateSkill(skill.Pin);
            ValidateParameters(skill.Parameters);
            if (!skillMap.TryAdd(skill.Pin, skill.Parameters))
                throw new ArgumentException("Duplicate knowledge skill pin.", nameof(skills));
        }
        if (skillMap.Count == 0)
            throw new ArgumentException("At least one pinned skill is required.", nameof(skills));

        var taskMap = ImmutableDictionary.CreateBuilder<KnowledgeTaskPin, KnowledgeTask>();
        foreach (var task in tasks)
        {
            ValidateTask(task.Pin);
            if (!skillMap.ContainsKey(task.Skill) || task.LessonOrder < 0 || !taskMap.TryAdd(task.Pin, task))
                throw new ArgumentException("Duplicate task pin, missing skill pin, or negative lesson order.", nameof(tasks));
        }

        this.skills = skillMap.ToImmutable();
        this.tasks = taskMap.ToImmutable();
    }

    /// <summary>
    /// Consume events in the server's committed sequence, not arrival order or a browser clock.
    /// Exact retries are ignored. Conflicting identities, foreign learners and unknown revisions
    /// are rejected rather than being attributed to another learner or task.
    /// </summary>
    public KnowledgeProjection Project(KnowledgeScope scope, IEnumerable<KnowledgeEvidence> evidence)
    {
        ValidateScope(scope);
        ArgumentNullException.ThrowIfNull(evidence);

        var operations = new Dictionary<Guid, KnowledgeEvidence>();
        var sequence = new HashSet<long>();
        foreach (var item in evidence)
        {
            if (item.Scope != scope || item.OperationId == Guid.Empty || item.Sequence <= 0 ||
                item.Observation == KnowledgeObservation.Unspecified || !Enum.IsDefined(item.Observation) || !tasks.TryGetValue(item.Task, out var task) ||
                task.Skill != item.Skill)
                throw new ArgumentException("Invalid scope, sequence, observation, or pinned task/skill.", nameof(evidence));

            if (operations.TryGetValue(item.OperationId, out var existing))
            {
                if (existing != item)
                    throw new ArgumentException("An operation ID identifies distinct evidence.", nameof(evidence));
                continue;
            }

            if (!sequence.Add(item.Sequence))
                throw new ArgumentException("Evidence order is ambiguous.", nameof(evidence));
            operations.Add(item.OperationId, item);
        }

        var mastery = skills.ToImmutableDictionary(
            pair => pair.Key, pair => new SkillMastery(pair.Value.Initial, 0)).ToBuilder();
        foreach (var item in operations.Values.OrderBy(item => item.Sequence))
        {
            if (item.Observation is not (KnowledgeObservation.IndependentCorrect or KnowledgeObservation.IndependentIncorrect))
                continue;
            var prior = mastery[item.Skill];
            var next = UpdateAfterIndependentAnswer(
                prior.Probability, skills[item.Skill], item.Observation == KnowledgeObservation.IndependentCorrect);
            mastery[item.Skill] = new SkillMastery(next, checked(prior.IndependentAttempts + 1));
        }

        return new KnowledgeProjection(scope, modelRevision, mastery.ToImmutable());
    }

    /// <summary>
    /// Rank only the intersection of explicitly eligible pins and this model's known pins.
    /// Lower mastery first; authored lesson order and ordinal pins break ties deterministically.
    /// The caller resolves eligibility (assignment, consent, prior use) before calling.
    /// </summary>
    public ImmutableArray<KnowledgeRecommendation> Rank(
        KnowledgeScope scope, KnowledgeProjection projection, IEnumerable<KnowledgeTaskPin> eligible)
    {
        ValidateScope(scope);
        ArgumentNullException.ThrowIfNull(projection);
        ArgumentNullException.ThrowIfNull(eligible);
        if (scope != projection.Scope)
            throw new ArgumentException("Projection does not belong to this workspace and learner.", nameof(projection));
        if (!string.Equals(modelRevision, projection.ModelRevision, StringComparison.Ordinal) ||
            projection.BySkill.Count != skills.Count || skills.Keys.Any(key => !projection.BySkill.ContainsKey(key)))
            throw new ArgumentException("Projection does not match the pinned skill model.", nameof(projection));

        var eligiblePins = eligible.ToHashSet();
        return tasks.Values
            .Where(task => eligiblePins.Contains(task.Pin))
            .OrderBy(task => projection.BySkill[task.Skill].Probability)
            .ThenBy(task => task.LessonOrder)
            .ThenBy(task => task.Pin.TaskId, StringComparer.Ordinal)
            .ThenBy(task => task.Pin.Revision, StringComparer.Ordinal)
            .Select(task => new KnowledgeRecommendation(task.Pin, task.Skill, projection.BySkill[task.Skill].Probability))
            .ToImmutableArray();
    }

    internal static decimal UpdateAfterIndependentAnswer(decimal prior, BktParameters parameters, bool correct)
    {
        ValidateParameters(parameters);
        if (prior is < 0m or > 1m)
            throw new ArgumentOutOfRangeException(nameof(prior));

        var known = prior * (correct ? 1m - parameters.Slip : parameters.Slip);
        var unknown = (1m - prior) * (correct ? parameters.Guess : 1m - parameters.Guess);
        var posterior = known / (known + unknown);
        // Add the opportunity to learn once, only after an independent graded answer.
        return posterior + ((1m - posterior) * parameters.Learn);
    }

    private static void ValidateParameters(BktParameters parameters)
    {
        ArgumentNullException.ThrowIfNull(parameters);
        if (parameters.Initial is < 0m or > 1m || parameters.Learn is < 0m or > 1m ||
            parameters.Guess is <= 0m or >= 1m || parameters.Slip is <= 0m or >= 1m ||
            parameters.Guess >= 1m - parameters.Slip)
            throw new ArgumentOutOfRangeException(nameof(parameters), "Invalid BKT probabilities.");
    }

    private static void ValidateScope(KnowledgeScope scope)
    {
        if (scope.WorkspaceId == Guid.Empty || scope.LearnerMembershipId == Guid.Empty)
            throw new ArgumentException("Workspace and learner membership pins are required.", nameof(scope));
    }

    private static void ValidateSkill(KnowledgeSkillPin skill)
    {
        if (string.IsNullOrWhiteSpace(skill.SkillId) || skill.Version <= 0)
            throw new ArgumentException("Versioned skill pin is required.", nameof(skill));
    }

    private static void ValidateTask(KnowledgeTaskPin task)
    {
        if (string.IsNullOrWhiteSpace(task.TaskId) || string.IsNullOrWhiteSpace(task.Revision))
            throw new ArgumentException("Revision-pinned task is required.", nameof(task));
    }
}
