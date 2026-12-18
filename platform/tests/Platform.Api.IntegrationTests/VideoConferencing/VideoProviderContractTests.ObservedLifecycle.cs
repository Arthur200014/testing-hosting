using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Npgsql;
using TestingHosting.Platform.VideoConferencing;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests.VideoConferencing;

public sealed partial class VideoProviderContractTests
{
    private static readonly Guid ObservedDeployment = Guid.Parse("65000000-0000-4000-8000-000000000001");

    [Fact]
    public async Task ObservedLifecycleRetainsReservationAndAdoptsOnlyTheObservedRoomWithoutAnotherCreate()
    {
        var store = new InMemoryCallSessionStore();
        var wire = new ObservedLiveKitWire { LoseCreateReceipt = true };
        using var provider = NewObservedProvider(wire);
        var policy = NewObservedPolicy();
        var operations = new ObservedCallLifecycle(provider, store, policy, TimeProvider.System);
        var key = LessonCallReservationKey.For(LessonId);
        wire.OnCreate = roomName =>
        {
            var reserved = Assert.IsType<CallSession>(store.FindByIdempotencyKey(NorthWorkspace, key));
            Assert.Equal(CallSessionState.Provisioning, reserved.State);
            Assert.Equal(roomName, reserved.ProviderRoomId);
        };

        var pending = await operations.ProvisionOrObserveAsync(Teacher(), LessonId);
        Assert.Equal(CallSessionState.Provisioning, pending.State);
        Assert.Equal(wire.Name, pending.ProviderRoomId);
        Assert.False(provider.Capabilities.SupportsRoomTermination);
        Assert.False(provider.Capabilities.SupportsParticipantRevocation);

        wire.ReportForeignMarker = true;
        var untrusted = await operations.ProvisionOrObserveAsync(Teacher(), LessonId);
        Assert.Equal(CallSessionState.Provisioning, untrusted.State);
        Assert.Equal(1, wire.Creates);

        wire.ReportForeignMarker = false;
        var active = await operations.ProvisionOrObserveAsync(Teacher(), LessonId);
        Assert.Equal(pending.Id, active.Id);
        Assert.Equal(CallSessionState.Active, active.State);
        Assert.Equal(active.Scope.LessonBoardRoomKey, pending.Scope.LessonBoardRoomKey);
        Assert.Equal(1, wire.Creates);
        Assert.Equal(0, wire.Deletes);
    }

    [Fact]
    public async Task ObservedLifecycleDoesNotRetryCreationAfterAnUnverifiedMissingRoom()
    {
        var store = new InMemoryCallSessionStore();
        var wire = new ObservedLiveKitWire { LoseCreateReceipt = true, AllocateRoom = false };
        using var provider = NewObservedProvider(wire);
        var operations = new ObservedCallLifecycle(provider, store, NewObservedPolicy(), TimeProvider.System);

        var first = await operations.ProvisionOrObserveAsync(Teacher(), LessonId);
        var repeated = await operations.ProvisionOrObserveAsync(Teacher(), LessonId);
        Assert.Equal(first.Id, repeated.Id);
        Assert.Equal(CallSessionState.Provisioning, repeated.State);
        Assert.Equal(1, wire.Creates);
        Assert.Equal(0, wire.Deletes);
    }

    [Fact]
    public async Task ObservedLifecycleDoesNotRetryDeleteOrRecordAStandaloneAbsenceAsTerminal()
    {
        var store = new InMemoryCallSessionStore();
        var policy = NewObservedPolicy();
        var wire = new ObservedLiveKitWire { KeepAfterDelete = true };
        using var provider = NewObservedProvider(wire);
        var operations = new ObservedCallLifecycle(provider, store, policy, TimeProvider.System);
        var current = await operations.ProvisionOrObserveAsync(Teacher(), LessonId);
        var end = new EndCallSessionRequest(current.Id, 1);
        wire.OnDelete = () =>
        {
            Assert.Equal(CallSessionState.Ending, store.FindByIdempotencyKey(NorthWorkspace, current.IdempotencyKey)!.State);
        };

        var pending = await operations.CloseAndConfirmAsync(Teacher(), end);
        Assert.Equal(CallSessionState.Ending, pending.State);
        Assert.Null(pending.EndedAt);
        var joins = new CallSessionCoordinator(provider, provider, store, policy);
        await Assert.ThrowsAsync<CallSessionConflictException>(
            () => joins.JoinAsync(Student(), new JoinCallSessionRequest(current.Id, 1)));

        Assert.Equal(ObservedClosePresence.OwnedRoomPresent, await operations.ObservePendingCloseAsync(Teacher(), end));
        wire.Name = null; // Another observer saw the room disappear; absence is only a snapshot.
        var operationsCount = wire.Operations;
        Assert.Equal(pending, await operations.CloseAndConfirmAsync(Teacher(), end));
        Assert.Equal(operationsCount, wire.Operations);
        Assert.Equal(ObservedClosePresence.RoomAbsentAtObservation, await operations.ObservePendingCloseAsync(Teacher(), end));
        Assert.Equal(pending, await store.FindAsync(NorthWorkspace, current.Id, CancellationToken.None));
        Assert.Equal(1, wire.Deletes);
    }

