using Microsoft.AspNetCore.SignalR;
using Npgsql;
using NpgsqlTypes;
using TestingHosting.Platform.IdentityAccess;

namespace TestingHosting.Platform.VideoConferencing;

// Synthetic lifecycle foundation only. Production has no constructor/route or
// DI registration for this class. The database CHECK prevents a fixture row
// from being mistaken for a real capture. No local or remote media is stored.
internal sealed class RecordingConsentStore(NpgsqlDataSource data,TimeProvider clock)
{
    internal sealed record Row(Guid Workspace,Guid Id,Guid LessonId,Guid CallSessionId,int Generation,int ClassKind,
        Guid ClassId,string Binding,string Roster,Guid InitiatorMember,Guid InitiatorUser,string State,int Revision,
        DateTimeOffset ConsentUntil,DateTimeOffset RetainUntil,Guid? StartOperation,DateTimeOffset? RecordingUntil)
    {
        internal RecordingConsentActor Initiator=>new(Workspace,InitiatorMember,InitiatorUser,VideoParticipantRole.Teacher);
        internal RecordingCommand? Command()=>StartOperation.HasValue&&RecordingUntil.HasValue?
            new(Workspace,Id,CallSessionId,Generation,Binding,Roster,StartOperation.Value,RecordingUntil.Value):null;
        internal bool Matches(RecordingConsentRoom room)=>RecordingConsentProtocol.ValidRoom(room)&&room.Scope.WorkspaceId==Workspace&&
            room.Scope.LessonId==LessonId&&room.CallSessionId==CallSessionId&&room.Generation==Generation&&
            (int)room.Scope.ClassKind==ClassKind&&room.Scope.ClassId==ClassId&&room.BindingSha256==Binding&&
            RecordingConsentProtocol.Roster(room)==Roster;
    }
    internal sealed record Change(Row Row,bool Applied);
    private DateTimeOffset Now() => new(clock.GetUtcNow().UtcTicks / 10 * 10, TimeSpan.Zero);
    private static NpgsqlCommand Q(NpgsqlConnection c,NpgsqlTransaction tx,Guid w,string sql)
    {var q=new NpgsqlCommand(sql,c,tx);q.Parameters.AddWithValue("w",w);return q;}
    private static async Task Lock(NpgsqlConnection c,NpgsqlTransaction tx,Guid workspace,CancellationToken ct)
    {
        // Same order as current teacher/roster mutations, then independent
        // bounded consent ledger. Never hold these locks over provider I/O.
        await using(var edit=new NpgsqlCommand("SELECT pg_advisory_xact_lock(8175201964312)",c,tx))await edit.ExecuteNonQueryAsync(ct);
        await using var q=new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended(@key,0))",c,tx);
        q.Parameters.AddWithValue("key","recording-consent:"+workspace.ToString("N"));await q.ExecuteNonQueryAsync(ct);
    }
    private static async Task<Row?> ReadRow(NpgsqlConnection c,NpgsqlTransaction tx,Guid w,Guid id,CancellationToken ct)
    {
        await using var q=Q(c,tx,w,"""
            SELECT id,lesson_id,call_session_id,generation,class_kind,class_id,binding_sha256,roster_sha256,
              initiator_member_id,initiator_user_id,state,revision,consent_until,retain_until,start_operation_id,recording_until
            FROM platform."RecordingConsentSessions" WHERE workspace_id=@w AND id=@id AND fixture_only FOR UPDATE
            """);
        q.Parameters.AddWithValue("id",id);await using var r=await q.ExecuteReaderAsync(ct);
        if(!await r.ReadAsync(ct))return null;
        return new(w,r.GetGuid(0),r.GetGuid(1),r.GetGuid(2),r.GetInt32(3),r.GetInt32(4),r.GetGuid(5),r.GetString(6),r.GetString(7),
            r.GetGuid(8),r.GetGuid(9),r.GetString(10),r.GetInt32(11),r.GetFieldValue<DateTimeOffset>(12),r.GetFieldValue<DateTimeOffset>(13),
            r.IsDBNull(14)?null:r.GetGuid(14),r.IsDBNull(15)?null:r.GetFieldValue<DateTimeOffset>(15));
    }
    private static async Task<string?> Consent(NpgsqlConnection c,NpgsqlTransaction tx,Row row,RecordingConsentActor actor,CancellationToken ct)
    {
        if(!RecordingConsentProtocol.ValidActor(actor)||actor.WorkspaceId!=row.Workspace)return null;
        await using var q=Q(c,tx,row.Workspace,"""
            SELECT consent FROM platform."RecordingConsentParticipants" WHERE workspace_id=@w AND session_id=@id
              AND member_id=@member AND user_id=@user AND role=@role
            """);
        BindActor(q,actor);q.Parameters.AddWithValue("id",row.Id);return await q.ExecuteScalarAsync(ct) as string;
    }
    private static void BindActor(NpgsqlCommand q,RecordingConsentActor actor)
    {q.Parameters.AddWithValue("member",actor.MemberId);q.Parameters.AddWithValue("user",actor.UserId);q.Parameters.AddWithValue("role",(int)actor.Role);}
    private static async Task<(int Total,int Accepted)> Counts(NpgsqlConnection c,NpgsqlTransaction tx,Row row,CancellationToken ct)
    {
        await using var q=Q(c,tx,row.Workspace,"""
            SELECT count(*)::int,(count(*) FILTER(WHERE consent='accepted'))::int FROM platform."RecordingConsentParticipants"
            WHERE workspace_id=@w AND session_id=@id
            """);
        q.Parameters.AddWithValue("id",row.Id);await using var r=await q.ExecuteReaderAsync(ct);
        if(!await r.ReadAsync(ct))throw new InvalidOperationException("Consent roster missing.");return(r.GetInt32(0),r.GetInt32(1));
    }
    private static async Task<bool> ActiveActor(NpgsqlConnection c,NpgsqlTransaction tx,RecordingConsentActor actor,CancellationToken ct)
    {
        if(!RecordingConsentProtocol.ValidActor(actor))return false;
        if(actor.Role==VideoParticipantRole.Teacher)
        {
            await using var r=Q(c,tx,actor.WorkspaceId,"""
                SELECT "Role" FROM platform."WorkspaceMemberships" WHERE "WorkspaceId"=@w AND "Id"=@member AND "TeacherUserId"=@user
                """);BindActor(r,actor);var role=await r.ExecuteScalarAsync(ct) as string;
            if(role is not ("teacher" or "owner"))return false;
            try{await RealtimeWriteIdentity.RequireTeacherRowsAsync(c,tx,new(actor.WorkspaceId,actor.MemberId,
                actor.UserId,"teacher",role,"",null,long.MaxValue),ct);return true;}
            catch(HubException e) when(e.Message=="ACCESS_DENIED"){return false;}
        }
        await using var q=Q(c,tx,actor.WorkspaceId,"""
            SELECT 1 FROM platform."WorkspaceStudentMemberships" m JOIN platform."Students" s ON s."Id"=m."StudentId"
            JOIN platform."Programs" p ON p."WorkspaceId"=m."WorkspaceId" AND p."Id"=m."ProgramId"
            JOIN platform."Workspaces" w ON w."Id"=m."WorkspaceId"
            WHERE m."WorkspaceId"=@w AND m."Id"=@member AND m."StudentId"=@user AND m."IsActive" AND s."IsActive" AND p."IsActive" AND w."IsActive"
            FOR SHARE OF m,s,p,w
            """);BindActor(q,actor);return await q.ExecuteScalarAsync(ct) is not null;
    }
    private static async Task<bool> RequireRoom(NpgsqlConnection c,NpgsqlTransaction tx,RecordingConsentRoom room,CancellationToken ct)
    {
        if(!RecordingConsentProtocol.ValidRoom(room))return false;
        var w=room.Scope.WorkspaceId;var teacher=room.Participants.Single(a=>a.Role==VideoParticipantRole.Teacher);
        if(!await ActiveActor(c,tx,teacher,ct))return false;
        var kind=room.Scope.ClassKind==CallClassKind.Individual?"individual":"group";
        var classId=room.Scope.ClassId;var students=room.Participants.Where(p=>p.Role==VideoParticipantRole.Student).ToArray();
        try
        {
            await RestrictedTeacherClassWrite.LockClassAsync(c,tx,w,classId,kind,ct);
            await using(var grant=Q(c,tx,w,kind=="individual"?"""
                SELECT 1 FROM platform."WorkspaceMemberships" m WHERE m."WorkspaceId"=@w AND m."Id"=@member AND m."TeacherUserId"=@user
                  AND (m."Role"='owner' OR EXISTS(SELECT 1 FROM platform."TeacherClassAssignments" g WHERE g.workspace_id=@w
                    AND g.teacher_membership_id=@member AND g.individual_class_id=@class AND g.revoked_at IS NULL))
                """:"""
                SELECT 1 FROM platform."WorkspaceMemberships" m WHERE m."WorkspaceId"=@w AND m."Id"=@member AND m."TeacherUserId"=@user
                  AND (m."Role"='owner' OR EXISTS(SELECT 1 FROM platform."TeacherClassAssignments" g WHERE g.workspace_id=@w
                    AND g.teacher_membership_id=@member AND g.group_class_id=@class AND g.revoked_at IS NULL))
                """))
            {BindActor(grant,teacher);grant.Parameters.AddWithValue("class",classId);if(await grant.ExecuteScalarAsync(ct) is null)return false;}
            await using(var lesson=Q(c,tx,w,"""
                SELECT 1 FROM platform."Lessons" WHERE "WorkspaceId"=@w AND "Id"=@lesson AND "CompletedAt" IS NULL
                  AND "IndividualClassId" IS NOT DISTINCT FROM @individual AND "GroupClassId" IS NOT DISTINCT FROM @group FOR UPDATE
                """))
            {
                lesson.Parameters.AddWithValue("lesson",room.Scope.LessonId);
                lesson.Parameters.AddWithValue("individual",NpgsqlDbType.Uuid,kind=="individual"?(object)classId:DBNull.Value);
                lesson.Parameters.AddWithValue("group",NpgsqlDbType.Uuid,kind=="group"?(object)classId:DBNull.Value);
                if(await lesson.ExecuteScalarAsync(ct) is null)return false;
            }
            var actual=new List<(Guid Member,Guid User)>();
            await using(var roster=Q(c,tx,w,"""
                SELECT lp."MembershipId",lp."StudentId" FROM platform."LessonParticipants" lp
                JOIN platform."WorkspaceStudentMemberships" m ON m."WorkspaceId"=lp."WorkspaceId" AND m."Id"=lp."MembershipId"
                   AND m."StudentId"=lp."StudentId" AND m."ProgramId"=lp."ProgramId"
                WHERE lp."WorkspaceId"=@w AND lp."LessonId"=@lesson ORDER BY lp."MembershipId" LIMIT 33 FOR SHARE OF lp,m
                """))
            {
                roster.Parameters.AddWithValue("lesson",room.Scope.LessonId);await using var r=await roster.ExecuteReaderAsync(ct);
                while(await r.ReadAsync(ct))actual.Add((r.GetGuid(0),r.GetGuid(1)));
            }
            if(actual.Count!=students.Length||!actual.ToHashSet().SetEquals(students.Select(a=>(a.MemberId,a.UserId))))return false;
            await using(var count=Q(c,tx,w,"""
                SELECT count(*)::int FROM platform."LessonParticipants" WHERE "WorkspaceId"=@w AND "LessonId"=@lesson
                """))
            {count.Parameters.AddWithValue("lesson",room.Scope.LessonId);if((int)(await count.ExecuteScalarAsync(ct))!!=actual.Count)return false;}
            await RestrictedTeacherClassWrite.RequireParticipantsAsync(c,tx,w,classId,kind,students.Select(a=>a.MemberId).ToArray(),ct);
            foreach(var pupil in students)if(!await ActiveActor(c,tx,pupil,ct))return false;
            return true;
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return false;}
    }

    internal async Task<RecordingConsentView?> RequestAsync(RecordingConsentRoom room,RecordingConsentActor teacher,Guid requestId,CancellationToken ct)
    {
        if(requestId==Guid.Empty||teacher.Role!=VideoParticipantRole.Teacher||!RecordingConsentProtocol.ValidRoom(room)||
            !RecordingConsentProtocol.Contains(room,teacher))return null;
        await using var c=await data.OpenConnectionAsync(ct);await using var tx=await c.BeginTransactionAsync(ct);
        await Lock(c,tx,room.Scope.WorkspaceId,ct);if(!await RequireRoom(c,tx,room,ct))return null;
        var prior=await ReadRow(c,tx,teacher.WorkspaceId,requestId,ct);
        if(prior is not null)
        {
            if(!prior.Matches(room)||prior.Initiator!=teacher)return null;
            return await View(c,tx,prior,teacher,ct);
        }
        var now=Now();var consentUntil=now+RecordingConsentProtocol.ConsentWindow;
        var retain=now+RecordingConsentProtocol.AuditRetention;
        await using(var cap=Q(c,tx,teacher.WorkspaceId,"""
            SELECT count(*)::int FROM platform."RecordingConsentSessions" WHERE workspace_id=@w
            """))if((int)(await cap.ExecuteScalarAsync(ct))!>=RecordingConsentProtocol.MaximumWorkspaceSessions)return null;
        // Operation ID and call generation are both immutable, even after cancel.
        await using(var clash=Q(c,tx,teacher.WorkspaceId,"""
            SELECT EXISTS(SELECT 1 FROM platform."RecordingConsentEvents" WHERE workspace_id=@w AND operation_id=@id)
            """))
        {clash.Parameters.AddWithValue("id",requestId);if(await clash.ExecuteScalarAsync(ct) is true)return null;}
        await using(var q=Q(c,tx,teacher.WorkspaceId,"""
            INSERT INTO platform."RecordingConsentSessions"(workspace_id,id,lesson_id,call_session_id,generation,class_kind,class_id,
              binding_sha256,roster_sha256,initiator_member_id,initiator_user_id,policy_version,fixture_only,state,revision,created_at,consent_until,retain_until)
            VALUES(@w,@id,@lesson,@call,@generation,@kind,@class,@binding,@roster,@member,@user,@policy,true,'consent_pending',1,@now,@until,@retain)
            ON CONFLICT DO NOTHING
            """))
        {
            BindActor(q,teacher);q.Parameters.AddWithValue("id",requestId);q.Parameters.AddWithValue("lesson",room.Scope.LessonId);
            q.Parameters.AddWithValue("call",room.CallSessionId);q.Parameters.AddWithValue("generation",room.Generation);
            q.Parameters.AddWithValue("kind",(int)room.Scope.ClassKind);q.Parameters.AddWithValue("class",room.Scope.ClassId);
            q.Parameters.AddWithValue("binding",room.BindingSha256);q.Parameters.AddWithValue("roster",RecordingConsentProtocol.Roster(room));
            q.Parameters.AddWithValue("policy",RecordingConsentProtocol.PolicyVersion);q.Parameters.AddWithValue("now",now);
            q.Parameters.AddWithValue("until",consentUntil);q.Parameters.AddWithValue("retain",retain);
            if(await q.ExecuteNonQueryAsync(ct)!=1)return null;
        }
        foreach(var participant in room.Participants)
        {
            await using var q=Q(c,tx,teacher.WorkspaceId,"""
                INSERT INTO platform."RecordingConsentParticipants"(workspace_id,session_id,member_id,user_id,role,consent)
                VALUES(@w,@id,@member,@user,@role,'pending')
                """);BindActor(q,participant);q.Parameters.AddWithValue("id",requestId);await q.ExecuteNonQueryAsync(ct);
        }
        var created=(await ReadRow(c,tx,teacher.WorkspaceId,requestId,ct))!;
        await Event(c,tx,created,teacher,requestId,"request",now,ct);
        var view=await View(c,tx,created,teacher,ct);await tx.CommitAsync(ct);return view;
    }
    private async Task<RecordingConsentView?> View(NpgsqlConnection c,NpgsqlTransaction tx,Row row,RecordingConsentActor actor,CancellationToken ct)
    {
        var own=await Consent(c,tx,row,actor,ct);if(own is null)return null;
        var counts=await Counts(c,tx,row,ct);var now=Now();
        if(row.RetainUntil<=now&&row.State is ("consent_pending" or "stopped" or "cancelled" or "failed"))return null;
        var state=row.State=="consent_pending"&&row.ConsentUntil<=now?"expired":
            row.State=="recording"&&row.RecordingUntil<=now?"stopping":row.State;
        return new(row.Id,row.CallSessionId,row.Generation,state,row.Revision,counts.Total,counts.Accepted,own,row.ConsentUntil,row.RetainUntil,row.RecordingUntil);
    }
    internal async Task<RecordingConsentView?> ReadAsync(RecordingConsentActor actor,Guid id,CancellationToken ct)
    {
        await using var c=await data.OpenConnectionAsync(ct);await using var tx=await c.BeginTransactionAsync(ct);
        await Lock(c,tx,actor.WorkspaceId,ct);if(!await ActiveActor(c,tx,actor,ct))return null;
        var row=await ReadRow(c,tx,actor.WorkspaceId,id,ct);return row is null?null:await View(c,tx,row,actor,ct);
    }
    private static async Task<int> Replay(NpgsqlConnection c,NpgsqlTransaction tx,Row row,RecordingConsentActor actor,Guid operation,string kind,CancellationToken ct)
    {
        await using var q=Q(c,tx,row.Workspace,"""
            SELECT session_id=@id AND actor_member_id=@member AND actor_user_id=@user AND actor_role=@role AND kind=@kind
            FROM platform."RecordingConsentEvents" WHERE workspace_id=@w AND operation_id=@op
            """);BindActor(q,actor);q.Parameters.AddWithValue("id",row.Id);q.Parameters.AddWithValue("op",operation);q.Parameters.AddWithValue("kind",kind);
        return await q.ExecuteScalarAsync(ct) switch{true=>1,false=>-1,_=>0};
    }
    private static async Task Event(NpgsqlConnection c,NpgsqlTransaction tx,Row row,RecordingConsentActor? actor,Guid op,string kind,DateTimeOffset now,CancellationToken ct)
    {
        await using var q=Q(c,tx,row.Workspace,"""
            INSERT INTO platform."RecordingConsentEvents"(workspace_id,session_id,revision,operation_id,actor_member_id,actor_user_id,actor_role,system_event,kind,created_at)
            VALUES(@w,@id,@revision,@op,@member,@user,@role,@system,@kind,@now)
            """);
        if(actor is not null)BindActor(q,actor);
        else
        {
            q.Parameters.AddWithValue("member",NpgsqlDbType.Uuid,DBNull.Value);q.Parameters.AddWithValue("user",NpgsqlDbType.Uuid,DBNull.Value);
            q.Parameters.AddWithValue("role",NpgsqlDbType.Integer,DBNull.Value);
        }
        q.Parameters.AddWithValue("system",actor is null);q.Parameters.AddWithValue("id",row.Id);q.Parameters.AddWithValue("revision",row.Revision);
        q.Parameters.AddWithValue("op",op);q.Parameters.AddWithValue("kind",kind);q.Parameters.AddWithValue("now",now);await q.ExecuteNonQueryAsync(ct);
    }
    private static async Task<Row> Transition(NpgsqlConnection c,NpgsqlTransaction tx,Row row,RecordingConsentActor? actor,Guid operation,
        string kind,string state,DateTimeOffset now,CancellationToken ct,Guid? start=null,DateTimeOffset? until=null)
    {
        if(row.Revision>=RecordingConsentProtocol.MaximumEvents)throw new InvalidOperationException("Consent history limit reached.");
        var updated=row with{State=state,Revision=row.Revision+1,StartOperation=start??row.StartOperation,RecordingUntil=until??row.RecordingUntil};
        await using(var q=Q(c,tx,row.Workspace,"""
            UPDATE platform."RecordingConsentSessions" SET state=@state,revision=@next,start_operation_id=@start,recording_until=@until
            WHERE workspace_id=@w AND id=@id AND revision=@revision
            """))
        {
            q.Parameters.AddWithValue("id",row.Id);q.Parameters.AddWithValue("state",state);q.Parameters.AddWithValue("next",updated.Revision);
            q.Parameters.AddWithValue("revision",row.Revision);q.Parameters.AddWithValue("start",NpgsqlDbType.Uuid,(object?)updated.StartOperation??DBNull.Value);
            q.Parameters.AddWithValue("until",NpgsqlDbType.TimestampTz,(object?)updated.RecordingUntil??DBNull.Value);
            if(await q.ExecuteNonQueryAsync(ct)!=1)throw new InvalidOperationException("Consent revision changed.");
        }
        await Event(c,tx,updated,actor,operation,kind,now,ct);return updated;
    }

    // Only the exact participant can explicitly accept/withdraw. Teacher may
    // not click consent on behalf of pupils. Start is a separate teacher action.
    internal async Task<Change?> ChangeAsync(RecordingConsentRoom room,RecordingConsentActor actor,Guid id,Guid op,string kind,
        CancellationToken ct)
    {
        if(op==Guid.Empty||id==Guid.Empty||kind is not ("accept" or "revoke" or "start" or "stop"))return null;
        await using var c=await data.OpenConnectionAsync(ct);await using var tx=await c.BeginTransactionAsync(ct);
        await Lock(c,tx,actor.WorkspaceId,ct);var row=await ReadRow(c,tx,actor.WorkspaceId,id,ct);
        if(row is null||!row.Matches(room)||!await ActiveActor(c,tx,actor,ct))return null;
        var consent=await Consent(c,tx,row,actor,ct);if(consent is null)return null;
        int replay=await Replay(c,tx,row,actor,op,kind,ct);if(replay!=0)return replay>0?new(row,false):null;
        var now=Now();string state=row.State;string? nextConsent=null;
        if(kind=="accept")
        {
            if(row.State!="consent_pending"||row.ConsentUntil<=now||consent!="pending"||!await RequireRoom(c,tx,room,ct))return null;
            nextConsent="accepted";
        }
        else if(kind=="revoke")
        {
            if(row.State is not ("consent_pending" or "starting" or "recording")||consent=="revoked")return null;
            nextConsent="revoked";state=row.State=="consent_pending"?"cancelled":"stopping";
        }
        else if(kind=="start")
        {
            if(actor!=row.Initiator||row.State!="consent_pending"||row.ConsentUntil<=now||!await RequireRoom(c,tx,room,ct))return null;
            var counts=await Counts(c,tx,row,ct);if(counts.Total!=room.Participants.Count||counts.Accepted!=counts.Total)return null;
            state="starting";
        }
        else
        {
            if(actor!=row.Initiator||row.State is not ("consent_pending" or "starting" or "recording"))return null;
            state=row.State=="consent_pending"?"cancelled":"stopping";
        }
        if(nextConsent is not null)
        {
            await using var q=Q(c,tx,row.Workspace,"""
                UPDATE platform."RecordingConsentParticipants" SET consent=@consent WHERE workspace_id=@w AND session_id=@id AND member_id=@member
                  AND user_id=@user AND role=@role
                """);BindActor(q,actor);q.Parameters.AddWithValue("consent",nextConsent);q.Parameters.AddWithValue("id",id);
            if(await q.ExecuteNonQueryAsync(ct)!=1)return null;
        }
        var updated=await Transition(c,tx,row,actor,op,kind,state,now,ct,kind=="start"?op:null,
            kind=="start"?now+RecordingConsentProtocol.RecordingWindow:null);
        await tx.CommitAsync(ct);return new(updated,true);
    }

    // Provider receipt is pinned to the exact start operation, room generation,
    // deployment, roster and fixed expiry. A stale ACK cannot revive a stop.
    internal async Task<bool> ConfirmStartAsync(RecordingConsentRoom room,RecordingProviderReceipt receipt,CancellationToken ct)
    {
        var command=receipt.Command;if(!receipt.Active)return false;
        await using var c=await data.OpenConnectionAsync(ct);await using var tx=await c.BeginTransactionAsync(ct);
        await Lock(c,tx,command.WorkspaceId,ct);var row=await ReadRow(c,tx,command.WorkspaceId,command.RecordingId,ct);
        if(row is null||row.Command()!=command||row.State!="starting"||!row.Matches(room)||row.RecordingUntil<=Now()||
            !await RequireRoom(c,tx,room,ct))return false;
        var counts=await Counts(c,tx,row,ct);if(counts.Total!=counts.Accepted||counts.Total!=room.Participants.Count)return false;
        await Transition(c,tx,row,null,Guid.NewGuid(),"started","recording",Now(),ct);
        await tx.CommitAsync(ct);return true;
    }
    // System-only failure/reconciliation path after a provider call became
    // uncertain, membership changed, room ended or recording deadline expired.
    // Never accepts a caller-supplied target different from the pinned command.
    internal async Task<RecordingCommand?> RequireStopAsync(RecordingCommand command,CancellationToken ct)
    {
        await using var c=await data.OpenConnectionAsync(ct);await using var tx=await c.BeginTransactionAsync(ct);
        await Lock(c,tx,command.WorkspaceId,ct);var row=await ReadRow(c,tx,command.WorkspaceId,command.RecordingId,ct);
        if(row is null||row.Command()!=command||row.State is not ("starting" or "recording" or "stopping"))return null;
        if(row.State!="stopping")await Transition(c,tx,row,null,Guid.NewGuid(),"stop","stopping",Now(),ct);
        await tx.CommitAsync(ct);return command;
    }
    internal async Task<bool> ConfirmStopAsync(RecordingProviderReceipt receipt,CancellationToken ct)
    {
        var command=receipt.Command;if(receipt.Active)return false;
        await using var c=await data.OpenConnectionAsync(ct);await using var tx=await c.BeginTransactionAsync(ct);
        await Lock(c,tx,command.WorkspaceId,ct);var row=await ReadRow(c,tx,command.WorkspaceId,command.RecordingId,ct);
        if(row is null||row.Command()!=command)return false;
        if(row.State=="stopped")return true;
        if(row.State!="stopping")return false;
        await Transition(c,tx,row,null,Guid.NewGuid(),"stopped","stopped",Now(),ct);
        await tx.CommitAsync(ct);return true;
    }
    internal async Task<bool> CanContinueAsync(RecordingCommand command,RecordingConsentRoom current,CancellationToken ct)
    {
        await using var c=await data.OpenConnectionAsync(ct);await using var tx=await c.BeginTransactionAsync(ct);
        await Lock(c,tx,command.WorkspaceId,ct);var row=await ReadRow(c,tx,command.WorkspaceId,command.RecordingId,ct);
        if(row is null||row.Command()!=command||row.State!="recording"||row.RecordingUntil<=Now()||!row.Matches(current)||
            !await RequireRoom(c,tx,current,ct))return false;
        var counts=await Counts(c,tx,row,ct);return counts.Total==counts.Accepted&&counts.Total==current.Participants.Count;
    }

    // Explicit, bounded synthetic metadata retention only. Never prune an
    // active/uncertain capture, and never invoke storage or delete a video.
    internal async Task<int> PruneSyntheticAuditAsync(Guid workspace,CancellationToken ct)
    {
        await using var c=await data.OpenConnectionAsync(ct);await using var tx=await c.BeginTransactionAsync(ct);
        await Lock(c,tx,workspace,ct);await using var q=Q(c,tx,workspace,"""
            DELETE FROM platform."RecordingConsentSessions" WHERE workspace_id=@w AND id IN
              (SELECT id FROM platform."RecordingConsentSessions" WHERE workspace_id=@w AND fixture_only AND retain_until<=@now
                AND state IN ('consent_pending','stopped','cancelled','failed') ORDER BY retain_until,id LIMIT 32)
            """);q.Parameters.AddWithValue("now",Now());var count=await q.ExecuteNonQueryAsync(ct);await tx.CommitAsync(ct);return count;
    }
}
