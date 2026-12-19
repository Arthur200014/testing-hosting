using TestingHosting.Platform.MaterialCopy;
using Xunit;

namespace TestingHosting.Platform.Tests;

public sealed class PrivateCandidateRetentionReviewTests
{
    private static readonly Guid Workspace = new("91ade23d-e2ea-4bee-816b-e589304e127f");
    private static readonly Guid Foreign = new("a605bb73-cf13-472d-b060-e441f92a766a");
    private static readonly Guid File = new("755affd5-143c-4388-aa02-a421b5316694");
    private static readonly string Digest = new('A', 64);
    private static readonly DateTimeOffset Cutoff = new(2026, 12, 1, 0, 0, 0, TimeSpan.Zero);

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void OldUnreferencedInactiveCandidateWithNoPendingWorkIsOnlySuggestedForReview(bool alreadyRejected)
    {
        var observation = Orphan() with
        {
            Verification = alreadyRejected ? CandidateVerificationState.Rejected : CandidateVerificationState.Unverified
        };

        Assert.Equal(CandidateRetentionDecision.OrphanReviewOnly,
            PrivateCandidateRetentionReview.Assess(Workspace, Cutoff, observation));
    }

    [Theory]
    [InlineData("still-current")]
    [InlineData("source-unknown")]
    [InlineData("referenced")]
    [InlineData("references-unknown")]
    [InlineData("queued-or-running")]
    [InlineData("work-unknown")]
    [InlineData("verified")]
    [InlineData("verification-unknown")]
    public void OldAgeCannotOverrideAnyEvidenceOfUseOrUnknownState(string state)
    {
        var candidate = Orphan();
        var observation = state switch
        {
            "still-current" => candidate with { Source = CandidateSourceState.Current },
            "source-unknown" => candidate with { Source = CandidateSourceState.Unknown },
            "referenced" => candidate with { References = CandidateReferenceState.Referenced },
            "references-unknown" => candidate with { References = CandidateReferenceState.Unknown },
            "queued-or-running" => candidate with { Work = CandidateWorkState.QueuedOrInFlight },
            "work-unknown" => candidate with { Work = CandidateWorkState.Unknown },
            "verified" => candidate with { Verification = CandidateVerificationState.Verified },
            "verification-unknown" => candidate with { Verification = CandidateVerificationState.Unknown },
            _ => throw new ArgumentOutOfRangeException(nameof(state))
        };

        AssertPreserved(observation);
    }

    [Fact]
    public void MissingMetadataOrOutOfScopeIdentityIsPreserved()
    {
        var candidate = Orphan();
        AssertPreserved(null);
        AssertPreserved(candidate with { WorkspaceId = Foreign, ObjectKey = Key(Foreign, File) });
        AssertPreserved(candidate with { ObjectKey = Key(Foreign, File) });
        AssertPreserved(candidate with { FileId = Guid.Empty });
        AssertPreserved(candidate with { ObjectKey = Key(Workspace, Guid.NewGuid()) });
        AssertPreserved(candidate with { ObjectKey = Key(Workspace, File) + "-different" });
        AssertPreserved(candidate with { Sha256 = new string('G', 64) });
        Assert.Equal(CandidateRetentionDecision.Preserve,
            PrivateCandidateRetentionReview.Assess(Guid.Empty, Cutoff, candidate));
    }

    [Fact]
    public void ExplicitCutoffAndBothConsistentActivityTimesAreRequired()
    {
        var candidate = Orphan();
        AssertPreserved(candidate with { SnapshotAt = Cutoff.AddSeconds(-1) });
        AssertPreserved(candidate with { ObjectModifiedAt = null });
        AssertPreserved(candidate with { ObjectModifiedAt = DateTimeOffset.MinValue });
        AssertPreserved(candidate with { ObjectModifiedAt = Cutoff });
        AssertPreserved(candidate with { ObjectModifiedAt = Cutoff.AddSeconds(1) });
        AssertPreserved(candidate with { LatestLifecycleActivityAt = null });
        AssertPreserved(candidate with { LatestLifecycleActivityAt = DateTimeOffset.MinValue });
        AssertPreserved(candidate with { LatestLifecycleActivityAt = Cutoff });
        AssertPreserved(candidate with { LatestLifecycleActivityAt = Cutoff.AddSeconds(1) });
        Assert.Equal(CandidateRetentionDecision.Preserve,
            PrivateCandidateRetentionReview.Assess(Workspace, default, candidate));
    }

    private static CandidateRetentionObservation Orphan() => new(
        Workspace, File, Digest, Key(Workspace, File), Cutoff.AddHours(1), Cutoff.AddDays(-2),
        Cutoff.AddDays(-1), CandidateSourceState.Inactive, CandidateReferenceState.Unreferenced,
        CandidateWorkState.NonePending, CandidateVerificationState.Unverified);

    private static string Key(Guid workspace, Guid file) =>
        $"candidates/v1/{workspace:N}/{file:N}/{Digest.ToLowerInvariant()}";

    private static void AssertPreserved(CandidateRetentionObservation? observation) =>
        Assert.Equal(CandidateRetentionDecision.Preserve,
            PrivateCandidateRetentionReview.Assess(Workspace, Cutoff, observation));
}