    [Fact]
    public async Task ObservedLifecycleCannotAllocateIfTheOrdinaryLaneAlreadyReservedTheSameLesson()
    {
        var store = new InMemoryCallSessionStore();
        var wire = new ObservedLiveKitWire();
        using var provider = NewObservedProvider(wire);
        var policy = NewObservedPolicy();
        var existingScope = (await policy.ResolveAuthorizedCreateScopeAsync(Teacher(), LessonId, CancellationToken.None))!;
        var now = DateTimeOffset.UtcNow;
        Assert.True((await store.TryReserveAsync(new CallSession(Guid.NewGuid(), existingScope,
            $"lesson-preview-v1:{LessonId:N}", "livekit-staging-v1", "previous-room", 1,
            CallSessionState.Active, now, now, null), CancellationToken.None)).Created);
        var operations = new ObservedCallLifecycle(provider, store, policy, TimeProvider.System);

        await Assert.ThrowsAsync<CallSessionConflictException>(() => operations.ProvisionOrObserveAsync(Teacher(), LessonId));
        Assert.Equal(0, wire.Operations);
    }

    [Fact]
    public async Task ObservedLifecycleDoesNotDeleteWithWrongTeacherOrDeploymentOrMarker()
    {
        var store = new InMemoryCallSessionStore();
        var policy = NewObservedPolicy();
        var wire = new ObservedLiveKitWire();
        using var provider = NewObservedProvider(wire);
        using var foreignProvider = NewObservedProvider(wire, Guid.NewGuid());
        using var unbound = new PreviewLiveKitProvider(ObservedOptions(), TimeProvider.System, new ObservedLiveKitWire());
        var operations = new ObservedCallLifecycle(provider, store, policy, TimeProvider.System);
        var foreignOperations = new ObservedCallLifecycle(foreignProvider, store, policy, TimeProvider.System);
        Assert.Throws<VideoProviderCapabilityException>(
            () => new ObservedCallLifecycle(unbound, store, policy, TimeProvider.System));
        var current = await operations.ProvisionOrObserveAsync(Teacher(), LessonId);
        var end = new EndCallSessionRequest(current.Id, 1);

        await Assert.ThrowsAsync<CallAccessDeniedException>(() => operations.CloseAndConfirmAsync(Student(), end));
        await Assert.ThrowsAsync<CallAccessDeniedException>(() => foreignOperations.CloseAndConfirmAsync(Teacher(), end));
        policy.JoinableMembers.Remove(TeacherMember);
        await Assert.ThrowsAsync<CallAccessDeniedException>(() => operations.CloseAndConfirmAsync(Teacher(), end));
        Assert.Equal(0, wire.Reads);
        Assert.Equal(0, wire.Deletes);

        policy.JoinableMembers.Add(TeacherMember);
        wire.ReportForeignMarker = true;
        var pending = await operations.CloseAndConfirmAsync(Teacher(), end);
        Assert.Equal(CallSessionState.Ending, pending.State);
        Assert.Equal(ObservedClosePresence.Unknown, await operations.ObservePendingCloseAsync(Teacher(), end));
        Assert.Equal(0, wire.Deletes);
    }

    [Fact]
    public async Task ObservedLifecycleClosesAnAlreadyAbsentRoomWithoutSendingDelete()
    {
        var store = new InMemoryCallSessionStore();
        var wire = new ObservedLiveKitWire();
        using var provider = NewObservedProvider(wire);
        var operations = new ObservedCallLifecycle(provider, store, NewObservedPolicy(), TimeProvider.System);
        var active = await operations.ProvisionOrObserveAsync(Teacher(), LessonId);
        wire.Name = null;
        var ended = await operations.CloseAndConfirmAsync(Teacher(), new EndCallSessionRequest(active.Id, 1));
        Assert.Equal(CallSessionState.Ended, ended.State);
        Assert.Equal(1, wire.Reads);
        Assert.Equal(0, wire.Deletes);
    }

