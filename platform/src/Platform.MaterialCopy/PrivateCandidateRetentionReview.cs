namespace TestingHosting.Platform.MaterialCopy;

internal enum CandidateRetentionDecision { Preserve = 0, OrphanReviewOnly }
internal enum CandidateSourceState { Unknown = 0, Current, Inactive }
internal enum CandidateReferenceState { Unknown = 0, Unreferenced, Referenced }
internal enum CandidateWorkState { Unknown = 0, NonePending, QueuedOrInFlight }
internal enum CandidateVerificationState { Unknown = 0, Unverified, Rejected, Verified }

// A trusted, authorized caller must reconcile one exact object version against the source,
// current references, queue (including delayed retries), and verification history. Absence of
// an observation is Unknown, not a negative finding. Include the latest lifecycle activity
// across those records; don't derive it from the age of the object alone.
internal sealed record CandidateRetentionObservation(
    Guid WorkspaceId,
    Guid FileId,
    string Sha256,
    string ObjectKey,
    DateTimeOffset SnapshotAt,
    DateTimeOffset? ObjectModifiedAt,
    DateTimeOffset? LatestLifecycleActivityAt,
    CandidateSourceState Source,
    CandidateReferenceState References,
    CandidateWorkState Work,
    CandidateVerificationState Verification);

internal static class PrivateCandidateRetentionReview
{
    // Bounded dry run for one candidate. A finding only nominates it for human review,
    // never authorizes or schedules deletion. It is not safe to reuse as a deletion permit.
    internal static CandidateRetentionDecision Assess(
        Guid workspaceId, DateTimeOffset cutoffExclusive, CandidateRetentionObservation? observation)
    {
        if (observation is null || workspaceId == Guid.Empty || workspaceId != observation.WorkspaceId ||
            observation.FileId == Guid.Empty || observation.Sha256 is not { Length: 64 } digest ||
            !digest.All(char.IsAsciiHexDigit) ||
            !string.Equals(observation.ObjectKey,
                $"candidates/v1/{workspaceId:N}/{observation.FileId:N}/{digest.ToLowerInvariant()}",
                StringComparison.Ordinal))
            return CandidateRetentionDecision.Preserve;

        if (observation.Source != CandidateSourceState.Inactive ||
            observation.References != CandidateReferenceState.Unreferenced ||
            observation.Work != CandidateWorkState.NonePending ||
            observation.Verification is not (CandidateVerificationState.Unverified or CandidateVerificationState.Rejected))
            return CandidateRetentionDecision.Preserve;

        if (cutoffExclusive == default || cutoffExclusive > observation.SnapshotAt ||
            observation.ObjectModifiedAt is not { } modified || modified == default || modified >= cutoffExclusive ||
            observation.LatestLifecycleActivityAt is not { } activity || activity == default || activity >= cutoffExclusive)
            return CandidateRetentionDecision.Preserve;

        return CandidateRetentionDecision.OrphanReviewOnly;
    }
}
