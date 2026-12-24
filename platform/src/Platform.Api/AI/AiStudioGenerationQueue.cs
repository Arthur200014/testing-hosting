using System.Data;
using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TestingHosting.Platform.BackgroundJobs;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.AI;

// Single result/usage writer for Studio candidates. No draft, publish,
// assignment or grade writer is reachable from a job. Caller owns the current
// teacher session/edits transaction and commits authorization with reservation.
internal static class AiStudioGenerationQueue
{
    private sealed record StatusRow(Guid Id,Guid AuthorMembershipId,string State,string Snapshot,string InputSha256,
        string PromptVersion,string PromptSha256,string GeneratorVersion,string Provider,string Model,int SchemaVersion,
        string SchemaSha256,string? Document,string? DocumentSha256,DateTimeOffset CreatedAt,DateTimeOffset? CompletedAt);
    internal sealed record WorkRow(AiStudioGenerationContract.Input? Input,bool AlreadyCompleted);
    private static NpgsqlCommand Command(NpgsqlConnection c,NpgsqlTransaction? tx,Guid w,string sql)
    {
        var q=new NpgsqlCommand(sql,c,tx);q.Parameters.AddWithValue("w",w);return q;
    }
    private const string Kind=AiStudioGenerationContract.Kind;
    private const string Projection="""
        SELECT r.id AS "Id",r.author_membership_id AS "AuthorMembershipId",j.state AS "State",
          r.snapshot AS "Snapshot",r.input_sha256 AS "InputSha256",r.prompt_version AS "PromptVersion",
          r.prompt_sha256 AS "PromptSha256",r.generator_version AS "GeneratorVersion",r.provider_alias AS "Provider",
          r.model_alias AS "Model",r.schema_version AS "SchemaVersion",r.schema_sha256 AS "SchemaSha256",
          v.document AS "Document",v.output_sha256 AS "DocumentSha256",r.created_at AS "CreatedAt",
          coalesce(v.completed_at,j.finished_at) AS "CompletedAt"
        FROM tas_background_sa11.studio_requests r JOIN tas_background_sa11.jobs j
          ON j.workspace_id=r.workspace_id AND j.job_id=r.job_id AND j.kind='sa12.studio.generate.v1'
        LEFT JOIN tas_background_sa11.studio_results v ON v.workspace_id=r.workspace_id AND v.request_id=r.id AND v.job_id=r.job_id
        """;

