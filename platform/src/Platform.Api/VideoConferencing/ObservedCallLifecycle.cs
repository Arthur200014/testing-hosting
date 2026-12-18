namespace TestingHosting.Platform.VideoConferencing;

// Ordinary room shutdown is not credential revocation. This isolated contract is
// intentionally not registered in DI or mapped to HTTP; no provider is enabled by it.
internal interface IObservedVideoRoomProvider : IVideoProvider
{
    bool HasDurableBinding { get; }
    string PlanRoom(CreateVideoRoomRequest request);
    Task<bool> ObserveOwnedRoomAsync(string roomId, CancellationToken ct);
    Task<bool> TryDeleteOwnedRoomAndObserveAbsenceAsync(string roomId, CancellationToken ct);
}

internal enum ObservedClosePresence
{
    Unknown,
    OwnedRoomPresent,
    RoomAbsentAtObservation
}

internal sealed class ObservedCallLifecycle
{
    private readonly IObservedVideoRoomProvider _provider;
    private readonly ICallSessionStore _store;
    private readonly ICallAccessPolicy _access;
    private readonly TimeProvider _clock;

    internal ObservedCallLifecycle(IObservedVideoRoomProvider provider, ICallSessionStore store,
        ICallAccessPolicy access, TimeProvider clock)
    {
        if (!provider.HasDurableBinding || string.IsNullOrWhiteSpace(provider.Key))
            throw new VideoProviderCapabilityException("An immutable provider deployment binding is required.");
        (_provider, _store, _access, _clock) = (provider, store, access, clock);
    }

    internal async Task<CallSession> ProvisionOrObserveAsync(CallActor teacher, Guid lessonId,
        CancellationToken ct = default)
    {
        RequireTeacher(teacher);
        if (lessonId == Guid.Empty) throw new ArgumentException("An exact lesson is required.", nameof(lessonId));

        var scope = await ResolveScopeAsync(teacher, lessonId, ct);
        var key = LessonCallReservationKey.For(scope.LessonId);
        var now = _clock.GetUtcNow();
        var draft = new CallSession(Guid.NewGuid(), scope, key, _provider.Key,
            "", 1, CallSessionState.Provisioning, now, now, null);
        draft = draft with { ProviderRoomId = _provider.PlanRoom(RoomOperation(draft)) };
        if (string.IsNullOrWhiteSpace(draft.ProviderRoomId)) throw new InvalidOperationException("Missing planned room identity.");
        var reserved = await _store.TryReserveAsync(draft, ct);
        var current = reserved.Session;
        if (current.Scope != scope || current.IdempotencyKey != key ||
            !MatchesBinding(current))
            throw new CallSessionConflictException("The reservation belongs to another call scope or provider deployment.");

        if (current.State == CallSessionState.Active) return current;
        if (current.State != CallSessionState.Provisioning)
            throw new CallSessionConflictException("The lesson cannot open a second call while this reservation exists.");

        if (current.Scope != await ResolveScopeAsync(teacher, lessonId, ct))
            throw new CallAccessDeniedException();

        try
        {
            if (reserved.Created)
            {
                var room = await _provider.CreateRoomAsync(RoomOperation(current), ct);
                if (room?.ProviderRoomId != current.ProviderRoomId)
                    return current; // The persisted expected room is still the only recoverable identity.
            }
            else if (!await _provider.ObserveOwnedRoomAsync(current.ProviderRoomId, ct))
            {
                // Absence after an ambiguous request is not proof that it was never created.
                // A duplicate only observes; it must never repeat CreateRoom or reopen a name.
                return current;
            }
        }
        catch (VideoProviderUnavailableException)
        {
            return current; // Pending provider decision; no grants while provisioning.
        }

        if (current.Scope != await ResolveScopeAsync(teacher, lessonId, ct))
            throw new CallAccessDeniedException();
        var active = current with { State = CallSessionState.Active, UpdatedAt = _clock.GetUtcNow() };
        try
        {
            await _store.UpdateAsync(active, ct);
            return active;
        }
        catch (CallSessionConflictException)
        {
            var latest = await LoadExactAsync(teacher, current.Id, current.Generation, ct);
            if (latest.State == CallSessionState.Active && SameRoom(current, latest)) return latest;
            throw;
        }
    }

