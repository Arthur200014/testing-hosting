using System;
using System.Threading;
using System.Threading.Tasks;

namespace TestingHosting.Platform.VideoConferencing;

public sealed record CallActor(
    Guid WorkspaceId,
    Guid MemberId,
    VideoParticipantRole Role);

public sealed record CreateCallSessionRequest(
    Guid ClassId,
    Guid LessonId,
    Guid BoardId,
    Guid AttemptId,
    string IdempotencyKey);

public sealed record JoinCallSessionRequest(Guid CallSessionId, int ExpectedGeneration);

public sealed record StartNewCallGenerationRequest(Guid CallSessionId, int ExpectedGeneration);

public sealed record CallSession(
    Guid Id,
    Guid WorkspaceId,
    Guid ClassId,
    Guid LessonId,
    Guid BoardId,
    Guid AttemptId,
    string IdempotencyKey,
    string ProviderKey,
    string ProviderRoomId,
    int Generation,
    CallSessionState State,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    DateTimeOffset? EndedAt);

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

    Task<CallParticipant?> FindParticipantAsync(
        Guid workspaceId,
        Guid callSessionId,
        Guid memberId,
        int generation,
        CancellationToken cancellationToken);

    Task UpsertParticipantAsync(
        CallParticipant participant,
        CancellationToken cancellationToken);
}

public interface ICallAccessPolicy
{
    Task<bool> CanCreateAsync(
        CallActor actor,
        CreateCallSessionRequest request,
        CancellationToken cancellationToken);

    Task<bool> CanJoinAsync(
        CallActor actor,
        CallSession session,
        CancellationToken cancellationToken);

    Task<bool> CanManageAsync(
        CallActor actor,
        CallSession session,
        CancellationToken cancellationToken);
}