    internal static async Task<AiStudioEnqueue> EnqueueInTransactionAsync(NpgsqlTransaction tx,StudioTeacher actor,
        Guid teacherUserId,Guid operationId,ReadOnlyMemory<byte> specUtf8,CancellationToken ct)
    {
        if(actor.Workspace==Guid.Empty||actor.Membership==Guid.Empty||teacherUserId==Guid.Empty||operationId==Guid.Empty)
            return new(409,null,"generation_conflict");
        if(AiStudioGenerationContract.Normalize(specUtf8) is not {} input)return new(400,null,"invalid_generation_spec");
        if(tx.IsolationLevel!=IsolationLevel.ReadCommitted||tx.Connection is not {State:ConnectionState.Open} c)
            throw new InvalidOperationException("Generation requires caller-owned read committed transaction.");
        try
        {
            await RealtimeWriteIdentity.RequireTeacherRowsAsync(c,tx,new(actor.Workspace,actor.Membership,teacherUserId,
                "teacher",actor.Owner?"owner":"teacher","",null,long.MaxValue),ct);
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return new(403,null,"generation_forbidden");}
        // Exactly the same per-workspace quota lock as SA11 numeric homework.
        await using(var lockBudget=new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended(@key,0))",c,tx))
        {
            lockBudget.Parameters.AddWithValue("key","tas-sa11-enqueue:"+actor.Workspace.ToString("N"));
            await lockBudget.ExecuteNonQueryAsync(ct);
        }
        await using(var q=Command(c,tx,actor.Workspace,"""
            SELECT id,author_membership_id,author_teacher_user_id,snapshot,input_sha256,prompt_version,prompt_sha256,
              generator_version,provider_alias,model_alias,schema_version,schema_sha256
            FROM tas_background_sa11.studio_requests WHERE workspace_id=@w AND operation_id=@op
            """))
        {
            q.Parameters.AddWithValue("op",operationId);
            await using var saved=await q.ExecuteReaderAsync(ct);
            if(await saved.ReadAsync(ct))
                return saved.GetGuid(1)==actor.Membership&&saved.GetGuid(2)==teacherUserId&&saved.GetString(3)==input.Canonical&&
                    saved.GetString(4)==input.Hash&&Identity(saved,5)?new(200,saved.GetGuid(0),null):new(409,null,"generation_conflict");
        }
        if(!await WorkspaceAiFeatures.AllowedAsync(tx,actor.Workspace,WorkspaceAiFeatures.Feature.Studio,ct))
            return new(503,null,"generation_unavailable");
        await using(var count=Command(c,tx,actor.Workspace,"""
            SELECT count(*)::int,count(*) FILTER (WHERE kind='sa12.studio.generate.v1')::int
            FROM tas_background_sa11.jobs WHERE workspace_id=@w AND state IN ('queued','running')
            """))
        {
            await using var row=await count.ExecuteReaderAsync(ct);
            if(!await row.ReadAsync(ct))throw new InvalidOperationException("Generation admission count missing.");
            if(row.GetInt32(0)>=AiGatewayContract.OutstandingLimit||row.GetInt32(1)>=AiStudioGenerationContract.OutstandingLimit)
                return new(429,null,"generation_quota");
        }
        DateOnly day;
        await using(var q=new NpgsqlCommand("SELECT (clock_timestamp() AT TIME ZONE 'UTC')::date",c,tx))
        {
            await using var row=await q.ExecuteReaderAsync(ct);
            if(!await row.ReadAsync(ct))throw new InvalidOperationException("Generation budget date missing.");
            day=row.GetFieldValue<DateOnly>(0);
        }
        await using(var budget=Command(c,tx,actor.Workspace,"""
            INSERT INTO tas_background_sa11.daily_budgets(workspace_id,day_utc) VALUES(@w,@day)
            ON CONFLICT(workspace_id,day_utc) DO NOTHING
            """))
        {budget.Parameters.AddWithValue("day",day);await budget.ExecuteNonQueryAsync(ct);}
        await using(var reserve=Command(c,tx,actor.Workspace,"""
            UPDATE tas_background_sa11.daily_budgets SET accepted_count=accepted_count+1,generation_count=generation_count+1
            WHERE workspace_id=@w AND day_utc=@day AND accepted_count<50 AND generation_count<10 RETURNING accepted_count
            """))
        {
            reserve.Parameters.AddWithValue("day",day);
            if(await reserve.ExecuteScalarAsync(ct) is not int)return new(429,null,"generation_quota");
        }
        var requestId=Guid.NewGuid();
        var job=await PostgresBackgroundJobQueue.EnqueueInTransactionAsync(tx,actor.Workspace,Kind,
            "studio-generate:"+requestId.ToString("D"),JsonSerializer.Serialize(new{requestId}),3,ct,BackgroundQueueSchema.Ai);
        if(job.Disposition!=BackgroundJobEnqueueDisposition.Created)throw new InvalidOperationException("Generation must create its own job.");
        await using var insert=Command(c,tx,actor.Workspace,"""
            INSERT INTO tas_background_sa11.studio_requests(workspace_id,id,job_id,operation_id,author_membership_id,
              author_teacher_user_id,input_sha256,prompt_version,prompt_sha256,generator_version,provider_alias,model_alias,
              schema_version,schema_sha256,snapshot,budget_day)
            VALUES(@w,@id,@job,@op,@member,@teacher,@input,@prompt,@promptHash,@generator,@provider,@model,@schema,@schemaHash,@snapshot,@day)
            """);
        insert.Parameters.AddWithValue("id",requestId);insert.Parameters.AddWithValue("job",job.JobId);
        insert.Parameters.AddWithValue("op",operationId);insert.Parameters.AddWithValue("member",actor.Membership);
        insert.Parameters.AddWithValue("teacher",teacherUserId);insert.Parameters.AddWithValue("input",input.Hash);
        insert.Parameters.AddWithValue("prompt",AiStudioGenerationContract.PromptVersion);
        insert.Parameters.AddWithValue("promptHash",AiStudioGenerationContract.PromptSha256);
        insert.Parameters.AddWithValue("generator",AiStudioGenerationContract.Generator);
        insert.Parameters.AddWithValue("provider",AiStudioGenerationContract.Provider);
        insert.Parameters.AddWithValue("model",AiStudioGenerationContract.Model);
        insert.Parameters.AddWithValue("schema",AiStudioGenerationContract.SchemaVersion);
        insert.Parameters.AddWithValue("schemaHash",AiStudioGenerationContract.SchemaSha256);
        insert.Parameters.AddWithValue("snapshot",input.Canonical);insert.Parameters.AddWithValue("day",day);
        if(await insert.ExecuteNonQueryAsync(ct)!=1)throw new InvalidOperationException("Generation request missing.");
        return new(202,requestId,null);
    }

