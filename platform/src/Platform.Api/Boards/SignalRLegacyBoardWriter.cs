using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.SignalR;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;

namespace TestingHosting.Platform.Boards;

// RT-02 compatibility writer. Only the dedicated test fixture schema is used.
// This is NOT a production writer or a bridge to the current Node relay.
internal sealed class SignalRLegacyBoardWriter(IConfiguration config, IWebHostEnvironment environment, TimeProvider clock, StaticBoardRoomRouting routing, SignalRBoardStorage storage)
{
    public sealed record Submission(string MessageId, byte[] Ciphertext, byte[] Iv, string[]? FileIds);
    public sealed record Ack(bool Ok, int Seq, string MessageId, long? CommittedAtUnixMs = null, double? ServerAckMs = null);
    public sealed record FileSubmission(string Id, string Name, string MimeType, byte[] Data);
    public sealed record FileMetadata(string Id, string Name, string MimeType, string Sha256, int Size, int Width, int Height, DateTime CreatedAt);
    public sealed record FileAck(bool Ok, FileMetadata File);
    public sealed record CheckpointSubmission(int Base, string MessageId, byte[] Ciphertext, byte[] Iv, string[]? FileIds);
    public sealed record CheckpointAck(bool Ok, bool Accepted, int? Base = null, string? MessageId = null, int? Head = null);

    private static bool ValidId(string? value) => value is { Length: >= 1 and <= 128 } &&
        Regex.IsMatch(value, @"\A[A-Za-z0-9_-]+\z", RegexOptions.CultureInvariant);

    private static string[] References(string[]? values)
    {
        if (values is null) return [];
        if (values.Length > 64 || values.Any(x => !ValidId(x))) throw new HubException("INVALID_REFERENCES");
        return values.Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray();
    }

