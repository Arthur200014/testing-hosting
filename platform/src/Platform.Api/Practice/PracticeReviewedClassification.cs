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

// Metadata edit only. No submitted statements, answers, solutions, assets, bank
// memberships or source identifiers are written; revision clone retains them.
internal static class PracticeReviewedClassification
{
    internal const string Schema="tas-reviewed-task-classification-v1";
    internal const string Rubric="tas-profile-difficulty-v1";
    internal const string GeneralRubric="tas-task-difficulty-v1";
    internal const string Migration="20261230230000_PracticeReviewedClassification";
    internal const string ReceiptProvider="tas-bank-metadata-reviewed-classification-v1";
    internal const int MaxBody=512*1024, MaxPlanBody=MaxBody-2048, MaxRows=100, MaxMappings=16;
    internal static readonly string[] Levels=["Лёгкий","Средний","Сложный"];
    internal static int DifficultyOrder(string value){var i=Array.IndexOf(Levels,value);return i<0?Levels.Length:i;}
    internal static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){UnmappedMemberHandling=JsonUnmappedMemberHandling.Disallow};
    internal sealed record Scores(int Steps,int Method,int Branching,int Skills);
    internal sealed record Assessment(string Method,string Level,Scores? Scores,string? SourceDifficulty,string? SourceEvidenceSha256,string ReviewReason,string Reviewer);
    internal sealed record Taxonomy(string Exam,string Subject,int Number,string Topic,string Subtopic);
    internal sealed record TaxonomyMapping(Taxonomy From,Taxonomy To);
    internal sealed record Edit(Guid TaskId,int ExpectedRevision,string ExpectedDigest,string Provider,string SourceId,string? ExpectedDifficulty,Assessment? Assessment,TaxonomyMapping[]? Mappings);
    internal sealed record Request(string Schema,Edit[] Entries);
    internal sealed record ApplyRequest(Request Request,string Plan);
    internal sealed record Stored(Guid TaskId,int Revision,string Digest,string Provider,string SourceId,string Exam,string Subject,int Number,string Topic,string Subtopic,string? Difficulty);
    internal sealed record Change(Guid TaskId,int OldRevision,int NewRevision,string OldDigest,string NewDigest,string? OldDifficulty,string? NewDifficulty,Taxonomy OldPrimary,Taxonomy NewPrimary,TaxonomyMapping[] Mappings,Assessment? Assessment);
    internal sealed record Prepared(Change Change,Stored Stored,Taxonomy[] Classifications);
    internal sealed record LedgerEvidence(string Kind,string Provider,string SourceId,Taxonomy OldPrimary,Taxonomy NewPrimary,string? OldDifficulty,string? NewDifficulty,Assessment? Assessment,string? DifficultyProvenance,TaxonomyMapping[] Mappings,Taxonomy[] Canonical);
    internal sealed record LedgerRow(Guid TaskId,int Revision,int PreviousRevision,string PreviousDigest,string NewDigest,string Evidence,string PreviousRevisionDigest,string NewRevisionDigest,int LatestRevision,string ActualProvider,string ActualSourceId,string Exam,string Subject,int Number,string PreviousTopic,string PreviousSubtopic,string? PreviousDifficulty,string NewTopic,string NewSubtopic,string? NewDifficulty);
    internal static string SnapshotDigest(Guid workspace,string requestDigest,Change[] changes)=>Hash(new{kind=Schema,workspace,requestDigest,changes});
    internal static bool VerifiedCommitted(Guid workspace,Request request,string requestDigest,string storedSnapshot,LedgerRow[] ledger)
    {
        if(!ValidRequest(request)||requestDigest!=Hash(new{kind=Schema,request})||!PracticeAssetRef.ValidDigest(storedSnapshot)||ledger.Length!=request.Entries.Length)return false;
        var ordered=request.Entries.OrderBy(e=>e.TaskId).ToArray();var rows=ledger.OrderBy(l=>l.TaskId).ToArray();var changes=new List<Change>(rows.Length);
        for(var i=0;i<rows.Length;i++)
        {
            var row=rows[i];var e=ordered[i];
            if(row.TaskId!=e.TaskId||row.PreviousRevision!=e.ExpectedRevision||row.Revision!=e.ExpectedRevision+1||row.LatestRevision<row.Revision||row.PreviousDigest!=e.ExpectedDigest||row.PreviousRevisionDigest!=row.PreviousDigest||row.NewRevisionDigest!=row.NewDigest||row.ActualProvider!=e.Provider||row.ActualSourceId!=e.SourceId||!PracticeAssetRef.ValidDigest(row.NewDigest))return false;
            LedgerEvidence? v;try{v=JsonSerializer.Deserialize<LedgerEvidence>(row.Evidence,Json);}catch(JsonException){return false;}
            if(v is null||v.Kind!=Schema||v.Provider!=e.Provider||v.SourceId!=e.SourceId||v.OldDifficulty!=e.ExpectedDifficulty||v.OldDifficulty!=row.PreviousDifficulty||v.NewDifficulty!=row.NewDifficulty||v.NewDifficulty!=(e.Assessment?.Level??e.ExpectedDifficulty)||v.Assessment!=e.Assessment||
               v.OldPrimary!=new Taxonomy(row.Exam,row.Subject,row.Number,row.PreviousTopic,row.PreviousSubtopic)||v.NewPrimary!=new Taxonomy(row.Exam,row.Subject,row.Number,row.NewTopic,row.NewSubtopic)||
               v.DifficultyProvenance!=(e.Assessment is null?null:Estimated(e.Assessment.Method)?"estimated":"explicit-source")||v.Mappings is null||Hash(v.Mappings)!=Hash(e.Mappings??[])||v.Canonical is null||v.Canonical.Length is <1 or >MaxMappings||!v.Canonical.All(ValidTaxonomy)||!ValidTaxonomy(v.OldPrimary)||!ValidTaxonomy(v.NewPrimary)||!v.Canonical.Contains(v.NewPrimary)||!SameScope(v.OldPrimary,v.NewPrimary))return false;
            var expectedDigest=Hash(new{kind=Schema,taskId=row.TaskId,previousRevision=row.PreviousRevision,previousDigest=row.PreviousDigest,revision=row.Revision,primary=v.NewPrimary,difficulty=v.NewDifficulty,classifications=v.Canonical,review=v.Assessment,mappings=v.Mappings});
            if(expectedDigest!=row.NewDigest)return false;
            changes.Add(new(row.TaskId,row.PreviousRevision,row.Revision,row.PreviousDigest,row.NewDigest,v.OldDifficulty,v.NewDifficulty,v.OldPrimary,v.NewPrimary,v.Mappings,v.Assessment));
        }
        return SnapshotDigest(workspace,requestDigest,changes.ToArray())==storedSnapshot;
    }
    private static async Task<LedgerRow[]> ReadLedger(PlatformDbContext db,Guid workspace,string requestDigest,CancellationToken ct)=>await db.Database.SqlQuery<LedgerRow>($"""
        SELECT e.task_id AS "TaskId",e.revision AS "Revision",e.previous_revision AS "PreviousRevision",e.previous_digest AS "PreviousDigest",e.new_digest AS "NewDigest",e.evidence::text AS "Evidence",a.content_digest AS "PreviousRevisionDigest",b.content_digest AS "NewRevisionDigest",t.latest_revision AS "LatestRevision",t.provider AS "ActualProvider",t.source_id AS "ActualSourceId",a.exam AS "Exam",a.subject AS "Subject",a.number AS "Number",a.topic AS "PreviousTopic",a.subtopic AS "PreviousSubtopic",a.difficulty AS "PreviousDifficulty",b.topic AS "NewTopic",b.subtopic AS "NewSubtopic",b.difficulty AS "NewDifficulty"
        FROM platform."PracticeReviewedClassificationEvents" e
        JOIN platform."PracticeTaskRevisions" a ON (e.workspace_id,e.task_id,e.previous_revision)=(a.workspace_id,a.task_id,a.revision)
        JOIN platform."PracticeTaskRevisions" b ON (e.workspace_id,e.task_id,e.revision)=(b.workspace_id,b.task_id,b.revision)
        JOIN platform."PracticeTasks" t ON (e.workspace_id,e.task_id)=(t.workspace_id,t.id)
        WHERE e.workspace_id={workspace} AND e.request_digest={requestDigest} AND (a.exam,a.subject,a.number)=(b.exam,b.subject,b.number) ORDER BY e.task_id LIMIT 101
        """).ToArrayAsync(ct);
    internal static string Hash(object x)=>PracticeEndpoints.Digest(JsonSerializer.Serialize(x,Json));
    private static void Need(bool condition,string code){if(!condition)throw new PracticeImportRejected(code);}
    private static bool Text(string? x,int max,bool empty=false)=>x is not null&&x.Length<=max&&(empty||!string.IsNullOrWhiteSpace(x))&&x==x.Trim()&&!x.Any(char.IsControl);
    private static bool SameScope(Taxonomy a,Taxonomy b)=>a.Exam==b.Exam&&a.Subject==b.Subject&&a.Number==b.Number;
    private static bool ValidTaxonomy(Taxonomy? t)=>t is not null&&Text(t.Exam,128)&&Text(t.Subject,200)&&t.Number is >=1 and <=1000&&Text(t.Topic,300)&&Text(t.Subtopic,300,true);
    private static bool ProfileScope(Taxonomy t)=>t.Exam=="ЕГЭ (профильный уровень)"&&t.Subject=="Математика"&&t.Number is >=1 and <=19;
    private static bool Estimated(string method)=>method is Rubric or GeneralRubric;
    internal static string? Level(Scores? s)=>s is null||s.Steps is <0 or >3||s.Method is <0 or >2||s.Branching is <0 or >2||s.Skills is <0 or >2?null:
        (s.Steps+s.Method+s.Branching+s.Skills) switch {<=2=>Levels[0],<=5=>Levels[1],_=>Levels[2]};
    internal static string? SourceLevel(string? raw)=>raw?.Trim().ToLowerInvariant() switch {"лёгкий" or "легкий"=>Levels[0],"средний"=>Levels[1],"сложный"=>Levels[2],_=>null};
    internal static bool ValidAssessment(Assessment? a)=>a is not null&&Levels.Contains(a.Level,StringComparer.Ordinal)&&Text(a.ReviewReason,600)&&Text(a.Reviewer,120)&&
        (Estimated(a.Method)&&Level(a.Scores)==a.Level&&a.SourceDifficulty is null&&a.SourceEvidenceSha256 is null||
         a.Method=="source-explicit-difficulty-v1"&&a.Scores is null&&Text(a.SourceDifficulty,100)&&SourceLevel(a.SourceDifficulty)==a.Level&&PracticeAssetRef.ValidDigest(a.SourceEvidenceSha256??""));
    internal static bool ValidRequest(Request? r)=>r is not null&&r.Schema==Schema&&r.Entries is {Length:>0 and <=MaxRows}&&
        r.Entries.All(e=>e is not null&&e.TaskId!=Guid.Empty&&e.ExpectedRevision is >0 and <int.MaxValue&&PracticeAssetRef.ValidDigest(e.ExpectedDigest??"")&&Text(e.Provider,100)&&Text(e.SourceId,300)&&
            (e.ExpectedDifficulty is null||Text(e.ExpectedDifficulty,100,true))&&(e.Assessment is null||ValidAssessment(e.Assessment))&&
            (e.Assessment is not null||e.Mappings is {Length:>0})&&(e.Mappings is null||e.Mappings.Length<=MaxMappings&&e.Mappings.All(m=>m is not null&&ValidTaxonomy(m.From)&&ValidTaxonomy(m.To)&&SameScope(m.From,m.To))&&e.Mappings.Select(m=>m.From).Distinct().Count()==e.Mappings.Length))&&
        r.Entries.Select(e=>e.TaskId).Distinct().Count()==r.Entries.Length;
    internal static Prepared Prepare(Edit e,Stored current,Taxonomy[] source)
    {
        Need(current.TaskId==e.TaskId&&current.Revision==e.ExpectedRevision&&current.Digest==e.ExpectedDigest&&current.Provider==e.Provider&&current.SourceId==e.SourceId&&current.Difficulty==e.ExpectedDifficulty,"PRACTICE_CLASSIFICATION_STALE");
        var primary=new Taxonomy(current.Exam,current.Subject,current.Number,current.Topic,current.Subtopic);
        Need(ValidTaxonomy(primary)&&source.Length is >0 and <=MaxMappings&&source.All(ValidTaxonomy)&&source.Contains(primary),"PRACTICE_CLASSIFICATION_SCOPE");
        Need(e.Assessment?.Method!=Rubric||ProfileScope(primary),"PRACTICE_CLASSIFICATION_SCOPE");
        // Each mapping targets one actually stored classification, not a guessed
        // reassignment of number/exam/subject. Every untouched classification is kept.
        var mapping=e.Mappings??[];
        Need(mapping.All(m=>source.Contains(m.From)&&SameScope(m.From,m.To)),"PRACTICE_CLASSIFICATION_TAXONOMY");
        var map=mapping.ToDictionary(m=>m.From,m=>m.To);
        var canonical=source.Select(t=>map.GetValueOrDefault(t,t)).Distinct().OrderBy(t=>t.Exam,StringComparer.Ordinal).ThenBy(t=>t.Subject,StringComparer.Ordinal).ThenBy(t=>t.Number).ThenBy(t=>t.Topic,StringComparer.Ordinal).ThenBy(t=>t.Subtopic,StringComparer.Ordinal).ToArray();
        var nextPrimary=map.GetValueOrDefault(primary,primary);
        var difficulty=e.Assessment?.Level??current.Difficulty;
        // Do not overwrite an existing nonempty difficulty silently. A later
        // re-calibration requires its own expressly reviewed change contract.
        Need(string.IsNullOrEmpty(current.Difficulty)||difficulty==current.Difficulty,"PRACTICE_CLASSIFICATION_DIFFICULTY_EXISTS");
        Need(difficulty!=current.Difficulty||nextPrimary!=primary||!source.ToHashSet().SetEquals(canonical),"PRACTICE_CLASSIFICATION_NO_CHANGE");
        var next=checked(current.Revision+1);
        var digest=Hash(new{kind=Schema,taskId=current.TaskId,previousRevision=current.Revision,previousDigest=current.Digest,revision=next,primary=nextPrimary,difficulty,classifications=canonical,review=e.Assessment,mappings=mapping});
        return new(new(e.TaskId,current.Revision,next,current.Digest,digest,current.Difficulty,difficulty,primary,nextPrimary,mapping,e.Assessment),current,canonical);
    }
    private static async Task<Stored?> ReadCurrent(PlatformDbContext db,Guid w,Guid id,CancellationToken ct)=>await db.Database.SqlQuery<Stored>($"""
        SELECT t.id AS "TaskId",r.revision AS "Revision",r.content_digest AS "Digest",t.provider AS "Provider",t.source_id AS "SourceId",r.exam AS "Exam",r.subject AS "Subject",r.number AS "Number",r.topic AS "Topic",r.subtopic AS "Subtopic",r.difficulty AS "Difficulty"
        FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
        WHERE t.workspace_id={w} AND t.id={id}
        """).SingleOrDefaultAsync(ct);
    private static async Task<Taxonomy[]> ReadClassifications(PlatformDbContext db,Guid w,Guid id,int rev,CancellationToken ct)=>await db.Database.SqlQuery<Taxonomy>($"""
        SELECT exam AS "Exam",subject AS "Subject",number AS "Number",topic AS "Topic",subtopic AS "Subtopic"
        FROM platform."PracticeTaskClassifications" WHERE workspace_id={w} AND task_id={id} AND revision={rev}
        ORDER BY exam,subject,number,topic,subtopic LIMIT 17
        """).ToArrayAsync(ct);
    // All reviewed source metadata lives in immutable revisions and a ledger.
    // Never allow a later ordinary archive to silently replace it (exact prior
    // committed snapshot retries are already returned before this guard).
    internal static async Task RequireOrdinaryImportPreservationAsync(PlatformDbContext db,Guid w,string provider,PracticeImportTask[] tasks,CancellationToken ct)
    {
        if(tasks.Length==0||!(await db.Database.GetAppliedMigrationsAsync(ct)).Contains(Migration))return;
        var ids=tasks.Select(t=>PracticeImport.StableId(w,provider,"task",t.SourceId)).ToArray();
        Need(!await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS(SELECT 1 FROM platform."PracticeReviewedClassificationEvents" e WHERE e.workspace_id={w} AND e.task_id=ANY({ids})) AS "Value"
            """).SingleAsync(ct),"PRACTICE_IMPORT_REVIEWED_CLASSIFICATION_EXISTS");
    }
    internal static async Task<Prepared[]> ReadPlanAsync(PlatformDbContext db,Guid w,Request r,CancellationToken ct)
    {
        Need(ValidRequest(r),"PRACTICE_CLASSIFICATION_REQUEST");
        var result=new List<Prepared>(r.Entries.Length);
        foreach(var e in r.Entries.OrderBy(e=>e.TaskId))
        {
            var current=await ReadCurrent(db,w,e.TaskId,ct);Need(current is not null,"PRACTICE_CLASSIFICATION_STALE");
            result.Add(Prepare(e,current!,await ReadClassifications(db,w,e.TaskId,current!.Revision,ct)));
        }
        return result.ToArray();
    }
    internal static async Task CloneAsync(PlatformDbContext db,Guid w,Guid member,Prepared p,string requestDigest,DateTimeOffset now,CancellationToken ct)
    {
        var c=p.Change;var id=c.TaskId;var old=c.OldRevision;var next=c.NewRevision;
        Need(await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,content_digest)
            SELECT workspace_id,task_id,{next},source_url,exam,subject,number,{c.NewPrimary.Topic},{c.NewPrimary.Subtopic},family_id,{c.NewDifficulty},stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,{c.NewDigest}
            FROM platform."PracticeTaskRevisions" WHERE workspace_id={w} AND task_id={id} AND revision={old} AND content_digest={c.OldDigest}
            """,ct)==1,"PRACTICE_CLASSIFICATION_STALE");
        Need(await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions)
            SELECT workspace_id,task_id,{next},answer,solutions FROM platform."PracticeTaskAnswers" WHERE workspace_id={w} AND task_id={id} AND revision={old}
            """,ct)==1,"PRACTICE_CLASSIFICATION_ANSWER_MISSING");
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeTaskAssets"(workspace_id,task_id,revision,asset_id)
            SELECT workspace_id,task_id,{next},asset_id FROM platform."PracticeTaskAssets" WHERE workspace_id={w} AND task_id={id} AND revision={old}
            """,ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeTaskBanks"(workspace_id,task_id,revision,bank_id,source_ref,year)
            SELECT workspace_id,task_id,{next},bank_id,source_ref,year FROM platform."PracticeTaskBanks" WHERE workspace_id={w} AND task_id={id} AND revision={old}
            """,ct);
        foreach(var t in p.Classifications)
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeTaskClassifications"(workspace_id,task_id,revision,exam,subject,number,topic,subtopic)
                VALUES({w},{id},{next},{t.Exam},{t.Subject},{t.Number},{t.Topic},{t.Subtopic})
                """,ct);
        var evidence=JsonSerializer.Serialize(new{kind=Schema,provider=p.Stored.Provider,sourceId=p.Stored.SourceId,oldPrimary=c.OldPrimary,newPrimary=c.NewPrimary,oldDifficulty=c.OldDifficulty,newDifficulty=c.NewDifficulty,assessment=c.Assessment,difficultyProvenance=c.Assessment is null?null:Estimated(c.Assessment.Method)?"estimated":"explicit-source",mappings=c.Mappings,canonical=p.Classifications},Json);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeReviewedClassificationEvents"(workspace_id,task_id,revision,previous_revision,actor_member_id,request_digest,previous_digest,new_digest,evidence,created_at)
            VALUES({w},{id},{next},{old},{member},{requestDigest},{c.OldDigest},{c.NewDigest},CAST({evidence} AS jsonb),{now})
            """,ct);
        Need(await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."PracticeTasks" SET latest_revision={next} WHERE workspace_id={w} AND id={id} AND latest_revision={old}
            """,ct)==1,"PRACTICE_CLASSIFICATION_STALE");
    }
    internal static void Map(RouteGroupBuilder owner)
    {
        owner.MapPost("/classification/plan",Plan).RequireRateLimiting("practice-bank-audit").WithMetadata(new RequestSizeLimitAttribute(MaxPlanBody));
        owner.MapPost("/classification/apply",Apply).RequireRateLimiting("file-uploads").WithMetadata(new RequestSizeLimitAttribute(MaxBody));
    }
    private static Task<IResult> Plan(HttpContext h,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)=>Run(h,p,db,cfg,env,authorization,clock,signer,false,ct);
    private static Task<IResult> Apply(HttpContext h,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)=>Run(h,p,db,cfg,env,authorization,clock,signer,true,ct);
    private static IResult Error(int status,string code)=>Results.Json(new{code},statusCode:status);
    private static async Task<IResult> Run(HttpContext h,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,bool apply,CancellationToken ct)
    {
        if(!PracticeOwnerBankMetadataEndpoints.Actor(p,out var w,out var member)||!PracticeOwnerBankMetadataEndpoints.ExactOrigin(h.Request)||!PracticeOwnerImportEndpoints.PrimaryBinding(cfg,env,w))return Results.Forbid();
        var limit=apply?MaxBody:MaxPlanBody;
        if(!h.Request.HasJsonContentType()||h.Request.ContentLength>limit)return Error(400,"PRACTICE_CLASSIFICATION_REQUEST");
        try
        {
            using var body=new MemoryStream();await PracticeOwnerImportEndpoints.CopyBounded(h.Request.Body,body,limit,ct);var bytes=body.ToArray();
            var submit=apply?JsonSerializer.Deserialize<ApplyRequest>(bytes,Json):null;
            var request=apply?submit?.Request:JsonSerializer.Deserialize<Request>(bytes,Json);
            if(!ValidRequest(request))return Error(400,"PRACTICE_CLASSIFICATION_REQUEST");
            var requestDigest=Hash(new{kind=Schema,request});var now=clock.GetUtcNow();
            if(apply&&!signer.Verify(submit?.Plan,w,member,requestDigest,now,out _))return Error(409,"PRACTICE_CLASSIFICATION_PLAN_MISMATCH");
            await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted,ct);
            // Live teacher membership/session row locks on both phases. Plan makes
            // no data writes; a read-only transaction cannot take these row locks.
            await db.Database.ExecuteSqlRawAsync("SET LOCAL lock_timeout='10s'; SET LOCAL statement_timeout='30s'",ct);
            var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
            if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock,"workspace-owner"))return Results.Forbid();
            if(!(await db.Database.GetAppliedMigrationsAsync(ct)).Contains(Migration))return Error(409,"PRACTICE_CLASSIFICATION_MIGRATION");
            var receipt=await db.Database.SqlQuery<string>($"SELECT manifest_digest AS \"Value\" FROM platform.\"PracticeImportReceipts\" WHERE workspace_id={w} AND provider={ReceiptProvider} AND snapshot_id={requestDigest}").SingleOrDefaultAsync(ct);
            if(receipt is not null)
            {
                // A receipt alone is not a proof of publication. Bind the complete
                // reviewed ledger, immutable old/new revision digests and current
                // lineage to the exact requested rows before acknowledging retry.
                if(!VerifiedCommitted(w,request!,requestDigest,receipt,await ReadLedger(db,w,requestDigest,ct))||
                   apply&&(!signer.Verify(submit!.Plan,w,member,requestDigest,clock.GetUtcNow(),out var priorPlan)||priorPlan!=receipt))return Error(409,"PRACTICE_CLASSIFICATION_RECEIPT_MISMATCH");
                return Results.Ok(new{schema=Schema,requestDigest,snapshotDigest=receipt,alreadyCommitted=true,changes=Array.Empty<Change>()});
            }
            var prepared=await ReadPlanAsync(db,w,request!,ct);var changes=prepared.Select(x=>x.Change).ToArray();var snapshot=SnapshotDigest(w,requestDigest,changes);
            if(!apply)return Results.Ok(new{schema=Schema,requestDigest,snapshotDigest=snapshot,alreadyCommitted=false,changes,plan=signer.Create(w,member,requestDigest,snapshot,now),expiresAt=now.AddSeconds(PracticeImportPlanSigner.LifetimeSeconds)});
            if(!signer.Verify(submit!.Plan,w,member,requestDigest,clock.GetUtcNow(),out var expected)||expected!=snapshot)return Error(409,"PRACTICE_CLASSIFICATION_PLAN_MISMATCH");
            foreach(var x in prepared)await CloneAsync(db,w,member,x,requestDigest,now,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at)
                VALUES({w},{ReceiptProvider},{requestDigest},{snapshot},{now})
                """,ct);
            await tx.CommitAsync(ct);
            return Results.Ok(new{schema=Schema,requestDigest,snapshotDigest=snapshot,alreadyCommitted=false,changes});
        }
        catch(JsonException){return Error(400,"PRACTICE_CLASSIFICATION_REQUEST");}
        catch(BadHttpRequestException e) when(e.StatusCode==413){return Error(413,"PRACTICE_CLASSIFICATION_REQUEST");}
        catch(IOException) when(!ct.IsCancellationRequested){return Error(400,"PRACTICE_CLASSIFICATION_REQUEST");}
        catch(PracticeImportRejected e){return Error(409,e.Message);}
    }
}
