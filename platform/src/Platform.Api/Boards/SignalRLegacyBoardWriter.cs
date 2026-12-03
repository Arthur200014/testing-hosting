using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.SignalR;
using Npgsql;
using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.Boards;

// RT-02 compatibility writer. Only the dedicated test fixture schema is used.
// This is NOT a production writer or a bridge to the current Node relay.
internal sealed class SignalRLegacyBoardWriter(IConfiguration config)
{
    public sealed record Submission(string MessageId, byte[] Ciphertext, byte[] Iv, string[]? FileIds);
    public sealed record Ack(bool Ok, int Seq, string MessageId);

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

    private static NpgsqlCommand Command(NpgsqlConnection c, NpgsqlTransaction tx,
        BoardPrototypeEndpoints.Permit permit, string sql)
    {
        var cmd = new NpgsqlCommand(sql, c, tx);
        cmd.Parameters.AddWithValue("w", permit.workspace);
        cmd.Parameters.AddWithValue("b", permit.board);
        return cmd;
    }

    internal async Task<Ack> Append(BoardPrototypeEndpoints.Permit permit, Submission? request, CancellationToken ct)
    {
        if (request is null || !ValidId(request.MessageId) ||
            request.Ciphertext is not { Length: >= 1 and <= 262144 } || request.Iv is not { Length: 12 })
            throw new HubException("INVALID_FRAME");
        var refs = References(request.FileIds);
        var refsJson = JsonSerializer.Serialize(refs);
        var digest = Digest(request.Ciphertext, request.Iv, refs);
        await using var c = new NpgsqlConnection(StartupConfiguration.GetConnectionString(config));
        await c.OpenAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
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
        await tx.CommitAsync(ct);
        return new(true, seq, request.MessageId);
    }
}
