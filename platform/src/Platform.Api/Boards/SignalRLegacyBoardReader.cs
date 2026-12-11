using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.SignalR;
using Npgsql;
using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.Boards;

// RT-02 read compatibility slice. The fixture schema is provisioned only by
// tests. No production table, migration, writer or fallback is selected.
internal sealed class SignalRLegacyBoardReader(IConfiguration config, IWebHostEnvironment environment, StaticBoardRoomRouting routing)
{
    public sealed record Frame(string Workspace, string Board, string User, string MessageId,
        int Seq, byte[] Ciphertext, byte[] Iv, string[] FileIds, string? Kind = null);
    public sealed record Page(bool Ok, Frame? Checkpoint, Frame[] Frames, int Head, int Next, bool More);
    public sealed record FileDto(string Id, string Name, string MimeType, byte[] Data, string Sha256,
        int Size, int Width, int Height, DateTime CreatedAt);
    public sealed record FileReply(bool Ok, FileDto File);

    private string Schema => HostedSignalRBoard.Schema(config, environment);

    private NpgsqlCommand Command(NpgsqlConnection c, NpgsqlTransaction tx,
        BoardPrototypeEndpoints.Permit permit, string sql)
    {
        var cmd = new NpgsqlCommand(sql.Replace("tas_board_rt02_test", Schema, StringComparison.Ordinal), c, tx);
        cmd.Parameters.AddWithValue("w", permit.workspace);
        cmd.Parameters.AddWithValue("b", permit.board);
        return cmd;
    }

    private static Frame ReadFrame(NpgsqlDataReader r, BoardPrototypeEndpoints.Permit permit, string? kind = null)
    {
        var refs = JsonSerializer.Deserialize<string[]>(r.GetString(5)) ?? throw new HubException("INVALID_REFERENCES");
        if (refs.Length > 64 || refs.Any(id => !ValidId(id)) ||
            !refs.SequenceEqual(refs.Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal)))
            throw new HubException("INVALID_REFERENCES");
        var data = r.GetFieldValue<byte[]>(3);
        var iv = r.GetFieldValue<byte[]>(4);
        if (data.Length is < 1 || data.Length > (kind == "checkpoint" ? 2097152 : 262144) || iv.Length != 12)
            throw new HubException("INVALID_FRAME");
        return new(permit.workspace, permit.board, r.GetString(0), r.GetString(1), r.GetInt32(2), data, iv, refs, kind);
    }

    private static bool ValidId(string? value) => value is { Length: >= 1 and <= 128 } &&
        Regex.IsMatch(value, @"\A[A-Za-z0-9_-]+\z", RegexOptions.CultureInvariant);

    internal async Task<Page> Replay(BoardPrototypeEndpoints.Permit permit, int after, CancellationToken ct)
    {
        if (after is < 0 or > 10000) throw new HubException("INVALID_CURSOR");
        await using var c = new NpgsqlConnection(StartupConfiguration.GetConnectionString(config));
        await c.OpenAsync(ct);
        await using var tx = await c.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        await routing.RequireWriteAsync(c,tx,permit,ct);
        int head;
        await using (var cmd = Command(c, tx, permit, """
            SELECT revision FROM tas_board_rt02_test.board_heads WHERE workspace=@w AND board=@b
            """)) head = (int?)await cmd.ExecuteScalarAsync(ct) ?? 0;
        if (after > head) throw new HubException("INVALID_CURSOR");
        Frame? checkpoint = null;
        await using (var cmd = Command(c, tx, permit, """
            SELECT actor,message_id,base,ciphertext,iv,file_ids::text FROM tas_board_rt02_test.board_checkpoints
            WHERE workspace=@w AND board=@b AND base>@after
            """))
        {
            cmd.Parameters.AddWithValue("after", after);
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            if (await reader.ReadAsync(ct)) checkpoint = ReadFrame(reader, permit, "checkpoint");
        }
        var cursor = checkpoint?.Seq ?? after;
        if (cursor > head) throw new HubException("INVALID_CHECKPOINT");
        var frames = new List<Frame>();
        await using (var cmd = Command(c, tx, permit, """
            SELECT actor,message_id,seq,ciphertext,iv,file_ids::text FROM tas_board_rt02_test.board_frames
            WHERE workspace=@w AND board=@b AND seq>@after ORDER BY seq LIMIT 8
            """))
        {
            cmd.Parameters.AddWithValue("after", cursor);
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                var frame = ReadFrame(reader, permit);
                if (frame.Seq != cursor + 1 || frame.Seq > head) throw new HubException("INVALID_SEQUENCE");
                frames.Add(frame);
                cursor = frame.Seq;
            }
        }
        if (cursor < head && frames.Count < 8) throw new HubException("INVALID_SEQUENCE");
        await tx.CommitAsync(ct);
        return new(true, checkpoint, frames.ToArray(), head, cursor, cursor < head);
    }

    internal async Task<FileReply> GetFile(BoardPrototypeEndpoints.Permit permit, string id, CancellationToken ct)
    {
        if (!ValidId(id)) throw new HubException("INVALID_FILE_ID");
        await using var c = new NpgsqlConnection(StartupConfiguration.GetConnectionString(config));
        await c.OpenAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        await routing.RequireWriteAsync(c,tx,permit,ct);
        FileDto file;
        await using (var cmd = Command(c, tx, permit, """
            SELECT id,name,mime_type,data,sha256,size,width,height,created_at
            FROM tas_board_rt02_test.board_files WHERE workspace=@w AND board=@b AND id=@id
            """))
        {
            cmd.Parameters.AddWithValue("id", id);
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct)) throw new HubException("FILE_NOT_FOUND");
            file = new(reader.GetString(0), reader.GetString(1), reader.GetString(2),
                reader.GetFieldValue<byte[]>(3), reader.GetString(4), reader.GetInt32(5),
                reader.GetInt32(6), reader.GetInt32(7), reader.GetDateTime(8));
        }
        if (file.Data.Length != file.Size || file.Size is < 1 or > 2097152 ||
            file.MimeType is not ("image/png" or "image/jpeg" or "application/pdf") ||
            !string.Equals(Convert.ToHexString(SHA256.HashData(file.Data)), file.Sha256, StringComparison.OrdinalIgnoreCase))
            throw new HubException("CORRUPT_FILE");
        await tx.CommitAsync(ct);
        return new(true, file);
    }
}
