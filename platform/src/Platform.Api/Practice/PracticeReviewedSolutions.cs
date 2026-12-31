using System.Data;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// Reviewed solution-only immutable revision operator. No other task fields are submitted.
internal static class PracticeReviewedSolutions
{
    internal const string Schema="tas-reviewed-task-solutions-v1";
    internal const string Migration="20261231025000_PracticeReviewedSolutions";
    internal const string ReceiptProvider="tas-bank-metadata-reviewed-solutions-v1";
    internal const int MaxBody=1024*1024, MaxPlanBody=MaxBody-2048, MaxRows=100;
    internal static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web)
    {
        UnmappedMemberHandling=JsonUnmappedMemberHandling.Disallow,
        PropertyNameCaseInsensitive=false, AllowDuplicateProperties=false,
        NumberHandling=JsonNumberHandling.Strict, MaxDepth=20,
        DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull
    };
    internal sealed record Edit(Guid TaskId,int ExpectedRevision,string ExpectedDigest,string Provider,string SourceId,
        PracticeImportAnswer ExpectedAnswer,PracticeImportSolution[] ExpectedSolutions,PracticeImportSolution[] ReplacementSolutions,
        string SourceManifestSha256,string ReviewReason);
    internal sealed record Request(string Schema,Edit[] Entries);
    internal sealed record ApplyRequest(Request Request,string Plan);
    internal sealed record Change(Guid TaskId,int OldRevision,int NewRevision,string OldDigest,string NewDigest,string NewSolutionDigest);
    internal static string Hash(object x)=>PracticeEndpoints.Digest(JsonSerializer.Serialize(x,Json));
    internal static string SnapshotDigest(Guid workspace,string requestDigest,Change[] changes)=>Hash(new{kind=Schema,workspace,requestDigest,changes});
    private static void Need(bool condition,string code){if(!condition)throw new PracticeImportRejected(code);}
    private static bool ValidSolutions(PracticeImportSolution[]? s)=>s is {Length:>0 and <=100}&&s.All(v=>v is not null&&
        (v.Title is null||v.Title.Length<=256&&!v.Title.Any(char.IsControl))&&v.Blocks is {Length:>0 and <=1024}&&
        v.Blocks.All(b=>b is not null&&b.Type is "text" or "math")&&v.Blocks.Any(b=>!string.IsNullOrWhiteSpace(b.Text)||!string.IsNullOrWhiteSpace(b.Latex))&&
        PracticeImport.Blocks(v.Blocks,new HashSet<string>(StringComparer.Ordinal)));
    internal static bool ValidRequest(Request? r)=>r is not null&&r.Schema==Schema&&r.Entries is {Length:>0 and <=MaxRows}&&
        r.Entries.All(e=>e is not null&&e.TaskId!=Guid.Empty&&e.ExpectedRevision is >0 and <int.MaxValue&&
        PracticeAssetRef.ValidDigest(e.ExpectedDigest)&&e.Provider=="fipi-official"&&e.SourceId is {Length:>5 and <=100}&&
        e.SourceId.StartsWith("fipi:",StringComparison.Ordinal)&&!e.SourceId.Any(char.IsControl)&&
        e.ExpectedAnswer is not null&&ValidSolutions(e.ExpectedSolutions)&&ValidSolutions(e.ReplacementSolutions)&&
        e.ExpectedSolutions.Length==1&&e.ReplacementSolutions.Length==1&&e.ExpectedSolutions[0].Title==e.ReplacementSolutions[0].Title&&
        Hash(e.ExpectedSolutions)!=Hash(e.ReplacementSolutions)&&PracticeAssetRef.ValidDigest(e.SourceManifestSha256)&&
        e.ReviewReason is {Length:>0 and <=600}&&!string.IsNullOrWhiteSpace(e.ReviewReason)&&!e.ReviewReason.Any(char.IsControl))&&
        r.Entries.Select(e=>e.TaskId).Distinct().Count()==r.Entries.Length;
    private static string Encode<T>(T x)=>JsonSerializer.Serialize(x,Json);
    internal static Change ToChange(Edit e)
    {
        var next=e.ExpectedRevision+1;var solutionDigest=Hash(e.ReplacementSolutions);
        return new(e.TaskId,e.ExpectedRevision,next,e.ExpectedDigest,
            Hash(new {kind=Schema,taskId=e.TaskId,previousRevision=e.ExpectedRevision,previousDigest=e.ExpectedDigest,revision=next,solutionDigest,sourceManifest=e.SourceManifestSha256,review=e.ReviewReason}),solutionDigest);
    }
    internal static async Task RequireOrdinaryImportPreservationAsync(PlatformDbContext db,Guid w,string provider,PracticeImportTask[] tasks,CancellationToken ct)
    {
        if(tasks.Length==0||!(await db.Database.GetAppliedMigrationsAsync(ct)).Contains(Migration))return;
        var ids=tasks.Select(t=>PracticeImport.StableId(w,provider,"task",t.SourceId)).ToArray();
        Need(!await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS(SELECT 1 FROM platform."PracticeReviewedSolutionEvents" e WHERE e.workspace_id={w} AND e.task_id=ANY({ids})) AS "Value"
            """).SingleAsync(ct),"PRACTICE_IMPORT_REVIEWED_SOLUTION_EXISTS");
    }
    internal static async Task<Change[]> ReadPlanAsync(PlatformDbContext db,Guid w,Request r,CancellationToken ct)
    {
        Need(ValidRequest(r),"PRACTICE_REVIEWED_SOLUTION_REQUEST");
        var result=new List<Change>();
        foreach(var e in r.Entries.OrderBy(e=>e.TaskId))
        {
            Need(e.TaskId==PracticeImport.StableId(w,e.Provider,"task",e.SourceId), "PRACTICE_REVIEWED_SOLUTION_IDENTITY");
            Need(await db.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM platform."PracticeCatalogTasks" t
                JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
                JOIN platform."PracticeTaskAnswers" a ON (r.workspace_id,r.task_id,r.revision)=(a.workspace_id,a.task_id,a.revision)
                WHERE t.workspace_id={w} AND t.id={e.TaskId} AND t.provider={e.Provider} AND t.source_id={e.SourceId}
                    AND t.latest_revision={e.ExpectedRevision} AND r.content_digest={e.ExpectedDigest}
                    AND r.exam='ЕГЭ (профильный уровень)' AND r.subject='Математика' AND r.number IN (7,13)
                    AND a.answer=CAST({Encode(e.ExpectedAnswer)} AS jsonb) AND a.solutions=CAST({Encode(e.ExpectedSolutions)} AS jsonb)) AS "Value"
                """).SingleAsync(ct),"PRACTICE_REVIEWED_SOLUTION_STALE");
            result.Add(ToChange(e));
        }
        return result.ToArray();
    }
    internal static async Task CloneAsync(PlatformDbContext db,Guid w,Guid member,Edit e,Change c,string requestDigest,DateTimeOffset now,CancellationToken ct)
    {
        var id=c.TaskId;var old=c.OldRevision;var next=c.NewRevision;
        Need(await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,content_digest)
            SELECT workspace_id,task_id,{next},source_url,exam,subject,number,topic,subtopic,family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,{c.NewDigest}
            FROM platform."PracticeTaskRevisions" WHERE workspace_id={w} AND task_id={id} AND revision={old} AND content_digest={c.OldDigest}
            """,ct)==1,"PRACTICE_REVIEWED_SOLUTION_STALE");
        Need(await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions)
            SELECT workspace_id,task_id,{next},answer,CAST({Encode(e.ReplacementSolutions)} AS jsonb)
            FROM platform."PracticeTaskAnswers" WHERE workspace_id={w} AND task_id={id} AND revision={old}
            AND answer=CAST({Encode(e.ExpectedAnswer)} AS jsonb) AND solutions=CAST({Encode(e.ExpectedSolutions)} AS jsonb)
            """,ct)==1,"PRACTICE_REVIEWED_SOLUTION_STALE");
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeTaskAssets"(workspace_id,task_id,revision,asset_id)
            SELECT workspace_id,task_id,{next},asset_id FROM platform."PracticeTaskAssets" WHERE workspace_id={w} AND task_id={id} AND revision={old}
            """,ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year)
            SELECT workspace_id,task_id,{next},bank_id,source_ref,year FROM platform."PracticeTaskBanks" WHERE workspace_id={w} AND task_id={id} AND revision={old}
            """,ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic)
            SELECT workspace_id,task_id,{next},exam,subject,number,topic,subtopic FROM platform."PracticeTaskClassifications" WHERE workspace_id={w} AND task_id={id} AND revision={old}
            """,ct);
        var evidence=Encode(new{kind=Schema,e.Provider,e.SourceId,e.SourceManifestSha256,e.ReviewReason,c.NewSolutionDigest});
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeReviewedSolutionEvents"(workspace_id,task_id,revision,previous_revision,actor_member_id,request_digest,previous_digest,new_digest,evidence,created_at)
            VALUES({w},{id},{next},{old},{member},{requestDigest},{c.OldDigest},{c.NewDigest},CAST({evidence} AS jsonb),{now})
            """,ct);
        Need(await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."PracticeTasks" SET latest_revision={next} WHERE workspace_id={w} AND id={id} AND latest_revision={old}
            """,ct)==1,"PRACTICE_REVIEWED_SOLUTION_STALE");
    }
    private static async Task<bool> VerifiedCommitted(PlatformDbContext db,Guid w,Request request,string requestDigest,string receipt,CancellationToken ct)
    {
        var changes=request.Entries.OrderBy(e=>e.TaskId).Select(ToChange).ToArray();
        if(receipt!=SnapshotDigest(w,requestDigest,changes))return false;
        if(await db.Database.SqlQuery<int>($"""SELECT COUNT(*)::int AS "Value" FROM platform."PracticeReviewedSolutionEvents" WHERE workspace_id={w} AND request_digest={requestDigest}""").SingleAsync(ct)!=changes.Length)return false;
        foreach(var e in request.Entries)
        {
            var c=ToChange(e);var evidence=Encode(new{kind=Schema,e.Provider,e.SourceId,e.SourceManifestSha256,e.ReviewReason,c.NewSolutionDigest});
            if(!await db.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM platform."PracticeReviewedSolutionEvents" ev
                JOIN platform."PracticeTasks" t ON (ev.workspace_id,ev.task_id)=(t.workspace_id,t.id)
                JOIN platform."PracticeTaskRevisions" a ON (ev.workspace_id,ev.task_id,ev.previous_revision)=(a.workspace_id,a.task_id,a.revision)
                JOIN platform."PracticeTaskRevisions" b ON (ev.workspace_id,ev.task_id,ev.revision)=(b.workspace_id,b.task_id,b.revision)
                JOIN platform."PracticeTaskAnswers" x ON (a.workspace_id,a.task_id,a.revision)=(x.workspace_id,x.task_id,x.revision)
                JOIN platform."PracticeTaskAnswers" y ON (b.workspace_id,b.task_id,b.revision)=(y.workspace_id,y.task_id,y.revision)
                WHERE ev.workspace_id={w} AND ev.task_id={e.TaskId} AND ev.request_digest={requestDigest}
                AND t.provider={e.Provider} AND t.source_id={e.SourceId} AND t.latest_revision>={c.NewRevision}
                AND ev.previous_revision={c.OldRevision} AND ev.revision={c.NewRevision} AND ev.previous_digest={c.OldDigest}
                AND ev.new_digest={c.NewDigest} AND ev.evidence=CAST({evidence} AS jsonb)
                AND a.content_digest={c.OldDigest} AND b.content_digest={c.NewDigest}
                AND (to_jsonb(a)-'revision'-'content_digest')=(to_jsonb(b)-'revision'-'content_digest')
                AND x.answer=CAST({Encode(e.ExpectedAnswer)} AS jsonb) AND x.answer=y.answer
                AND x.solutions=CAST({Encode(e.ExpectedSolutions)} AS jsonb) AND y.solutions=CAST({Encode(e.ReplacementSolutions)} AS jsonb)) AS "Value"
                """).SingleAsync(ct))return false;
        }
        return true;
    }
    internal static void Map(RouteGroupBuilder owner)
    {
        owner.MapPost("/reviewed-solutions/plan",Plan).RequireRateLimiting("practice-bank-audit").WithMetadata(new RequestSizeLimitAttribute(MaxPlanBody));
        owner.MapPost("/reviewed-solutions/apply",Apply).RequireRateLimiting("file-uploads").WithMetadata(new RequestSizeLimitAttribute(MaxBody));
    }
    private static Task<IResult> Plan(HttpContext h,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)=>Run(h,p,db,cfg,env,authorization,clock,signer,false,ct);
    private static Task<IResult> Apply(HttpContext h,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)=>Run(h,p,db,cfg,env,authorization,clock,signer,true,ct);
    private static IResult Error(int status,string code)=>Results.Json(new{code},statusCode:status);
    private static async Task<IResult> Run(HttpContext h,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,bool apply,CancellationToken ct)
    {
        if(!PracticeOwnerBankMetadataEndpoints.Actor(p,out var w,out var member)||!PracticeOwnerBankMetadataEndpoints.ExactOrigin(h.Request)||!PracticeOwnerImportEndpoints.PrimaryBinding(cfg,env,w))return Results.Forbid();
        var limit=apply?MaxBody:MaxPlanBody;
        if(!h.Request.HasJsonContentType()||h.Request.ContentLength>limit)return Error(400,"PRACTICE_REVIEWED_SOLUTION_REQUEST");
        try
        {
            using var body=new MemoryStream();await PracticeOwnerImportEndpoints.CopyBounded(h.Request.Body,body,limit,ct);var bytes=body.ToArray();
            var submit=apply?JsonSerializer.Deserialize<ApplyRequest>(bytes,Json):null;
            var request=apply?submit?.Request:JsonSerializer.Deserialize<Request>(bytes,Json);
            if(!ValidRequest(request))return Error(400,"PRACTICE_REVIEWED_SOLUTION_REQUEST");
            var requestDigest=Hash(new{kind=Schema,request});var now=clock.GetUtcNow();
            if(apply&&!signer.Verify(submit?.Plan,w,member,requestDigest,now,out _))return Error(409,"PRACTICE_REVIEWED_SOLUTION_PLAN_MISMATCH");
            await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted,ct);
            // Live teacher membership/session row locks on both phases. Plan makes
            // no data writes; a read-only transaction cannot take these row locks.
            await db.Database.ExecuteSqlRawAsync("SET LOCAL lock_timeout='10s'; SET LOCAL statement_timeout='30s'",ct);
            var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
            if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock,"workspace-owner"))return Results.Forbid();
            if(!(await db.Database.GetAppliedMigrationsAsync(ct)).Contains(Migration))return Error(409,"PRACTICE_REVIEWED_SOLUTION_MIGRATION");
            var receipt=await db.Database.SqlQuery<string>($"SELECT manifest_digest AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={ReceiptProvider} AND snapshot_id={requestDigest}").SingleOrDefaultAsync(ct);
            if(receipt is not null)
            {
                // A receipt alone is not a proof of publication. Bind the complete
                // reviewed ledger, immutable old/new revision digests and current
                // lineage to the exact requested rows before acknowledging retry.
                if(!await VerifiedCommitted(db,w,request!,requestDigest,receipt,ct)||
                   apply&&(!signer.Verify(submit!.Plan,w,member,requestDigest,clock.GetUtcNow(),out var priorPlan)||priorPlan!=receipt))return Error(409,"PRACTICE_REVIEWED_SOLUTION_RECEIPT_MISMATCH");
                return Results.Ok(new{schema=Schema,requestDigest,snapshotDigest=receipt,alreadyCommitted=true,changes=Array.Empty<Change>()});
            }
            var changes=await ReadPlanAsync(db,w,request!,ct);var snapshot=SnapshotDigest(w,requestDigest,changes);
            if(!apply)return Results.Ok(new{schema=Schema,requestDigest,snapshotDigest=snapshot,alreadyCommitted=false,changes,plan=signer.Create(w,member,requestDigest,snapshot,now),expiresAt=now.AddSeconds(PracticeImportPlanSigner.LifetimeSeconds)});
            if(!signer.Verify(submit!.Plan,w,member,requestDigest,clock.GetUtcNow(),out var expected)||expected!=snapshot)return Error(409,"PRACTICE_REVIEWED_SOLUTION_PLAN_MISMATCH");
            foreach(var x in changes)await CloneAsync(db,w,member,request!.Entries.Single(e=>e.TaskId==x.TaskId),x,requestDigest,now,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at)
                VALUES({w},{ReceiptProvider},{requestDigest},{snapshot},{now})
                """,ct);
            await tx.CommitAsync(ct);
            return Results.Ok(new{schema=Schema,requestDigest,snapshotDigest=snapshot,alreadyCommitted=false,changes});
        }
        catch(JsonException){return Error(400,"PRACTICE_REVIEWED_SOLUTION_REQUEST");}
        catch(BadHttpRequestException e) when(e.StatusCode==413){return Error(413,"PRACTICE_REVIEWED_SOLUTION_REQUEST");}
        catch(IOException) when(!ct.IsCancellationRequested){return Error(400,"PRACTICE_REVIEWED_SOLUTION_REQUEST");}
        catch(PracticeImportRejected e){return Error(409,e.Message);}
    }
}
