using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.IntegrationTests.VideoConferencing;

internal sealed class FakeVideoProvider(TimeProvider clock)
    : IVideoProvider,
      IScopedVideoJoinProvider,
      IVideoParticipantControlProvider,
      IVideoRoomLifecycleProvider,
      IVideoProviderHealth
{
    private readonly object _gate = new();
    private readonly Dictionary<(Guid WorkspaceId, string IdempotencyKey), VideoRoom> _rooms = new();
    private readonly Dictionary<string, int> _activeRooms = new();
    private readonly Dictionary<string, (CreateVideoJoinCredentialRequest Request, DateTimeOffset Expiry)> _credentials = new();
    private readonly HashSet<(string RoomId, string Identity)> _revokedParticipants = new();
    private int _nextCredential;

    public string Key { get; set; } = "fake";

    public bool SupportsScopedCredentials { get; set; } = true;
    public bool FailRoomCreation { get; set; }
    public bool ReturnExpiredCredential { get; set; }
    public bool SupportsParticipantRevocation { get; set; } = true;
    public bool FailParticipantRevocation { get; set; }
    public bool SupportsRoomTermination { get; set; } = true;
    public bool FailRoomTermination { get; set; }

    public int CreateRoomCalls { get; private set; }

    // Hooks run outside the state lock, enabling deterministic interleaving tests.
    public Func<CreateVideoRoomRequest, CancellationToken, Task>? BeforeRoomReturnAsync { get; set; }
    public Func<CreateVideoJoinCredentialRequest, CancellationToken, Task>? BeforeCredentialReturnAsync { get; set; }

    public List<CreateVideoRoomRequest> CreatedRequests { get; } = [];
    public List<CreateVideoJoinCredentialRequest> JoinRequests { get; } = [];
    public List<(string RoomId, string Identity)> RemovedParticipants { get; } = [];
    public List<string> EndedRooms { get; } = [];

    public VideoProviderCapabilities Capabilities => new(
        SupportsScopedCredentials,
        SupportsParticipantRevocation,
        SupportsRoomTermination,
        SupportsHealthChecks: true);

    public async Task<VideoRoom> CreateRoomAsync(
        CreateVideoRoomRequest request,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        VideoRoom room;
        lock (_gate)
        {
            if (FailRoomCreation)
            {
                throw new VideoProviderUnavailableException("Synthetic provider outage.");
            }

            var key = (request.WorkspaceId, request.IdempotencyKey);
            if (_rooms.TryGetValue(key, out var existing))
            {
                room = existing;
            }
            else
            {
                CreateRoomCalls++;
                CreatedRequests.Add(request);
                room = new VideoRoom($"fake-room-{CreateRoomCalls}", clock.GetUtcNow());
                _rooms.Add(key, room);
                _activeRooms.Add(room.ProviderRoomId, request.Generation);
            }
        }

        if (BeforeRoomReturnAsync is { } hook)
        {
            await hook(request, cancellationToken);
        }

        return room;
    }

    public async Task<VideoJoinCredential> CreateJoinCredentialAsync(
        CreateVideoJoinCredentialRequest request,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        VideoJoinCredential credential;
        lock (_gate)
        {
            if (!_activeRooms.TryGetValue(request.ProviderRoomId, out var generation) ||
                generation != request.Generation ||
                _revokedParticipants.Contains((request.ProviderRoomId, request.ParticipantIdentity)))
            {
                throw new VideoProviderUnavailableException("Synthetic room or participant unavailable.");
            }

            JoinRequests.Add(request);
            var expiresAt = ReturnExpiredCredential
                ? clock.GetUtcNow().AddSeconds(-1)
                : request.ExpiresAt;
            credential = new VideoJoinCredential($"fake-token-{++_nextCredential}", expiresAt);
            _credentials.Add(credential.Token, (request, expiresAt));
        }

        if (BeforeCredentialReturnAsync is { } hook)
        {
            await hook(request, cancellationToken);
        }

        return credential;
    }

    // Synthetic acceptance oracle; no real bearer tokens or network calls.
    public bool CanUseCredential(string token, string roomId, string identity, int generation)
    {
        lock (_gate)
        {
            return _credentials.TryGetValue(token, out var issued) &&
                issued.Expiry > clock.GetUtcNow() &&
                issued.Request.ProviderRoomId == roomId &&
                issued.Request.ParticipantIdentity == identity &&
                issued.Request.Generation == generation &&
                _activeRooms.TryGetValue(roomId, out var activeGeneration) &&
                activeGeneration == generation &&
                !_revokedParticipants.Contains((roomId, identity));
        }
    }

    public Task RemoveParticipantAsync(
        string providerRoomId,
        string participantIdentity,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        lock (_gate)
        {
            if (FailParticipantRevocation)
            {
                throw new VideoProviderUnavailableException("Synthetic participant revocation failure.");
            }

            if (_revokedParticipants.Add((providerRoomId, participantIdentity)))
            {
                RemovedParticipants.Add((providerRoomId, participantIdentity));
            }
        }
        return Task.CompletedTask;
    }

    public Task EndRoomAsync(string providerRoomId, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        lock (_gate)
        {
            if (FailRoomTermination)
            {
                throw new VideoProviderUnavailableException("Synthetic room termination failure.");
            }

            if (_activeRooms.Remove(providerRoomId))
            {
                EndedRooms.Add(providerRoomId);
            }
        }
        return Task.CompletedTask;
    }

    public Task<VideoProviderHealth> CheckHealthAsync(CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        return Task.FromResult(new VideoProviderHealth(true, null, clock.GetUtcNow()));
    }
}