    [ObservedPostgresFact]
    public async Task ObservedLifecycleDispatchesOnceAcrossParallelAuthorizedStartsAndCloses()
    {
        await using var source = NewObservedDataSource();
        var lessonId = Guid.NewGuid();
        var policy = NewObservedPolicy();
        policy.Lessons.Add(lessonId, NewLesson(lessonId));
        var secondTeacher = Teacher() with { MemberId = Guid.NewGuid() };
        policy.JoinableMembers.Add(secondTeacher.MemberId);
        var wire = new ObservedLiveKitWire { LoseCreateReceipt = true, TypedMissingDuringDeletion = true };
        using var firstProvider = NewObservedProvider(wire);
        using var secondProvider = NewObservedProvider(wire);
        ObservedCallLifecycle OnReplica(PreviewLiveKitProvider provider, ICallAccessPolicy? closePolicy = null) =>
            new(provider, new PostgresCallSessionStore(source), closePolicy ?? policy, TimeProvider.System);

        var createEntered = NewSignal();
        var allowCreateResult = NewSignal();
        wire.AfterCreate = () =>
        {
            createEntered.SetResult(true);
            return allowCreateResult.Task;
        };
        var firstStart = OnReplica(firstProvider).ProvisionOrObserveAsync(Teacher(), lessonId);
        CallSession active;
        try
        {
            await createEntered.Task.WaitAsync(TimeSpan.FromSeconds(8));
            active = await OnReplica(secondProvider).ProvisionOrObserveAsync(secondTeacher, lessonId);
            Assert.Equal(CallSessionState.Active, active.State);
            Assert.Equal($"lesson-preview-v1:{lessonId:N}", active.IdempotencyKey);
            Assert.Equal(1, wire.Creates);
        }
        finally
        {
            allowCreateResult.TrySetResult(true);
        }
        Assert.Equal(active.Id, (await firstStart).Id);
        Assert.Equal(active.Id, (await OnReplica(secondProvider).ProvisionOrObserveAsync(Teacher(), lessonId)).Id);
        await using (var count = source.CreateCommand("""
            SELECT count(*) FROM tas_video_sa08.call_sessions WHERE workspace_id=@workspace AND lesson_id=@lesson
            """))
        {
            count.Parameters.AddWithValue("workspace", NorthWorkspace);
            count.Parameters.AddWithValue("lesson", lessonId);
            Assert.Equal(1L, Assert.IsType<long>(await count.ExecuteScalarAsync()));
        }

        var deletionEntered = NewSignal();
        var allowDeleteResult = NewSignal();
        wire.AfterDelete = () =>
        {
            deletionEntered.SetResult(true);
            return allowDeleteResult.Task;
        };
        var end = new EndCallSessionRequest(active.Id, 1);
        var bothReadActive = NewSignal();
        var activeReads = 0;
        var closeBarrier = new ObservedCloseAuthorizationBarrier(policy, async (session, ct) =>
        {
            if (session.State != CallSessionState.Active) return;
            if (Interlocked.Increment(ref activeReads) == 2) bothReadActive.TrySetResult(true);
            await bothReadActive.Task.WaitAsync(TimeSpan.FromSeconds(8), ct);
        });
        var firstClose = OnReplica(firstProvider, closeBarrier).CloseAndConfirmAsync(Teacher(), end);
        var secondClose = OnReplica(secondProvider, closeBarrier).CloseAndConfirmAsync(secondTeacher, end);
        try
        {
            await deletionEntered.Task.WaitAsync(TimeSpan.FromSeconds(8));
            // Both requests read Active before mutually racing the database CAS.
            Assert.Equal(2, activeReads);
            var firstResolved = await Task.WhenAny(firstClose, secondClose).WaitAsync(TimeSpan.FromSeconds(8));
            var pending = await firstResolved;
            Assert.Equal(CallSessionState.Ending, pending.State);
            // Real DB sees committed Ending while the winning remote request has not returned.
            Assert.Equal(ObservedClosePresence.RoomAbsentAtObservation,
                await OnReplica(secondProvider).ObservePendingCloseAsync(secondTeacher, end));
            var durable = await new PostgresCallSessionStore(source).FindAsync(NorthWorkspace, active.Id, CancellationToken.None);
            Assert.Equal(CallSessionState.Ending, durable?.State);
            Assert.Equal(1, wire.Deletes);
        }
        finally
        {
            allowDeleteResult.TrySetResult(true);
        }
        var resolutions = await Task.WhenAll(firstClose, secondClose);
        var final = Assert.Single(resolutions, row => row.State == CallSessionState.Ended);
        var stored = await new PostgresCallSessionStore(source).FindAsync(NorthWorkspace, active.Id, CancellationToken.None);
        Assert.Equal(CallSessionState.Ended, final.State);
        Assert.Equal(final.State, stored?.State);
        Assert.NotNull(stored?.EndedAt);
        Assert.Equal(active.Scope.LessonBoardRoomKey, stored?.Scope.LessonBoardRoomKey);
        Assert.Equal(1, wire.Creates);
        Assert.Equal(1, wire.Deletes);
        var calls = wire.Operations;
        Assert.Equal(CallSessionState.Ended, (await OnReplica(secondProvider).CloseAndConfirmAsync(secondTeacher, end)).State);
        Assert.Equal(calls, wire.Operations);
        await Assert.ThrowsAsync<CallSessionConflictException>(() => OnReplica(secondProvider).ProvisionOrObserveAsync(secondTeacher, lessonId));
    }