    internal static async Task<AiStudioStatus?> ReadAsync(PlatformDbContext db,StudioTeacher actor,Guid requestId,CancellationToken ct)
    {
        var row=await db.Database.SqlQueryRaw<StatusRow>(Projection+" " + """
            WHERE r.workspace_id={0} AND r.id={1} AND ({2} OR r.author_membership_id={3})
            """,actor.Workspace,requestId,actor.Owner,actor.Membership).SingleOrDefaultAsync(ct);
        return row is null?null:Decode(row,true);
    }
    internal static async Task<List<AiStudioStatus>> ListAsync(PlatformDbContext db,StudioTeacher actor,int offset,CancellationToken ct)
    {
        if(offset is <0 or >1000)throw new ArgumentOutOfRangeException(nameof(offset));
        var rows=await db.Database.SqlQueryRaw<StatusRow>(Projection+" "+"""
            WHERE r.workspace_id={0} AND ({1} OR r.author_membership_id={2}) ORDER BY r.created_at DESC,r.id
            LIMIT 21 OFFSET {3}
            """,actor.Workspace,actor.Owner,actor.Membership,offset).ToListAsync(ct);
        return rows.Select(row=>Decode(row,false)).ToList();
    }
    private static AiStudioStatus Decode(StatusRow row,bool includeDocument)
    {
        var input=AiStudioGenerationContract.ReadStoredInput(row.Snapshot,row.InputSha256);
        var validIdentity=AiStudioGenerationContract.Identity(row.PromptVersion,row.PromptSha256,row.GeneratorVersion,row.Provider,
            row.Model,row.SchemaVersion,row.SchemaSha256);
        var document=input is null||!validIdentity||row.State=="cancelled"?null:
            AiStudioGenerationContract.VerifiedStoredDocument(input,row.Document,row.DocumentSha256);
        var state=document.HasValue?"ready":row.Document is not null||input is null||!validIdentity?"failed":row.State switch
        {"queued"=>"queued","running"=>"running","cancelled"=>"cancelled",_=>"failed"};
        return new(row.Id,state,input?.Title??"",input?.Template??"",row.GeneratorVersion,row.Provider,row.Model,row.InputSha256,
            document.HasValue?row.DocumentSha256:null,includeDocument?document:null,row.CreatedAt,row.CompletedAt,row.PromptVersion,
            row.PromptSha256,row.SchemaVersion,row.SchemaSha256,row.AuthorMembershipId);
    }

    internal static async Task<bool> CancelInTransactionAsync(NpgsqlTransaction tx,StudioTeacher actor,Guid requestId,CancellationToken ct)
    {
        var c=tx.Connection??throw new InvalidOperationException("Generation cancellation requires transaction.");
        Guid job;string state;
        await using(var q=Command(c,tx,actor.Workspace,"""
            SELECT j.job_id,j.state FROM tas_background_sa11.studio_requests r JOIN tas_background_sa11.jobs j
              ON j.workspace_id=r.workspace_id AND j.job_id=r.job_id
            WHERE r.workspace_id=@w AND r.id=@request AND (@owner OR r.author_membership_id=@member)
              AND j.kind='sa12.studio.generate.v1' FOR UPDATE OF j
            """))
        {
            q.Parameters.AddWithValue("request",requestId);q.Parameters.AddWithValue("owner",actor.Owner);
            q.Parameters.AddWithValue("member",actor.Membership);
            await using var row=await q.ExecuteReaderAsync(ct);
            if(!await row.ReadAsync(ct))return false;
            job=row.GetGuid(0);state=row.GetString(1);
        }
        if(state=="cancelled")return true;
        if(state is not ("queued" or "running"))return false;
        await using var cancel=Command(c,tx,actor.Workspace,"""
            UPDATE tas_background_sa11.jobs SET state='cancelled',lease_expires_at=NULL,finished_at=clock_timestamp()
            WHERE workspace_id=@w AND job_id=@job AND state IN ('queued','running') AND NOT EXISTS
              (SELECT 1 FROM tas_background_sa11.studio_results WHERE workspace_id=@w AND request_id=@request AND job_id=@job)
            """);
        cancel.Parameters.AddWithValue("job",job);cancel.Parameters.AddWithValue("request",requestId);
        return await cancel.ExecuteNonQueryAsync(ct)==1;
    }