    // Exact Node postgres.mjs digest: IV || decimal length + ":" || ciphertext ||
    // JSON of sorted unique ASCII file IDs. Used for compacted frame receipts.
    private static string Digest(byte[] ciphertext, byte[] iv, string[] refs)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        hash.AppendData(iv);
        hash.AppendData(Encoding.UTF8.GetBytes(ciphertext.Length.ToString(CultureInfo.InvariantCulture) + ":"));
        hash.AppendData(ciphertext);
        hash.AppendData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(refs)));
        return Convert.ToHexString(hash.GetHashAndReset()).ToLowerInvariant();
    }

    private string Schema => HostedSignalRBoard.Schema(config, environment);

    private NpgsqlCommand Command(NpgsqlConnection c, NpgsqlTransaction tx,
        BoardPrototypeEndpoints.Permit permit, string sql)
    {
        var cmd = new NpgsqlCommand(sql.Replace("tas_board_rt02_test", Schema, StringComparison.Ordinal), c, tx);
        cmd.Parameters.AddWithValue("w", permit.workspace);
        cmd.Parameters.AddWithValue("b", permit.board);
        return cmd;
    }

    // The global fence is held in shared mode until the mutation commits or rolls back.
    // A transport switch uses an UPDATE on this same row and cannot race a commit.
    private async Task RequireWriter(NpgsqlConnection c, NpgsqlTransaction tx, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand($"SELECT mode FROM {Schema}.writer_fence WHERE singleton=true FOR SHARE", c, tx);
        if ((string?)await cmd.ExecuteScalarAsync(ct) != "signalr") throw new HubException("WRITER_FENCED");
    }

    private Task RequireBoardWrite(NpgsqlConnection c,NpgsqlTransaction tx,BoardPrototypeEndpoints.Permit permit,CancellationToken ct) =>
        ScopedBoardWriteFence.RequireAsync(c,tx,permit,config,environment,clock,ct);

    internal async Task<Ack> Append(BoardPrototypeEndpoints.Permit permit, Submission? request, CancellationToken ct)
    {
        if (request is null || !ValidId(request.MessageId) ||
            request.Ciphertext is not { Length: >= 1 and <= 262144 } || request.Iv is not { Length: 12 })
            throw new HubException("INVALID_FRAME");
        var refs = References(request.FileIds);
        var refsJson = JsonSerializer.Serialize(refs);
        var digest = Digest(request.Ciphertext, request.Iv, refs);
        await using var c = storage.CreateConnection();
        await c.OpenAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        await RequireWriter(c, tx, ct);
        await routing.RequireWriteAsync(c,tx,permit,ct);
        await using (var create = Command(c, tx, permit, """
            INSERT INTO tas_board_rt02_test.board_heads(workspace,board,revision,bytes)
            VALUES(@w,@b,0,0) ON CONFLICT DO NOTHING
            """)) await create.ExecuteNonQueryAsync(ct);
        int head;
        long bytes;
        await using (var read = Command(c, tx, permit, """
            SELECT revision,bytes FROM tas_board_rt02_test.board_heads WHERE workspace=@w AND board=@b FOR UPDATE
            """))
        await using (var row = await read.ExecuteReaderAsync(ct))
        {
            if (!await row.ReadAsync(ct)) throw new HubException("MISSING_HEAD");
            head = row.GetInt32(0);
            bytes = row.GetInt64(1);
        }

        await RequireBoardWrite(c, tx, permit, ct);

        int? prior = null;
        await using (var find = Command(c, tx, permit, """
            SELECT seq,ciphertext,iv,file_ids::text FROM tas_board_rt02_test.board_frames
            WHERE workspace=@w AND board=@b AND actor=@actor AND message_id=@id
            """))
        {
            find.Parameters.AddWithValue("actor", permit.user);
            find.Parameters.AddWithValue("id", request.MessageId);
            await using var row = await find.ExecuteReaderAsync(ct);
            if (await row.ReadAsync(ct))
            {
                var oldRefs = JsonSerializer.Deserialize<string[]>(row.GetString(3));
                if (oldRefs is null || !oldRefs.SequenceEqual(refs) ||
                    !CryptographicOperations.FixedTimeEquals(row.GetFieldValue<byte[]>(1), request.Ciphertext) ||
                    !CryptographicOperations.FixedTimeEquals(row.GetFieldValue<byte[]>(2), request.Iv))
                    throw new HubException("MESSAGE_CONFLICT");
                prior = row.GetInt32(0);
            }
        }
        if (!prior.HasValue)
        {
            await using var receipt = Command(c, tx, permit, """
                SELECT seq,digest FROM tas_board_rt02_test.board_receipts
                WHERE workspace=@w AND board=@b AND kind='frame' AND actor=@actor AND message_id=@id
                """);
            receipt.Parameters.AddWithValue("actor", permit.user);
            receipt.Parameters.AddWithValue("id", request.MessageId);
            await using var row = await receipt.ExecuteReaderAsync(ct);
            if (await row.ReadAsync(ct))
            {
                if (!string.Equals(row.GetString(1), digest, StringComparison.Ordinal))
                    throw new HubException("MESSAGE_CONFLICT");
                prior = row.GetInt32(0);
            }
        }
        if (prior.HasValue)
        {
            await tx.CommitAsync(ct);
            return new(true, prior.Value, request.MessageId);
        }

        if (refs.Length != 0)
        {
            await using var files = Command(c, tx, permit, """
                SELECT count(*) FROM tas_board_rt02_test.board_files
                WHERE workspace=@w AND board=@b AND id=ANY(@refs)
                """);
            files.Parameters.AddWithValue("refs", refs);
            if ((long)(await files.ExecuteScalarAsync(ct) ?? 0L) != refs.Length)
                throw new HubException("FILES_NOT_DURABLE");
        }
        if (head >= 10000 || bytes + request.Ciphertext.Length > 33554432) throw new HubException("ROOM_QUOTA");
        var seq = head + 1;
        await using (var insert = Command(c, tx, permit, """
            INSERT INTO tas_board_rt02_test.board_frames(workspace,board,seq,actor,message_id,ciphertext,iv,file_ids)
            VALUES(@w,@b,@seq,@actor,@id,@ciphertext,@iv,CAST(@refs AS jsonb))
            """))
        {
            insert.Parameters.AddWithValue("seq", seq);
            insert.Parameters.AddWithValue("actor", permit.user);
            insert.Parameters.AddWithValue("id", request.MessageId);
            insert.Parameters.AddWithValue("ciphertext", request.Ciphertext);
            insert.Parameters.AddWithValue("iv", request.Iv);
            insert.Parameters.AddWithValue("refs", refsJson);
            await insert.ExecuteNonQueryAsync(ct);
        }
        await using (var update = Command(c, tx, permit, """
            UPDATE tas_board_rt02_test.board_heads SET revision=@seq,bytes=bytes+@size
            WHERE workspace=@w AND board=@b
            """))
        {
            update.Parameters.AddWithValue("seq", seq);
            update.Parameters.AddWithValue("size", request.Ciphertext.Length);
            await update.ExecuteNonQueryAsync(ct);
        }
        // The date tracks a newly committed scene frame, never preview
        // rendering, replay, permit issuance, or an idempotent retry.
        if (permit.independentBoard is Guid independentId && Guid.TryParse(permit.workspace, out var workspaceId))
        {
            await using var updateMetadata = new NpgsqlCommand("""
                UPDATE platform."IndependentBoards"
                SET "SceneUpdatedAt"=@updated,"SceneRevision"=@revision
                WHERE "WorkspaceId"=@workspace AND "Id"=@id
                    AND "IndividualClassId" IS NULL AND "GroupClassId" IS NULL AND "LessonId" IS NULL
                """, c, tx);
            updateMetadata.Parameters.AddWithValue("updated", clock.GetUtcNow());
            updateMetadata.Parameters.AddWithValue("revision", seq);
            updateMetadata.Parameters.AddWithValue("workspace", workspaceId);
            updateMetadata.Parameters.AddWithValue("id", independentId);
            await updateMetadata.ExecuteNonQueryAsync(ct);
        }
        await tx.CommitAsync(ct);
        return new(true, seq, request.MessageId, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
    }

    internal async Task<CheckpointAck> Checkpoint(BoardPrototypeEndpoints.Permit permit, CheckpointSubmission? request, CancellationToken ct)
    {
        if (permit.authRole != "teacher" || permit.role != "editor") throw new HubException("ACCESS_DENIED");
        if (request is null || request.Base is < 1 or > 10000 || !ValidId(request.MessageId) ||
            request.Ciphertext is not { Length: >= 1 and <= 2097152 } || request.Iv is not { Length: 12 })
            throw new HubException("INVALID_CHECKPOINT");
        var refs = References(request.FileIds);
        var digest = Digest(request.Ciphertext, request.Iv, refs);
        await using var c = storage.CreateConnection();
        await c.OpenAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        await RequireWriter(c, tx, ct);
        await routing.RequireWriteAsync(c,tx,permit,ct);
        int head;
        await using (var locked = Command(c, tx, permit, """
            SELECT revision FROM tas_board_rt02_test.board_heads WHERE workspace=@w AND board=@b FOR UPDATE
            """)) head = (int?)await locked.ExecuteScalarAsync(ct) ?? throw new HubException("MISSING_HEAD");

        await RequireBoardWrite(c, tx, permit, ct);

        bool repeated = false;
        await using (var prior = Command(c, tx, permit, """
            SELECT seq,digest FROM tas_board_rt02_test.board_receipts
            WHERE workspace=@w AND board=@b AND kind='checkpoint' AND actor=@actor AND message_id=@id
            """))
        {
            prior.Parameters.AddWithValue("actor", permit.user);
            prior.Parameters.AddWithValue("id", request.MessageId);
            await using var row = await prior.ExecuteReaderAsync(ct);
            if (await row.ReadAsync(ct))
            {
                if (row.GetInt32(0) != request.Base || row.GetString(1) != digest)
                    throw new HubException("CHECKPOINT_CONFLICT");
                repeated = true;
            }
        }
        if (repeated)
        {
            await tx.CommitAsync(ct);
            return new(true, true, request.Base, request.MessageId);
        }

        int previous;
        await using (var query = Command(c, tx, permit, """
            SELECT base FROM tas_board_rt02_test.board_checkpoints WHERE workspace=@w AND board=@b
            """)) previous = (int?)await query.ExecuteScalarAsync(ct) ?? 0;
        if (request.Base != head || request.Base <= previous)
        {
            await tx.CommitAsync(ct);
            return new(true, false, Head: head);
        }
        if (refs.Length != 0)
        {
            await using var files = Command(c, tx, permit, """
                SELECT count(*) FROM tas_board_rt02_test.board_files WHERE workspace=@w AND board=@b AND id=ANY(@refs)
                """);
            files.Parameters.AddWithValue("refs", refs);
            if ((long)(await files.ExecuteScalarAsync(ct) ?? 0L) != refs.Length)
                throw new HubException("FILES_NOT_DURABLE");
        }
        // Convert every compacted frame into the same receipt format used by Node.
        // Stream the bounded tail, storing only receipt metadata in memory.
        var receipts = new List<(string Actor, string Id, int Seq, string Hash)>();
        await using (var query = Command(c, tx, permit, """
            SELECT actor,message_id,seq,ciphertext,iv,file_ids::text FROM tas_board_rt02_test.board_frames
            WHERE workspace=@w AND board=@b AND seq<=@base ORDER BY seq
            """))
        {
            query.Parameters.AddWithValue("base", request.Base);
            await using var row = await query.ExecuteReaderAsync(ct);
            while (await row.ReadAsync(ct))
                receipts.Add((row.GetString(0), row.GetString(1), row.GetInt32(2),
                    Digest(row.GetFieldValue<byte[]>(3), row.GetFieldValue<byte[]>(4),
                        References(JsonSerializer.Deserialize<string[]>(row.GetString(5))))));
        }
        if (receipts.Count != head - previous ||
            receipts.Where((entry, index) => entry.Seq != previous + index + 1).Any())
            throw new HubException("INVALID_SEQUENCE");
        // Single set-based insert; no per-frame network round trips.
        await using (var compact = Command(c, tx, permit, """
            INSERT INTO tas_board_rt02_test.board_receipts(workspace,board,kind,actor,message_id,seq,digest)
            SELECT @w,@b,'frame',r.actor,r.id,r.seq,r.digest
            FROM unnest(@actors::text[],@ids::text[],@seqs::integer[],@digests::text[]) AS r(actor,id,seq,digest)
            """))
        {
            compact.Parameters.AddWithValue("actors", receipts.Select(x => x.Actor).ToArray());
            compact.Parameters.AddWithValue("ids", receipts.Select(x => x.Id).ToArray());
            compact.Parameters.AddWithValue("seqs", receipts.Select(x => x.Seq).ToArray());
            compact.Parameters.AddWithValue("digests", receipts.Select(x => x.Hash).ToArray());
            await compact.ExecuteNonQueryAsync(ct);
        }
        await using (var save = Command(c, tx, permit, """
            INSERT INTO tas_board_rt02_test.board_checkpoints(workspace,board,base,actor,message_id,ciphertext,iv,file_ids)
            VALUES(@w,@b,@base,@actor,@id,@ciphertext,@iv,CAST(@refs AS jsonb))
            ON CONFLICT(workspace,board) DO UPDATE SET base=excluded.base,actor=excluded.actor,
                message_id=excluded.message_id,ciphertext=excluded.ciphertext,iv=excluded.iv,file_ids=excluded.file_ids;
            INSERT INTO tas_board_rt02_test.board_receipts(workspace,board,kind,actor,message_id,seq,digest)
                VALUES(@w,@b,'checkpoint',@actor,@id,@base,@digest);
            DELETE FROM tas_board_rt02_test.board_frames WHERE workspace=@w AND board=@b AND seq<=@base;
            UPDATE tas_board_rt02_test.board_heads SET bytes=@size WHERE workspace=@w AND board=@b;
            """))
        {
            save.Parameters.AddWithValue("base", request.Base);
            save.Parameters.AddWithValue("actor", permit.user);
            save.Parameters.AddWithValue("id", request.MessageId);
            save.Parameters.AddWithValue("ciphertext", request.Ciphertext);
            save.Parameters.AddWithValue("iv", request.Iv);
            save.Parameters.AddWithValue("refs", JsonSerializer.Serialize(refs));
            save.Parameters.AddWithValue("digest", digest);
            save.Parameters.AddWithValue("size", request.Ciphertext.Length);
            await save.ExecuteNonQueryAsync(ct);
        }
        await tx.CommitAsync(ct);
        return new(true, true, request.Base, request.MessageId);
    }

    internal async Task<FileAck> PutFile(BoardPrototypeEndpoints.Permit permit, FileSubmission? request, CancellationToken ct)
    {
        if (request is null) throw new HubException("INVALID_FILE");
        var f = SignalRLegacyFileValidation.Validate(request.Id, request.Name, request.MimeType, request.Data);
        await using var c = storage.CreateConnection();
        await c.OpenAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        await RequireWriter(c, tx, ct);
        await routing.RequireWriteAsync(c,tx,permit,ct);
        await using (var create = Command(c, tx, permit, """
            INSERT INTO tas_board_rt02_test.board_heads(workspace,board,revision,bytes)
            VALUES(@w,@b,0,0) ON CONFLICT DO NOTHING
            """)) await create.ExecuteNonQueryAsync(ct);
        await using (var locked = Command(c, tx, permit, """
            SELECT revision FROM tas_board_rt02_test.board_heads WHERE workspace=@w AND board=@b FOR UPDATE
            """)) await locked.ExecuteScalarAsync(ct);

        await RequireBoardWrite(c, tx, permit, ct);

        FileMetadata? previous = null;
        await using (var find = Command(c, tx, permit, """
            SELECT name,mime_type,sha256,data,size,width,height,created_at FROM tas_board_rt02_test.board_files
            WHERE workspace=@w AND board=@b AND id=@id
            """))
        {
            find.Parameters.AddWithValue("id", f.Id);
            await using var row = await find.ExecuteReaderAsync(ct);
            if (await row.ReadAsync(ct))
            {
                if (row.GetString(0) != f.Name || row.GetString(1) != f.MimeType || row.GetString(2) != f.Sha256 ||
                    !CryptographicOperations.FixedTimeEquals(row.GetFieldValue<byte[]>(3), f.Data))
                    throw new HubException("FILE_CONFLICT");
                previous = new(f.Id, row.GetString(0), row.GetString(1), row.GetString(2), row.GetInt32(4),
                    row.GetInt32(5), row.GetInt32(6), row.GetDateTime(7));
            }
        }
        if (previous is not null)
        {
            await tx.CommitAsync(ct);
            return new(true, previous);
        }
        await using (var quota = Command(c, tx, permit, """
            SELECT count(*),coalesce(sum(size),0),coalesce(sum(pixels),0)::bigint FROM tas_board_rt02_test.board_files
            WHERE workspace=@w AND board=@b
            """))
        await using (var row = await quota.ExecuteReaderAsync(ct))
        {
            if (!await row.ReadAsync(ct) || row.GetInt64(0) >= 64 ||
                row.GetInt64(1) + f.Size > 16777216 || row.GetInt64(2) + f.Pixels > 16777216)
                throw new HubException("FILE_QUOTA");
        }
        DateTime created;
        await using (var insert = Command(c, tx, permit, """
            INSERT INTO tas_board_rt02_test.board_files(workspace,board,id,actor,name,mime_type,data,sha256,size,width,height,pixels)
            VALUES(@w,@b,@id,@actor,@name,@mime,@data,@sha,@size,@width,@height,@pixels)
            RETURNING created_at
            """))
        {
            insert.Parameters.AddWithValue("id", f.Id);
            insert.Parameters.AddWithValue("actor", permit.user);
            insert.Parameters.AddWithValue("name", f.Name);
            insert.Parameters.AddWithValue("mime", f.MimeType);
            insert.Parameters.AddWithValue("data", f.Data);
            insert.Parameters.AddWithValue("sha", f.Sha256);
            insert.Parameters.AddWithValue("size", f.Size);
            insert.Parameters.AddWithValue("width", f.Width);
            insert.Parameters.AddWithValue("height", f.Height);
            insert.Parameters.AddWithValue("pixels", f.Pixels);
            created = (DateTime)(await insert.ExecuteScalarAsync(ct) ?? throw new HubException("FILE_WRITE_FAILED"));
        }
        await tx.CommitAsync(ct);
        return new(true, new(f.Id, f.Name, f.MimeType, f.Sha256, f.Size, f.Width, f.Height, created));
    }
}
