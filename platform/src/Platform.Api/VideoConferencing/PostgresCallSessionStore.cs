using System.Data;
using Npgsql;
using NpgsqlTypes;

namespace TestingHosting.Platform.VideoConferencing;

// No schema creation. Preview callers supply a separately provisioned and
// verified PostgreSQL data source; the ordinary application does not use this store.
internal sealed class PostgresCallSessionStore(NpgsqlDataSource dataSource) : IPreviewCallStore
{
    private const string SessionColumns =
        "session_id, workspace_id, class_kind, class_id, lesson_id, idempotency_key, " +
        "provider_key, room_id, generation, state, created_at, updated_at, ended_at";

    internal const string PreviewReadinessSql = """
        SELECT COALESCE(
            has_schema_privilege(to_regnamespace('tas_video_sa08'), 'USAGE')
            AND has_table_privilege(to_regclass('tas_video_sa08.call_sessions'), 'SELECT')
            AND has_table_privilege(to_regclass('tas_video_sa08.call_sessions'), 'INSERT')
            AND has_table_privilege(to_regclass('tas_video_sa08.call_sessions'), 'UPDATE')
            AND has_table_privilege(to_regclass('tas_video_sa08.call_participants'), 'SELECT')
            AND has_table_privilege(to_regclass('tas_video_sa08.call_participants'), 'INSERT')
            AND has_table_privilege(to_regclass('tas_video_sa08.call_participants'), 'UPDATE')
            AND has_table_privilege(to_regclass('tas_video_sa08.call_revocations'), 'SELECT')
            AND EXISTS (
                SELECT 1 FROM pg_catalog.pg_constraint c
                WHERE c.conrelid = to_regclass('tas_video_sa08.call_sessions')
                AND c.contype = 'u' AND c.convalidated
                AND pg_get_constraintdef(c.oid) = 'UNIQUE (workspace_id, idempotency_key)'
            ), false)
        """;

    internal static async Task<bool> IsPreviewReadyAsync(NpgsqlDataSource source, CancellationToken ct)
    {
        // Verify existing additive setup and runtime DML rights. No DDL, no automatic
        // migrations and no fallback to the app database or an in-memory call store.
        await using var query = source.CreateCommand(PreviewReadinessSql);
        return await query.ExecuteScalarAsync(ct) is true;
    }

    public async Task<CallSessionReservation> TryReserveAsync(CallSession candidate, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var tx = await connection.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellationToken);
        await using var insert = new NpgsqlCommand($"""
            INSERT INTO tas_video_sa08.call_sessions ({SessionColumns})
            VALUES (@session, @workspace, @kind, @class, @lesson, @key, @provider,
                    @room, @generation, @state, @created, @updated, @ended)
            ON CONFLICT (workspace_id, idempotency_key) DO NOTHING
            """, connection, tx);
        AddSession(insert, candidate);
        insert.Parameters.AddWithValue("key", candidate.IdempotencyKey);
        insert.Parameters.AddWithValue("created", candidate.CreatedAt);
        var created = await insert.ExecuteNonQueryAsync(cancellationToken) == 1;
        CallSession session = candidate;
        if (!created)
        {
            // A separate READ COMMITTED statement sees a competing reservation
            // that committed while the INSERT was waiting on the unique index.
            await using var find = new NpgsqlCommand($"""
                SELECT {SessionColumns} FROM tas_video_sa08.call_sessions
                WHERE workspace_id=@workspace AND idempotency_key=@key
                """, connection, tx);
            find.Parameters.AddWithValue("workspace", candidate.WorkspaceId);
            find.Parameters.AddWithValue("key", candidate.IdempotencyKey);
            session = await ReadSessionAsync(find, cancellationToken) ??
                throw new InvalidOperationException("The existing call reservation is missing.");
        }

