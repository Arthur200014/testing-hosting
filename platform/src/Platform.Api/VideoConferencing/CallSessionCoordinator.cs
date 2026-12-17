using System;
using System.Threading;
using System.Threading.Tasks;

namespace TestingHosting.Platform.VideoConferencing;

// Contract-stage coordinator only. It is intentionally not registered in DI
// and has no HTTP endpoint or persistence implementation in this slice.
public sealed class CallSessionCoordinator
{
    private static readonly TimeSpan DefaultCredentialLifetime = TimeSpan.FromMinutes(10);

    private readonly IVideoProvider _videoProvider;
    private readonly IScopedVideoJoinProvider? _joinProvider;
    private readonly ICallSessionStore _store;
    private readonly ICallAccessPolicy _accessPolicy;
    private readonly TimeProvider _clock;
    private readonly TimeSpan _credentialLifetime;

    public CallSessionCoordinator(
        IVideoProvider videoProvider,
        IScopedVideoJoinProvider? joinProvider,
        ICallSessionStore store,
        ICallAccessPolicy accessPolicy,
        TimeProvider? clock = null,
        TimeSpan? credentialLifetime = null)
    {
        _videoProvider = videoProvider ?? throw new ArgumentNullException(nameof(videoProvider));
        _joinProvider = joinProvider;
        _store = store ?? throw new ArgumentNullException(nameof(store));
        _accessPolicy = accessPolicy ?? throw new ArgumentNullException(nameof(accessPolicy));
        _clock = clock ?? TimeProvider.System;
        _credentialLifetime = credentialLifetime ?? DefaultCredentialLifetime;

        if (string.IsNullOrWhiteSpace(_videoProvider.Key))
        {
            throw new ArgumentException("A provider key is required.", nameof(videoProvider));
        }

        if (_credentialLifetime <= TimeSpan.Zero || _credentialLifetime > DefaultCredentialLifetime)
        {
            throw new ArgumentOutOfRangeException(
                nameof(credentialLifetime),
                "Join credentials must be short-lived (at most ten minutes).");
        }
    }

    public async Task<CallSession> CreateAsync(
        CallActor actor,
        CreateCallSessionRequest request,
        CancellationToken cancellationToken = default)
    {
        ValidateActor(actor);
        ArgumentNullException.ThrowIfNull(request);

        if (actor.Role != VideoParticipantRole.Teacher)
        {
            throw new CallAccessDeniedException();
        }

        if (request.LessonId == Guid.Empty ||
            string.IsNullOrWhiteSpace(request.IdempotencyKey) ||
            request.IdempotencyKey.Length > 128)
        {
            throw new ArgumentException("The lesson and idempotency key are required.", nameof(request));
        }

        var scope = await _accessPolicy.ResolveAuthorizedCreateScopeAsync(
            actor, request.LessonId, cancellationToken);
        if (scope is null || scope.WorkspaceId != actor.WorkspaceId || scope.LessonId != request.LessonId)
        {
            throw new CallAccessDeniedException();
        }

        var now = _clock.GetUtcNow();
        var candidate = new CallSession(
            Guid.NewGuid(),
            scope,
            request.IdempotencyKey,
            _videoProvider.Key,
            string.Empty,
            1,
            CallSessionState.Provisioning,
            now,
            now,
            null);

        var reservation = await _store.TryReserveAsync(candidate, cancellationToken);
        if (!reservation.Created)
        {
            if (!SameScope(reservation.Session, candidate))
            {
                throw new CallSessionConflictException(
                    "The idempotency key is already bound to a different call scope.");
            }

            if (reservation.Session.State == CallSessionState.Active)
            {
                return reservation.Session;
            }

            throw new CallSessionConflictException(
                "A call session with this idempotency key is already provisioning or has failed.");
        }

        try
        {
            var room = await _videoProvider.CreateRoomAsync(
                new CreateVideoRoomRequest(
                    candidate.Id,
                    candidate.WorkspaceId,
                    candidate.Generation,
                    $"tas:{candidate.Id:N}:generation:{candidate.Generation}"),
                cancellationToken);

            if (room is null || string.IsNullOrWhiteSpace(room.ProviderRoomId))
            {
                throw new VideoProviderUnavailableException(
                    "The provider did not return a valid room identifier.");
            }

            var active = candidate with
            {
                ProviderRoomId = room.ProviderRoomId,
                State = CallSessionState.Active,
                UpdatedAt = _clock.GetUtcNow()
            };

            await _store.UpdateAsync(active, cancellationToken);
            return active;
        }
        catch
        {
            // Preserve a terminal state even if the request was cancelled. A
            // provider retry must use the same idempotency key at its boundary.
            try
            {
                await _store.UpdateAsync(
                    candidate with
                    {
                        State = CallSessionState.Failed,
                        UpdatedAt = _clock.GetUtcNow()
                    },
                    CancellationToken.None);
            }
            catch
            {
                // Do not hide the original provider/storage exception.
            }

            throw;
        }
    }

