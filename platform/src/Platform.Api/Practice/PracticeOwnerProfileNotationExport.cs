using System.Data;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeOwnerImportEndpoints
{
    // Separate opt-in route. Legacy Fingerprints() and its bytes are untouched.
    private static async Task<IResult> ProfileNotationFingerprints(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,
        IConfiguration config,IWebHostEnvironment env,IAuthorizationService authorization,CancellationToken aborted)
    {
        if(!Actor(p,out var workspace,out _)||!AuditRequest(http.Request,true)||!PrimaryBinding(config,env,workspace))return Results.Forbid();
        using var lifetime=CancellationTokenSource.CreateLinkedTokenSource(aborted);lifetime.CancelAfter(TimeSpan.FromSeconds(90));var ct=lifetime.Token;
        try
        {
            if(!(await authorization.AuthorizeAsync(p,null,"workspace-owner")).Succeeded)return Results.Forbid();
            if(!await Migrated(db,ct))return Error(409,"PRACTICE_IMPORT_MIGRATION_REQUIRED");
            await db.Database.OpenConnectionAsync(ct);
            string data;
            try{data=await PracticeProfileNotationAudit.ExportAsync((NpgsqlConnection)db.Database.GetDbConnection(),workspace,ct);}
            finally{await db.Database.CloseConnectionAsync();}
            if(!(await authorization.AuthorizeAsync(p,null,"workspace-owner")).Succeeded)return Results.Forbid();
            return Results.Text(data,"application/x-ndjson",Encoding.UTF8);
        }
        catch(PracticeBankAuditRejected e){return e.Message switch{
            "PRACTICE_AUDIT_WORKSPACE_REJECTED"=>Results.Forbid(),"PRACTICE_AUDIT_OUTPUT_LIMIT"=>Error(413,e.Message),_=>Error(409,e.Message)};}
        catch(OperationCanceledException) when(!aborted.IsCancellationRequested){return Error(503,"PRACTICE_AUDIT_UNAVAILABLE");}
        catch(Exception) when(!aborted.IsCancellationRequested){return Error(503,"PRACTICE_AUDIT_UNAVAILABLE");}
    }
}

