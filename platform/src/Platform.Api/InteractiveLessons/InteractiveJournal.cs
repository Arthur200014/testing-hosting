using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using Npgsql;
using NpgsqlTypes;
using TestingHosting.Platform.Configuration;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.InteractiveLessons;

// All durable state lives in additive PostgreSQL tables, never in the hub process.
internal sealed class InteractiveJournal(IConfiguration config)
{
    private async Task<NpgsqlConnection> Open(CancellationToken ct)
    {
        var connection = new NpgsqlConnection(StartupConfiguration.GetConnectionString(config));
        try { await connection.OpenAsync(ct); return connection; }
        catch { await connection.DisposeAsync(); throw; }
    }

    internal async Task<Session?> Get(Guid workspace, Guid id, CancellationToken ct)
    {
        await using var c = await Open(ct);
        await using var q = new NpgsqlCommand("""
            SELECT id, material_id, material_version, mode, individual_class_id, group_class_id
            FROM platform."InteractiveSessions" WHERE workspace_id=@w AND id=@s
            """, c);
        q.Parameters.AddWithValue("w", workspace);
        q.Parameters.AddWithValue("s", id);
        await using var reader = await q.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return null;
        return new(reader.GetGuid(0),reader.GetString(1),reader.GetInt32(2),reader.GetString(3),
            reader.IsDBNull(4) ? "group" : "individual", reader.GetGuid(reader.IsDBNull(4) ? 5 : 4));
    }

    internal async Task<Session> Create(Guid workspace, CreateRequest request, CancellationToken ct)
    {
        await using (var c = await Open(ct))
        await using (var q = new NpgsqlCommand("""
            INSERT INTO platform."InteractiveSessions"
                (workspace_id,id,material_id,material_version,mode,individual_class_id,group_class_id)
            VALUES(@w,@s,@material,@version,@mode,@individual,@group)
            ON CONFLICT (workspace_id,id) DO NOTHING
            """, c))
        {
            q.Parameters.AddWithValue("w", workspace);
            q.Parameters.AddWithValue("s", request.RequestId);
            q.Parameters.AddWithValue("material", request.MaterialId);
            q.Parameters.AddWithValue("version", request.MaterialVersion);
            q.Parameters.AddWithValue("mode", request.Mode);
            q.Parameters.AddWithValue("individual", NpgsqlDbType.Uuid, request.ClassKind == "individual" ? (object)request.ClassId : DBNull.Value);
            q.Parameters.AddWithValue("group", NpgsqlDbType.Uuid, request.ClassKind == "group" ? (object)request.ClassId : DBNull.Value);
            await q.ExecuteNonQueryAsync(ct);
        }
        var result = await Get(workspace, request.RequestId, ct);
        if (result != new Session(request.RequestId,request.MaterialId,request.MaterialVersion,request.Mode,request.ClassKind,request.ClassId))
            throw new HubException("OPERATION_CONFLICT");
        return result;
    }

    private static NpgsqlCommand Scoped(NpgsqlConnection c, NpgsqlTransaction tx, Guid workspace, Guid session, string stream, string sql)
    {
        var q = new NpgsqlCommand(sql,c,tx);
        q.Parameters.AddWithValue("w",workspace);
        q.Parameters.AddWithValue("s",session);
        q.Parameters.AddWithValue("stream",stream);
        return q;
    }

