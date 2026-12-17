using Npgsql;
using TestingHosting.Platform.VideoConferencing;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests.VideoConferencing;

public sealed class PostgresCallSessionStoreTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 17, 0, 0, 0, TimeSpan.Zero);

    [IsolatedCallPostgresFact]
    public async Task ConcurrentReservationIsUniquePerWorkspaceAndSurvivesFreshDataSource()
    {
        var candidate = Candidate();
        var otherWorkspace = candidate with
        {
            Id = Guid.NewGuid(),
            Scope = new CallLessonScope(Guid.NewGuid(), CallClassKind.Group, Guid.NewGuid(), Guid.NewGuid())
        };
        CallSession winner;

        await using (var dataSource = OpenDataSource())
        {
            var store = new PostgresCallSessionStore(dataSource);
            var results = await Task.WhenAll(
                store.TryReserveAsync(candidate, CancellationToken.None),
                store.TryReserveAsync(candidate with { Id = Guid.NewGuid() }, CancellationToken.None));
            winner = Assert.Single(results, x => x.Created).Session;
            Assert.All(results, x => Assert.Equal(winner, x.Session));
            Assert.True((await store.TryReserveAsync(otherWorkspace, CancellationToken.None)).Created);
            Assert.Null(await store.FindAsync(otherWorkspace.WorkspaceId, winner.Id, CancellationToken.None));
        }

        await using var reconnected = OpenDataSource();
        var reopened = new PostgresCallSessionStore(reconnected);
        Assert.Equal(winner, await reopened.FindAsync(winner.WorkspaceId, winner.Id, CancellationToken.None));
        Assert.Equal(otherWorkspace, await reopened.FindAsync(otherWorkspace.WorkspaceId, otherWorkspace.Id, CancellationToken.None));
        Assert.Equal($"lesson-{winner.LessonId:N}", winner.Scope.LessonBoardRoomKey);
    }

    [IsolatedCallPostgresFact]
    public async Task ParticipantMetadataPersistsAndRevocationIsIdempotentAcrossGenerations()
    {
        await using var dataSource = OpenDataSource();
        var store = new PostgresCallSessionStore(dataSource);
        var active = await ActiveAsync(store);
        var student = Participant(active);
        Assert.Equal(CallJoinCommitResult.Committed, await store.TryCommitJoinAsync(student, CancellationToken.None));
        Assert.Equal(student, await store.FindParticipantAsync(
            active.WorkspaceId, active.Id, student.MemberId, 1, CancellationToken.None));

        var later = student with { JoinedAt = Now.AddSeconds(1), CredentialExpiresAt = Now.AddMinutes(6) };
        Assert.Equal(CallJoinCommitResult.Committed, await store.TryCommitJoinAsync(later, CancellationToken.None));
        var metadata = student with { CredentialExpiresAt = later.CredentialExpiresAt };
        Assert.Equal(metadata, await store.FindParticipantAsync(
            active.WorkspaceId, active.Id, student.MemberId, 1, CancellationToken.None));

        Assert.False(await store.TryRevokeParticipantAsync(
            active with { ProviderKey = "wrong" }, student.MemberId, Now.AddSeconds(2), CancellationToken.None));
        Assert.True(await store.TryRevokeParticipantAsync(active, student.MemberId, Now.AddSeconds(2), CancellationToken.None));
        Assert.True(await store.TryRevokeParticipantAsync(active, student.MemberId, Now.AddSeconds(3), CancellationToken.None));
        Assert.Equal(Now.AddSeconds(2), (await store.FindParticipantAsync(
            active.WorkspaceId, active.Id, student.MemberId, 1, CancellationToken.None))?.RemovedAt);

        // A storage-contract transition, not an enabled provider rollover.
        var next = active with
        {
            Generation = 2,
            ProviderRoomId = "room-next",
            State = CallSessionState.Provisioning
        };
        Assert.True(await store.TryAdvanceGenerationAsync(next, 1, CancellationToken.None));
        await store.UpdateAsync(next with { State = CallSessionState.Active }, CancellationToken.None);
        await using var reconnected = OpenDataSource();
        var reopened = new PostgresCallSessionStore(reconnected);
        Assert.True(await reopened.IsParticipantRevokedAsync(active.WorkspaceId, active.Id, student.MemberId, CancellationToken.None));
        Assert.False(await reopened.IsParticipantRevokedAsync(Guid.NewGuid(), active.Id, student.MemberId, CancellationToken.None));
        Assert.Equal(CallJoinCommitResult.GenerationMismatch, await reopened.TryCommitJoinAsync(student, CancellationToken.None));
        Assert.Equal(CallJoinCommitResult.ParticipantRevoked, await reopened.TryCommitJoinAsync(
            student with { Generation = 2 }, CancellationToken.None));
        Assert.Null(await reopened.FindParticipantAsync(active.WorkspaceId, active.Id, student.MemberId, 2, CancellationToken.None));
    }

    [IsolatedCallPostgresFact]
    public async Task InFlightJoinWaitsForRevocationTransactionAndCannotPersist()
    {
        await using var dataSource = OpenDataSource();
        await using var direct = OpenDataSource();
        var store = new PostgresCallSessionStore(dataSource);
        var active = await ActiveAsync(store);
        var student = Participant(active);
        await using var connection = await direct.OpenConnectionAsync();
        await using var transaction = await connection.BeginTransactionAsync();
        await using (var lockRoom = new NpgsqlCommand("""
            SELECT 1 FROM tas_video_sa08.call_sessions
            WHERE workspace_id=@workspace AND session_id=@session FOR UPDATE
            """, connection, transaction))
        {
            Scope(lockRoom, active);
            Assert.Equal(1, await lockRoom.ExecuteScalarAsync());
        }

        var pendingJoin = store.TryCommitJoinAsync(student, CancellationToken.None);
        await WaitForStoreRoomLockAsync(direct, dataSource.ConnectionString);
        Assert.False(pendingJoin.IsCompleted);
        // Model the committed revoke's durable effect while a second connection
        // is blocked on the same row. The next join statement must see this marker.
        await using (var marker = new NpgsqlCommand("""
            INSERT INTO tas_video_sa08.call_revocations(workspace_id,session_id,member_id,removed_at)
            VALUES(@workspace,@session,@member,@at)
            """, connection, transaction))
        {
            Scope(marker, active);
            marker.Parameters.AddWithValue("member", student.MemberId);
            marker.Parameters.AddWithValue("at", Now);
            Assert.Equal(1, await marker.ExecuteNonQueryAsync());
        }
        await transaction.CommitAsync();
        Assert.Equal(CallJoinCommitResult.ParticipantRevoked, await pendingJoin.WaitAsync(TimeSpan.FromSeconds(10)));
        Assert.Null(await store.FindParticipantAsync(active.WorkspaceId, active.Id, student.MemberId, 1, CancellationToken.None));
    }

    [IsolatedCallPostgresFact]
    public async Task EndingFencesConcurrentJoinAndRejectsStaleRoomProviderOrState()
    {
        await using var dataSource = OpenDataSource();
        await using var direct = OpenDataSource();
        var store = new PostgresCallSessionStore(dataSource);
        var active = await ActiveAsync(store);
        var student = Participant(active);
        var ending = active with { State = CallSessionState.Ending, UpdatedAt = Now.AddSeconds(1) };
        Assert.False(await store.TryTransitionStateAsync(
            ending with { ProviderKey = "other" }, CallSessionState.Active, CancellationToken.None));
        Assert.False(await store.TryTransitionStateAsync(
            ending with { ProviderRoomId = "other" }, CallSessionState.Active, CancellationToken.None));
        Assert.False(await store.TryTransitionStateAsync(
            ending with { Generation = 2 }, CallSessionState.Active, CancellationToken.None));
        Assert.False(await store.TryTransitionStateAsync(
            ending with { Scope = new CallLessonScope(active.WorkspaceId, CallClassKind.Group,
                active.Scope.ClassId, active.LessonId) }, CallSessionState.Active, CancellationToken.None));
        Assert.False(await store.TryTransitionStateAsync(
            ending, CallSessionState.Provisioning, CancellationToken.None));

        await using var connection = await direct.OpenConnectionAsync();
        await using var transaction = await connection.BeginTransactionAsync();
        await using (var markEnding = new NpgsqlCommand("""
            UPDATE tas_video_sa08.call_sessions SET state=@ending, updated_at=@updated
            WHERE workspace_id=@workspace AND session_id=@session AND state=@active
            """, connection, transaction))
        {
            Scope(markEnding, active);
            markEnding.Parameters.AddWithValue("ending", (int)CallSessionState.Ending);
            markEnding.Parameters.AddWithValue("active", (int)CallSessionState.Active);
            markEnding.Parameters.AddWithValue("updated", ending.UpdatedAt);
            Assert.Equal(1, await markEnding.ExecuteNonQueryAsync());
        }

        var pendingJoin = store.TryCommitJoinAsync(student, CancellationToken.None);
        await WaitForStoreRoomLockAsync(direct, dataSource.ConnectionString);
        Assert.False(pendingJoin.IsCompleted);
        await transaction.CommitAsync();
        Assert.Equal(CallJoinCommitResult.SessionNotActive, await pendingJoin.WaitAsync(TimeSpan.FromSeconds(10)));
        Assert.Null(await store.FindParticipantAsync(active.WorkspaceId, active.Id, student.MemberId, 1, CancellationToken.None));
        Assert.False(await store.TryAdvanceGenerationAsync(
            active with { Generation = 2, State = CallSessionState.Provisioning, ProviderRoomId = "room-next" },
            1, CancellationToken.None));

        var ended = ending with { State = CallSessionState.Ended, UpdatedAt = Now.AddSeconds(2), EndedAt = Now.AddSeconds(2) };
        Assert.True(await store.TryTransitionStateAsync(ended, CallSessionState.Ending, CancellationToken.None));
        Assert.False(await store.TryTransitionStateAsync(ending, CallSessionState.Active, CancellationToken.None));
        Assert.Equal(ended, await store.FindAsync(active.WorkspaceId, active.Id, CancellationToken.None));
    }

    private static async Task WaitForStoreRoomLockAsync(NpgsqlDataSource observer, string storeConnectionString)
    {
        var applicationName = new NpgsqlConnectionStringBuilder(storeConnectionString).ApplicationName ??
            throw new InvalidOperationException("The store connection needs a unique application name.");
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        while (true)
        {
            await using var command = observer.CreateCommand("""
                SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name=@name
                AND wait_event_type='Lock' AND query LIKE '%FOR UPDATE%')
                """);
            command.Parameters.AddWithValue("name", applicationName);
            if ((bool)(await command.ExecuteScalarAsync(cts.Token) ?? false))
            {
                return;
            }

            await Task.Delay(TimeSpan.FromMilliseconds(20), cts.Token);
        }
    }

    private static NpgsqlDataSource OpenDataSource()
    {
        var cs = Environment.GetEnvironmentVariable(IsolatedCallPostgresFactAttribute.ConnectionStringVariable);
        var builder = new NpgsqlConnectionStringBuilder(cs);
        if (builder.Host != "127.0.0.1" || !builder.Database!.StartsWith("tas_sa08_disposable", StringComparison.Ordinal))
        {
            throw new InvalidOperationException("The call-store test requires an isolated, named loopback database.");
        }

        builder.ApplicationName = $"sa08-call-store-{Guid.NewGuid():N}";
        builder.CommandTimeout = 12;
        return NpgsqlDataSource.Create(builder.ConnectionString);
    }

    private static CallSession Candidate() =>
        new(Guid.NewGuid(), new CallLessonScope(Guid.NewGuid(), CallClassKind.Individual, Guid.NewGuid(), Guid.NewGuid()),
            "call-key", "fake", "", 1, CallSessionState.Provisioning, Now, Now, null);

    private static async Task<CallSession> ActiveAsync(ICallSessionStore store)
    {
        var session = Candidate();
        Assert.True((await store.TryReserveAsync(session, CancellationToken.None)).Created);
        var active = session with { ProviderRoomId = "room-first", State = CallSessionState.Active };
        await store.UpdateAsync(active, CancellationToken.None);
        return active;
    }

    private static CallParticipant Participant(CallSession session) =>
        new(session.Id, session.WorkspaceId, Guid.NewGuid(), VideoParticipantRole.Student,
            "opaque-fixture-identity", session.Generation, Now, Now.AddMinutes(5), null);

    private static void Scope(NpgsqlCommand command, CallSession session)
    {
        command.Parameters.AddWithValue("workspace", session.WorkspaceId);
        command.Parameters.AddWithValue("session", session.Id);
    }

    private sealed class IsolatedCallPostgresFactAttribute : FactAttribute
    {
        public const string ConnectionStringVariable = "TAS_SA08_ISOLATED_POSTGRES";

        public IsolatedCallPostgresFactAttribute()
        {
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(ConnectionStringVariable)))
            {
                Skip = "Requires an explicitly provisioned disposable loopback database.";
            }
        }
    }
}