    [ObservedPostgresFact]
    public async Task ObservedLifecyclePersistsUnknownCloseAndDoesNotRedispatchAfterRestart()
    {
        await using var source = NewObservedDataSource();
        var lessonId = Guid.NewGuid();
        var wire = new ObservedLiveKitWire { LoseCreateReceipt = true, UntrustedMissingReceipt = true };
        using var provider = NewObservedProvider(wire);
        var policy = NewObservedPolicy();
        policy.Lessons.Add(lessonId, NewLesson(lessonId));
        ObservedCallLifecycle Restarted() => new(provider, new PostgresCallSessionStore(source), policy, TimeProvider.System);
        var provisioned = await Restarted().ProvisionOrObserveAsync(Teacher(), lessonId);
        Assert.Equal(CallSessionState.Provisioning, provisioned.State);
        var actual = await new PostgresCallSessionStore(source).FindAsync(NorthWorkspace, provisioned.Id, CancellationToken.None);
        Assert.Equal(provisioned.ProviderRoomId, actual?.ProviderRoomId);

        var active = await Restarted().ProvisionOrObserveAsync(Teacher(), lessonId);
        Assert.Equal(CallSessionState.Active, active.State);
        var closing = new EndCallSessionRequest(active.Id, 1);
        var pendingEnd = await Restarted().CloseAndConfirmAsync(Teacher(), closing);
        Assert.Equal(CallSessionState.Ending, pendingEnd.State);
        Assert.Equal(ObservedClosePresence.RoomAbsentAtObservation, await Restarted().ObservePendingCloseAsync(Teacher(), closing));
        Assert.Equal(CallSessionState.Ending, (await Restarted().CloseAndConfirmAsync(Teacher(), closing)).State);
        var stored = await new PostgresCallSessionStore(source).FindAsync(NorthWorkspace, active.Id, CancellationToken.None);
        Assert.Equal(CallSessionState.Ending, stored?.State);
        Assert.Null(stored?.EndedAt);
        Assert.Equal(active.Scope.LessonBoardRoomKey, stored?.Scope.LessonBoardRoomKey);
        Assert.Equal(1, wire.Creates);
        Assert.Equal(1, wire.Deletes);
    }

    private sealed class ObservedCloseAuthorizationBarrier(ICallAccessPolicy policy,
        Func<CallSession, CancellationToken, Task> beforeManage) : ICallAccessPolicy
    {
        public async Task<bool> CanManageAsync(CallActor actor, CallSession session, CancellationToken ct)
        {
            await beforeManage(session, ct);
            return await policy.CanManageAsync(actor, session, ct);
        }

        public Task<CallLessonScope?> ResolveAuthorizedCreateScopeAsync(CallActor actor, Guid lessonId, CancellationToken ct) =>
            policy.ResolveAuthorizedCreateScopeAsync(actor, lessonId, ct);

        public Task<bool> CanJoinAsync(CallActor actor, CallSession session, CancellationToken ct) =>
            policy.CanJoinAsync(actor, session, ct);

        public Task<bool> CanRevokeParticipantAsync(CallActor actor, CallSession session, Guid member, CancellationToken ct) =>
            policy.CanRevokeParticipantAsync(actor, session, member, ct);
    }

    private static TaskCompletionSource<bool> NewSignal() => new(TaskCreationOptions.RunContinuationsAsynchronously);

    private static NpgsqlDataSource NewObservedDataSource()
    {
        var connection = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TAS_SA08_ISOLATED_POSTGRES"));
        Assert.Equal("127.0.0.1", connection.Host);
        Assert.StartsWith("tas_sa08_disposable", connection.Database, StringComparison.Ordinal);
        return NpgsqlDataSource.Create(connection.ConnectionString);
    }