    private static bool Identity(NpgsqlDataReader row,int index)=>AiStudioGenerationContract.Identity(row.GetString(index),
        row.GetString(index+1),row.GetString(index+2),row.GetString(index+3),row.GetString(index+4),row.GetInt32(index+5),row.GetString(index+6));
    private static void Bind(NpgsqlCommand q,BackgroundJobLease lease,Guid requestId)
    {
        q.Parameters.AddWithValue("job",lease.JobId);q.Parameters.AddWithValue("request",requestId);
        q.Parameters.AddWithValue("generation",lease.Generation);
    }
    private const string WorkerProjection="""
        SELECT r.snapshot,r.input_sha256,r.prompt_version,r.prompt_sha256,r.generator_version,r.provider_alias,r.model_alias,
          r.schema_version,r.schema_sha256,v.document,v.output_sha256
        FROM tas_background_sa11.studio_requests r JOIN tas_background_sa11.jobs j
          ON j.workspace_id=r.workspace_id AND j.job_id=r.job_id
        LEFT JOIN tas_background_sa11.studio_results v ON v.workspace_id=r.workspace_id AND v.request_id=r.id AND v.job_id=r.job_id
        WHERE r.workspace_id=@w AND r.id=@request AND r.job_id=@job AND j.kind='sa12.studio.generate.v1'
          AND j.state='running' AND j.attempts=@generation
        """;
    private static AiStudioGenerationContract.Input? ReadInput(NpgsqlDataReader row)=>Identity(row,2)
        ?AiStudioGenerationContract.ReadStoredInput(row.GetString(0),row.GetString(1)):null;
    private static bool ValidReceipt(NpgsqlDataReader row,AiStudioGenerationContract.Input input)=>!row.IsDBNull(9)&&!row.IsDBNull(10)&&
        AiStudioGenerationContract.VerifiedStoredDocument(input,row.GetString(9),row.GetString(10)).HasValue;

    // A durable template request is not perpetual authority. There is no
    // classroom/learner context in this feature: the exact initiating active
    // teacher account+membership must still authorize local template creation.
    private static async Task<bool> RequireAuthority(NpgsqlConnection c,NpgsqlTransaction tx,BackgroundJobLease lease,
        Guid requestId,CancellationToken ct)
    {
        if(lease.Kind!=Kind)return false;
        await using(var edit=new NpgsqlCommand("SELECT pg_advisory_xact_lock(8175201964312)",c,tx))await edit.ExecuteNonQueryAsync(ct);
        if(!await WorkspaceAiFeatures.AllowedAsync(tx,lease.WorkspaceId,WorkspaceAiFeatures.Feature.Studio,ct))return false;
        Guid member,teacher;string role;
        await using(var q=Command(c,tx,lease.WorkspaceId,"""
            SELECT r.author_membership_id,r.author_teacher_user_id,m."Role" FROM tas_background_sa11.studio_requests r
            JOIN platform."WorkspaceMemberships" m ON m."WorkspaceId"=r.workspace_id AND m."Id"=r.author_membership_id
              AND m."TeacherUserId"=r.author_teacher_user_id
            WHERE r.workspace_id=@w AND r.id=@request AND r.job_id=@job FOR SHARE OF r
            """))
        {
            q.Parameters.AddWithValue("request",requestId);q.Parameters.AddWithValue("job",lease.JobId);
            await using var row=await q.ExecuteReaderAsync(ct);
            if(!await row.ReadAsync(ct))return false;
            member=row.GetGuid(0);teacher=row.GetGuid(1);role=row.GetString(2);
        }
        try
        {
            await RealtimeWriteIdentity.RequireTeacherRowsAsync(c,tx,new(lease.WorkspaceId,member,teacher,"teacher",role,"",null,long.MaxValue),ct);
            return true;
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return false;}
    }