    public async Task<VideoJoinCredential> JoinAsync(
        CallActor actor,
        JoinCallSessionRequest request,
        CancellationToken cancellationToken = default)
    {
        ValidateActor(actor);
        ArgumentNullException.ThrowIfNull(request);

        if (request.CallSessionId == Guid.Empty || request.ExpectedGeneration < 1)
        {
            throw new ArgumentException("A call session and positive generation are required.", nameof(request));
        }

        var session = await _store.FindAsync(
            actor.WorkspaceId,
            request.CallSessionId,
            cancellationToken);

        if (session is null)
        {
            // A foreign workspace sees the same response as a missing session.
            throw new CallSessionNotFoundException();
        }

        if (session.State != CallSessionState.Active)
        {
            throw new CallSessionConflictException("The call session is not active.");
        }

        if (request.ExpectedGeneration != session.Generation)
        {
            throw new CallGenerationMismatchException();
        }

        if (!await _accessPolicy.CanJoinAsync(actor, session, cancellationToken))
        {
            throw new CallAccessDeniedException();
        }

        RequireOwningProvider(session);

        if (await _store.IsParticipantRevokedAsync(
            session.WorkspaceId, session.Id, actor.MemberId, cancellationToken))
        {
            throw new CallAccessDeniedException();
        }

        if (!_videoProvider.Capabilities.SupportsScopedJoinCredentials || _joinProvider is null)
        {
            throw new VideoProviderCapabilityException(
                "This provider cannot issue participant-scoped join credentials.");
        }

        var now = _clock.GetUtcNow();
        var latestAllowedExpiry = now + _credentialLifetime;
        var participantIdentity = ParticipantIdentity(session.Id, actor.MemberId);
        var credential = await _joinProvider.CreateJoinCredentialAsync(
            new CreateVideoJoinCredentialRequest(
                session.ProviderRoomId,
                participantIdentity,
                actor.Role,
                session.Generation,
                latestAllowedExpiry),
            cancellationToken);

        if (credential is null ||
            credential.ExpiresAt <= _clock.GetUtcNow() ||
            credential.ExpiresAt > latestAllowedExpiry)
        {
            throw new InvalidJoinCredentialException();
        }

        // A provider call can overlap a rollover or access change. Do not
        // return a credential for a generation that stopped being active.
        var latest = await _store.FindAsync(actor.WorkspaceId, session.Id, cancellationToken);
        if (latest is null || latest.Generation != session.Generation ||
            !string.Equals(latest.ProviderRoomId, session.ProviderRoomId, StringComparison.Ordinal))
        {
            throw new CallGenerationMismatchException();
        }

        if (latest.State != CallSessionState.Active)
        {
            throw new CallSessionConflictException("The call session is not active.");
        }

        if (!await _accessPolicy.CanJoinAsync(actor, latest, cancellationToken))
        {
            throw new CallAccessDeniedException();
        }

        RequireOwningProvider(latest);

        if (credential.ExpiresAt <= _clock.GetUtcNow())
        {
            throw new InvalidJoinCredentialException();
        }

        // Persist expiry and opaque identity only. Never persist the bearer token.
        var result = await _store.TryCommitJoinAsync(
            new CallParticipant(
                session.Id,
                session.WorkspaceId,
                actor.MemberId,
                actor.Role,
                participantIdentity,
                session.Generation,
                now,
                credential.ExpiresAt,
                null),
            cancellationToken);

        switch (result)
        {
            case CallJoinCommitResult.Committed:
                return credential;
            case CallJoinCommitResult.ParticipantRevoked:
                throw new CallAccessDeniedException();
            case CallJoinCommitResult.GenerationMismatch:
                throw new CallGenerationMismatchException();
            default:
                throw new CallSessionConflictException("The call session is not active.");
        }
    }

