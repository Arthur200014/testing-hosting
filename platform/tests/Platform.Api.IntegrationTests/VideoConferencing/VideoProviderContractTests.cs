using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.VideoConferencing;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests.VideoConferencing;

public sealed partial class VideoProviderContractTests
{
    private static readonly Guid NorthWorkspace = Guid.Parse("10000000-0000-4000-8000-000000000001");
    private static readonly Guid SouthWorkspace = Guid.Parse("10000000-0000-4000-8000-000000000002");
    private static readonly Guid TeacherMember = Guid.Parse("20000000-0000-4000-8000-000000000001");
    private static readonly Guid StudentMember = Guid.Parse("20000000-0000-4000-8000-000000000002");
    private static readonly Guid ClassId = Guid.Parse("30000000-0000-4000-8000-000000000001");
    private static readonly Guid LessonId = Guid.Parse("40000000-0000-4000-8000-000000000001");
    private static readonly Guid SecondLessonId = Guid.Parse("40000000-0000-4000-8000-000000000002");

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
        harness.Policy.Lessons.Add(SecondLessonId, NewLesson(SecondLessonId));
        var changedScope = request with { LessonId = SecondLessonId };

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
        Assert.Equal(session.Scope, unchanged.Scope);
        Assert.Equal(session.Scope.LessonBoardRoomKey, unchanged.Scope.LessonBoardRoomKey);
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
        Assert.Equal(session.Scope, advanced.Scope);
        Assert.Equal(session.Scope.LessonBoardRoomKey, advanced.Scope.LessonBoardRoomKey);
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

    [Fact]
    public async Task TeacherRevokesStudentForThisCallAcrossRoomChanges()
    {
        var h = CreateHarness();
        var session = await h.Coordinator.CreateAsync(Teacher(), NewRequest("revoke-student"));
        var join = new JoinCallSessionRequest(session.Id, 1);
        var teacherCredential = await h.Coordinator.JoinAsync(Teacher(), join);
        var studentCredential = await h.Coordinator.JoinAsync(Student(), join);
        var teacherIdentity = h.Provider.JoinRequests[0].ParticipantIdentity;
        var studentIdentity = h.Provider.JoinRequests[1].ParticipantIdentity;
        var revoke = new RevokeCallParticipantRequest(session.Id, 1, StudentMember);
        await h.Coordinator.RevokeParticipantAsync(Teacher(), revoke);
        await h.Coordinator.RevokeParticipantAsync(Teacher(), revoke);

        Assert.Single(h.Provider.RemovedParticipants);
        Assert.NotNull((await h.Store.FindParticipantAsync(
            NorthWorkspace, session.Id, StudentMember, 1, CancellationToken.None))?.RemovedAt);
        Assert.False(h.Provider.CanUseCredential(studentCredential.Token, session.ProviderRoomId, studentIdentity, 1));
        Assert.True(h.Provider.CanUseCredential(teacherCredential.Token, session.ProviderRoomId, teacherIdentity, 1));
        await Assert.ThrowsAsync<CallAccessDeniedException>(() => h.Coordinator.JoinAsync(Student(), join));

        await h.Coordinator.StartNewGenerationAsync(Teacher(), new StartNewCallGenerationRequest(session.Id, 1));
        await Assert.ThrowsAsync<CallAccessDeniedException>(
            () => h.Coordinator.JoinAsync(Student(), join with { ExpectedGeneration = 2 }));
        Assert.Equal(2, h.Provider.JoinRequests.Count);

        var separate = await h.Coordinator.CreateAsync(Teacher(), NewRequest("another-call"));
        await h.Coordinator.JoinAsync(Student(), new JoinCallSessionRequest(separate.Id, 1));
    }

    [Fact]
    public async Task RevocationBlocksAnInFlightFirstJoinWithoutSavingItsCredential()
    {
        var h = CreateHarness();
        var session = await h.Coordinator.CreateAsync(Teacher(), NewRequest("revoke-inflight"));
        var reachedProvider = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        h.Provider.BeforeCredentialReturnAsync = (_, ct) =>
        {
            reachedProvider.TrySetResult();
            return release.Task.WaitAsync(TimeSpan.FromSeconds(10), ct);
        };

        var join = h.Coordinator.JoinAsync(Student(), new JoinCallSessionRequest(session.Id, 1));
        try
        {
            await reachedProvider.Task.WaitAsync(TimeSpan.FromSeconds(10));
            await h.Coordinator.RevokeParticipantAsync(Teacher(), new RevokeCallParticipantRequest(session.Id, 1, StudentMember));
        }
        finally
        {
            release.TrySetResult();
        }

        await Assert.ThrowsAsync<CallAccessDeniedException>(() => join);
        Assert.Null(await h.Store.FindParticipantAsync(NorthWorkspace, session.Id, StudentMember, 1, CancellationToken.None));
    }