    internal async Task<CallSession> CloseAndConfirmAsync(CallActor teacher, EndCallSessionRequest request,
        CancellationToken ct = default, CancellationToken receiptWindow = default)
    {
        RequireTeacher(teacher);
        var current = await LoadAuthorizedAsync(teacher, request, ct);
        if (current.State is CallSessionState.Ended or CallSessionState.Ending) return current;
        if (current.State != CallSessionState.Active)
            throw new CallSessionConflictException("Only an active call can begin closing.");

        var ending = current with { State = CallSessionState.Ending, UpdatedAt = _clock.GetUtcNow() };
        if (!await _store.TryTransitionStateAsync(ending, CallSessionState.Active, ct))
        {
            var raced = await LoadAuthorizedAsync(teacher, request, ct);
            if (SameRoom(current, raced) && raced.State is (CallSessionState.Ending or CallSessionState.Ended))
                return raced;
            throw new CallSessionConflictException("The call changed while closing.");
        }
        current = ending;

        // Only the committed Active→Ending winner may dispatch the name-only operation.
        // A second caller must never delete or finalize while the winner could be in flight.
        if (!await _access.CanManageAsync(teacher, current, ct)) throw new CallAccessDeniedException();
        try
        {
            if (!await _provider.TryDeleteOwnedRoomAndObserveAbsenceAsync(current.ProviderRoomId, ct)) return current;
        }
        catch (VideoProviderUnavailableException)
        {
            return current; // No final state from an unconfirmed provider response.
        }

        // Once the provider has confirmed absence, recording that fact is bounded
        // and independent of browser navigation/cancellation. No credentials or board writes.
        using var receiptDeadline = CancellationTokenSource.CreateLinkedTokenSource(receiptWindow);
        receiptDeadline.CancelAfter(TimeSpan.FromSeconds(3));
        var now = _clock.GetUtcNow();
        var ended = current with { State = CallSessionState.Ended, EndedAt = now, UpdatedAt = now };
        if (await _store.TryTransitionStateAsync(ended, CallSessionState.Ending, receiptDeadline.Token)) return ended;
        var latest = await LoadExactAsync(teacher, current.Id, current.Generation, receiptDeadline.Token);
        if (latest.State == CallSessionState.Ended && SameRoom(current, latest)) return latest;
        throw new CallSessionConflictException("The provider confirmed absence, but the call record changed.");
    }

    // Diagnostic snapshot only. Absence alone cannot distinguish a settled write
    // from an earlier dispatch still in flight. Reconciliation must establish
    // quiescence explicitly; this method never updates the row or contacts DeleteRoom.
    internal async Task<ObservedClosePresence> ObservePendingCloseAsync(CallActor teacher, EndCallSessionRequest request,
        CancellationToken ct = default)
    {
        RequireTeacher(teacher);
        var current = await LoadAuthorizedAsync(teacher, request, ct);
        if (current.State != CallSessionState.Ending)
            throw new CallSessionConflictException("Only a pending close can be observed.");
        try
        {
            return await _provider.ObserveOwnedRoomAsync(current.ProviderRoomId, ct)
                ? ObservedClosePresence.OwnedRoomPresent : ObservedClosePresence.RoomAbsentAtObservation;
        }
        catch (VideoProviderUnavailableException)
        {
            return ObservedClosePresence.Unknown;
        }
    }

    private async Task<CallLessonScope> ResolveScopeAsync(CallActor teacher, Guid lessonId, CancellationToken ct)
    {
        var scope = await _access.ResolveAuthorizedCreateScopeAsync(teacher, lessonId, ct);
        return scope is not null && scope.WorkspaceId == teacher.WorkspaceId && scope.LessonId == lessonId
            ? scope : throw new CallAccessDeniedException();
    }

    private async Task<CallSession> LoadAuthorizedAsync(CallActor teacher, EndCallSessionRequest request, CancellationToken ct)
    {
        var row = await LoadExactAsync(teacher, request.CallSessionId, request.ExpectedGeneration, ct);
        if (!await _access.CanManageAsync(teacher, row, ct)) throw new CallAccessDeniedException();
        return row;
    }

    private async Task<CallSession> LoadExactAsync(CallActor teacher, Guid id, int generation, CancellationToken ct)
    {
        if (id == Guid.Empty || generation != 1)
            throw new ArgumentException("A valid call and observed generation one are required.");
        var row = await _store.FindAsync(teacher.WorkspaceId, id, ct);
        if (row is null || row.Id != id || row.WorkspaceId != teacher.WorkspaceId)
            throw new CallSessionNotFoundException();
        if (row.Generation != generation) throw new CallGenerationMismatchException();
        if (!MatchesBinding(row)) throw new CallAccessDeniedException();
        return row;
    }

    private static void RequireTeacher(CallActor actor)
    {
        if (actor.WorkspaceId == Guid.Empty || actor.MemberId == Guid.Empty || actor.Role != VideoParticipantRole.Teacher)
            throw new CallAccessDeniedException();
    }

    private bool MatchesBinding(CallSession row) =>
        row.ProviderKey == _provider.Key && row.Generation == 1 &&
        row.IdempotencyKey == LessonCallReservationKey.For(row.LessonId) &&
        !string.IsNullOrWhiteSpace(row.ProviderRoomId) &&
        row.ProviderRoomId == _provider.PlanRoom(RoomOperation(row));

    private static CreateVideoRoomRequest RoomOperation(CallSession row) =>
        new(row.Id, row.WorkspaceId, row.Generation, $"tas:{row.Id:N}:generation:{row.Generation}");

    private static bool SameRoom(CallSession a, CallSession b) =>
        a.Id == b.Id && a.Scope == b.Scope && a.IdempotencyKey == b.IdempotencyKey &&
        a.Generation == b.Generation && a.ProviderKey == b.ProviderKey && a.ProviderRoomId == b.ProviderRoomId;
}