    public async Task RevokeParticipantAsync(
        CallActor actor,
        RevokeCallParticipantRequest request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (request.ParticipantMemberId == Guid.Empty)
        {
            throw new ArgumentException("A participant is required.", nameof(request));
        }

        var session = await FindManageableSessionAsync(
            actor, request.CallSessionId, request.ExpectedGeneration, cancellationToken);
        if (session.State != CallSessionState.Active)
        {
            throw new CallSessionConflictException("The call session is not active.");
        }

        if (actor.MemberId == request.ParticipantMemberId ||
            !await _accessPolicy.CanRevokeParticipantAsync(
                actor, session, request.ParticipantMemberId, cancellationToken))
        {
            throw new CallAccessDeniedException();
        }

        if (!_videoProvider.Capabilities.SupportsParticipantRevocation ||
            _videoProvider is not IVideoParticipantControlProvider participantControl)
        {
            throw new VideoProviderCapabilityException(
                "This provider cannot revoke an already issued participant credential.");
        }

        // Block fresh credentials first. If the provider call fails, the
        // revocation remains effective in TAS and the teacher may retry it.
        if (!await _store.TryRevokeParticipantAsync(
            session, request.ParticipantMemberId, _clock.GetUtcNow(), cancellationToken))
        {
            throw new CallSessionConflictException("The expected room is no longer active.");
        }

        await participantControl.RemoveParticipantAsync(
            session.ProviderRoomId,
            ParticipantIdentity(session.Id, request.ParticipantMemberId),
            cancellationToken);
    }

    public async Task<CallSession> EndAsync(
        CallActor actor,
        EndCallSessionRequest request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);
        var session = await FindManageableSessionAsync(
            actor, request.CallSessionId, request.ExpectedGeneration, cancellationToken);
        if (session.State == CallSessionState.Ended)
        {
            return session;
        }

        if (session.State is not (CallSessionState.Active or CallSessionState.Ending))
        {
            throw new CallSessionConflictException("This call cannot be ended in its current state.");
        }

        if (!_videoProvider.Capabilities.SupportsRoomTermination ||
            _videoProvider is not IVideoRoomLifecycleProvider roomLifecycle)
        {
            throw new VideoProviderCapabilityException("This provider cannot terminate a room.");
        }

        if (session.State == CallSessionState.Active)
        {
            var ending = session with
            {
                State = CallSessionState.Ending,
                UpdatedAt = _clock.GetUtcNow()
            };
            if (await _store.TryTransitionStateAsync(ending, CallSessionState.Active, cancellationToken))
            {
                session = ending;
            }
            else
            {
                session = await FindManageableSessionAsync(
                    actor, request.CallSessionId, request.ExpectedGeneration, cancellationToken);
                if (session.State == CallSessionState.Ended)
                {
                    return session;
                }

                if (session.State != CallSessionState.Ending)
                {
                    throw new CallSessionConflictException("The expected room is no longer active.");
                }
            }
        }

        // During a provider failure or cancellation, Ending blocks joins and
        // rollovers but does not misreport a remote room as closed. Retry is safe.
        await roomLifecycle.EndRoomAsync(session.ProviderRoomId, cancellationToken);
        var now = _clock.GetUtcNow();
        var ended = session with { State = CallSessionState.Ended, UpdatedAt = now, EndedAt = now };
        if (await _store.TryTransitionStateAsync(ended, CallSessionState.Ending, CancellationToken.None))
        {
            return ended;
        }

        var latest = await _store.FindAsync(actor.WorkspaceId, request.CallSessionId, CancellationToken.None);
        if (latest?.State == CallSessionState.Ended && latest.Generation == request.ExpectedGeneration)
        {
            return latest;
        }