    [Fact]
    public async Task UnsupportedRevocationDoesNotPretendToRemoveParticipant()
    {
        var h = CreateHarness();
        var session = await h.Coordinator.CreateAsync(Teacher(), NewRequest("unsupported-revocation"));
        h.Provider.SupportsParticipantRevocation = false;
        await Assert.ThrowsAsync<VideoProviderCapabilityException>(
            () => h.Coordinator.RevokeParticipantAsync(Teacher(), new RevokeCallParticipantRequest(session.Id, 1, StudentMember)));
        Assert.Empty(h.Provider.RemovedParticipants);
        Assert.False(await h.Store.IsParticipantRevokedAsync(NorthWorkspace, session.Id, StudentMember, CancellationToken.None));
    }

    [Fact]
    public async Task RevocationProviderFailureBlocksNewJoinsAndAllowsRetry()
    {
        var h = CreateHarness();
        var session = await h.Coordinator.CreateAsync(Teacher(), NewRequest("retry-revocation"));
        var join = new JoinCallSessionRequest(session.Id, 1);
        var credential = await h.Coordinator.JoinAsync(Student(), join);
        var identity = h.Provider.JoinRequests.Single().ParticipantIdentity;
        var revoke = new RevokeCallParticipantRequest(session.Id, 1, StudentMember);
        h.Provider.FailParticipantRevocation = true;

        await Assert.ThrowsAsync<VideoProviderUnavailableException>(
            () => h.Coordinator.RevokeParticipantAsync(Teacher(), revoke));
        await Assert.ThrowsAsync<CallAccessDeniedException>(() => h.Coordinator.JoinAsync(Student(), join));
        Assert.True(h.Provider.CanUseCredential(credential.Token, session.ProviderRoomId, identity, 1));

        h.Provider.FailParticipantRevocation = false;
        await h.Coordinator.RevokeParticipantAsync(Teacher(), revoke);
        Assert.False(h.Provider.CanUseCredential(credential.Token, session.ProviderRoomId, identity, 1));
    }

    [Fact]
    public async Task ManagementRejectsWrongActorTargetOrGenerationBeforeProviderSideEffects()
    {
        var h = CreateHarness();
        var session = await h.Coordinator.CreateAsync(Teacher(), NewRequest("controls-authorization"));
        var revoke = new RevokeCallParticipantRequest(session.Id, 1, StudentMember);
        var end = new EndCallSessionRequest(session.Id, 1);
        var otherWorkspace = Teacher() with { WorkspaceId = SouthWorkspace };

        await Assert.ThrowsAsync<CallAccessDeniedException>(() => h.Coordinator.RevokeParticipantAsync(Student(), revoke));
        await Assert.ThrowsAsync<CallAccessDeniedException>(() => h.Coordinator.EndAsync(Student(), end));
        await Assert.ThrowsAsync<CallSessionNotFoundException>(() => h.Coordinator.RevokeParticipantAsync(otherWorkspace, revoke));
        await Assert.ThrowsAsync<CallSessionNotFoundException>(() => h.Coordinator.EndAsync(otherWorkspace, end));
        await Assert.ThrowsAsync<CallAccessDeniedException>(
            () => h.Coordinator.RevokeParticipantAsync(Teacher(), revoke with { ParticipantMemberId = TeacherMember }));
        h.Policy.RevocableStudents.Clear();
        await Assert.ThrowsAsync<CallAccessDeniedException>(() => h.Coordinator.RevokeParticipantAsync(Teacher(), revoke));
        await Assert.ThrowsAsync<CallGenerationMismatchException>(
            () => h.Coordinator.RevokeParticipantAsync(Teacher(), revoke with { ExpectedGeneration = 2 }));
        await Assert.ThrowsAsync<CallGenerationMismatchException>(
            () => h.Coordinator.EndAsync(Teacher(), end with { ExpectedGeneration = 2 }));
        Assert.Empty(h.Provider.RemovedParticipants);
        Assert.Empty(h.Provider.EndedRooms);
    }