    internal static async Task<WorkRow?> LoadWorkAsync(NpgsqlDataSource data,BackgroundJobLease lease,Guid requestId,CancellationToken ct)
    {
        if(lease.Kind!=Kind)return null;
        await using var c=await data.OpenConnectionAsync(ct);
        // A committed immutable artifact can be ACKed after an API restart,
        // even if its author was subsequently revoked: no new generation/call.
        await using(var prior=Command(c,null,lease.WorkspaceId,WorkerProjection+" AND j.lease_expires_at>clock_timestamp() AND v.request_id IS NOT NULL"))
        {
            Bind(prior,lease,requestId);await using var row=await prior.ExecuteReaderAsync(ct);
            if(await row.ReadAsync(ct))return ReadInput(row) is {} saved&&ValidReceipt(row,saved)?new(null,true):null;
        }
        await using var tx=await c.BeginTransactionAsync(IsolationLevel.ReadCommitted,ct);
        if(!await RequireAuthority(c,tx,lease,requestId,ct))return null;
        await using var q=Command(c,tx,lease.WorkspaceId,WorkerProjection+" AND j.lease_expires_at>clock_timestamp()");
        Bind(q,lease,requestId);
        await using var reader=await q.ExecuteReaderAsync(ct);
        if(!await reader.ReadAsync(ct)||ReadInput(reader) is not {} input)return null;
        if(!reader.IsDBNull(9))return ValidReceipt(reader,input)?new(null,true):null;
        await reader.DisposeAsync();await tx.CommitAsync(ct);
        return new(input,false);
    }

    internal static async Task<bool> CommitResultAsync(NpgsqlDataSource data,BackgroundJobLease lease,Guid requestId,
        StudioGeneratedCandidate result,CancellationToken ct)
    {
        if(lease.Kind!=Kind)return false;
        await using var c=await data.OpenConnectionAsync(ct);
        await using var tx=await c.BeginTransactionAsync(IsolationLevel.ReadCommitted,ct);
        if(!await RequireAuthority(c,tx,lease,requestId,ct))return false;
        string canonical;
        await using(var guard=Command(c,tx,lease.WorkspaceId,WorkerProjection+" FOR UPDATE OF j"))
        {
            Bind(guard,lease,requestId);await using var row=await guard.ExecuteReaderAsync(ct);
            if(!await row.ReadAsync(ct)||ReadInput(row) is not {} input||
                AiStudioGenerationContract.VerifiedDocument(input,result) is not {} validated)return false;
            canonical=validated;
        }
        // This is the same lease row lock as renewal/cancel. Check actual DB
        // clock only after locking to prevent delayed stale result insertion.
        await using(var expiry=Command(c,tx,lease.WorkspaceId,"""
            SELECT lease_expires_at>clock_timestamp() FROM tas_background_sa11.jobs WHERE workspace_id=@w AND job_id=@job
            """))
        {
            expiry.Parameters.AddWithValue("job",lease.JobId);
            if(await expiry.ExecuteScalarAsync(ct) is not true)return false;
        }
        int inserted;
        await using(var write=Command(c,tx,lease.WorkspaceId,"""
            INSERT INTO tas_background_sa11.studio_results(workspace_id,request_id,job_id,attempt_generation,document,output_sha256)
            VALUES(@w,@request,@job,@generation,@document,@hash) ON CONFLICT(workspace_id,request_id) DO NOTHING
            """))
        {
            Bind(write,lease,requestId);write.Parameters.AddWithValue("document",canonical);
            write.Parameters.AddWithValue("hash",result.DocumentSha256);inserted=await write.ExecuteNonQueryAsync(ct);
        }
        if(inserted==0)
        {
            await using var receipt=Command(c,tx,lease.WorkspaceId,"""
                SELECT document=@document AND output_sha256=@hash FROM tas_background_sa11.studio_results
                WHERE workspace_id=@w AND request_id=@request AND job_id=@job
                """);
            receipt.Parameters.AddWithValue("job",lease.JobId);receipt.Parameters.AddWithValue("request",requestId);
            receipt.Parameters.AddWithValue("document",canonical);receipt.Parameters.AddWithValue("hash",result.DocumentSha256);
            if(await receipt.ExecuteScalarAsync(ct) is not true)return false;
        }
        await tx.CommitAsync(ct);return true;
    }
}