        await tx.CommitAsync(cancellationToken);
        return new CallSessionReservation(session, created);
    }

    public async Task<CallSession?> FindAsync(Guid workspaceId, Guid callSessionId, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand($"""
            SELECT {SessionColumns} FROM tas_video_sa08.call_sessions
            WHERE workspace_id=@workspace AND session_id=@session
            """);
        AddScope(command, workspaceId, callSessionId);
        return await ReadSessionAsync(command, cancellationToken);
    }

    public async Task<CallSession?> FindByIdempotencyKeyAsync(Guid workspaceId, string key, CancellationToken ct)
    {
        await using var command = dataSource.CreateCommand($"""
            SELECT {SessionColumns} FROM tas_video_sa08.call_sessions
            WHERE workspace_id=@workspace AND idempotency_key=@key
            """);
        command.Parameters.AddWithValue("workspace", workspaceId);
        command.Parameters.AddWithValue("key", key);
        return await ReadSessionAsync(command, ct);
    }

    public async Task<IReadOnlyList<CallSession>> FindActiveForLessonDiscoveryAsync(
        Guid workspaceId, Guid memberId, string providerKey, CancellationToken ct)
    {
        await using var command = dataSource.CreateCommand($"""
            SELECT {SessionColumns} FROM tas_video_sa08.call_sessions AS cs
            WHERE workspace_id=@workspace AND provider_key=@provider AND state=@active
              AND NOT EXISTS (
                SELECT 1 FROM tas_video_sa08.call_revocations AS revoke
                WHERE revoke.workspace_id=cs.workspace_id AND revoke.session_id=cs.session_id
                  AND revoke.member_id=@member)
            ORDER BY created_at DESC, session_id DESC LIMIT 96
            """);
        command.Parameters.AddWithValue("workspace", workspaceId);
        command.Parameters.AddWithValue("member", memberId);
        command.Parameters.AddWithValue("provider", providerKey);
        command.Parameters.AddWithValue("active", (int)CallSessionState.Active);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var rows = new List<CallSession>();
        while (await reader.ReadAsync(ct)) rows.Add(ReadSession(reader));
        return rows;
    }

    public async Task UpdateAsync(CallSession session, CancellationToken cancellationToken)
    {
        if (session.State is not (CallSessionState.Active or CallSessionState.Degraded or CallSessionState.Failed))
        {
            throw new InvalidOperationException("Only a provisioning outcome can be applied.");
        }

        await using var command = dataSource.CreateCommand("""
            UPDATE tas_video_sa08.call_sessions SET room_id=@room, state=@state, updated_at=@updated, ended_at=@ended
            WHERE workspace_id=@workspace AND session_id=@session AND provider_key=@provider
              AND class_kind=@kind AND class_id=@class AND lesson_id=@lesson
              AND generation=@generation AND state=@provisioning AND (room_id=@room OR room_id='')
            """);
        AddSession(command, session);
        command.Parameters.AddWithValue("provisioning", (int)CallSessionState.Provisioning);
        if (await command.ExecuteNonQueryAsync(cancellationToken) != 1)
        {
            throw new CallSessionConflictException("The expected room is no longer provisioning.");
        }
    }

    public async Task<bool> TryAdvanceGenerationAsync(
        CallSession session, int expectedGeneration, CancellationToken cancellationToken)
    {
        if (session.State != CallSessionState.Provisioning ||
            session.Generation < 2 || session.Generation - 1 != expectedGeneration ||
            string.IsNullOrWhiteSpace(session.ProviderRoomId))
        {
            return false;
        }

        await using var command = dataSource.CreateCommand("""
            UPDATE tas_video_sa08.call_sessions
            SET room_id=@room, generation=@generation, state=@state, updated_at=@updated, ended_at=@ended
            WHERE workspace_id=@workspace AND session_id=@session AND provider_key=@provider
              AND class_kind=@kind AND class_id=@class AND lesson_id=@lesson
              AND generation=@expected_generation AND state=@active AND room_id<>@room
            """);
        AddSession(command, session);
        command.Parameters.AddWithValue("expected_generation", expectedGeneration);
        command.Parameters.AddWithValue("active", (int)CallSessionState.Active);
        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    public async Task<bool> TryTransitionStateAsync(
        CallSession session, CallSessionState expectedState, CancellationToken cancellationToken)
    {
        if ((expectedState, session.State) is not
            ((CallSessionState.Active, CallSessionState.Ending) or (CallSessionState.Ending, CallSessionState.Ended)))
        {
            return false;
        }

        await using var command = dataSource.CreateCommand("""
            UPDATE tas_video_sa08.call_sessions SET state=@state, updated_at=@updated, ended_at=@ended
            WHERE workspace_id=@workspace AND session_id=@session AND provider_key=@provider
              AND class_kind=@kind AND class_id=@class AND lesson_id=@lesson
              AND generation=@generation AND room_id=@room AND state=@expected_state
            """);
        AddSession(command, session);
        command.Parameters.AddWithValue("expected_state", (int)expectedState);
        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    public async Task<CallParticipant?> FindParticipantAsync(
        Guid workspaceId, Guid callSessionId, Guid memberId, int generation, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand("""
            SELECT role, provider_identity, joined_at, credential_expires_at, removed_at
            FROM tas_video_sa08.call_participants
            WHERE workspace_id=@workspace AND session_id=@session AND member_id=@member AND generation=@generation
            """);
        AddScope(command, workspaceId, callSessionId);
        command.Parameters.AddWithValue("member", memberId);
        command.Parameters.AddWithValue("generation", generation);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        return await reader.ReadAsync(cancellationToken)
            ? new CallParticipant(callSessionId, workspaceId, memberId,
                (VideoParticipantRole)reader.GetInt32(0), reader.GetString(1), generation,
                reader.GetFieldValue<DateTimeOffset>(2), reader.GetFieldValue<DateTimeOffset>(3),
                reader.IsDBNull(4) ? null : reader.GetFieldValue<DateTimeOffset>(4))
            : null;
    }

    public async Task<bool> IsParticipantRevokedAsync(
        Guid workspaceId, Guid callSessionId, Guid memberId, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        return await IsRevokedAsync(connection, null, workspaceId, callSessionId, memberId, cancellationToken);
    }

    public async Task<CallJoinCommitResult> TryCommitJoinAsync(
        CallParticipant participant, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var tx = await connection.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellationToken);
        var room = await LockRoomAsync(connection, tx, participant.WorkspaceId, participant.CallSessionId, cancellationToken);
        if (room is null || room.Generation != participant.Generation)
        {
            return CallJoinCommitResult.GenerationMismatch;
        }

        if (room.State != CallSessionState.Active)
        {
            return CallJoinCommitResult.SessionNotActive;
        }

        if (await IsRevokedAsync(connection, tx, participant.WorkspaceId, participant.CallSessionId, participant.MemberId, cancellationToken))
        {
            return CallJoinCommitResult.ParticipantRevoked;
        }

        await using var write = new NpgsqlCommand("""
            INSERT INTO tas_video_sa08.call_participants
                (workspace_id, session_id, member_id, generation, role, provider_identity, joined_at, credential_expires_at)
            VALUES (@workspace, @session, @member, @generation, @role, @identity, @joined, @expiry)
            ON CONFLICT (workspace_id, session_id, member_id, generation) DO UPDATE SET
                role=EXCLUDED.role, provider_identity=EXCLUDED.provider_identity,
                joined_at=LEAST(tas_video_sa08.call_participants.joined_at, EXCLUDED.joined_at),
                credential_expires_at=GREATEST(tas_video_sa08.call_participants.credential_expires_at,
                    EXCLUDED.credential_expires_at)
            """, connection, tx);
        AddScope(write, participant.WorkspaceId, participant.CallSessionId);
        write.Parameters.AddWithValue("member", participant.MemberId);
        write.Parameters.AddWithValue("generation", participant.Generation);
        write.Parameters.AddWithValue("role", (int)participant.Role);
        write.Parameters.AddWithValue("identity", participant.ProviderIdentity);
        write.Parameters.AddWithValue("joined", participant.JoinedAt);
        write.Parameters.AddWithValue("expiry", participant.CredentialExpiresAt);
        await write.ExecuteNonQueryAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return CallJoinCommitResult.Committed;
    }

    public async Task<bool> TryRevokeParticipantAsync(
        CallSession session, Guid memberId, DateTimeOffset removedAt, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var tx = await connection.BeginTransactionAsync(IsolationLevel.ReadCommitted, cancellationToken);
        var room = await LockRoomAsync(connection, tx, session.WorkspaceId, session.Id, cancellationToken);
        if (room is null || room.Generation != session.Generation || room.State != CallSessionState.Active ||
            room.Scope != session.Scope ||
            !string.Equals(room.RoomId, session.ProviderRoomId, StringComparison.Ordinal) ||
            !string.Equals(room.Provider, session.ProviderKey, StringComparison.Ordinal))
        {
            return false;
        }

        await using (var marker = new NpgsqlCommand("""
            INSERT INTO tas_video_sa08.call_revocations (workspace_id, session_id, member_id, removed_at)
            VALUES (@workspace, @session, @member, @removed)
            ON CONFLICT (workspace_id, session_id, member_id) DO NOTHING
            """, connection, tx))
        {
            AddScope(marker, session.WorkspaceId, session.Id);
            marker.Parameters.AddWithValue("member", memberId);
            marker.Parameters.AddWithValue("removed", removedAt);
            await marker.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var update = new NpgsqlCommand("""
            UPDATE tas_video_sa08.call_participants p
            SET removed_at=r.removed_at
            FROM tas_video_sa08.call_revocations r
            WHERE p.workspace_id=@workspace AND p.session_id=@session AND p.member_id=@member
              AND p.generation=@generation AND p.workspace_id=r.workspace_id AND p.session_id=r.session_id
              AND p.member_id=r.member_id AND p.removed_at IS NULL
            """, connection, tx))
        {
            AddScope(update, session.WorkspaceId, session.Id);
            update.Parameters.AddWithValue("member", memberId);
            update.Parameters.AddWithValue("generation", session.Generation);
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        await tx.CommitAsync(cancellationToken);
        return true;
    }

    private sealed record LockedRoom(CallLessonScope Scope, string Provider, string RoomId, int Generation, CallSessionState State);

    private static async Task<LockedRoom?> LockRoomAsync(
        NpgsqlConnection connection, NpgsqlTransaction tx, Guid workspaceId, Guid sessionId, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand("""
            SELECT class_kind, class_id, lesson_id, provider_key, room_id, generation, state
            FROM tas_video_sa08.call_sessions
            WHERE workspace_id=@workspace AND session_id=@session FOR UPDATE
            """, connection, tx);
        AddScope(command, workspaceId, sessionId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? new LockedRoom(
            new CallLessonScope(workspaceId, (CallClassKind)reader.GetInt32(0), reader.GetGuid(1), reader.GetGuid(2)),
            reader.GetString(3), reader.GetString(4), reader.GetInt32(5), (CallSessionState)reader.GetInt32(6)) : null;
    }

    private static async Task<bool> IsRevokedAsync(
        NpgsqlConnection connection, NpgsqlTransaction? tx, Guid workspaceId, Guid sessionId, Guid memberId, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand("""
            SELECT EXISTS (SELECT 1 FROM tas_video_sa08.call_revocations
            WHERE workspace_id=@workspace AND session_id=@session AND member_id=@member)
            """, connection, tx);
        AddScope(command, workspaceId, sessionId);
        command.Parameters.AddWithValue("member", memberId);
        return (bool)(await command.ExecuteScalarAsync(ct) ?? false);
    }

    private static async Task<CallSession?> ReadSessionAsync(NpgsqlCommand command, CancellationToken ct)
    {
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? ReadSession(reader) : null;
    }

    private static CallSession ReadSession(NpgsqlDataReader reader) => new(reader.GetGuid(0),
            new CallLessonScope(reader.GetGuid(1), (CallClassKind)reader.GetInt32(2), reader.GetGuid(3), reader.GetGuid(4)),
            reader.GetString(5), reader.GetString(6), reader.GetString(7),
            reader.GetInt32(8), (CallSessionState)reader.GetInt32(9),
            reader.GetFieldValue<DateTimeOffset>(10), reader.GetFieldValue<DateTimeOffset>(11),
            reader.IsDBNull(12) ? null : reader.GetFieldValue<DateTimeOffset>(12));

    private static void AddScope(NpgsqlCommand command, Guid workspaceId, Guid sessionId)
    {
        command.Parameters.AddWithValue("workspace", workspaceId);
        command.Parameters.AddWithValue("session", sessionId);
    }

    private static void AddSession(NpgsqlCommand command, CallSession session)
    {
        AddScope(command, session.WorkspaceId, session.Id);
        command.Parameters.AddWithValue("kind", (int)session.Scope.ClassKind);
        command.Parameters.AddWithValue("class", session.Scope.ClassId);
        command.Parameters.AddWithValue("lesson", session.Scope.LessonId);
        command.Parameters.AddWithValue("provider", session.ProviderKey);
        command.Parameters.AddWithValue("room", session.ProviderRoomId);
        command.Parameters.AddWithValue("generation", session.Generation);
        command.Parameters.AddWithValue("state", (int)session.State);
        command.Parameters.AddWithValue("updated", session.UpdatedAt);
        command.Parameters.AddWithValue("ended", NpgsqlDbType.TimestampTz, (object?)session.EndedAt ?? DBNull.Value);
    }
}