    [Fact]
    public async Task EndingCallRevokesBothCredentialsAndPreservesLessonLinks()
    {
        var h = CreateHarness();
        var session = await h.Coordinator.CreateAsync(Teacher(), NewRequest("end-session"));
        var join = new JoinCallSessionRequest(session.Id, 1);
        var teacher = await h.Coordinator.JoinAsync(Teacher(), join);
        var student = await h.Coordinator.JoinAsync(Student(), join);
        var end = new EndCallSessionRequest(session.Id, 1);
        var ended = await h.Coordinator.EndAsync(Teacher(), end);
        Assert.Equal(ended, await h.Coordinator.EndAsync(Teacher(), end));
        Assert.Equal(CallSessionState.Ended, ended.State);
        Assert.NotNull(ended.EndedAt);
        Assert.Equal(session.Scope, ended.Scope);
        Assert.Equal(session.Scope.LessonBoardRoomKey, ended.Scope.LessonBoardRoomKey);
        Assert.Equal(session.ProviderRoomId, Assert.Single(h.Provider.EndedRooms));
        Assert.False(h.Provider.CanUseCredential(teacher.Token, session.ProviderRoomId, h.Provider.JoinRequests[0].ParticipantIdentity, 1));
        Assert.False(h.Provider.CanUseCredential(student.Token, session.ProviderRoomId, h.Provider.JoinRequests[1].ParticipantIdentity, 1));
        await Assert.ThrowsAsync<CallSessionConflictException>(() => h.Coordinator.JoinAsync(Teacher(), join));
    }

    [Fact]
    public async Task EndingProviderFailureIsRetryableAndBlocksJoinAndRollover()
    {
        var h = CreateHarness();
        var session = await h.Coordinator.CreateAsync(Teacher(), NewRequest("retry-ending"));
        var end = new EndCallSessionRequest(session.Id, 1);
        h.Provider.FailRoomTermination = true;
        await Assert.ThrowsAsync<VideoProviderUnavailableException>(() => h.Coordinator.EndAsync(Teacher(), end));

        var ending = await h.Store.FindAsync(NorthWorkspace, session.Id, CancellationToken.None);
        Assert.Equal(CallSessionState.Ending, ending?.State);
        Assert.Null(ending?.EndedAt);
        await Assert.ThrowsAsync<CallSessionConflictException>(
            () => h.Coordinator.JoinAsync(Student(), new JoinCallSessionRequest(session.Id, 1)));
        await Assert.ThrowsAsync<CallSessionConflictException>(
            () => h.Coordinator.StartNewGenerationAsync(Teacher(), new StartNewCallGenerationRequest(session.Id, 1)));
        Assert.Empty(h.Provider.EndedRooms);

        h.Provider.FailRoomTermination = false;
        Assert.Equal(CallSessionState.Ended, (await h.Coordinator.EndAsync(Teacher(), end)).State);
        Assert.Equal(session.ProviderRoomId, Assert.Single(h.Provider.EndedRooms));
    }

    [Fact]
    public async Task EndingDiscardsAJoinCredentialStillInFlight()
    {
        var h = CreateHarness();
        var session = await h.Coordinator.CreateAsync(Teacher(), NewRequest("end-inflight-join"));
        var reachedProvider = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        h.Provider.BeforeCredentialReturnAsync = (_, ct) =>
        {
            reachedProvider.TrySetResult();
            return release.Task.WaitAsync(TimeSpan.FromSeconds(10), ct);
        };

        var join = h.Coordinator.JoinAsync(Student(), new JoinCallSessionRequest(session.Id, 1));
        try
        {
            await reachedProvider.Task.WaitAsync(TimeSpan.FromSeconds(10));
            await h.Coordinator.EndAsync(Teacher(), new EndCallSessionRequest(session.Id, 1));
        }
        finally
        {
            release.TrySetResult();
        }

        await Assert.ThrowsAsync<CallSessionConflictException>(() => join);
        Assert.Null(await h.Store.FindParticipantAsync(NorthWorkspace, session.Id, StudentMember, 1, CancellationToken.None));
    }

