using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using TestingHosting.Platform.VideoConferencing;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests.VideoConferencing;

public sealed class VideoProviderContractTests
{
    private static readonly Guid NorthWorkspace = Guid.Parse("10000000-0000-4000-8000-000000000001");
    private static readonly Guid SouthWorkspace = Guid.Parse("10000000-0000-4000-8000-000000000002");
    private static readonly Guid TeacherMember = Guid.Parse("20000000-0000-4000-8000-000000000001");
    private static readonly Guid StudentMember = Guid.Parse("20000000-0000-4000-8000-000000000002");
    private static readonly Guid ClassId = Guid.Parse("30000000-0000-4000-8000-000000000001");
    private static readonly Guid LessonId = Guid.Parse("40000000-0000-4000-8000-000000000001");
    private static readonly Guid BoardId = Guid.Parse("50000000-0000-4000-8000-000000000001");
    private static readonly Guid AttemptId = Guid.Parse("60000000-0000-4000-8000-000000000001");

    [Fact]
    public async Task CreateIsIdempotentAndDoesNotCreateDuplicateProviderRooms()
    {
        var harness = CreateHarness();
        var request = NewRequest("idempotent-call");
        var first = await harness.Coordinator.CreateAsync(Teacher(), request);
        var second = await harness.Coordinator.CreateAsync(Teacher(), request);

        Assert.Equal(first.Id, second.Id);
        Assert.Equal(CallSessionState.Active, second.State);
        Assert.Equal(1, harness.Provider.CreateRoomCalls);
    }

    [Fact]
    public async Task ReusingAnIdempotencyKeyForAnotherCallScopeIsRejected()
    {
        var harness = CreateHarness();
        var request = NewRequest("scope-conflict");
        await harness.Coordinator.CreateAsync(Teacher(), request);
        var changedScope = request with { AttemptId = Guid.Parse("60000000-0000-4000-8000-000000000099") };

        await Assert.ThrowsAsync<CallSessionConflictException>(
            () => harness.Coordinator.CreateAsync(Teacher(), changedScope));

        Assert.Equal(1, harness.Provider.CreateRoomCalls);
    }

    [Fact]
    public async Task StudentCannotCreateCallSession()
    {
        var harness = CreateHarness();

        await Assert.ThrowsAsync<CallAccessDeniedException>(
            () => harness.Coordinator.CreateAsync(Student(), NewRequest("student-create")));

        Assert.Equal(0, harness.Provider.CreateRoomCalls);
    }