    private static PreviewLiveKitProvider NewObservedProvider(ObservedLiveKitWire wire, Guid? deployment = null) =>
        new(ObservedOptions(), TimeProvider.System, wire, deployment ?? ObservedDeployment);

    private static VideoPreviewOptions ObservedOptions() => new()
    {
        Host = "observed-media.tests.invalid", ApiKey = "synthetic-observed-adapter", ApiSecret = new string('s', 32),
        Workspaces = new HashSet<Guid> { NorthWorkspace }, StoreConnectionString = "none"
    };

    private static FakeCallAccessPolicy NewObservedPolicy()
    {
        var policy = new FakeCallAccessPolicy();
        policy.JoinableMembers.UnionWith([TeacherMember, StudentMember]);
        policy.Lessons.Add(LessonId, NewLesson(LessonId));
        return policy;
    }

    private sealed class ObservedPostgresFactAttribute : FactAttribute
    {
        public ObservedPostgresFactAttribute()
        {
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("TAS_SA08_ISOLATED_POSTGRES")))
                Skip = "Requires a disposable localhost SA-08 schema.";
        }
    }

    private sealed class ObservedLiveKitWire : HttpMessageHandler
    {
        internal string? Name;
        private string? _marker;
        internal bool LoseCreateReceipt;
        internal bool AllocateRoom = true;
        internal bool ReportForeignMarker;
        internal bool KeepAfterDelete;
        internal bool UntrustedMissingReceipt;
        internal bool TypedMissingDuringDeletion;
        internal Action<string>? OnCreate;
        internal Action? OnDelete;
        internal Func<Task>? AfterCreate;
        internal Func<Task>? AfterDelete;
        internal int Creates;
        internal int Reads;
        internal int Deletes;
        internal int Operations => Creates + Reads + Deletes;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Assert.Equal("https://observed-media.tests.invalid", request.RequestUri!.GetLeftPart(UriPartial.Authority));
            Assert.Equal(HttpMethod.Post, request.Method);
            var control = new JwtSecurityTokenHandler().ReadJwtToken(request.Headers.Authorization!.Parameter);
            using var grants = JsonDocument.Parse(control.Claims.Single(c => c.Type == "video").Value);
            Assert.Single(grants.RootElement.EnumerateObject());
            var body = await request.Content!.ReadFromJsonAsync<JsonElement>(ct);
            switch (request.RequestUri.AbsolutePath)
            {
                case "/twirp/livekit.RoomService/CreateRoom":
                    Assert.True(grants.RootElement.GetProperty("roomCreate").GetBoolean());
                    Interlocked.Increment(ref Creates);
                    var name = body.GetProperty("name").GetString()!;
                    OnCreate?.Invoke(name);
                    _marker = body.GetProperty("metadata").GetString();
                    Assert.StartsWith("tas-observed:", _marker);
                    Name = AllocateRoom ? name : null;
                    if (AfterCreate is not null) await AfterCreate();
                    return LoseCreateReceipt ? Json(new { code = "unavailable" }, HttpStatusCode.ServiceUnavailable)
                        : Json(Room(name));
                case "/twirp/livekit.RoomService/ListRooms":
                    Assert.True(grants.RootElement.GetProperty("roomList").GetBoolean());
                    Interlocked.Increment(ref Reads);
                    var selected = Assert.Single(body.GetProperty("names").EnumerateArray()).GetString();
                    return Name is not null && selected == Name ? Json(new { rooms = new[] { Room(Name) } }) : Json(new { });
                case "/twirp/livekit.RoomService/DeleteRoom":
                    Assert.True(grants.RootElement.GetProperty("roomCreate").GetBoolean());
                    Interlocked.Increment(ref Deletes);
                    Assert.Equal(Name, body.GetProperty("room").GetString());
                    OnDelete?.Invoke();
                    if (!KeepAfterDelete) Name = null;
                    if (AfterDelete is not null) await AfterDelete();
                    if (UntrustedMissingReceipt) return Json(new { }, HttpStatusCode.NotFound);
                    return TypedMissingDuringDeletion ? Json(new { code = "not_found" }, HttpStatusCode.NotFound) : Json(new { });
                default:
                    throw new InvalidOperationException("The fixture accepts only fixed room commands.");
            }
        }

        private object Room(string name) => new { name, sid = "RM_synthetic", metadata = ReportForeignMarker ? "different" : _marker };
        private static HttpResponseMessage Json(object body, HttpStatusCode status = HttpStatusCode.OK) =>
            new(status) { Content = JsonContent.Create(body) };
    }
}