    [Fact]
    public async Task TerminationWinsAgainstRolloverStillProvisioningProviderRoom()
    {
        var h = CreateHarness();
        var session = await h.Coordinator.CreateAsync(Teacher(), NewRequest("end-wins-rollover"));
        var reachedProvider = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        h.Provider.BeforeRoomReturnAsync = (_, ct) =>
        {
            reachedProvider.TrySetResult();
            return release.Task.WaitAsync(TimeSpan.FromSeconds(10), ct);
        };

        var rollover = h.Coordinator.StartNewGenerationAsync(Teacher(), new StartNewCallGenerationRequest(session.Id, 1));
        try
        {
            await reachedProvider.Task.WaitAsync(TimeSpan.FromSeconds(10));
            await h.Coordinator.EndAsync(Teacher(), new EndCallSessionRequest(session.Id, 1));
        }
        finally
        {
            release.TrySetResult();
        }

        await Assert.ThrowsAsync<CallGenerationMismatchException>(() => rollover);
        Assert.Equal(2, h.Provider.CreateRoomCalls);
        Assert.Equal(2, h.Provider.EndedRooms.Count);
        Assert.Equal(session.ProviderRoomId, h.Provider.EndedRooms[0]);
        Assert.NotEqual(session.ProviderRoomId, h.Provider.EndedRooms[1]);
        var ended = await h.Store.FindAsync(NorthWorkspace, session.Id, CancellationToken.None);
        Assert.Equal(CallSessionState.Ended, ended?.State);
        Assert.Equal(1, ended?.Generation);
    }

    [Fact]
    public async Task WrongProviderInstanceCannotActOnThePersistedRoom()
    {
        var h = CreateHarness();
        var session = await h.Coordinator.CreateAsync(Teacher(), NewRequest("provider-owner"));
        var alternate = new FakeVideoProvider(TimeProvider.System) { Key = "alternate" };
        var coordinator = new CallSessionCoordinator(alternate, alternate, h.Store, h.Policy);
        await Assert.ThrowsAsync<VideoProviderCapabilityException>(
            () => coordinator.JoinAsync(Student(), new JoinCallSessionRequest(session.Id, 1)));
        await Assert.ThrowsAsync<VideoProviderCapabilityException>(
            () => coordinator.RevokeParticipantAsync(Teacher(), new RevokeCallParticipantRequest(session.Id, 1, StudentMember)));
        await Assert.ThrowsAsync<VideoProviderCapabilityException>(
            () => coordinator.EndAsync(Teacher(), new EndCallSessionRequest(session.Id, 1)));
        await Assert.ThrowsAsync<VideoProviderCapabilityException>(
            () => coordinator.StartNewGenerationAsync(Teacher(), new StartNewCallGenerationRequest(session.Id, 1)));
        Assert.Empty(alternate.JoinRequests);
        Assert.Empty(alternate.EndedRooms);
        Assert.Empty(alternate.RemovedParticipants);
        Assert.Equal(0, alternate.CreateRoomCalls);
    }

    [Theory]
    [InlineData(CallClassKind.Individual)]
    [InlineData(CallClassKind.Group)]
    public async Task LessonScopeComesFromTheAuthorizedClassAndDerivesItsBoardKey(CallClassKind kind)
    {
        var h = CreateHarness();
        var lesson = h.Policy.Lessons[LessonId];
        if (kind == CallClassKind.Group)
        {
            lesson.IndividualClassId = null;
            lesson.GroupClassId = ClassId;
        }

        var session = await h.Coordinator.CreateAsync(Teacher(), NewRequest("lesson-scope"));
        Assert.Equal(new CallLessonScope(NorthWorkspace, kind, ClassId, LessonId), session.Scope);
        Assert.Equal("lesson-40000000000040008000000000000001", session.Scope.LessonBoardRoomKey);
        Assert.Equal(NorthWorkspace, Assert.Single(h.Provider.CreatedRequests).WorkspaceId);
    }