    [Fact]
    public async Task CrossWorkspaceJoinIsIndistinguishableFromMissingSession()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("tenant-boundary"));

        var outsider = new CallActor(SouthWorkspace, StudentMember, VideoParticipantRole.Student);
        await Assert.ThrowsAsync<CallSessionNotFoundException>(
            () => harness.Coordinator.JoinAsync(outsider, new JoinCallSessionRequest(session.Id, 1)));

        Assert.Empty(harness.Provider.JoinRequests);
    }

    [Fact]
    public async Task UnassignedStudentCannotJoin()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("membership-boundary"));
        harness.Policy.JoinableMembers.Remove(StudentMember);

        await Assert.ThrowsAsync<CallAccessDeniedException>(
            () => harness.Coordinator.JoinAsync(Student(), new JoinCallSessionRequest(session.Id, 1)));

        Assert.Empty(harness.Provider.JoinRequests);
    }

    [Fact]
    public async Task ExpiredProviderCredentialIsRejectedAndNeverPersisted()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("expired-credential"));
        harness.Provider.ReturnExpiredCredential = true;

        await Assert.ThrowsAsync<InvalidJoinCredentialException>(
            () => harness.Coordinator.JoinAsync(Teacher(), new JoinCallSessionRequest(session.Id, 1)));

        var participant = await harness.Store.FindParticipantAsync(
            NorthWorkspace, session.Id, TeacherMember, 1, CancellationToken.None);
        Assert.Null(participant);
    }

    [Fact]
    public async Task ProviderOutageMarksTheReservedSessionFailed()
    {
        var harness = CreateHarness();
        var request = NewRequest("provider-outage");
        harness.Provider.FailRoomCreation = true;

        await Assert.ThrowsAsync<VideoProviderUnavailableException>(
            () => harness.Coordinator.CreateAsync(Teacher(), request));

        var failed = harness.Store.FindByIdempotencyKey(NorthWorkspace, request.IdempotencyKey);
        Assert.NotNull(failed);
        Assert.Equal(CallSessionState.Failed, failed.State);
    }

    [Fact]
    public async Task TeacherAndStudentCanJoinAndReconnectWithoutChangingStableLessonIdentifiers()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("reconnect-stability"));

        var teacherCredential = await harness.Coordinator.JoinAsync(
            Teacher(), new JoinCallSessionRequest(session.Id, 1));
        var firstStudentCredential = await harness.Coordinator.JoinAsync(
            Student(), new JoinCallSessionRequest(session.Id, 1));
        var reconnectedStudentCredential = await harness.Coordinator.JoinAsync(
            Student(), new JoinCallSessionRequest(session.Id, 1));

        Assert.NotEqual(firstStudentCredential.Token, reconnectedStudentCredential.Token);
        Assert.Contains(harness.Provider.JoinRequests, request => request.Role == VideoParticipantRole.Teacher);
        Assert.Equal(2, harness.Provider.JoinRequests.Count(request => request.Role == VideoParticipantRole.Student));
        Assert.Equal(
            harness.Provider.JoinRequests[1].ParticipantIdentity,
            harness.Provider.JoinRequests[2].ParticipantIdentity);
        Assert.Equal(1, harness.Provider.CreateRoomCalls);

        var participant = await harness.Store.FindParticipantAsync(
            NorthWorkspace, session.Id, StudentMember, 1, CancellationToken.None);
        Assert.NotNull(participant);
        Assert.Equal(reconnectedStudentCredential.ExpiresAt, participant.CredentialExpiresAt);

        var unchanged = await harness.Store.FindAsync(NorthWorkspace, session.Id, CancellationToken.None);
        Assert.NotNull(unchanged);
        Assert.Equal(session.ClassId, unchanged.ClassId);
        Assert.Equal(session.LessonId, unchanged.LessonId);
        Assert.Equal(session.BoardId, unchanged.BoardId);
        Assert.Equal(session.AttemptId, unchanged.AttemptId);
        Assert.Equal(session.Generation, unchanged.Generation);
        Assert.DoesNotContain("fake-token", teacherCredential.ToString());
    }

    [Fact]
    public async Task TeacherCanAdvanceGenerationAndTerminateThePreviousRoom()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("generation-rollover"));

        var advanced = await harness.Coordinator.StartNewGenerationAsync(Teacher(), new StartNewCallGenerationRequest(session.Id, 1));

        Assert.Equal(2, advanced.Generation);
        Assert.NotEqual(session.ProviderRoomId, advanced.ProviderRoomId);
        Assert.Contains(session.ProviderRoomId, harness.Provider.EndedRooms);
        Assert.Equal(session.ClassId, advanced.ClassId);
        Assert.Equal(session.LessonId, advanced.LessonId);
        Assert.Equal(session.BoardId, advanced.BoardId);
        Assert.Equal(session.AttemptId, advanced.AttemptId);
        await Assert.ThrowsAsync<CallGenerationMismatchException>(
            () => harness.Coordinator.JoinAsync(Teacher(), new JoinCallSessionRequest(session.Id, 1)));
        await harness.Coordinator.JoinAsync(Teacher(), new JoinCallSessionRequest(session.Id, 2));
    }

    [Fact]
    public async Task EndingPreviousRoomInvalidatesIssuedCredentialsAndNewRoomAcceptsNewCredentials()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("credential-rollover"));
        var old = await harness.Coordinator.JoinAsync(Student(), new JoinCallSessionRequest(session.Id, 1));
        var identity = harness.Provider.JoinRequests.Single().ParticipantIdentity;
        Assert.True(harness.Provider.CanUseCredential(old.Token, session.ProviderRoomId, identity, 1));
        Assert.False(harness.Provider.CanUseCredential(old.Token, session.ProviderRoomId, "other-identity", 1));

        var advanced = await harness.Coordinator.StartNewGenerationAsync(
            Teacher(), new StartNewCallGenerationRequest(session.Id, 1));
        var current = await harness.Coordinator.JoinAsync(Student(), new JoinCallSessionRequest(session.Id, 2));

        Assert.False(harness.Provider.CanUseCredential(old.Token, session.ProviderRoomId, identity, 1));
        Assert.False(harness.Provider.CanUseCredential(old.Token, advanced.ProviderRoomId, identity, 2));
        Assert.True(harness.Provider.CanUseCredential(current.Token, advanced.ProviderRoomId, identity, 2));
    }

    [Fact]
    public async Task FakeParticipantRemovalInvalidatesOnlyThatParticipantsCredentials()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("fake-participant-removal"));
        var teacher = await harness.Coordinator.JoinAsync(Teacher(), new JoinCallSessionRequest(session.Id, 1));
        var student = await harness.Coordinator.JoinAsync(Student(), new JoinCallSessionRequest(session.Id, 1));
        var teacherIdentity = harness.Provider.JoinRequests[0].ParticipantIdentity;
        var studentIdentity = harness.Provider.JoinRequests[1].ParticipantIdentity;
        Assert.True(harness.Provider.CanUseCredential(student.Token, session.ProviderRoomId, studentIdentity, 1));

        await harness.Provider.RemoveParticipantAsync(session.ProviderRoomId, studentIdentity, CancellationToken.None);

        Assert.False(harness.Provider.CanUseCredential(student.Token, session.ProviderRoomId, studentIdentity, 1));
        Assert.True(harness.Provider.CanUseCredential(teacher.Token, session.ProviderRoomId, teacherIdentity, 1));
    }

    [Fact]
    public async Task OverlappingRolloversDeduplicateTheRoomAndTerminateThePreviousRoomOnce()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("parallel-rollover"));
        var entered = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        var calls = 0;
        harness.Provider.BeforeRoomReturnAsync = async (request, cancellationToken) =>
        {
            if (request.Generation == 2 && Interlocked.Increment(ref calls) == 1)
            {
                entered.TrySetResult(true);
                await release.Task.WaitAsync(TimeSpan.FromSeconds(10), cancellationToken);
            }
        };

        var request = new StartNewCallGenerationRequest(session.Id, 1);
        var first = harness.Coordinator.StartNewGenerationAsync(Teacher(), request);
        CallSession second;
        try
        {
            await entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
            second = await harness.Coordinator.StartNewGenerationAsync(Teacher(), request)
                .WaitAsync(TimeSpan.FromSeconds(10));
        }
        finally
        {
            release.TrySetResult(true);
        }

        var completed = await first.WaitAsync(TimeSpan.FromSeconds(10));
        Assert.Equal(2, completed.Generation);
        Assert.Equal(second.ProviderRoomId, completed.ProviderRoomId);
        Assert.Equal(2, harness.Provider.CreateRoomCalls);
        Assert.Single(harness.Provider.EndedRooms);
        Assert.Equal(session.ProviderRoomId, harness.Provider.EndedRooms[0]);
    }

    [Fact]
    public async Task JoinInFlightDuringRolloverDoesNotReturnAnObsoleteCredential()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("join-rollover-race"));
        var entered = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        harness.Provider.BeforeCredentialReturnAsync = async (_, cancellationToken) =>
        {
            entered.TrySetResult(true);
            await release.Task.WaitAsync(TimeSpan.FromSeconds(10), cancellationToken);
        };
        var join = harness.Coordinator.JoinAsync(Student(), new JoinCallSessionRequest(session.Id, 1));
        try
        {
            await entered.Task.WaitAsync(TimeSpan.FromSeconds(10));
            await harness.Coordinator.StartNewGenerationAsync(
                Teacher(), new StartNewCallGenerationRequest(session.Id, 1));
        }
        finally
        {
            release.TrySetResult(true);
        }

        await Assert.ThrowsAsync<CallGenerationMismatchException>(() => join);
        Assert.Null(await harness.Store.FindParticipantAsync(
            NorthWorkspace, session.Id, StudentMember, 1, CancellationToken.None));
    }

    [Fact]
    public async Task UserIdempotencyKeyCannotAliasAnotherSessionsGenerationRoom()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("room-key-owner"));
        var another = await harness.Coordinator.CreateAsync(
            Teacher(), NewRequest($"tas:{session.Id:N}:generation:2"));
        var advanced = await harness.Coordinator.StartNewGenerationAsync(
            Teacher(), new StartNewCallGenerationRequest(session.Id, 1));

        Assert.NotEqual(another.ProviderRoomId, advanced.ProviderRoomId);
        Assert.Equal(3, harness.Provider.CreateRoomCalls);
        Assert.Single(harness.Provider.EndedRooms);
        Assert.Equal(session.ProviderRoomId, harness.Provider.EndedRooms[0]);
    }

    [Fact]
    public async Task RetryingGenerationRolloverReturnsTheSameGenerationWithoutCreatingAnotherRoom()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("generation-idempotency"));

        var first = await harness.Coordinator.StartNewGenerationAsync(
            Teacher(), new StartNewCallGenerationRequest(session.Id, 1));
        var retry = await harness.Coordinator.StartNewGenerationAsync(
            Teacher(), new StartNewCallGenerationRequest(session.Id, 1));

        Assert.Equal(2, first.Generation);
        Assert.Equal(first.Id, retry.Id);
        Assert.Equal(first.ProviderRoomId, retry.ProviderRoomId);
        Assert.Equal(2, harness.Provider.CreateRoomCalls);
        Assert.Single(harness.Provider.EndedRooms);
    }

    [Fact]
    public async Task StudentCannotAdvanceGeneration()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("student-rollover"));

        await Assert.ThrowsAsync<CallAccessDeniedException>(
            () => harness.Coordinator.StartNewGenerationAsync(Student(), new StartNewCallGenerationRequest(session.Id, 1)));

        Assert.Equal(1, harness.Provider.CreateRoomCalls);
        Assert.Empty(harness.Provider.EndedRooms);
    }

    [Fact]
    public async Task GenerationRolloverFailsClosedWhenProviderCannotTerminateRooms()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("no-room-termination"));
        harness.Provider.SupportsRoomTermination = false;

        await Assert.ThrowsAsync<VideoProviderCapabilityException>(
            () => harness.Coordinator.StartNewGenerationAsync(Teacher(), new StartNewCallGenerationRequest(session.Id, 1)));

        var unchanged = await harness.Store.FindAsync(NorthWorkspace, session.Id, CancellationToken.None);
        Assert.NotNull(unchanged);
        Assert.Equal(1, unchanged.Generation);
        Assert.Equal(1, harness.Provider.CreateRoomCalls);
    }

    [Fact]
    public async Task FailedOldRoomTerminationMarksNewGenerationDegradedAndRejectsJoins()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("room-termination-failure"));
        harness.Provider.FailRoomTermination = true;

        await Assert.ThrowsAsync<VideoProviderUnavailableException>(
            () => harness.Coordinator.StartNewGenerationAsync(Teacher(), new StartNewCallGenerationRequest(session.Id, 1)));

        var degraded = await harness.Store.FindAsync(NorthWorkspace, session.Id, CancellationToken.None);
        Assert.NotNull(degraded);
        Assert.Equal(2, degraded.Generation);
        Assert.Equal(CallSessionState.Degraded, degraded.State);
        await Assert.ThrowsAsync<CallSessionConflictException>(
            () => harness.Coordinator.JoinAsync(Teacher(), new JoinCallSessionRequest(session.Id, 2)));
    }

    [Fact]
    public async Task StaleGenerationCannotReceiveAJoinCredential()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("stale-generation"));

        await Assert.ThrowsAsync<CallGenerationMismatchException>(
            () => harness.Coordinator.JoinAsync(Teacher(), new JoinCallSessionRequest(session.Id, 2)));

        Assert.Empty(harness.Provider.JoinRequests);
    }

    [Fact]
    public async Task ProviderWithoutScopedJoinCredentialsFailsClosed()
    {
        var harness = CreateHarness();
        var session = await harness.Coordinator.CreateAsync(Teacher(), NewRequest("no-scoped-token"));
        harness.Provider.SupportsScopedCredentials = false;

        await Assert.ThrowsAsync<VideoProviderCapabilityException>(
            () => harness.Coordinator.JoinAsync(Teacher(), new JoinCallSessionRequest(session.Id, 1)));

        Assert.Empty(harness.Provider.JoinRequests);
    }

    private static Harness CreateHarness()
    {
        var clock = new FixedTimeProvider(new DateTimeOffset(2026, 12, 7, 0, 0, 0, TimeSpan.Zero));
        var provider = new FakeVideoProvider(clock);
        var store = new InMemoryCallSessionStore();
        var policy = new FakeCallAccessPolicy();
        policy.JoinableMembers.Add(TeacherMember);
        policy.JoinableMembers.Add(StudentMember);
        var coordinator = new CallSessionCoordinator(provider, provider, store, policy, clock);
        return new Harness(coordinator, provider, store, policy);
    }

    private static CallActor Teacher() =>
        new(NorthWorkspace, TeacherMember, VideoParticipantRole.Teacher);

    private static CallActor Student() =>
        new(NorthWorkspace, StudentMember, VideoParticipantRole.Student);

    private static CreateCallSessionRequest NewRequest(string key) =>
        new(ClassId, LessonId, BoardId, AttemptId, key);

    private sealed record Harness(
        CallSessionCoordinator Coordinator,
        FakeVideoProvider Provider,
        InMemoryCallSessionStore Store,
        FakeCallAccessPolicy Policy);

    private sealed class FixedTimeProvider(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private sealed class InMemoryCallSessionStore : ICallSessionStore
    {
        private readonly object _gate = new();
        private readonly Dictionary<(Guid WorkspaceId, string IdempotencyKey), CallSession> _byKey = new();
        private readonly Dictionary<Guid, CallSession> _byId = new();
        private readonly Dictionary<(Guid WorkspaceId, Guid SessionId, Guid MemberId, int Generation), CallParticipant> _participants = new();

        public Task<CallSessionReservation> TryReserveAsync(
            CallSession candidate,
            CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            lock (_gate)
            {
                var key = (candidate.WorkspaceId, candidate.IdempotencyKey);
                if (_byKey.TryGetValue(key, out var existing))
                {
                    return Task.FromResult(new CallSessionReservation(existing, false));
                }

                _byKey.Add(key, candidate);
                _byId.Add(candidate.Id, candidate);
                return Task.FromResult(new CallSessionReservation(candidate, true));
            }
        }

        public Task<CallSession?> FindAsync(
            Guid workspaceId,
            Guid callSessionId,
            CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            lock (_gate)
            {
                return Task.FromResult(
                    _byId.TryGetValue(callSessionId, out var session) && session.WorkspaceId == workspaceId
                        ? session
                        : null);
            }
        }

        public Task UpdateAsync(CallSession session, CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            lock (_gate)
            {
                _byId[session.Id] = session;
                _byKey[(session.WorkspaceId, session.IdempotencyKey)] = session;
            }

            return Task.CompletedTask;
        }

        public Task<bool> TryAdvanceGenerationAsync(
            CallSession session,
            int expectedGeneration,
            CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            lock (_gate)
            {
                if (!_byId.TryGetValue(session.Id, out var current) ||
                    current.WorkspaceId != session.WorkspaceId ||
                    current.Generation != expectedGeneration ||
                    current.State != CallSessionState.Active)
                {
                    return Task.FromResult(false);
                }

                _byId[session.Id] = session;
                _byKey[(session.WorkspaceId, session.IdempotencyKey)] = session;
                return Task.FromResult(true);
            }
        }

        public Task<CallParticipant?> FindParticipantAsync(
            Guid workspaceId,
            Guid callSessionId,
            Guid memberId,
            int generation,
            CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            lock (_gate)
            {
                _participants.TryGetValue((workspaceId, callSessionId, memberId, generation), out var participant);
                return Task.FromResult(participant);
            }
        }

        public Task UpsertParticipantAsync(
            CallParticipant participant,
            CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            lock (_gate)
            {
                _participants[(participant.WorkspaceId, participant.CallSessionId, participant.MemberId, participant.Generation)] = participant;
            }

            return Task.CompletedTask;
        }

        public CallSession? FindByIdempotencyKey(Guid workspaceId, string idempotencyKey)
        {
            lock (_gate)
            {
                return _byKey.TryGetValue((workspaceId, idempotencyKey), out var session) ? session : null;
            }
        }
    }

    private sealed class FakeCallAccessPolicy : ICallAccessPolicy
    {
        public bool AllowCreate { get; set; } = true;

        public HashSet<Guid> JoinableMembers { get; } = [];

        public Task<bool> CanCreateAsync(
            CallActor actor,
            CreateCallSessionRequest request,
            CancellationToken cancellationToken) =>
            Task.FromResult(AllowCreate && actor.Role == VideoParticipantRole.Teacher);

        public Task<bool> CanJoinAsync(
            CallActor actor,
            CallSession session,
            CancellationToken cancellationToken) =>
            Task.FromResult(
                actor.WorkspaceId == session.WorkspaceId &&
                JoinableMembers.Contains(actor.MemberId));

        public Task<bool> CanManageAsync(
            CallActor actor,
            CallSession session,
            CancellationToken cancellationToken) =>
            Task.FromResult(
                actor.Role == VideoParticipantRole.Teacher &&
                actor.WorkspaceId == session.WorkspaceId &&
                JoinableMembers.Contains(actor.MemberId));
    }
}
