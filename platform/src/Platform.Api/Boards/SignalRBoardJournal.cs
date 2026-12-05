using System.Security.Cryptography;
using Microsoft.AspNetCore.SignalR;
using Npgsql;
using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.Boards;

// Disposable RT-01 journal: intentionally separate from tas_board_pilot.
// RT-02 must implement legacy byte/receipt/checkpoint/file compatibility
// before using any existing scene or switching writers.
internal sealed class SignalRBoardJournal(IConfiguration config, IWebHostEnvironment environment, TimeProvider clock)
{
    public sealed record Ack(Guid OperationId, int Revision);
    public sealed record Frame(Guid OperationId, int Revision, string Actor, byte[] Ciphertext, byte[] Iv);
    public sealed record Page(int Head, int Next, bool More, Frame[] Frames);
    private readonly SemaphoreSlim schemaGate = new(1, 1);
    private bool initialized;

    private async Task<NpgsqlConnection> Open(CancellationToken ct)
    {
        var connection = new NpgsqlConnection(StartupConfiguration.GetConnectionString(config));
        try
        {
            await connection.OpenAsync(ct);
            await schemaGate.WaitAsync(ct);
            try
            {
                if (!initialized)
                {
                    await using var cmd = new NpgsqlCommand("""
                        CREATE SCHEMA IF NOT EXISTS tas_board_rt01_test;
                        CREATE TABLE IF NOT EXISTS tas_board_rt01_test.heads (
                          workspace text NOT NULL, board text NOT NULL,
                          revision integer NOT NULL DEFAULT 0, bytes bigint NOT NULL DEFAULT 0,
                          PRIMARY KEY(workspace, board));
                        CREATE TABLE IF NOT EXISTS tas_board_rt01_test.frames (
                          workspace text NOT NULL, board text NOT NULL, revision integer NOT NULL,
                          actor text NOT NULL, operation uuid NOT NULL, ciphertext bytea NOT NULL, iv bytea NOT NULL,
                          PRIMARY KEY(workspace, board, revision), UNIQUE(workspace, board, actor, operation),
                          FOREIGN KEY(workspace,board) REFERENCES tas_board_rt01_test.heads(workspace,board));
                        """, connection);
                    await cmd.ExecuteNonQueryAsync(ct);
                    initialized = true;
                }
            }
            finally { schemaGate.Release(); }
            return connection;
        }
        catch { await connection.DisposeAsync(); throw; }
    }

    private static NpgsqlCommand Command(NpgsqlConnection connection, NpgsqlTransaction tx,
        BoardPrototypeEndpoints.Permit permit, string sql)
    {
        var cmd = new NpgsqlCommand(sql, connection, tx);
        cmd.Parameters.AddWithValue("w", permit.workspace);
        cmd.Parameters.AddWithValue("b", permit.board);
        return cmd;
    }

    internal async Task<Ack> Append(BoardPrototypeEndpoints.Permit permit, Guid operation,
        byte[] ciphertext, byte[] iv, CancellationToken ct)
    {
        await using var c = await Open(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        await using (var create = Command(c, tx, permit, """
            INSERT INTO tas_board_rt01_test.heads(workspace,board) VALUES(@w,@b) ON CONFLICT DO NOTHING
            """)) await create.ExecuteNonQueryAsync(ct);
        int head; long bytes;
        await using (var lockHead = Command(c, tx, permit, """
            SELECT revision,bytes FROM tas_board_rt01_test.heads WHERE workspace=@w AND board=@b FOR UPDATE
            """))
        await using (var reader = await lockHead.ExecuteReaderAsync(ct))
        {
            if (!await reader.ReadAsync(ct)) throw new InvalidOperationException("Missing head");
            head = reader.GetInt32(0); bytes = reader.GetInt64(1);
        }

        await ScopedBoardWriteFence.RequireAsync(c,tx,permit,config,environment,clock,ct);
        int? prior = null;
        await using (var find = Command(c, tx, permit, """
            SELECT revision,ciphertext,iv FROM tas_board_rt01_test.frames
            WHERE workspace=@w AND board=@b AND actor=@actor AND operation=@operation
            """))
        {
            find.Parameters.AddWithValue("actor", permit.user);
            find.Parameters.AddWithValue("operation", operation);
            await using var reader = await find.ExecuteReaderAsync(ct);
            if (await reader.ReadAsync(ct))
            {
                if (!CryptographicOperations.FixedTimeEquals(reader.GetFieldValue<byte[]>(1), ciphertext) ||
                    !CryptographicOperations.FixedTimeEquals(reader.GetFieldValue<byte[]>(2), iv))
                    throw new HubException("OPERATION_CONFLICT");
                prior = reader.GetInt32(0);
            }
        }
        if (prior.HasValue)
        {
            await tx.CommitAsync(ct);
            return new(operation, prior.Value);
        }
        if (head >= 10000 || bytes + ciphertext.Length > 33554432) throw new HubException("ROOM_QUOTA");
        int revision = head + 1;
        await using (var insert = Command(c, tx, permit, """
            INSERT INTO tas_board_rt01_test.frames(workspace,board,revision,actor,operation,ciphertext,iv)
            VALUES(@w,@b,@revision,@actor,@operation,@ciphertext,@iv)
            """))
        {
            insert.Parameters.AddWithValue("revision", revision);
            insert.Parameters.AddWithValue("actor", permit.user);
            insert.Parameters.AddWithValue("operation", operation);
            insert.Parameters.AddWithValue("ciphertext", ciphertext);
            insert.Parameters.AddWithValue("iv", iv);
            await insert.ExecuteNonQueryAsync(ct);
        }
        await using (var update = Command(c, tx, permit, """
            UPDATE tas_board_rt01_test.heads SET revision=@revision, bytes=bytes+@size WHERE workspace=@w AND board=@b
            """))
        {
            update.Parameters.AddWithValue("revision", revision);
            update.Parameters.AddWithValue("size", ciphertext.Length);
            await update.ExecuteNonQueryAsync(ct);
        }
        await tx.CommitAsync(ct);
        return new(operation, revision);
    }

    internal async Task<Page> Read(BoardPrototypeEndpoints.Permit permit, int after, CancellationToken ct)
    {
        await using var c = await Open(ct);
        await using var tx = await c.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        int head;
        await using (var query = Command(c, tx, permit, """
            SELECT revision FROM tas_board_rt01_test.heads WHERE workspace=@w AND board=@b
            """)) head = (int?)await query.ExecuteScalarAsync(ct) ?? 0;
        if (after > head) throw new HubException("INVALID_CURSOR");
        var frames = new List<Frame>();
        await using (var query = Command(c, tx, permit, """
            SELECT operation,revision,actor,ciphertext,iv FROM tas_board_rt01_test.frames
            WHERE workspace=@w AND board=@b AND revision>@after ORDER BY revision LIMIT 8
            """))
        {
            query.Parameters.AddWithValue("after", after);
            await using var reader = await query.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
                frames.Add(new(reader.GetGuid(0), reader.GetInt32(1), reader.GetString(2),
                    reader.GetFieldValue<byte[]>(3), reader.GetFieldValue<byte[]>(4)));
        }
        await tx.CommitAsync(ct);
        var next = frames.Count == 0 ? after : frames[^1].Revision;
        return new(head, next, next < head, frames.ToArray());
    }
}