    [Theory]
    [InlineData("missing")]
    [InlineData("unlinked")]
    [InlineData("ambiguous")]
    [InlineData("empty_class")]
    [InlineData("foreign_workspace")]
    public async Task InvalidAuthoritativeLessonCannotReserveOrCreateACall(string defect)
    {
        var h = CreateHarness();
        Lesson lesson = h.Policy.Lessons[LessonId];
        switch (defect)
        {
            case "missing": h.Policy.Lessons.Remove(LessonId); break;
            case "unlinked": lesson.IndividualClassId = null; break;
            case "ambiguous": lesson.GroupClassId = ClassId; break;
            case "empty_class": lesson.IndividualClassId = Guid.Empty; break;
            case "foreign_workspace": lesson.WorkspaceId = SouthWorkspace; break;
        }

        var request = NewRequest("invalid-lesson-scope");
        await Assert.ThrowsAsync<CallAccessDeniedException>(() => h.Coordinator.CreateAsync(Teacher(), request));
        Assert.Null(h.Store.FindByIdempotencyKey(NorthWorkspace, request.IdempotencyKey));
        Assert.Empty(h.Provider.CreatedRequests);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task CoordinatorRejectsScopeForADifferentWorkspaceOrRequestedLesson(bool wrongWorkspace)
    {
        var h = CreateHarness();
        h.Policy.ResolvedScopeOverride = new CallLessonScope(wrongWorkspace ? SouthWorkspace : NorthWorkspace,
            CallClassKind.Individual, ClassId, wrongWorkspace ? LessonId : SecondLessonId);
        var request = NewRequest("malformed-resolver-scope");
        await Assert.ThrowsAsync<CallAccessDeniedException>(() => h.Coordinator.CreateAsync(Teacher(), request));
        Assert.Null(h.Store.FindByIdempotencyKey(NorthWorkspace, request.IdempotencyKey));
        Assert.Empty(h.Provider.CreatedRequests);
    }

    [Fact]
    public async Task ExistingCallDoesNotSilentlyMoveWhenLessonClassKindChanges()
    {
        var h = CreateHarness();
        var request = NewRequest("immutable-lesson-class");
        var session = await h.Coordinator.CreateAsync(Teacher(), request);
        var lesson = h.Policy.Lessons[LessonId];
        lesson.IndividualClassId = null;
        lesson.GroupClassId = ClassId;

        await Assert.ThrowsAsync<CallSessionConflictException>(() => h.Coordinator.CreateAsync(Teacher(), request));
        await Assert.ThrowsAsync<CallAccessDeniedException>(
            () => h.Coordinator.JoinAsync(Student(), new JoinCallSessionRequest(session.Id, 1)));
        Assert.Equal(CallClassKind.Individual,
            h.Store.FindByIdempotencyKey(NorthWorkspace, request.IdempotencyKey)?.Scope.ClassKind);
        Assert.Single(h.Provider.CreatedRequests);
        Assert.Empty(h.Provider.JoinRequests);
    }

    private static Harness CreateHarness()
    {
        var clock = new FixedTimeProvider(new DateTimeOffset(2026, 12, 7, 0, 0, 0, TimeSpan.Zero));
        var provider = new FakeVideoProvider(clock);
        var store = new InMemoryCallSessionStore();
        var policy = new FakeCallAccessPolicy();
        policy.Lessons.Add(LessonId, NewLesson(LessonId));
        policy.JoinableMembers.Add(TeacherMember);
        policy.JoinableMembers.Add(StudentMember);
        policy.RevocableStudents.Add(StudentMember);
        var coordinator = new CallSessionCoordinator(provider, provider, store, policy, clock);
        return new Harness(coordinator, provider, store, policy);
    }

    private static CallActor Teacher() =>
        new(NorthWorkspace, TeacherMember, VideoParticipantRole.Teacher);

    private static CallActor Student() =>
        new(NorthWorkspace, StudentMember, VideoParticipantRole.Student);

    private static CreateCallSessionRequest NewRequest(string key) => new(LessonId, key);

    private static Lesson NewLesson(Guid id) =>
        new() { Id = id, WorkspaceId = NorthWorkspace, IndividualClassId = ClassId, LegacyLessonId = "synthetic" };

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
        private readonly Dictionary<(Guid WorkspaceId, Guid SessionId, Guid MemberId), DateTimeOffset> _revocations = new();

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
                    current.Scope != session.Scope ||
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

        public Task<bool> TryTransitionStateAsync(
            CallSession session,
            CallSessionState expectedState,
            CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            lock (_gate)
            {
                if (!TryFindCurrentRoom(session, out var current) || current!.State != expectedState)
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

        public Task<bool> IsParticipantRevokedAsync(
            Guid workspaceId,
            Guid callSessionId,
            Guid memberId,
            CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            lock (_gate)
            {
                return Task.FromResult(_revocations.ContainsKey((workspaceId, callSessionId, memberId)));
            }
        }

        public Task<CallJoinCommitResult> TryCommitJoinAsync(
            CallParticipant participant,
            CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            lock (_gate)
            {
                if (!_byId.TryGetValue(participant.CallSessionId, out var session) ||
                    session.WorkspaceId != participant.WorkspaceId ||
                    session.Generation != participant.Generation)
                {
                    return Task.FromResult(CallJoinCommitResult.GenerationMismatch);
                }

                if (session.State != CallSessionState.Active)
                {
                    return Task.FromResult(CallJoinCommitResult.SessionNotActive);
                }

                if (_revocations.ContainsKey((participant.WorkspaceId, participant.CallSessionId, participant.MemberId)))
                {
                    return Task.FromResult(CallJoinCommitResult.ParticipantRevoked);
                }

                _participants[(participant.WorkspaceId, participant.CallSessionId, participant.MemberId, participant.Generation)] = participant;
                return Task.FromResult(CallJoinCommitResult.Committed);
            }
        }

        public Task<bool> TryRevokeParticipantAsync(
            CallSession session,
            Guid memberId,
            DateTimeOffset removedAt,
            CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            lock (_gate)
            {
                if (!TryFindCurrentRoom(session, out var current) || current!.State != CallSessionState.Active)
                {
                    return Task.FromResult(false);
                }

                var revocationKey = (session.WorkspaceId, session.Id, memberId);
                _revocations.TryAdd(revocationKey, removedAt);
                var participantKey = (session.WorkspaceId, session.Id, memberId, session.Generation);
                if (_participants.TryGetValue(participantKey, out var participant))
                {
                    _participants[participantKey] = participant with { RemovedAt = _revocations[revocationKey] };
                }

                return Task.FromResult(true);
            }
        }

        private bool TryFindCurrentRoom(CallSession session, out CallSession? current) =>
            _byId.TryGetValue(session.Id, out current) &&
            current.Scope == session.Scope &&
            current.Generation == session.Generation &&
            current.ProviderRoomId == session.ProviderRoomId;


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
        public CallLessonScope? ResolvedScopeOverride { get; set; }
        public Dictionary<Guid, Lesson> Lessons { get; } = [];

        public HashSet<Guid> JoinableMembers { get; } = [];
        public HashSet<Guid> RevocableStudents { get; } = [];

        public Task<CallLessonScope?> ResolveAuthorizedCreateScopeAsync(
            CallActor actor,
            Guid lessonId,
            CancellationToken cancellationToken) =>
            Task.FromResult(actor.Role == VideoParticipantRole.Teacher && JoinableMembers.Contains(actor.MemberId)
                ? ResolvedScopeOverride ?? Resolve(actor.WorkspaceId, lessonId)
                : null);

        private CallLessonScope? Resolve(Guid workspaceId, Guid lessonId) =>
            Lessons.TryGetValue(lessonId, out var lesson) ? CallLessonScope.FromLesson(lesson, workspaceId) : null;

        private bool MatchesScope(CallActor actor, CallSession session) =>
            session.Scope == Resolve(actor.WorkspaceId, session.LessonId);

        public Task<bool> CanJoinAsync(
            CallActor actor,
            CallSession session,
            CancellationToken cancellationToken) =>
            Task.FromResult(
                MatchesScope(actor, session) &&
                JoinableMembers.Contains(actor.MemberId));

        public Task<bool> CanRevokeParticipantAsync(
            CallActor actor,
            CallSession session,
            Guid participantMemberId,
            CancellationToken cancellationToken) =>
            Task.FromResult(
                actor.Role == VideoParticipantRole.Teacher &&
                MatchesScope(actor, session) &&
                RevocableStudents.Contains(participantMemberId));

        public Task<bool> CanManageAsync(
            CallActor actor,
            CallSession session,
            CancellationToken cancellationToken) =>
            Task.FromResult(
                actor.Role == VideoParticipantRole.Teacher &&
                MatchesScope(actor, session) &&
                JoinableMembers.Contains(actor.MemberId));
    }
}
