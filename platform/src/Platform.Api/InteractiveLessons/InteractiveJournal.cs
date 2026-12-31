using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using Npgsql;
using NpgsqlTypes;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Studio;
using TestingHosting.Platform.VideoConferencing;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.InteractiveLessons;

// All durable state lives in additive PostgreSQL tables, never in the hub process.
internal sealed class InteractiveJournal(IConfiguration config, TimeProvider? clock = null, IHostEnvironment? environment = null,
    ILessonVideoPreviewLane? videoLane = null)
{
    internal bool StudioAnnotationsEnabled(Guid workspace) => environment is not null &&
        StudioLessonActivationEndpoints.WorkspaceEnabled(environment, config, workspace) &&
        (!environment.IsProduction() || videoLane is not null && videoLane.Allows(workspace) &&
            videoLane.ObservedCabinetOrigin is { } admitted && admitted == LessonVideoPreviewCabinet.ReadOrigin(environment, config));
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

    private static void SessionScope(NpgsqlCommand q, Guid workspace, Guid session)
    {
        q.Parameters.AddWithValue("w",workspace);q.Parameters.AddWithValue("s",session);
    }
    internal async Task<bool> IsParticipant(Guid workspace, Guid session, Guid member, CancellationToken ct)
    {
        await using var c=await Open(ct);
        await using var q=new NpgsqlCommand("""
            SELECT EXISTS(SELECT 1 FROM platform."InteractiveParticipants" WHERE workspace_id=@w AND session_id=@s AND membership_id=@member)
            """,c);
        SessionScope(q,workspace,session);q.Parameters.AddWithValue("member",member);
        return (bool)(await q.ExecuteScalarAsync(ct))!;
    }

    // Membership IDs stay in the trusted server/cabinet; only ordinal and
    // participant count are sent to the isolated material.
    internal async Task<Guid[]> ParticipantRoster(Guid workspace, Guid session, CancellationToken ct)
    {
        await using var c=await Open(ct);
        await using var q=new NpgsqlCommand("""
            SELECT membership_id FROM platform."InteractiveParticipants"
            WHERE workspace_id=@w AND session_id=@s ORDER BY membership_id
            """,c);
        SessionScope(q,workspace,session);
        var members=new List<Guid>();
        await using var reader=await q.ExecuteReaderAsync(ct);
        while(await reader.ReadAsync(ct)) members.Add(reader.GetGuid(0));
        return members.ToArray();
    }

    internal async Task<Session> Create(Guid workspace, CreateRequest request, Guid[] members, CancellationToken ct,
        RestrictedTeacherClassWrite.Scope? writeScope = null, StudioLaunchBinding? studio = null)
    {
        if(StudioLiveSessionStore.IsNamespace(request.MaterialId)!=(studio is not null) || studio is not null&&
            (writeScope is null || writeScope.Workspace!=workspace || writeScope.Member!=studio.CreatorMembership ||
             (writeScope.WorkspaceRole=="owner")!=studio.Owner || writeScope.ClassId!=request.ClassId || writeScope.ClassKind!=request.ClassKind))
            throw new HubException("ACCESS_DENIED");
        await using var c=await Open(ct);
        await using var tx=await c.BeginTransactionAsync(ct);
        int inserted;
        await using (var q = new NpgsqlCommand("""
            INSERT INTO platform."InteractiveSessions"
                (workspace_id,id,material_id,material_version,mode,individual_class_id,group_class_id)
            VALUES(@w,@s,@material,@version,@mode,@individual,@group)
            ON CONFLICT (workspace_id,id) DO NOTHING
            """, c,tx))
        {
            SessionScope(q,workspace,request.RequestId);
            q.Parameters.AddWithValue("material", request.MaterialId);
            q.Parameters.AddWithValue("version", request.MaterialVersion);
            q.Parameters.AddWithValue("mode", request.Mode);
            q.Parameters.AddWithValue("individual", NpgsqlDbType.Uuid, request.ClassKind == "individual" ? (object)request.ClassId : DBNull.Value);
            q.Parameters.AddWithValue("group", NpgsqlDbType.Uuid, request.ClassKind == "group" ? (object)request.ClassId : DBNull.Value);
            inserted=await q.ExecuteNonQueryAsync(ct);
        }
        if(writeScope is not null)
        {
            await RestrictedTeacherClassWrite.RequireAsync(c,tx,writeScope,clock??TimeProvider.System,ct);
            await RestrictedTeacherClassWrite.RequireParticipantsAsync(c,tx,writeScope,members,ct);
        }
        var expected=new Session(request.RequestId,request.MaterialId,request.MaterialVersion,request.Mode,request.ClassKind,request.ClassId);
        if(inserted==1)
        {
            await using var q=new NpgsqlCommand("""
                INSERT INTO platform."InteractiveParticipants" (workspace_id,session_id,membership_id,student_id)
                SELECT @w,@s,m."Id",m."StudentId" FROM platform."WorkspaceStudentMemberships" m
                WHERE m."WorkspaceId"=@w AND m."Id"=ANY(@members::uuid[])
                """,c,tx);
            SessionScope(q,workspace,request.RequestId);q.Parameters.AddWithValue("members",members);
            if(await q.ExecuteNonQueryAsync(ct)!=members.Length)throw new HubException("OPERATION_CONFLICT");
        }
        else
        {
            if(studio is not null)
            {
                var previous=await StudioLiveSessionStore.Read(c,tx,workspace,request.RequestId,ct);
                if(previous is null || !studio.Owner && previous.CreatorMembership!=studio.CreatorMembership)
                    throw new HubException("ACCESS_DENIED");
            }
            await using(var q=new NpgsqlCommand("""
                SELECT id,material_id,material_version,mode,individual_class_id,group_class_id
                FROM platform."InteractiveSessions" WHERE workspace_id=@w AND id=@s FOR UPDATE
                """,c,tx))
            {
                SessionScope(q,workspace,request.RequestId);
                await using var reader=await q.ExecuteReaderAsync(ct);
                if(!await reader.ReadAsync(ct))throw new HubException("OPERATION_CONFLICT");
                var existing=new Session(reader.GetGuid(0),reader.GetString(1),reader.GetInt32(2),reader.GetString(3),
                    reader.IsDBNull(4)?"group":"individual",reader.GetGuid(reader.IsDBNull(4)?5:4));
                if(existing!=expected)throw new HubException("OPERATION_CONFLICT");
            }
            await using(var q=new NpgsqlCommand("""
                SELECT membership_id FROM platform."InteractiveParticipants" WHERE workspace_id=@w AND session_id=@s
                """,c,tx))
            {
                SessionScope(q,workspace,request.RequestId);
                var actual=new List<Guid>();await using var reader=await q.ExecuteReaderAsync(ct);
                while(await reader.ReadAsync(ct))actual.Add(reader.GetGuid(0));
                if(!actual.Order().SequenceEqual(members.Order()))throw new HubException("OPERATION_CONFLICT");
            }
        }
        if(studio is not null)
            await StudioLiveSessionStore.Bind(c,tx,workspace,expected,members,studio,inserted==1,
                (clock??TimeProvider.System).GetUtcNow(),ct);
        await tx.CommitAsync(ct);
        return expected;
    }

    internal async Task<StudioSessionBinding?> GetStudioBinding(Guid workspace, Guid session, CancellationToken ct)
    {
        await using var c=await Open(ct);
        return await StudioLiveSessionStore.Read(c,null,workspace,session,ct);
    }

    internal async Task<DateTimeOffset> EndStudio(Guid session, RestrictedTeacherClassWrite.Scope scope, CancellationToken ct)
    {
        await using var c=await Open(ct);
        await using var tx=await c.BeginTransactionAsync(ct);
        var endedAt=await StudioLiveSessionStore.End(c,tx,session,scope,clock??TimeProvider.System,ct);
        await tx.CommitAsync(ct);
        return endedAt;
    }

    internal async Task<StudioSessionSummary[]> ListStudio(Guid workspace,string role,Guid member,bool owner,
        Guid[] individual,Guid[] groups,CancellationToken ct)
    {
        await using var c=await Open(ct);
        return await StudioLiveSessionStore.List(c,workspace,role,member,owner,individual,groups,ct);
    }

    internal async Task<Session[]> List(Guid workspace, Guid classId, string kind, Guid? member, CancellationToken ct)
    {
        await using var c=await Open(ct);
        await using var q=new NpgsqlCommand("""
            SELECT s.id,s.material_id,s.material_version,s.mode,s.individual_class_id,s.group_class_id
            FROM platform."InteractiveSessions" s
            WHERE s.workspace_id=@w AND s.material_id NOT LIKE 'studio:%' AND
                ((@kind='individual' AND s.individual_class_id=@class) OR (@kind='group' AND s.group_class_id=@class))
                AND (@member IS NULL OR EXISTS (SELECT 1 FROM platform."InteractiveParticipants" p
                    WHERE p.workspace_id=s.workspace_id AND p.session_id=s.id AND p.membership_id=@member))
            ORDER BY s.created_at DESC,s.id DESC LIMIT 100
            """,c);
        q.Parameters.AddWithValue("w",workspace);q.Parameters.AddWithValue("class",classId);q.Parameters.AddWithValue("kind",kind);
        q.Parameters.AddWithValue("member",NpgsqlDbType.Uuid,(object?)member??DBNull.Value);
        var results=new List<Session>();
        await using var reader=await q.ExecuteReaderAsync(ct);
        while(await reader.ReadAsync(ct))results.Add(new(reader.GetGuid(0),reader.GetString(1),reader.GetInt32(2),reader.GetString(3),
            reader.IsDBNull(4)?"group":"individual",reader.GetGuid(reader.IsDBNull(4)?5:4)));
        return results.ToArray();
    }

    internal async Task<FormulaRoundResults.Result[]> FormulaResults(Guid workspace, Session session, Guid? viewer, CancellationToken ct)
    {
        var roster=await ParticipantRoster(workspace,session.Id,ct);
        // The formula UI supports at most two seats; bound read size even if
        // older API clients created a larger assignment.
        if(roster.Length is <1 or >2)return [];
        var streams=roster.Select(x=>"student/"+x.ToString("N")).Append("shared").ToArray();
        if(session.Mode=="personal"&&viewer.HasValue)streams=["student/"+viewer.Value.ToString("N")];
        await using var c=await Open(ct);
        await using var q=new NpgsqlCommand("""
            SELECT stream,revision,target,value::text FROM platform."InteractiveEventHistory"
            WHERE workspace_id=@w AND session_id=@s AND stream=ANY(@streams)
            AND kind='object' AND (target='planimetry:game' OR target='planimetry:game-public' OR target LIKE 'planimetry:attempt:%')
            ORDER BY stream,revision
            """,c);
        SessionScope(q,workspace,session.Id);q.Parameters.AddWithValue("streams",streams);
        var entries=new List<FormulaRoundResults.Entry>();
        await using var reader=await q.ExecuteReaderAsync(ct);
        while(await reader.ReadAsync(ct))
        {
            using var value=JsonDocument.Parse(reader.GetString(3));
            entries.Add(new(reader.GetString(0),reader.GetInt32(1),reader.GetString(2),value.RootElement.Clone()));
        }
        return FormulaRoundResults.Project(entries,roster,session.Mode=="personal",viewer);
    }

    internal sealed record PracticeRow(Guid SessionId, DateTime SessionCreatedAt, string Mode,
        Guid RoundId, Guid MembershipId, int AttemptCount, int AnsweredCount, int CorrectCount, int CompletedCount, int Percent);
    internal sealed record PracticeFeed(bool Enabled, bool Truncated, PracticeRow[] Rows);
    private sealed record PracticeSession(Guid Id, string Mode, DateTime CreatedAt, Guid[] Roster);

    // Reuse the same durable projection as the library. A read-only feed, not
    // a second score writer. The date is session creation, not round completion:
    // existing journal events intentionally have no wall-clock timestamp.
    internal async Task<PracticeFeed> PracticeHistory(Guid workspace, Guid[] individual, Guid[] groups, CancellationToken ct)
    {
        const int limit=50;
        if(workspace==Guid.Empty||(individual.Length==0&&groups.Length==0))return new(true,false,[]);
        await using var c=await Open(ct);
        var sessions=new List<PracticeSession>();
        await using(var q=new NpgsqlCommand("""
            SELECT s.id,s.mode,s.created_at,ARRAY(SELECT p.membership_id
                FROM platform."InteractiveParticipants" p WHERE p.workspace_id=s.workspace_id
                AND p.session_id=s.id ORDER BY p.membership_id)
            FROM platform."InteractiveSessions" s
            WHERE s.workspace_id=@w AND s.material_id='ege-task17-planimetry-kitchen-v1'
              AND (s.individual_class_id=ANY(@individual) OR s.group_class_id=ANY(@groups))
              AND EXISTS(SELECT 1 FROM platform."InteractiveEventHistory" e
                WHERE e.workspace_id=s.workspace_id AND e.session_id=s.id AND e.kind='object'
                AND e.target IN ('planimetry:game','planimetry:game-public') AND e.value->'finished'='true'::jsonb)
            ORDER BY s.created_at DESC,s.id DESC LIMIT 51
            """,c))
        {
            q.Parameters.AddWithValue("w",workspace);q.Parameters.AddWithValue("individual",individual);q.Parameters.AddWithValue("groups",groups);
            await using var reader=await q.ExecuteReaderAsync(ct);
            while(await reader.ReadAsync(ct))sessions.Add(new(reader.GetGuid(0),reader.GetString(1),reader.GetDateTime(2),reader.GetFieldValue<Guid[]>(3)));
        }
        var truncated=sessions.Count>limit;
        sessions=sessions.Take(limit).Where(x=>x.Roster.Length is >=1 and <=2).ToList();
        if(sessions.Count==0)return new(true,truncated,[]);
        var bySession=sessions.ToDictionary(x=>x.Id);
        var rows=new List<PracticeRow>();
        var entries=new List<FormulaRoundResults.Entry>();
        Guid? current=null;
        void Flush()
        {
            if(current is not Guid id)return;
            var session=bySession[id];
            foreach(var r in FormulaRoundResults.Project(entries,session.Roster,session.Mode=="personal",null))
                rows.Add(new(id,session.CreatedAt,session.Mode,r.RoundId,r.MembershipId,r.AttemptCount,r.AnsweredCount,r.CorrectCount,r.CompletedCount,r.Percent));
            entries.Clear();
        }
        await using(var q=new NpgsqlCommand("""
            SELECT session_id,stream,revision,target,value::text FROM platform."InteractiveEventHistory"
            WHERE workspace_id=@w AND session_id=ANY(@ids) AND kind='object'
              AND (target='planimetry:game' OR target='planimetry:game-public' OR target LIKE 'planimetry:attempt:%')
            ORDER BY session_id,stream,revision
            """,c))
        {
            q.Parameters.AddWithValue("w",workspace);q.Parameters.AddWithValue("ids",sessions.Select(x=>x.Id).ToArray());
            await using var reader=await q.ExecuteReaderAsync(ct);
            while(await reader.ReadAsync(ct))
            {
                var id=reader.GetGuid(0);if(current!=id){Flush();current=id;}
                using var value=JsonDocument.Parse(reader.GetString(4));
                entries.Add(new(reader.GetString(1),reader.GetInt32(2),reader.GetString(3),value.RootElement.Clone()));
            }
            Flush();
        }
        return new(true,truncated,rows.OrderByDescending(x=>x.SessionCreatedAt).ThenBy(x=>x.SessionId).ThenBy(x=>x.RoundId).ThenBy(x=>x.MembershipId).ToArray());
    }

    private static NpgsqlCommand Scoped(NpgsqlConnection c, NpgsqlTransaction tx, Guid workspace, Guid session, string stream, string sql)
    {
        var q = new NpgsqlCommand(sql,c,tx);
        q.Parameters.AddWithValue("w",workspace);
        q.Parameters.AddWithValue("s",session);
        q.Parameters.AddWithValue("stream",stream);
        return q;
    }

    internal async Task<Ack> Append(Guid workspace, Guid session, string stream, Guid actor, Submission request, CancellationToken ct, int attemptSlot=0, bool formulaState=false,
        RestrictedTeacherClassWrite.Scope? writeScope = null, RestrictedStudentClassWrite.Scope? studentScope = null,
        StudioSessionWriteScope? studioScope = null)
    {
        if(studioScope is not null && (studioScope.Teacher
            ? writeScope is null || writeScope.Member!=actor || writeScope.Workspace!=workspace ||
              (writeScope.WorkspaceRole=="owner")!=studioScope.Owner
            : studentScope is null || studentScope.Identity.Member!=actor || studentScope.Identity.Workspace!=workspace ||
              studentScope.SessionId!=session)) throw new HubException("ACCESS_DENIED");
        var size = Validate(request);
        await using var c = await Open(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        await using (var q = Scoped(c,tx,workspace,session,stream,"""
            INSERT INTO platform."InteractiveStreams"(workspace_id,session_id,stream) VALUES(@w,@s,@stream)
            ON CONFLICT DO NOTHING
            """)) await q.ExecuteNonQueryAsync(ct);
        int head, bytes, archivedThrough;
        await using (var q = Scoped(c,tx,workspace,session,stream,"""
            SELECT revision,bytes,archived_through FROM platform."InteractiveStreams"
            WHERE workspace_id=@w AND session_id=@s AND stream=@stream FOR UPDATE
            """))
        await using (var reader = await q.ExecuteReaderAsync(ct))
        {
            if (!await reader.ReadAsync(ct)) throw new HubException("ACCESS_DENIED");
            head=reader.GetInt32(0);bytes=reader.GetInt32(1);archivedThrough=reader.GetInt32(2);
        }
        if(writeScope is not null)
            await RestrictedTeacherClassWrite.RequireAsync(c,tx,writeScope,clock??TimeProvider.System,ct);
        if(studentScope is not null)
            await RestrictedStudentClassWrite.RequireAsync(c,tx,studentScope,clock??TimeProvider.System,ct);
        if(studioScope is not null)
        {
            if(request.Kind=="ink" && request.Target.StartsWith(StudioAnnotationSurface.Prefix,StringComparison.Ordinal))
            {
                // Scheduled ink is narrower than an ordinary standalone Studio stream.
                // Lock the scheduled lesson/participant after identity and class, before
                // the binding lock (same order as activation). Closed/removed roster fails
                // even for duplicate receipts; no journal write survives the transaction.
                if(!StudioAnnotationsEnabled(workspace)) throw new HubException("ACCESS_DENIED");
                await StudioLiveSessionStore.RequireScheduledAnnotationWriter(c,tx,workspace,session,actor,
                    studioScope.Teacher,studentScope?.Identity.Actor,ct);
            }
            await StudioLiveSessionStore.RequireWriter(c,tx,workspace,session,actor,studioScope,ct);
        }
        int? prior = null;
        await using (var q = Scoped(c,tx,workspace,session,stream,"""
            SELECT revision,kind=@kind AND target=@target AND value=@value AND base_revision=@base
            FROM platform."InteractiveEventHistory"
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
        if(formulaState)await CheckFormulaState(c,tx,workspace,session,stream,request,ct);
        if(attemptSlot>0)
            await CheckKitchenAttempt(c,tx,workspace,session,stream,request,attemptSlot,ct);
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
        // Under the same stream lock, move an immutable prefix out of the
        // hot journal. The union view retains exact replay and idempotency.
        if(revision-archivedThrough>=1024)
        {
            var through=revision-512;
            await using var archive=Scoped(c,tx,workspace,session,stream,"""
                WITH moved AS (
                    DELETE FROM platform."InteractiveEvents"
                    WHERE workspace_id=@w AND session_id=@s AND stream=@stream AND revision<=@through
                    RETURNING *
                )
                INSERT INTO platform."InteractiveEventArchive" SELECT * FROM moved
                """);
            archive.Parameters.AddWithValue("through",through);
            if(await archive.ExecuteNonQueryAsync(ct)!=through-archivedThrough)
                throw new InvalidOperationException("Interactive archive prefix mismatch");
            await using var mark=Scoped(c,tx,workspace,session,stream,"""
                UPDATE platform."InteractiveStreams" SET archived_through=@through
                WHERE workspace_id=@w AND session_id=@s AND stream=@stream
                """);
            mark.Parameters.AddWithValue("through",through);await mark.ExecuteNonQueryAsync(ct);
        }
        await tx.CommitAsync(ct);
        return new(request.OperationId,revision);
    }

    private static bool IntField(JsonElement value,string key,out int number)
    {
        number=0;
        return value.TryGetProperty(key,out var field)&&field.ValueKind==JsonValueKind.Number&&field.TryGetInt32(out number);
    }

    private static async Task CheckFormulaState(NpgsqlConnection c,NpgsqlTransaction tx,Guid workspace,Guid session,
        string stream,Submission request,CancellationToken ct)
    {
        // EGA/17/formula.html, ege-task17-planimetry-kitchen-v1. IDs 0–97 are unchanged.
        const int lastFormulaCardId=163;
        var v=request.Value;
        if(!v.TryGetProperty("roundId",out var id)||id.ValueKind!=JsonValueKind.String||
            !Guid.TryParseExact(id.GetString(),"D",out var round)||round==Guid.Empty||
            !v.TryGetProperty("cardId",out var card)||!v.TryGetProperty("selected",out var selected)||
            !v.TryGetProperty("order",out var order)||order.ValueKind!=JsonValueKind.Array)
            throw new HubException("INVALID_EVENT");
        bool finished=false;
        if(v.TryGetProperty("finished",out var f))
        {
            if(f.ValueKind is not (JsonValueKind.True or JsonValueKind.False))throw new HubException("INVALID_EVENT");
            finished=f.GetBoolean();
        }
        var values=new List<int>();
        foreach(var item in order.EnumerateArray())
        {
            if(item.ValueKind!=JsonValueKind.Number||!item.TryGetInt32(out var n)||n is <0 or >3)throw new HubException("INVALID_EVENT");
            values.Add(n);
        }
        if(card.ValueKind==JsonValueKind.Null)
        {
            if(values.Count!=0||selected.ValueKind!=JsonValueKind.Null)throw new HubException("INVALID_EVENT");
        }
        else if(finished||!IntField(v,"cardId",out var cardNumber)||cardNumber is <0 or >lastFormulaCardId||values.Count!=4||values.Distinct().Count()!=4||
            selected.ValueKind!=JsonValueKind.Null&&(!IntField(v,"selected",out var answer)||answer is <0 or >3))
            throw new HubException("INVALID_EVENT");
        if(!finished)
        {
            await using var q=Scoped(c,tx,workspace,session,stream,"""
                SELECT EXISTS(SELECT 1 FROM platform."InteractiveEventHistory"
                WHERE workspace_id=@w AND session_id=@s AND stream=@stream AND target=@target
                AND value->>'roundId'=@round AND value->>'finished'='true')
                """);
            q.Parameters.AddWithValue("target",request.Target);q.Parameters.AddWithValue("round",round.ToString("D"));
            if((bool)(await q.ExecuteScalarAsync(ct))!)throw new HubException("INVALID_EVENT");
        }
        if(request.Target!="planimetry:game-public")return;
        if(!IntField(v,"nonce",out var nonce)||nonce is <1 or >100000||!IntField(v,"turn",out var turn)||turn is <1 or >2)
            throw new HubException("INVALID_EVENT");
        // A public turn's option ordering/card/seat is immutable; only its
        // open/close state or progress may change. A final marker cannot
        // rewind the turn sequence. The score uses the original ordering.
        await using(var q=Scoped(c,tx,workspace,session,stream,"""
            SELECT value::text FROM platform."InteractiveEventHistory"
            WHERE workspace_id=@w AND session_id=@s AND stream=@stream AND target=@target
            AND value->>'roundId'=@round AND jsonb_typeof(value->'cardId')='number'
            ORDER BY revision DESC LIMIT 1
            """))
        {
            q.Parameters.AddWithValue("target",request.Target);q.Parameters.AddWithValue("round",round.ToString("D"));
            if(await q.ExecuteScalarAsync(ct) is string previous)
            {
                using var old=JsonDocument.Parse(previous);var p=old.RootElement;
                if(IntField(p,"nonce",out var oldNonce))
                {
                    if(oldNonce>nonce)throw new HubException("INVALID_EVENT");
                    if(oldNonce==nonce&&card.ValueKind!=JsonValueKind.Null)
                    {
                        if(!IntField(p,"cardId",out var oldCard)||oldCard!=card.GetInt32()||
                            !IntField(p,"turn",out var oldTurn)||oldTurn!=turn||!p.TryGetProperty("order",out var oldOrder)||
                            oldOrder.ValueKind!=JsonValueKind.Array||oldOrder.GetArrayLength()!=values.Count||
                            oldOrder.EnumerateArray().Where((x,i)=>x.ValueKind!=JsonValueKind.Number||
                                !x.TryGetInt32(out var oldValue)||oldValue!=values[i]).Any())
                            throw new HubException("INVALID_EVENT");
                    }
                }
            }
        }
    }

    private static async Task CheckKitchenAttempt(NpgsqlConnection c,NpgsqlTransaction tx,Guid workspace,Guid session,
        string stream,Submission request,int slot,CancellationToken ct)
    {
        var value=request.Value;
        if(!value.TryGetProperty("roundId",out var round)||round.ValueKind!=JsonValueKind.String||
            !Guid.TryParseExact(round.GetString(),"D",out var roundId)||roundId==Guid.Empty||
            !IntField(value,"nonce",out var nonce)||nonce is <1 or >100000||
            !IntField(value,"cardId",out var card)||card<0||
            !IntField(value,"selected",out var selected)||selected is <0 or >3||
            request.Target!="planimetry:attempt:"+roundId.ToString("D")+":"+nonce)
            throw new HubException("INVALID_EVENT");
        // The private stream is already locked. A shared head lock serializes
        // validation against teacher progression. Shared writes never lock a
        // private stream, so there is no reverse lock ordering.
        await using(var q=Scoped(c,tx,workspace,session,"shared","""
            SELECT revision FROM platform."InteractiveStreams"
            WHERE workspace_id=@w AND session_id=@s AND stream=@stream FOR UPDATE
            """))
            if(await q.ExecuteScalarAsync(ct) is null)throw new HubException("INVALID_EVENT");
        string? publicGame;
        await using(var q=Scoped(c,tx,workspace,session,"shared","""
            SELECT value::text FROM platform."InteractiveEventHistory"
            WHERE workspace_id=@w AND session_id=@s AND stream=@stream AND kind='object' AND target='planimetry:game-public'
            ORDER BY revision DESC LIMIT 1
            """))publicGame=(string?)await q.ExecuteScalarAsync(ct);
        if(publicGame is null)throw new HubException("INVALID_EVENT");
        using var doc=JsonDocument.Parse(publicGame);
        var game=doc.RootElement;
        if(!game.TryGetProperty("roundId",out var activeRound)||activeRound.ValueKind!=JsonValueKind.String||
            activeRound.GetString()!=roundId.ToString("D")||
            !IntField(game,"nonce",out var activeNonce)||activeNonce!=nonce||
            !IntField(game,"cardId",out var activeCard)||activeCard!=card||
            !IntField(game,"turn",out var activeSlot)||activeSlot!=slot||
            !game.TryGetProperty("open",out var open)||open.ValueKind!=JsonValueKind.True)
            throw new HubException("INVALID_EVENT");
        await using(var q=Scoped(c,tx,workspace,session,stream,"""
            SELECT EXISTS(SELECT 1 FROM platform."InteractiveEventHistory"
                WHERE workspace_id=@w AND session_id=@s AND stream=@stream AND target=@target)
            """))
        {
            q.Parameters.AddWithValue("target",request.Target);
            if((bool)(await q.ExecuteScalarAsync(ct))!)throw new HubException("OPERATION_CONFLICT");
        }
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

    // Lossless, bounded prefix checkpoint. It deliberately retains every
    // original event/receipt until material-specific projection and archival
    // compaction have been validated. Never accept a client-generated state.
    internal async Task<Checkpoint?> GetCheckpoint(Guid workspace,Guid session,string stream,CancellationToken ct)
    {
        const int maxFrames=512, maxBytes=1024*1024;
        var jsonOptions=new JsonSerializerOptions(JsonSerializerDefaults.Web);
        await using var c=await Open(ct);
        await using var tx=await c.BeginTransactionAsync(ct);
        int head;
        await using(var q=Scoped(c,tx,workspace,session,stream,"""
            SELECT revision FROM platform."InteractiveStreams"
            WHERE workspace_id=@w AND session_id=@s AND stream=@stream FOR UPDATE
            """))head=(int?)await q.ExecuteScalarAsync(ct)??0;
        if(head<16){await tx.CommitAsync(ct);return null;}
        var target=Math.Min(head,maxFrames);
        Checkpoint? saved=null;
        bool saturated=false;
        await using(var q=Scoped(c,tx,workspace,session,stream,"""
            SELECT revision,frames,saturated FROM platform."InteractiveCheckpoints"
            WHERE workspace_id=@w AND session_id=@s AND stream=@stream
            """))
        await using(var reader=await q.ExecuteReaderAsync(ct))
        {
            if(await reader.ReadAsync(ct))
            {
                saved=new(reader.GetInt32(0),JsonSerializer.Deserialize<Frame[]>(reader.GetString(1),jsonOptions)!);
                saturated=reader.GetBoolean(2);
            }
        }
        if(saved is not null&&(saturated||saved.Revision>=target||target-saved.Revision<32))
        {await tx.CommitAsync(ct);return saved;}
        var frames=new List<Frame>();var bytes=2;
        await using(var q=Scoped(c,tx,workspace,session,stream,"""
            SELECT operation_id,revision,actor,kind,target,value FROM platform."InteractiveEventHistory"
            WHERE workspace_id=@w AND session_id=@s AND stream=@stream AND revision<=@target
            ORDER BY revision
            """))
        {
            q.Parameters.AddWithValue("target",target);
            await using var reader=await q.ExecuteReaderAsync(ct);
            while(await reader.ReadAsync(ct))
            {
                using var json=JsonDocument.Parse(reader.GetString(5));
                var frame=new Frame(reader.GetGuid(0),reader.GetInt32(1),reader.GetGuid(2),reader.GetString(3),reader.GetString(4),json.RootElement.Clone());
                var cost=JsonSerializer.SerializeToUtf8Bytes(frame,jsonOptions).Length+1;
                if(bytes+cost>maxBytes){saturated=true;break;}
                if(frame.Revision!=frames.Count+1)throw new HubException("INVALID_CURSOR");
                bytes+=cost;frames.Add(frame);
            }
        }
        if(frames.Count==0){await tx.CommitAsync(ct);return null;}
        var checkpoint=new Checkpoint(frames[^1].Revision,frames.ToArray());
        await using(var q=Scoped(c,tx,workspace,session,stream,"""
            INSERT INTO platform."InteractiveCheckpoints"(workspace_id,session_id,stream,revision,frames,saturated)
            VALUES(@w,@s,@stream,@revision,@frames,@saturated)
            ON CONFLICT(workspace_id,session_id,stream) DO UPDATE
            SET revision=EXCLUDED.revision,frames=EXCLUDED.frames,saturated=EXCLUDED.saturated
            """))
        {
            q.Parameters.AddWithValue("revision",checkpoint.Revision);
            q.Parameters.AddWithValue("frames",NpgsqlDbType.Jsonb,JsonSerializer.Serialize(checkpoint.Events,jsonOptions));
            q.Parameters.AddWithValue("saturated",saturated);
            await q.ExecuteNonQueryAsync(ct);
        }
        await tx.CommitAsync(ct);
        return checkpoint;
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
            SELECT operation_id,revision,actor,kind,target,value FROM platform."InteractiveEventHistory"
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
