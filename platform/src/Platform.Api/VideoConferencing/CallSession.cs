using System;
using System.Threading;
using System.Threading.Tasks;

namespace TestingHosting.Platform.VideoConferencing;

public sealed record CallActor(
    Guid WorkspaceId,
    Guid MemberId,
    VideoParticipantRole Role);

public sealed record CreateCallSessionRequest(Guid LessonId, string IdempotencyKey);

// The store enforces uniqueness on (WorkspaceId, key). All lesson-preview
// paths share the same reservation, independent of browser, request or teacher.
internal static class LessonCallReservationKey
{
    internal static string For(Guid lessonId) => $"lesson-preview-v1:{lessonId:N}";
}

public sealed record JoinCallSessionRequest(Guid CallSessionId, int ExpectedGeneration);

public sealed record RevokeCallParticipantRequest(
    Guid CallSessionId,
    int ExpectedGeneration,
    Guid ParticipantMemberId);

public sealed record EndCallSessionRequest(Guid CallSessionId, int ExpectedGeneration);

public sealed record StartNewCallGenerationRequest(Guid CallSessionId, int ExpectedGeneration);

public sealed record CallSession(
    Guid Id,
    CallLessonScope Scope,
    string IdempotencyKey,
    string ProviderKey,
    string ProviderRoomId,
    int Generation,
    CallSessionState State,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    DateTimeOffset? EndedAt)
{
    public Guid WorkspaceId => Scope.WorkspaceId;
    public Guid LessonId => Scope.LessonId;
}

public sealed record CallParticipant(
    Guid CallSessionId,
    Guid WorkspaceId,
    Guid MemberId,
    VideoParticipantRole Role,
    string ProviderIdentity,
    int Generation,
    DateTimeOffset JoinedAt,
    DateTimeOffset CredentialExpiresAt,
    DateTimeOffset? RemovedAt);

public sealed record CallSessionReservation(CallSession Session, bool Created);

public enum CallJoinCommitResult
{
    Committed,
    SessionNotActive,
    GenerationMismatch,
    ParticipantRevoked
}

public interface ICallSessionStore
{
    Task<CallSessionReservation> TryReserveAsync(
        CallSession candidate,
        CancellationToken cancellationToken);

    Task<CallSession?> FindAsync(
        Guid workspaceId,
        Guid callSessionId,
        CancellationToken cancellationToken);

    Task UpdateAsync(CallSession session, CancellationToken cancellationToken);

    // Atomic compare-and-swap: only advance when the stored generation still
    // equals expectedGeneration and the session is Active.
    Task<bool> TryAdvanceGenerationAsync(
        CallSession session,
        int expectedGeneration,
        CancellationToken cancellationToken);

    // Change state only if workspace, generation, provider room and expected state still match.
    Task<bool> TryTransitionStateAsync(
        CallSession session,
        CallSessionState expectedState,
        CancellationToken cancellationToken);

    Task<CallParticipant?> FindParticipantAsync(
        Guid workspaceId,
        Guid callSessionId,
        Guid memberId,
        int generation,
        CancellationToken cancellationToken);

    Task<bool> IsParticipantRevokedAsync(
        Guid workspaceId,
        Guid callSessionId,
        Guid memberId,
        CancellationToken cancellationToken);

    // Check state, generation and revocation atomically with the participant write.
    Task<CallJoinCommitResult> TryCommitJoinAsync(
        CallParticipant participant,
        CancellationToken cancellationToken);

    // Require the expected active room and persist the session-wide revocation
    // atomically. An already revoked participant in this room is an idempotent success.
    Task<bool> TryRevokeParticipantAsync(
        CallSession session,
        Guid memberId,
        DateTimeOffset removedAt,
        CancellationToken cancellationToken);
}

public interface ICallAccessPolicy
{
    // Resolve only the server-side lesson from the authenticated actor's
    // workspace, then authorize creation in the exact class. Null denies it.
    Task<CallLessonScope?> ResolveAuthorizedCreateScopeAsync(
        CallActor actor,
        Guid lessonId,
        CancellationToken cancellationToken);

    // Re-check the current lesson and actor against the immutable call scope.
    Task<bool> CanJoinAsync(
        CallActor actor,
        CallSession session,
        CancellationToken cancellationToken);

    // Check the target against trusted lesson/roster data; the request supplies only an ID.
    Task<bool> CanRevokeParticipantAsync(
        CallActor actor,
        CallSession session,
        Guid participantMemberId,
        CancellationToken cancellationToken);

    Task<bool> CanManageAsync(
        CallActor actor,
        CallSession session,
        CancellationToken cancellationToken);
}