    internal async Task<Ack> Append(Guid workspace, Guid session, string stream, Guid actor, Submission request, CancellationToken ct)
    {
        var size = Validate(request);
        await using var c = await Open(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        await using (var q = Scoped(c,tx,workspace,session,stream,"""
            INSERT INTO platform."InteractiveStreams"(workspace_id,session_id,stream) VALUES(@w,@s,@stream)
            ON CONFLICT DO NOTHING
            """)) await q.ExecuteNonQueryAsync(ct);
        int head, bytes;
        await using (var q = Scoped(c,tx,workspace,session,stream,"""
            SELECT revision,bytes FROM platform."InteractiveStreams"
            WHERE workspace_id=@w AND session_id=@s AND stream=@stream FOR UPDATE
            """))
        await using (var reader = await q.ExecuteReaderAsync(ct))
        {
            if (!await reader.ReadAsync(ct)) throw new HubException("ACCESS_DENIED");
            head=reader.GetInt32(0);bytes=reader.GetInt32(1);
        }
        int? prior = null;
        await using (var q = Scoped(c,tx,workspace,session,stream,"""
            SELECT revision,kind=@kind AND target=@target AND value=@value AND base_revision=@base
            FROM platform."InteractiveEvents"
            WHERE workspace_id=@w AND session_id=@s AND stream=@stream AND actor=@actor AND operation_id=@operation
            """))
        {
            Bind(q,actor,request);
            await using var reader = await q.ExecuteReaderAsync(ct);
            if (await reader.ReadAsync(ct))
            {
                if (!reader.GetBoolean(1)) throw new HubException("OPERATION_CONFLICT");
                prior=reader.GetInt32(0);
            }
        }
        if (prior.HasValue) { await tx.CommitAsync(ct); return new(request.OperationId,prior.Value); }
        if (request.BaseRevision != head) throw new HubException("REVISION_CONFLICT");
        if (head >= MaxRevision || bytes + size > MaxStreamBytes) throw new HubException("STREAM_QUOTA");
        var revision = head + 1;
        await using (var q = Scoped(c,tx,workspace,session,stream,"""
            INSERT INTO platform."InteractiveEvents"(workspace_id,session_id,stream,revision,actor,operation_id,kind,target,value,base_revision)
            VALUES(@w,@s,@stream,@revision,@actor,@operation,@kind,@target,@value,@base)
            """))
        {
            Bind(q,actor,request); q.Parameters.AddWithValue("revision",revision);
            await q.ExecuteNonQueryAsync(ct);
        }
        await using (var q = Scoped(c,tx,workspace,session,stream,"""
            UPDATE platform."InteractiveStreams" SET revision=@revision,bytes=bytes+@size
            WHERE workspace_id=@w AND session_id=@s AND stream=@stream
            """))
        {
            q.Parameters.AddWithValue("revision",revision); q.Parameters.AddWithValue("size",size);
            await q.ExecuteNonQueryAsync(ct);
        }
        await tx.CommitAsync(ct);
        return new(request.OperationId,revision);
    }

    private static void Bind(NpgsqlCommand q, Guid actor, Submission request)
    {
        q.Parameters.AddWithValue("actor",actor);
        q.Parameters.AddWithValue("operation",request.OperationId);
        q.Parameters.AddWithValue("kind",request.Kind);
        q.Parameters.AddWithValue("target",request.Target);
        q.Parameters.AddWithValue("value",NpgsqlDbType.Jsonb,request.Value.GetRawText());
        q.Parameters.AddWithValue("base",request.BaseRevision);
    }

    internal async Task<Page> Replay(Guid workspace, Guid session, string stream, int after, CancellationToken ct)
    {
        if (after is < 0 or > MaxRevision) throw new HubException("INVALID_CURSOR");
        await using var c = await Open(ct);
        await using var tx = await c.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead,ct);
        int head;
        await using (var q = Scoped(c,tx,workspace,session,stream,"""
            SELECT revision FROM platform."InteractiveStreams"
            WHERE workspace_id=@w AND session_id=@s AND stream=@stream
            """)) head = (int?)await q.ExecuteScalarAsync(ct) ?? 0;
        if (after > head) throw new HubException("INVALID_CURSOR");
        var events = new List<Frame>();
        await using (var q = Scoped(c,tx,workspace,session,stream,"""
            SELECT operation_id,revision,actor,kind,target,value FROM platform."InteractiveEvents"
            WHERE workspace_id=@w AND session_id=@s AND stream=@stream AND revision>@after
            ORDER BY revision LIMIT 32
            """))
        {
            q.Parameters.AddWithValue("after",after);
            await using var reader = await q.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                using var json = JsonDocument.Parse(reader.GetString(5));
                events.Add(new(reader.GetGuid(0),reader.GetInt32(1),reader.GetGuid(2),reader.GetString(3),reader.GetString(4),json.RootElement.Clone()));
            }
        }
        await tx.CommitAsync(ct);
        var next = events.Count == 0 ? after : events[^1].Revision;
        return new(head,next,next<head,events.ToArray());
    }
}
