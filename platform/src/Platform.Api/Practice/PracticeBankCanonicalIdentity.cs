using System.Data;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// Explicit reviewed identity relation. Old bank IDs, old membership rows and
// every pinned revision remain unchanged. No title-only merge or auto-alias.
internal static class PracticeBankCanonicalIdentity
{
    internal const string Migration="20261229193000_PracticeBankIdentityAliases";
    internal const string Alias="profimatika",Canonical="bank-zadach-profimatika",Label="Профиматика",Provider="bank-zadach";
    private const int MaxBody=8192;
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web)
    {UnmappedMemberHandling=JsonUnmappedMemberHandling.Disallow,PropertyNameCaseInsensitive=false,AllowDuplicateProperties=false,MaxDepth=8};
    internal sealed record LegacyRow(Guid TaskId,string Provider,string SourceId,int Revision,string ContentDigest,string SourceRef,int? Year,
        string Exam,string Subject,int Number,bool IsLatest,string? SourceUrl);
    internal sealed record AliasEvent(int Revision,string CanonicalBankId,string RawLabel,string SourceProvider,string LegacyEvidenceDigest,
        string SourceEvidenceSha256,string Reviewer,string IndependentReviewer,bool Active);
    internal sealed record ScopeCounts(int LatestTasks,int MembershipRows,int VerifiedLatestCards);
    internal sealed record ProvenanceReceipt(string Provider,string Digest);
    internal sealed record Snapshot(string[] BankIds,LegacyRow[] LegacyRows,AliasEvent? Mapping,string LegacyEvidenceDigest,string SnapshotDigest,ScopeCounts CanonicalScope,ProvenanceReceipt[] LegacyReceipts,int AmbiguousRelations,string CanonicalScopeDigest);
    internal sealed record AliasRequest(string Action,int ExpectedRevision,string ExpectedSnapshotDigest,string ObservedSourceId,string ObservedSourceRef,string ObservedSourceUrl,
        string RawLabel,string SourceEvidenceSha256,string Reviewer,string IndependentReviewer);
    internal sealed record AliasApply(AliasRequest Request,string Plan);
    private static bool Hash(string? s)=>PracticeAssetRef.ValidDigest(s);
    private static bool Text(string? s,int max)=>s is {Length:>0}&&s.Length<=max&&s==s.Trim()&&!s.Any(char.IsControl);
    private static string Digest(object x)=>PracticeEndpoints.Digest(JsonSerializer.Serialize(x,Json));
    private static void Need(bool condition,string code){if(!condition)throw new PracticeImportRejected(code);}
    private static bool SafeSourceRef(string? s)=>Text(s,2048)&&Uri.TryCreate(s,UriKind.Absolute,out var uri)&&uri.Scheme=="https"&&uri.Host=="bank-zadach.ru"&&
        uri.UserInfo.Length==0&&uri.IsDefaultPort&&uri.Query.Length==0&&uri.Fragment.Length==0&&uri.AbsolutePath.StartsWith("/task/",StringComparison.Ordinal);
    private static string? PublicCardUrl(LegacyRow row)
    {
        var fromMembership=SafeSourceRef(row.SourceRef)?row.SourceRef:null;
        var fromRevision=SafeSourceRef(row.SourceUrl)?row.SourceUrl:null;
        if(fromMembership is not null&&fromRevision is not null&&fromMembership!=fromRevision)return null;
        var url=fromMembership??fromRevision;if(url is null)return null;
        // Exact visible provider identity, not a thematic or guessed ordinal.
        var id=row.SourceId;
        if(SafeSourceRef(id))return id==url?url:null;
        var uri=new Uri(url);
        return uri.AbsolutePath=="/task/"+id?url:null;
    }
    internal static bool SourceFamily(string provider)=>provider is "bank-zadach" or "bank-zadach-pdf";
    internal static async Task<AliasEvent?> CurrentAsync(PlatformDbContext db,Guid workspace,CancellationToken ct)
        =>await db.Database.SqlQuery<AliasEvent>($"""
            SELECT revision AS "Revision",canonical_bank_id AS "CanonicalBankId",raw_label AS "RawLabel",source_provider AS "SourceProvider",
                legacy_evidence_digest AS "LegacyEvidenceDigest",source_evidence_sha256 AS "SourceEvidenceSha256",reviewer AS "Reviewer",
                independent_reviewer AS "IndependentReviewer",active AS "Active"
            FROM platform."PracticeBankIdentityAliasEvents"
            WHERE workspace_id={workspace} AND alias_bank_id={Alias} ORDER BY revision DESC LIMIT 1
            """).SingleOrDefaultAsync(ct);
    internal static async Task<Snapshot> ReadAsync(PlatformDbContext db,Guid workspace,CancellationToken ct)
    {
        var ids=await db.Database.SqlQuery<string>($"""
            SELECT bank_id AS "Value" FROM platform."PracticeBanks" WHERE workspace_id={workspace} AND title={Label} ORDER BY bank_id LIMIT 4
            """).ToArrayAsync(ct);
        var legacy=await db.Database.SqlQuery<LegacyRow>($"""
            SELECT m.task_id AS "TaskId",t.provider AS "Provider",t.source_id AS "SourceId",m.revision AS "Revision",r.content_digest AS "ContentDigest",
                m.source_ref AS "SourceRef",m.year AS "Year",r.exam AS "Exam",r.subject AS "Subject",r.number AS "Number",(m.revision=t.latest_revision) AS "IsLatest",r.source_url AS "SourceUrl"
            FROM platform."PracticeTaskBanks" m JOIN platform."PracticeTasks" t ON (t.workspace_id,t.id)=(m.workspace_id,m.task_id)
             JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(m.workspace_id,m.task_id,m.revision)
            WHERE m.workspace_id={workspace} AND m.bank_id={Alias}
            ORDER BY m.task_id,m.revision,m.source_ref LIMIT 2
            """).ToArrayAsync(ct);
        var mapping=await CurrentAsync(db,workspace,ct);
        var ambiguous=await db.Database.SqlQuery<int>($"""
            WITH latest AS (SELECT DISTINCT ON(alias_bank_id) alias_bank_id,canonical_bank_id,active
                FROM platform."PracticeBankIdentityAliasEvents" WHERE workspace_id={workspace} ORDER BY alias_bank_id,revision DESC)
            SELECT count(*)::int AS "Value" FROM latest WHERE active AND
                (alias_bank_id={Canonical} OR canonical_bank_id={Alias} OR (canonical_bank_id={Canonical} AND alias_bank_id<>{Alias}))
            """).SingleAsync(ct);
        var canonicalRows=await db.Database.SqlQuery<LegacyRow>($"""
            SELECT m.task_id AS "TaskId",t.provider AS "Provider",t.source_id AS "SourceId",m.revision AS "Revision",r.content_digest AS "ContentDigest",
                m.source_ref AS "SourceRef",m.year AS "Year",r.exam AS "Exam",r.subject AS "Subject",r.number AS "Number",(m.revision=t.latest_revision) AS "IsLatest",r.source_url AS "SourceUrl"
            FROM platform."PracticeTaskBanks" m JOIN platform."PracticeTasks" t ON (t.workspace_id,t.id)=(m.workspace_id,m.task_id)
              JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(m.workspace_id,m.task_id,m.revision)
            WHERE m.workspace_id={workspace} AND m.bank_id={Canonical} AND t.provider={Provider} AND r.exam='ЕГЭ' AND r.subject='Информатика' AND r.number=17
            ORDER BY m.task_id,m.revision,m.source_ref LIMIT 257
            """).ToArrayAsync(ct);
        Need(canonicalRows.Length<=256,"PRACTICE_BANK_IDENTITY_SCOPE");
        var counts=new ScopeCounts(canonicalRows.Where(r=>r.IsLatest).Select(r=>r.TaskId).Distinct().Count(),canonicalRows.Length,
            canonicalRows.Where(r=>r.IsLatest&&PublicCardUrl(r) is not null).Select(r=>r.TaskId).Distinct().Count());
        // Only aggregate counts and this digest are exported, never the
        // counterpart's individual source records or any private fields.
        var canonicalDigest=Digest(canonicalRows);
        ProvenanceReceipt[] receipts=[];
        if(legacy is [var lr])
        {
            var prefix=$"{lr.TaskId:D}:{lr.Revision}:";
            receipts=await db.Database.SqlQuery<ProvenanceReceipt>($"""
                SELECT provider AS "Provider",manifest_digest AS "Digest" FROM platform."PracticeImportReceipts"
                WHERE workspace_id={workspace} AND provider='tas-bank-metadata-evidence-v1' AND starts_with(snapshot_id,{prefix})
                ORDER BY snapshot_id LIMIT 16
                """).ToArrayAsync(ct);
        }
        // All historical source evidence remains immutable; a later ordinary
        // canonical revision may make the old membership nonlatest without
        // invalidating its independently reviewed historical source identity.
        var evidence=Digest(legacy.Select(r=>new{r.TaskId,r.Provider,r.SourceId,r.Revision,r.ContentDigest,r.SourceRef,r.Year,r.Exam,r.Subject,r.Number,r.SourceUrl}).ToArray());
        var digest=Digest(new{version="tas-bank-identity-snapshot-v1",workspace,ids,legacy,mapping,evidence,counts,receipts,ambiguous,canonicalDigest});
        return new(ids,legacy,mapping,evidence,digest,counts,receipts,ambiguous,canonicalDigest);
    }
    internal static bool LegacyScope(Snapshot s)
        =>s.LegacyRows is [var row]&&
            row.Provider==Provider&&row.Exam=="ЕГЭ"&&row.Subject=="Информатика"&&row.Number==17&&row.TaskId!=Guid.Empty&&row.Revision>0&&
            Text(row.SourceId,300)&&(Regex.IsMatch(row.SourceId,@"\A[a-zA-Z0-9._:-]{1,300}\z")||SafeSourceRef(row.SourceId))&&Hash(row.ContentDigest)&&row.SourceRef is {Length:<=2048};
    internal static bool Scope(Snapshot s)=>LegacyScope(s)&&s.BankIds.SequenceEqual(new[]{Canonical,Alias},StringComparer.Ordinal)&&
        s.AmbiguousRelations==0&&s.CanonicalScope.VerifiedLatestCards>0&&PublicCardUrl(s.LegacyRows[0]) is not null;
    internal static bool Active(Snapshot s)=>Scope(s)&&s.Mapping is {Active:true} m&&m.CanonicalBankId==Canonical&&m.RawLabel==Label&&
        m.SourceProvider==Provider&&m.LegacyEvidenceDigest==s.LegacyEvidenceDigest&&Hash(m.SourceEvidenceSha256)&&Text(m.Reviewer,120)&&Text(m.IndependentReviewer,120)&&
        !string.Equals(m.Reviewer,m.IndependentReviewer,StringComparison.OrdinalIgnoreCase);
    // Title-unique behavior is preserved for unrelated labels/IDs. Duplicate
    // labels resolve only if the entire explicit reviewed identity set matches.
    internal static async Task<bool> IsCanonicalAttributionAsync(PlatformDbContext db,Guid w,string provider,string bankId,string label,CancellationToken ct)
    {
        if(PracticeMathEgeRegistration.IsReservedIdentity(bankId,label))return await PracticeMathEgeRegistration.IsActiveCanonicalAsync(db,w,provider,bankId,label,ct);
        var ids=await db.Database.SqlQuery<string>($"""
            SELECT bank_id AS "Value" FROM platform."PracticeBanks" WHERE workspace_id={w} AND title={label} ORDER BY bank_id LIMIT 4
            """).ToArrayAsync(ct);
        if(label==Label&&SourceFamily(provider))
        {
            if(bankId==Alias)return false;
            if(bankId==Canonical)
            {
                var eventRow=await CurrentAsync(db,w,ct);
                if(eventRow is not null||ids.Length!=1)
                    return Active(await ReadAsync(db,w,ct));
            }
        }
        // Unrelated unique titles retain the original invariant. No other
        // duplicate title can be admitted through this reviewed alias.
        return ids.Length==1&&ids[0]==bankId;
    }
    internal static bool ValidRequest(AliasRequest? r,Snapshot s)
    {
        if(r is null||r.Action is not ("register" or "revoke")||r.ExpectedRevision!=(s.Mapping?.Revision??0)||
            r.ExpectedSnapshotDigest!=s.SnapshotDigest||r.RawLabel!=Label||!Hash(r.SourceEvidenceSha256)||!Text(r.Reviewer,120)||
            !Text(r.IndependentReviewer,120)||string.Equals(r.Reviewer,r.IndependentReviewer,StringComparison.OrdinalIgnoreCase))return false;
        if(r.Action=="register")return Scope(s)&&s.Mapping is not {Active:true}&&r.ObservedSourceId==s.LegacyRows[0].SourceId&&r.ObservedSourceRef==s.LegacyRows[0].SourceRef&&r.ObservedSourceUrl==PublicCardUrl(s.LegacyRows[0]);
        // Conflict or drift must never prevent revocation of a previously
        // approved exact pair. It cannot authorize any new source assignment.
        return s.Mapping is {Active:true,CanonicalBankId:Canonical,RawLabel:Label,SourceProvider:Provider} m&&r.SourceEvidenceSha256==m.SourceEvidenceSha256;
    }
    internal static async Task RecordAsync(PlatformDbContext db,Guid w,Guid actor,AliasRequest r,Snapshot s,DateTimeOffset now,CancellationToken ct)
    {
        Need(ValidRequest(r,s),"PRACTICE_BANK_IDENTITY_STALE");
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeBankIdentityAliasEvents"(workspace_id,alias_bank_id,revision,canonical_bank_id,raw_label,source_provider,
                legacy_evidence_digest,source_evidence_sha256,reviewer,independent_reviewer,actor_member_id,active,created_at)
            VALUES({w},{Alias},{checked(r.ExpectedRevision+1)},{Canonical},{Label},{Provider},{s.LegacyEvidenceDigest},{r.SourceEvidenceSha256},
                {r.Reviewer},{r.IndependentReviewer},{actor},{r.Action=="register"},{now})
            """,ct);
    }
    internal static void Map(RouteGroupBuilder owner)
    {
        owner.MapPost("/identity/inspect",Inspect).RequireRateLimiting("practice-bank-audit").WithMetadata(new RequestSizeLimitAttribute(1024));
        owner.MapPost("/identity/plan",Plan).RequireRateLimiting("practice-bank-audit").WithMetadata(new RequestSizeLimitAttribute(MaxBody));
        owner.MapPost("/identity/apply",Apply).RequireRateLimiting("practice-bank-audit").WithMetadata(new RequestSizeLimitAttribute(MaxBody));
    }
    private static Task<IResult> Inspect(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,
        IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)=>Run(http,p,db,cfg,env,authorization,clock,signer,"inspect",ct);
    private static Task<IResult> Plan(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,
        IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)=>Run(http,p,db,cfg,env,authorization,clock,signer,"plan",ct);
    private static Task<IResult> Apply(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,
        IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)=>Run(http,p,db,cfg,env,authorization,clock,signer,"apply",ct);
    private static IResult Error(int status,string code)=>Results.Json(new{code},statusCode:status);
    private static async Task<IResult> Run(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,
        IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,string operation,CancellationToken ct)
    {
        if(!PracticeOwnerBankMetadataEndpoints.Actor(p,out var w,out var member)||!PracticeOwnerBankMetadataEndpoints.ExactOrigin(http.Request)||
            !PracticeOwnerImportEndpoints.PrimaryBinding(cfg,env,w))return Results.Forbid();
        try
        {
            await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted,ct);
            await db.Database.ExecuteSqlRawAsync("SET LOCAL lock_timeout='10s'; SET LOCAL statement_timeout='30s'",ct);
            var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
            if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock,"workspace-owner"))return Results.Forbid();
            if(!(await db.Database.GetAppliedMigrationsAsync(ct)).Contains(Migration))return Error(409,"PRACTICE_BANK_IDENTITY_MIGRATION");
            var snapshot=await ReadAsync(db,w,ct);
            // Expose only this specific legacy scope; unknown source records
            // never leave the server. An active but conflicted mapping can
            // still be revoked using its signed snapshot.
            if(operation=="inspect")
            {
                var publicRows=LegacyScope(snapshot)?snapshot.LegacyRows:[];
                var safe=new{schema="tas-bank-identity-snapshot-v1",aliasBankId=Alias,canonicalBankId=Canonical,rawLabel=Label,
                    legacyMemberships=publicRows,sourceCardUrl=LegacyScope(snapshot)?PublicCardUrl(snapshot.LegacyRows[0]):null,latestTasks=publicRows.Count(r=>r.IsLatest),historicalMemberships=publicRows.Length,
                    canonicalScope=snapshot.CanonicalScope,canonicalScopeDigest=snapshot.CanonicalScopeDigest,legacyReceipts=LegacyScope(snapshot)?snapshot.LegacyReceipts:[],
                    aliasRevision=snapshot.Mapping?.Revision??0,active=Active(snapshot),registered=snapshot.Mapping is {Active:true},
                    sourceEvidenceSha256=snapshot.Mapping?.SourceEvidenceSha256,scopeAdmissible=Scope(snapshot),ambiguousRelations=snapshot.AmbiguousRelations,snapshotDigest=snapshot.SnapshotDigest,legacyEvidenceDigest=snapshot.LegacyEvidenceDigest};
                try{PracticeBankAudit.CheckReferences(JsonSerializer.SerializeToElement(safe,Json));}catch(PracticeBankAuditRejected){return Error(409,"PRACTICE_BANK_IDENTITY_SCOPE");}
                return Results.Ok(safe);
            }
            if(!string.Equals(http.Request.ContentType,"application/json",StringComparison.OrdinalIgnoreCase)||http.Request.ContentLength is >MaxBody)
                return Error(400,"PRACTICE_BANK_IDENTITY_REQUEST");
            using var body=new MemoryStream();await PracticeOwnerImportEndpoints.CopyBounded(http.Request.Body,body,MaxBody,ct);
            var bytes=body.ToArray();AliasApply? submit=null;
            if(operation=="apply")submit=JsonSerializer.Deserialize<AliasApply>(bytes,Json);
            var request=operation=="apply"?submit?.Request:JsonSerializer.Deserialize<AliasRequest>(bytes,Json);
            if(!ValidRequest(request,snapshot))return Error(409,"PRACTICE_BANK_IDENTITY_STALE");
            var requestDigest=Digest(new{version="tas-bank-identity-request-v1",aliasBankId=Alias,canonicalBankId=Canonical,sourceProvider=Provider,request});
            var now=clock.GetUtcNow();
            if(operation=="plan")return Results.Ok(new{schema="tas-bank-identity-plan-v1",aliasBankId=Alias,canonicalBankId=Canonical,rawLabel=Label,
                requestDigest,snapshotDigest=snapshot.SnapshotDigest,plan=signer.Create(w,member,requestDigest,snapshot.SnapshotDigest,now),
                expiresAt=now.AddSeconds(PracticeImportPlanSigner.LifetimeSeconds)});
            if(submit is null||!signer.Verify(submit.Plan,w,member,requestDigest,now,out var expected)||expected!=snapshot.SnapshotDigest)
                return Error(409,"PRACTICE_BANK_IDENTITY_PLAN_MISMATCH");
            await RecordAsync(db,w,member,request!,snapshot,now,ct);await tx.CommitAsync(ct);
            return Results.Ok(new{schema="tas-bank-identity-result-v1",aliasBankId=Alias,canonicalBankId=Canonical,rawLabel=Label,
                revision=request!.ExpectedRevision+1,active=request.Action=="register",requestDigest,sourceEvidenceSha256=request.SourceEvidenceSha256});
        }
        catch(JsonException){return Error(400,"PRACTICE_BANK_IDENTITY_REQUEST");}
        catch(BadHttpRequestException e) when(e.StatusCode==413){return Error(413,"PRACTICE_BANK_IDENTITY_REQUEST");}
        catch(IOException) when(!ct.IsCancellationRequested){return Error(400,"PRACTICE_BANK_IDENTITY_REQUEST");}
        catch(PracticeImportRejected e){return Error(409,e.Message);}
    }
}
