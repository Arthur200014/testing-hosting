using System;
using System.Threading;
using System.Threading.Tasks;

namespace TestingHosting.Platform.VideoConferencing;

public sealed record VideoProviderCapabilities(
    bool SupportsScopedJoinCredentials,
    bool SupportsParticipantRevocation,
    bool SupportsRoomTermination,
    bool SupportsHealthChecks);

public sealed record VideoRoom(string ProviderRoomId, DateTimeOffset CreatedAt);

public sealed record CreateVideoRoomRequest(
    Guid CallSessionId,
    Guid WorkspaceId,
    int Generation,
    string IdempotencyKey);

public sealed record CreateVideoJoinCredentialRequest(
    string ProviderRoomId,
    string ParticipantIdentity,
    VideoParticipantRole Role,
    int Generation,
    DateTimeOffset ExpiresAt);

public sealed class VideoJoinCredential
{
    public VideoJoinCredential(string token, DateTimeOffset expiresAt)
    {
        if (string.IsNullOrWhiteSpace(token))
        {
            throw new ArgumentException("A provider token is required.", nameof(token));
        }

        Token = token;
        ExpiresAt = expiresAt;
    }

    public string Token { get; }

    public DateTimeOffset ExpiresAt { get; }

    public override string ToString() =>
        $"VideoJoinCredential(Token=[REDACTED], ExpiresAt={ExpiresAt:O})";
}

public sealed record VideoProviderHealth(bool Healthy, string? Detail, DateTimeOffset CheckedAt);

public interface IVideoProvider
{
    string Key { get; }

    VideoProviderCapabilities Capabilities { get; }

    // Implementations must deduplicate by (WorkspaceId, IdempotencyKey), including retries.
    Task<VideoRoom> CreateRoomAsync(
        CreateVideoRoomRequest request,
        CancellationToken cancellationToken);
}

public interface IScopedVideoJoinProvider
{
    Task<VideoJoinCredential> CreateJoinCredentialAsync(
        CreateVideoJoinCredentialRequest request,
        CancellationToken cancellationToken);
}

public interface IVideoParticipantControlProvider
{
    // Idempotently remove the participant and reject their already issued credentials.
    // Disconnect-only implementations must not advertise this capability.
    Task RemoveParticipantAsync(
        string providerRoomId,
        string participantIdentity,
        CancellationToken cancellationToken);
}

public interface IVideoRoomLifecycleProvider
{
    // Idempotently end the room. A terminated room must not admit old credentials.
    Task EndRoomAsync(string providerRoomId, CancellationToken cancellationToken);
}

public interface IVideoProviderHealth
{
    Task<VideoProviderHealth> CheckHealthAsync(CancellationToken cancellationToken);
}

public enum VideoParticipantRole
{
    Teacher = 1,
    Student = 2
}

public enum CallSessionState
{
    Provisioning = 1,
    Active = 2,
    Degraded = 3,
    Ended = 4,
    Failed = 5,
    Ending = 6
}

public sealed class VideoProviderUnavailableException(string message)
    : Exception(message);

public sealed class VideoProviderCapabilityException(string message)
    : Exception(message);

public sealed class CallAccessDeniedException()
    : Exception("The actor is not authorized for this call session.");

public sealed class CallSessionConflictException(string message)
    : Exception(message);

public sealed class CallSessionNotFoundException()
    : Exception("The call session was not found.");

public sealed class CallGenerationMismatchException()
    : Exception("The requested call generation is no longer active.");

public sealed class InvalidJoinCredentialException()
    : Exception("The provider returned an invalid or out-of-policy join credential.");