        throw new CallSessionConflictException("The call changed while ending.");
    }

    public async Task<CallSession> StartNewGenerationAsync(
        CallActor actor,
        StartNewCallGenerationRequest request,
        CancellationToken cancellationToken = default)
    {
        ValidateActor(actor);
        ArgumentNullException.ThrowIfNull(request);

        if (actor.Role != VideoParticipantRole.Teacher)
        {
            throw new CallAccessDeniedException();
        }

        if (request.CallSessionId == Guid.Empty || request.ExpectedGeneration < 1)
        {
            throw new ArgumentException("A call session and positive expected generation are required.", nameof(request));
        }

        var session = await _store.FindAsync(actor.WorkspaceId, request.CallSessionId, cancellationToken);
        if (session is null)
        {
            throw new CallSessionNotFoundException();
        }

        if (!await _accessPolicy.CanManageAsync(actor, session, cancellationToken))
        {
            throw new CallAccessDeniedException();
        }

        RequireOwningProvider(session);

        if (session.State != CallSessionState.Active)
        {
            throw new CallSessionConflictException("Only an active call can advance generation.");
        }

        // A retry after a successful rollover returns the already-active
        // generation rather than creating another room.
        if (session.Generation == request.ExpectedGeneration + 1)
        {
            return session;
        }

        if (session.Generation != request.ExpectedGeneration)
        {
            throw new CallGenerationMismatchException();
        }

        if (!_videoProvider.Capabilities.SupportsRoomTermination ||
            _videoProvider is not IVideoRoomLifecycleProvider roomLifecycle)
        {
            throw new VideoProviderCapabilityException(
                "Safe generation rollover requires provider room termination.");
        }

        var nextGeneration = checked(request.ExpectedGeneration + 1);
        var room = await _videoProvider.CreateRoomAsync(
            new CreateVideoRoomRequest(
                session.Id,
                session.WorkspaceId,
                nextGeneration,
                $"tas:{session.Id:N}:generation:{nextGeneration}"),
            cancellationToken);

        if (room is null || string.IsNullOrWhiteSpace(room.ProviderRoomId) ||
            string.Equals(room.ProviderRoomId, session.ProviderRoomId, StringComparison.Ordinal))
        {
            throw new VideoProviderUnavailableException(
                "The provider did not return a distinct room for the new generation.");
        }

        var advanced = session with
        {
            ProviderRoomId = room.ProviderRoomId,
            Generation = nextGeneration,
            State = CallSessionState.Provisioning,
            UpdatedAt = _clock.GetUtcNow()
        };

        if (!await _store.TryAdvanceGenerationAsync(advanced, request.ExpectedGeneration, cancellationToken))
        {
            var latest = await _store.FindAsync(
                actor.WorkspaceId,
                request.CallSessionId,
                CancellationToken.None);
            if (latest is not null &&
                latest.State == CallSessionState.Active &&
                latest.Generation == request.ExpectedGeneration + 1)
            {
                return latest;
            }

            if (latest is not null &&
                latest.Generation == request.ExpectedGeneration &&
                latest.State is CallSessionState.Ending or CallSessionState.Ended)
            {
                // Termination won before the next generation was reserved.
                // No retry can adopt this newly provisioned room.
                await roomLifecycle.EndRoomAsync(room.ProviderRoomId, CancellationToken.None);
            }

            throw new CallGenerationMismatchException();
        }

        try
        {
            await roomLifecycle.EndRoomAsync(session.ProviderRoomId, cancellationToken);
            var active = advanced with
            {
                State = CallSessionState.Active,
                UpdatedAt = _clock.GetUtcNow()
            };
            await _store.UpdateAsync(active, cancellationToken);
            return active;
        }
        catch
        {
            // Keep the new generation unavailable until the previous room is
            // confirmed terminated. If termination or activation fails, fail
            // closed until an operator reconciles the provider rooms.
            try
            {
                await _store.UpdateAsync(
                    advanced with
                    {
                        State = CallSessionState.Degraded,
                        UpdatedAt = _clock.GetUtcNow()
                    },
                    CancellationToken.None);
            }
            catch
            {
                // Preserve the original provider/storage failure.
            }

            throw;
        }
    }

    private async Task<CallSession> FindManageableSessionAsync(
        CallActor actor,
        Guid callSessionId,
        int expectedGeneration,
        CancellationToken cancellationToken)
    {
        ValidateActor(actor);
        if (actor.Role != VideoParticipantRole.Teacher)
        {
            throw new CallAccessDeniedException();
        }

        if (callSessionId == Guid.Empty || expectedGeneration < 1)
        {
            throw new ArgumentException("A call session and positive expected generation are required.");
        }

        var session = await _store.FindAsync(actor.WorkspaceId, callSessionId, cancellationToken);
        if (session is null)
        {
            throw new CallSessionNotFoundException();
        }

        if (!await _accessPolicy.CanManageAsync(actor, session, cancellationToken))
        {
            throw new CallAccessDeniedException();
        }

        if (session.Generation != expectedGeneration)
        {
            throw new CallGenerationMismatchException();
        }

        RequireOwningProvider(session);
        return session;
    }

    private void RequireOwningProvider(CallSession session)
    {
        if (!string.Equals(session.ProviderKey, _videoProvider.Key, StringComparison.Ordinal))
        {
            throw new VideoProviderCapabilityException("This coordinator is not bound to the call's provider.");
        }
    }

    private static string ParticipantIdentity(Guid sessionId, Guid memberId) =>
        $"tas:{sessionId:N}:{memberId:N}";

    private static void ValidateActor(CallActor actor)
    {
        ArgumentNullException.ThrowIfNull(actor);
        if (actor.WorkspaceId == Guid.Empty ||
            actor.MemberId == Guid.Empty ||
            !Enum.IsDefined(typeof(VideoParticipantRole), actor.Role))
        {
            throw new CallAccessDeniedException();
        }
    }

    private static bool SameScope(CallSession left, CallSession right) =>
        left.Scope == right.Scope &&
        string.Equals(left.ProviderKey, right.ProviderKey, StringComparison.Ordinal);

}