// Only profile public statement content is read internally (never output).
// Not a proof/assignment endpoint. Held scopes excluded at SQL boundary.
internal static class PracticeProfileNotationAudit
{
    private const int MaxRows=25000, MaxOutput=8*1024*1024, MaxInput=65536;
    private const string Audit="practiceProfileNotationCandidates";
    // Exact previously held route literals from reviewed master hold fences.
    internal static readonly string[] HeldRoutes=[
        "https://bank-zadach.ru/tasks/6e18b7b9-7298-4416-a905-6a414f1b238f",
        "https://bank-zadach.ru/tasks/4843cc3d-5e8f-49c9-88e5-82443e03c9da",
        "https://bank-zadach.ru/tasks/4193db0b-64a5-4291-90c2-395661c3b8d7",
        "https://bank-zadach.ru/tasks/c77fad85-bc01-4366-85c3-ebc7aac389c9"];
    internal static readonly string[] HeldSourcePrefixes=[
        "pdf:d84729fca69f4beef7acc5937fec0a2a76c2fdcde76bbbf197328aed4e8fc676:",
        "pdf:009917f7db46200a4a622d0ca1257547377a2628ad494f44155d090150ed0557:",
        "pdf:1fcc43f6f0bf38868191689df9f4756223ca2b0f93162a6effea827167c47999:",
        "pdf:eac387d05e9dd425ac0f19cbc4ced9aa6d520d65f44c54fb7aa6c60ed5bf1140:"];
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
    internal sealed record Row(string Kind,string Audit,Guid TaskId,int Revision,string ContentDigest,string FingerprintVersion,string State,string? NotationDigest);
    internal static Row CreateRow(Guid id,int revision,string digest,string? statement)
    {
        if(id==Guid.Empty||revision<=0||!PracticeAssetRef.ValidDigest(digest))throw new PracticeBankAuditRejected("PRACTICE_AUDIT_OUTPUT_LIMIT");
        string? notation=null;
        if(statement is not null)
        {
            try{using var doc=JsonDocument.Parse(statement);notation=PracticeProfilePublicNotationV2.Digest(doc.RootElement,PracticeMathBlueprint.ProfileExam,PracticeMathBlueprint.Subject,true,0);}
            catch(JsonException){}
        }
        return new("taskFingerprint",Audit,id,revision,digest,PracticeProfilePublicNotationV2.Version,notation is null?"unsupported":"ready",notation);
    }
    private static void Need(bool b,string code){if(!b)throw new PracticeBankAuditRejected(code);}
    internal static async Task<string> ExportAsync(NpgsqlConnection connection,Guid workspace,CancellationToken ct)
    {
        Need(workspace!=Guid.Empty&&connection.State==ConnectionState.Open,"PRACTICE_AUDIT_WORKSPACE_REJECTED");
        await using var tx=await connection.BeginTransactionAsync(IsolationLevel.RepeatableRead,ct);
        await using(var readOnly=new NpgsqlCommand("SET TRANSACTION READ ONLY",connection,tx))await readOnly.ExecuteNonQueryAsync(ct);
        await using(var verify=new NpgsqlCommand("SHOW transaction_read_only",connection,tx))Need((string?)await verify.ExecuteScalarAsync(ct)=="on","PRACTICE_AUDIT_READONLY_REJECTED");
        await using(var limits=new NpgsqlCommand("SET LOCAL statement_timeout = '70s'; SET LOCAL lock_timeout = '5s'",connection,tx))await limits.ExecuteNonQueryAsync(ct);
        await using(var verify=new NpgsqlCommand("SELECT EXISTS(SELECT FROM platform.\"Workspaces\" WHERE \"Id\"=@workspace AND \"IsActive\")",connection,tx))
        {verify.Parameters.AddWithValue("workspace",NpgsqlDbType.Uuid,workspace);Need((bool?)await verify.ExecuteScalarAsync(ct)==true,"PRACTICE_AUDIT_WORKSPACE_REJECTED");}
        var lines=new List<string>();long bytes=0,inputBytes=0;int ready=0;
        void Add(string line){bytes+=Encoding.UTF8.GetByteCount(line)+1;Need(bytes<=MaxOutput,"PRACTICE_AUDIT_OUTPUT_LIMIT");lines.Add(line);}
        await using(var cmd=new NpgsqlCommand(Sql,connection,tx){CommandTimeout=70})
        {
            cmd.Parameters.AddWithValue("workspace",NpgsqlDbType.Uuid,workspace);cmd.Parameters.AddWithValue("exam",NpgsqlDbType.Text,PracticeMathBlueprint.ProfileExam);
            cmd.Parameters.AddWithValue("subject",NpgsqlDbType.Text,PracticeMathBlueprint.Subject);cmd.Parameters.AddWithValue("held",NpgsqlDbType.Array|NpgsqlDbType.Text,HeldRoutes);
            cmd.Parameters.AddWithValue("heldPrefixes",NpgsqlDbType.Array|NpgsqlDbType.Text,HeldSourcePrefixes);cmd.Parameters.AddWithValue("maxInput",NpgsqlDbType.Integer,MaxInput);cmd.Parameters.AddWithValue("limit",NpgsqlDbType.Integer,MaxRows+1);
            await using var r=await cmd.ExecuteReaderAsync(CommandBehavior.SequentialAccess,ct);
            while(await r.ReadAsync(ct))
            {
                Need(lines.Count<MaxRows,"PRACTICE_AUDIT_OUTPUT_LIMIT");var id=r.GetGuid(0);var rev=r.GetInt32(1);var digest=r.GetString(2);var statement=r.IsDBNull(3)?null:r.GetString(3);
                inputBytes+=statement is null?0:Encoding.UTF8.GetByteCount(statement);Need(inputBytes<=64L*1024*1024,"PRACTICE_AUDIT_OUTPUT_LIMIT");
                var row=CreateRow(id,rev,digest,statement);if(row.NotationDigest is not null)ready++;Add(JsonSerializer.Serialize(row,Json));
            }
        }
        await tx.RollbackAsync(ct);
        var count=lines.Count;Add(JsonSerializer.Serialize(new{kind="complete",audit=Audit,fingerprintVersion=PracticeProfilePublicNotationV2.Version,workspaceId=workspace,exam=PracticeMathBlueprint.ProfileExam,rows=count,ready,unsupported=count-ready,heldRoutesExcluded=true,candidateOnly=true,globalUniquenessVerified=false},Json));
        return string.Join('\n',lines)+"\n";
    }
    internal const string Sql="""
       SELECT t.id,r.revision,r.content_digest,
          CASE WHEN r.family_id IS NULL AND r.stimulus_id IS NULL AND r.stimulus_position IS NULL
             AND r.answer_kind IN ('exact','manual') AND r.choices IS NULL AND r.answer_spec IS NULL
             AND (SELECT count(*) FROM platform."PracticeTaskClassifications" c WHERE (c.workspace_id,c.task_id,c.revision)=(r.workspace_id,r.task_id,r.revision))=1
             AND EXISTS(SELECT FROM platform."PracticeTaskClassifications" c WHERE (c.workspace_id,c.task_id,c.revision)=(r.workspace_id,r.task_id,r.revision) AND (c.exam,c.subject,c.number,c.topic,c.subtopic)=(r.exam,r.subject,r.number,r.topic,r.subtopic))
             AND NOT EXISTS(SELECT FROM platform."PracticeTaskAssets" a WHERE (a.workspace_id,a.task_id,a.revision)=(r.workspace_id,r.task_id,r.revision))
             AND jsonb_typeof(r.statement)='array' AND octet_length(r.statement::text)<=@maxInput
             AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.statement)='array' THEN r.statement ELSE '[]'::jsonb END) b WHERE b->>'type' NOT IN ('text','math') OR b->>'type' IS NULL)
             THEN r.statement::text ELSE NULL END
       FROM platform."PracticeTasks" t
       JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
       WHERE t.workspace_id=@workspace AND r.exam=@exam AND r.subject=@subject
         AND (r.source_url IS NULL OR NOT r.source_url=ANY(@held))
         AND NOT EXISTS(SELECT FROM unnest(@heldPrefixes) AS p(prefix) WHERE starts_with(t.source_id,p.prefix))
       ORDER BY t.id LIMIT @limit;
       """;
}
