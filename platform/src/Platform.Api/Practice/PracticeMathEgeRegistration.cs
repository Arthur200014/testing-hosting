using System.Data;
using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// A named, owner-reviewed canonical source bank, not an alias. Creating the
// registry entry does not assign ANY task, edit an existing bank, or touch S3.
internal static class PracticeMathEgeRegistration
{
    internal const string Migration="20261229220000_PracticeBankCanonicalRegistration";
    internal const string BankId="bank-zadach-mathege",Label="MathЕГЭ",Provider="bank-zadach";
    internal const string ReceiptSha="db1ded7271193113b05b4d3f31869d789322423c53467d57d73189256aa302b0";
    private const int MaxBody=8192,ReceiptBytes=2560;
    private const string CandidateProvider="bank-zadach-pdf",CandidateSource="pdf:1fcc43f6f0bf38868191689df9f4756223ca2b0f93162a6effea827167c47999:34";
    private const string CandidateDigest="43239abf5fa499d7b5a092dd491868c915416df40bf992d029edebfa2bac65e8",CandidateStatement="c4f284873cebefd9c7e066ff7fd9149fc906702d6df2fa292d9af63ade979395";
    private const string CandidateRoute="https://bank-zadach.ru/tasks/4193db0b-64a5-4291-90c2-395661c3b8d7";
    private const string Uuid="b7f078ec-7eab-4f78-886a-470f914987c7",CardUrl="https://bank-zadach.ru/task/logarifmy-najdite-znachenie-vyrazheniya-64log8sqrt3";
    private const string RequestedUrl="https://bank-zadach.ru/task/"+Uuid;
    private const string CardSourceText="Условие, ответ и разбор задачи Вычисления и преобразования MathЕГЭ",ObservedPageTitle="Логарифмы: Найдите значение выражения · ЕГЭ №7 — Профиматика";
    private const string Reviewer="Dot source observation",IndependentReviewer="Independent source reviewer";
    private static readonly Guid CandidateTask=new("1f92d788-47c6-8f71-3e1f-2e063d106209");
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web){UnmappedMemberHandling=JsonUnmappedMemberHandling.Disallow,PropertyNameCaseInsensitive=false,AllowDuplicateProperties=false,MaxDepth=12};
    internal sealed record BankRow(string BankId,string Title);
    internal sealed record RegistrationEvent(int Revision,string RawLabel,string SourceProvider,string SourceEvidenceSha256,string CandidateDigest,string Reviewer,string IndependentReviewer,bool Active);
    internal sealed record PublicCandidate(Guid TaskId,int Revision,string ContentDigest,string Provider,string SourceId,string SourceUrl,string Exam,string Subject,int Number,string Topic,string Subtopic,string StatementExactDigest,bool Unknown);
    private sealed record StoredCandidate(Guid TaskId,int Revision,string ContentDigest,string Provider,string SourceId,string? SourceUrl,string Exam,string Subject,int Number,string Topic,string Subtopic,string Statement,bool Unknown);
    internal sealed record Snapshot(BankRow[] Collisions,RegistrationEvent? Mapping,PublicCandidate? Candidate,string SnapshotDigest);
    internal sealed record RegisterRequest([property:JsonRequired] string Action,[property:JsonRequired] int ExpectedRevision,[property:JsonRequired] string ExpectedSnapshotDigest,[property:JsonRequired] string? ReceiptBase64);
    internal sealed record RegisterApply([property:JsonRequired] RegisterRequest Request,[property:JsonRequired] string Plan);
    private static string Digest(object x)=>PracticeEndpoints.Digest(JsonSerializer.Serialize(x,Json));
    private static string Hash(byte[] bytes)=>Convert.ToHexStringLower(SHA256.HashData(bytes));
    private static void Need(bool condition,string code){if(!condition)throw new PracticeImportRejected(code);}
    // Explicit, conservative collision fingerprint for this single named
    // mixed-script bank. Never use this key to merge or assign an identity.
    internal static string CollisionKey(string? value)
    {
        if(value is null)return "";var b=new StringBuilder();
        foreach(var c in value.Normalize(NormalizationForm.FormKC).ToUpperInvariant())
        {
            if(char.IsWhiteSpace(c)||char.GetUnicodeCategory(c)==UnicodeCategory.Format||c is '-' or '_' or '.')continue;
            b.Append(c switch{'М' or 'Μ'=>'M','А' or 'Α'=>'A','Т' or 'Τ'=>'T','Н' or 'Η'=>'H','Е' or 'Ε' or 'Э'=>'E','Г' or 'Γ'=>'G',_=>c});
        }
        return b.ToString();
    }
    internal static bool IsReservedIdentity(string bankId,string? title)
    {
        var nameKey=CollisionKey(Label);var idKey=CollisionKey(BankId);var i=CollisionKey(bankId);var t=CollisionKey(title);
        return i==idKey||i==nameKey||t==nameKey||t==idKey;
    }
    private static bool Keys(JsonElement value,string[] expected)=>value.ValueKind==JsonValueKind.Object&&value.EnumerateObject().Select(x=>x.Name).Order(StringComparer.Ordinal).SequenceEqual(expected.Order(StringComparer.Ordinal),StringComparer.Ordinal);
    private static string? Text(JsonElement r,string name)=>r.ValueKind==JsonValueKind.Object&&r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.String?x.GetString():null;
    private static int Int(JsonElement r,string name)=>r.ValueKind==JsonValueKind.Object&&r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.Number&&x.TryGetInt32(out var n)?n:-1;
    private static bool False(JsonElement r,string name)=>r.ValueKind==JsonValueKind.Object&&r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.False;
    internal static bool ReviewedReceipt(byte[] bytes)
    {
        if(bytes.Length!=ReceiptBytes||Hash(bytes)!=ReceiptSha)return false;
        using var doc=JsonDocument.Parse(bytes);var r=doc.RootElement;
        if(!Keys(r,["currentFingerprintSha256","currentPublicFingerprint","independentObservation","literalTitle","originalEvidenceSha256","registryCreated","rootObservation","rootObservationSha256","schema","sourceCardUuid","taskMutationAuthorized"]))return false;
        var c=r.GetProperty("currentPublicFingerprint");var a=r.GetProperty("rootObservation");var b=r.GetProperty("independentObservation");
        return Text(r,"schema")=="tas-owner-bank-registration-independent-source-attestation-v1"&&Text(r,"literalTitle")==Label&&Text(r,"sourceCardUuid")==Uuid&&False(r,"registryCreated")&&False(r,"taskMutationAuthorized")&&
            Text(r,"currentFingerprintSha256")=="3de8024d83f974346dcc7557ec60dda7d3fd4efaaffd78578dcf4adc996d1e44"&&Text(r,"originalEvidenceSha256")=="84012c0bdf8f9dad4ca965ce43babede7f1bff9038ef2b3d7b57f555fc14e31f"&&Text(r,"rootObservationSha256")=="e1ff39ce9b48b408b2d5dcf2987afd830f80293984a53b68ff628d60096fa9cf"&&
            Keys(c,["contentDigest","exam","number","provider","revision","sourceId","sourceUrl","statementExactDigest","subject","subtopic","taskId","topic"])&&Text(c,"taskId")==CandidateTask.ToString("D")&&Int(c,"revision")==1&&Text(c,"contentDigest")==CandidateDigest&&Text(c,"provider")==CandidateProvider&&Text(c,"sourceId")==CandidateSource&&Text(c,"sourceUrl")==CandidateRoute&&Text(c,"statementExactDigest")==CandidateStatement&&Text(c,"exam")=="ЕГЭ (профильный уровень)"&&Text(c,"subject")=="Математика"&&Int(c,"number")==7&&Text(c,"topic")=="Вычисления и преобразования"&&Text(c,"subtopic")=="Логарифмы"&&
            Keys(a,["literalBank","observedAtUtc","observedSourceLines","observedUrl","pageTitle","requestedUrl","schema"])&&Text(a,"schema")=="tas-owner-bank-registration-observed-card-v1"&&Text(a,"literalBank")==Label&&Text(a,"requestedUrl")==RequestedUrl&&Text(a,"observedUrl")==CardUrl&&Text(a,"pageTitle")==ObservedPageTitle&&Text(a,"observedAtUtc")=="2026-12-29T21:06:24.204Z"&&
            a.GetProperty("observedSourceLines").ValueKind==JsonValueKind.Array&&a.GetProperty("observedSourceLines").GetArrayLength()==2&&a.GetProperty("observedSourceLines")[1].GetString()=="\t\t\t37 text "+CardSourceText&&
            Keys(b,["answerSolutionOrAttachmentsAccessed","breadcrumbUrl","observedAtUtc","observedUrl","pageTitle","requestedUrl","reviewer","visibleCardSpecificSourceText"])&&False(b,"answerSolutionOrAttachmentsAccessed")&&Text(b,"breadcrumbUrl")==CandidateRoute&&Text(b,"observedAtUtc")=="2026-12-29T21:06:26Z"&&Text(b,"requestedUrl")==RequestedUrl&&Text(b,"observedUrl")==CardUrl&&Text(b,"pageTitle")==ObservedPageTitle&&Text(b,"reviewer")==IndependentReviewer&&Text(b,"visibleCardSpecificSourceText")==CardSourceText;
    }
    private static bool ReceiptBase64(string? value)
    {
        if(value is null||value.Length!=4*((ReceiptBytes+2)/3))return false;
        try{var bytes=Convert.FromBase64String(value);return Convert.ToBase64String(bytes)==value&&ReviewedReceipt(bytes);}catch(FormatException){return false;}
    }
    internal static async Task<RegistrationEvent?> CurrentAsync(PlatformDbContext db,Guid w,CancellationToken ct)
        =>await db.Database.SqlQuery<RegistrationEvent>($"""
            SELECT revision AS "Revision",raw_label AS "RawLabel",source_provider AS "SourceProvider",source_evidence_sha256 AS "SourceEvidenceSha256",candidate_digest AS "CandidateDigest",reviewer AS "Reviewer",independent_reviewer AS "IndependentReviewer",active AS "Active"
            FROM platform."PracticeBankCanonicalRegistrationEvents" WHERE workspace_id={w} AND bank_id={BankId} ORDER BY revision DESC LIMIT 1
            """).SingleOrDefaultAsync(ct);
    private static async Task<BankRow[]> CollisionsAsync(PlatformDbContext db,Guid w,CancellationToken ct)
    {
        var rows=await db.Database.SqlQuery<BankRow>($"""
            SELECT bank_id AS "BankId",title AS "Title" FROM platform."PracticeBanks" WHERE workspace_id={w} ORDER BY bank_id LIMIT 10001
            """).ToArrayAsync(ct);
        Need(rows.Length<=10000,"PRACTICE_BANK_REGISTRATION_REGISTRY_LIMIT");return rows.Where(x=>IsReservedIdentity(x.BankId,x.Title)).ToArray();
    }
    private static async Task<PublicCandidate?> ReadCandidateAsync(PlatformDbContext db,Guid w,CancellationToken ct)
    {
        // Only the independently reviewed single public task. No private
        // answer table/solution/asset read, no full catalogue source export.
        var c=await db.Database.SqlQuery<StoredCandidate>($"""
            SELECT t.id AS "TaskId",r.revision AS "Revision",r.content_digest AS "ContentDigest",t.provider AS "Provider",t.source_id AS "SourceId",r.source_url AS "SourceUrl",r.exam AS "Exam",r.subject AS "Subject",r.number AS "Number",r.topic AS "Topic",r.subtopic AS "Subtopic",
                CASE WHEN octet_length(r.statement::text)<=16384 THEN r.statement::text ELSE 'null' END AS "Statement",
                ((SELECT count(*) FROM platform."PracticeTaskBanks" m WHERE (m.workspace_id,m.task_id,m.revision)=(r.workspace_id,r.task_id,r.revision))=1 AND EXISTS(SELECT FROM platform."PracticeTaskBanks" m WHERE (m.workspace_id,m.task_id,m.revision)=(r.workspace_id,r.task_id,r.revision) AND m.bank_id='bank-not-verified')) AS "Unknown"
            FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
            WHERE t.workspace_id={w} AND t.id={CandidateTask} AND t.provider={CandidateProvider} AND t.source_id={CandidateSource}
              AND r.family_id IS NULL AND r.stimulus_id IS NULL AND r.stimulus_position IS NULL
              AND (SELECT count(*) FROM platform."PracticeTaskClassifications" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision))=1
              AND EXISTS(SELECT FROM platform."PracticeTaskClassifications" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision) AND (x.exam,x.subject,x.number,x.topic,x.subtopic)=(r.exam,r.subject,r.number,r.topic,r.subtopic))
            """).SingleOrDefaultAsync(ct);
        if(c is null||c.SourceUrl!=CandidateRoute||c.Exam!="ЕГЭ (профильный уровень)"||c.Subject!="Математика"||c.Number!=7||c.Topic!="Вычисления и преобразования"||c.Subtopic!="Логарифмы"||PracticeImport.StableId(w,c.Provider,"task",c.SourceId)!=c.TaskId||c.Statement=="null")return null;
        try{using var doc=JsonDocument.Parse(c.Statement);var fp=PracticeAliasFingerprintV1.Statement(doc.RootElement);if(fp.StatementExactDigest!=CandidateStatement||fp.StatementMediaBlocks!=0)return null;
            return new(c.TaskId,c.Revision,c.ContentDigest,c.Provider,c.SourceId,c.SourceUrl!,c.Exam,c.Subject,c.Number,c.Topic,c.Subtopic,fp.StatementExactDigest,c.Unknown);}
        catch(FormatException){return null;}
    }
    internal static async Task<Snapshot> ReadAsync(PlatformDbContext db,Guid w,CancellationToken ct)
    {
        var collisions=await CollisionsAsync(db,w,ct);var current=await CurrentAsync(db,w,ct);var candidate=await ReadCandidateAsync(db,w,ct);
        return new(collisions,current,candidate,Digest(new{kind="tas-mathege-registry-snapshot-v1",workspace=w,collisions,current,candidate}));
    }
    internal static bool CandidateAdmissible(PublicCandidate? c)=>c is {TaskId:var id,Revision:1,Unknown:true}&&id==CandidateTask&&c.ContentDigest==CandidateDigest&&c.Provider==CandidateProvider&&c.SourceId==CandidateSource&&c.SourceUrl==CandidateRoute&&c.StatementExactDigest==CandidateStatement&&c.Exam=="ЕГЭ (профильный уровень)"&&c.Subject=="Математика"&&c.Number==7&&c.Topic=="Вычисления и преобразования"&&c.Subtopic=="Логарифмы";
    private static bool ExactBank(BankRow[] c)=>c is [var x]&&x.BankId==BankId&&x.Title==Label;
    private static bool ReviewedEvent(RegistrationEvent? m)=>m is not null&&m.Revision>0&&m.RawLabel==Label&&m.SourceProvider==Provider&&m.SourceEvidenceSha256==ReceiptSha&&m.CandidateDigest==CandidateDigest&&m.Reviewer==Reviewer&&m.IndependentReviewer==IndependentReviewer;
    internal static bool Active(Snapshot s)=>ExactBank(s.Collisions)&&ReviewedEvent(s.Mapping)&&s.Mapping is {Active:true};
    internal static bool CanRegister(Snapshot s)=>CandidateAdmissible(s.Candidate)&&(s.Mapping is null?s.Collisions.Length==0:ReviewedEvent(s.Mapping)&&s.Mapping is {Active:false}&&ExactBank(s.Collisions));
    internal static async Task<bool> IsActiveCanonicalAsync(PlatformDbContext db,Guid w,string provider,string bankId,string label,CancellationToken ct)
    {
        if(!PracticeBankCanonicalIdentity.SourceFamily(provider)||bankId!=BankId||label!=Label)return false;
        if(!(await db.Database.GetAppliedMigrationsAsync(ct)).Contains(Migration))return false;
        // The already reviewed event remains valid after the candidate receives
        // a new metadata revision; its prior immutable source identity is not rewritten.
        var current=await CurrentAsync(db,w,ct);return ReviewedEvent(current)&&current is {Active:true}&&ExactBank(await CollisionsAsync(db,w,ct));
    }
    internal static bool ReviewedScope(string exam,string subject)=>exam=="ЕГЭ (профильный уровень)"&&subject==PracticeMathBlueprint.Subject;
    internal static async Task<bool> IsReviewedCurrentScopeAsync(PlatformDbContext db,Guid w,Guid id,int rev,CancellationToken ct)
        =>await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS(SELECT 1 FROM platform."PracticeTaskRevisions" r
              WHERE r.workspace_id={w} AND r.task_id={id} AND r.revision={rev}
                AND r.exam='ЕГЭ (профильный уровень)' AND r.subject={PracticeMathBlueprint.Subject}
                AND EXISTS(SELECT 1 FROM platform."PracticeTaskClassifications" c WHERE c.workspace_id={w} AND c.task_id={id} AND c.revision={rev})
                AND NOT EXISTS(SELECT 1 FROM platform."PracticeTaskClassifications" c WHERE c.workspace_id={w} AND c.task_id={id} AND c.revision={rev}
                  AND (c.exam<>'ЕГЭ (профильный уровень)' OR c.subject<>{PracticeMathBlueprint.Subject}))) AS "Value"
            """).SingleAsync(ct);
    internal static async Task RequireImportsAsync(PlatformDbContext db,Guid w,string provider,PracticeImportManifest m,CancellationToken ct)
    {
        var tasks=m.Tasks.Where(t=>t.Memberships.Any(b=>IsReservedIdentity(b.BankId,b.Title))).ToArray();
        var variants=m.Variants.Where(v=>!string.IsNullOrEmpty(v.BankId)&&IsReservedIdentity(v.BankId!,null)).ToArray();
        if(tasks.Length==0&&variants.Length==0)return;
        Need(tasks.All(t=>ReviewedScope(t.Exam,t.Subject)&&(t.Classifications??[]).All(c=>ReviewedScope(c.Exam,c.Subject))&&
            t.Memberships.Where(b=>IsReservedIdentity(b.BankId,b.Title)).All(b=>b.BankId==BankId&&b.Title==Label))&&
            variants.All(v=>v.BankId==BankId&&ReviewedScope(v.Exam,v.Subject))&&await IsActiveCanonicalAsync(db,w,provider,BankId,Label,ct),"PRACTICE_IMPORT_MATHEGE_REGISTRATION_REQUIRED");
    }
    internal static bool ValidRequest(RegisterRequest? r,Snapshot s)
    {
        if(r is null||r.ExpectedRevision!=(s.Mapping?.Revision??0)||r.ExpectedSnapshotDigest!=s.SnapshotDigest)return false;
        if(r.Action=="register")return CanRegister(s)&&ReceiptBase64(r.ReceiptBase64);
        // A conflict must not prevent revoking the exact registered name.
        return r.Action=="revoke"&&r.ReceiptBase64 is null&&ReviewedEvent(s.Mapping)&&s.Mapping is {Active:true};
    }
    internal static async Task RecordAsync(PlatformDbContext db,Guid w,Guid actor,RegisterRequest r,Snapshot s,DateTimeOffset now,CancellationToken ct)
    {
        Need(ValidRequest(r,s),"PRACTICE_BANK_REGISTRATION_STALE");
        await RecordReviewedRegistrationAsync(db,w,actor,r.Action,r.ExpectedRevision,s,now,ct);
    }
    // Internal relational writer, called by the request validator above. The
    // disposable integration fixture can exercise its SQL without embedding
    // the actual owner's source attestation or opening a production route.
    internal static async Task RecordReviewedRegistrationAsync(PlatformDbContext db,Guid w,Guid actor,string action,int expectedRevision,Snapshot s,DateTimeOffset now,CancellationToken ct)
    {
        Need(expectedRevision==(s.Mapping?.Revision??0)&&(action=="register"?CanRegister(s):action=="revoke"&&ReviewedEvent(s.Mapping)&&s.Mapping is {Active:true}),"PRACTICE_BANK_REGISTRATION_STALE");
        if(action=="register"&&s.Mapping is null)Need(await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},{BankId},{Label})",ct)==1,"PRACTICE_BANK_REGISTRATION_COLLISION");
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeBankCanonicalRegistrationEvents"(workspace_id,bank_id,revision,raw_label,source_provider,source_evidence_sha256,candidate_digest,reviewer,independent_reviewer,actor_member_id,active,created_at)
            VALUES({w},{BankId},{checked(expectedRevision+1)},{Label},{Provider},{ReceiptSha},{CandidateDigest},{Reviewer},{IndependentReviewer},{actor},{action=="register"},{now})
            """,ct);
    }
    internal static void Map(RouteGroupBuilder owner)
    {
        owner.MapPost("/registration/inspect",Inspect).RequireRateLimiting("practice-bank-audit").WithMetadata(new RequestSizeLimitAttribute(1024));
        owner.MapPost("/registration/plan",Plan).RequireRateLimiting("practice-bank-audit").WithMetadata(new RequestSizeLimitAttribute(MaxBody));
        owner.MapPost("/registration/apply",Apply).RequireRateLimiting("practice-bank-audit").WithMetadata(new RequestSizeLimitAttribute(MaxBody));
    }
    private static Task<IResult> Inspect(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)=>Run(http,p,db,cfg,env,authorization,clock,signer,"inspect",ct);
    private static Task<IResult> Plan(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)=>Run(http,p,db,cfg,env,authorization,clock,signer,"plan",ct);
    private static Task<IResult> Apply(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)=>Run(http,p,db,cfg,env,authorization,clock,signer,"apply",ct);
    private static IResult Error(int status,string code)=>Results.Json(new{code},statusCode:status);
    private static async Task<IResult> Run(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IConfiguration cfg,IWebHostEnvironment env,IAuthorizationService authorization,TimeProvider clock,PracticeImportPlanSigner signer,string operation,CancellationToken ct)
    {
        if(!PracticeOwnerBankMetadataEndpoints.Actor(p,out var w,out var member)||!PracticeOwnerBankMetadataEndpoints.ExactOrigin(http.Request)||!PracticeOwnerImportEndpoints.PrimaryBinding(cfg,env,w))return Results.Forbid();
        try
        {
            await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted,ct);
            if(operation!="apply")await db.Database.ExecuteSqlRawAsync("SET TRANSACTION READ ONLY",ct);
            await db.Database.ExecuteSqlRawAsync("SET LOCAL lock_timeout='10s'; SET LOCAL statement_timeout='30s'",ct);
            var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
            if(operation=="apply"){if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock,"workspace-owner"))return Results.Forbid();}
            else if(!(await authorization.AuthorizeAsync(p,null,"workspace-owner")).Succeeded)return Results.Forbid();
            if(!(await db.Database.GetAppliedMigrationsAsync(ct)).Contains(Migration))return Error(409,"PRACTICE_BANK_REGISTRATION_MIGRATION");
            var snapshot=await ReadAsync(db,w,ct);
            if(operation=="inspect")
            {
                var safe=new{schema="tas-mathege-registry-snapshot-v1",bankId=BankId,rawLabel=Label,collisions=snapshot.Collisions.Take(16).ToArray(),collisionCount=snapshot.Collisions.Length,candidate=snapshot.Candidate,cardUrl=CardUrl,
                    sourceEvidenceSha256=ReceiptSha,revision=snapshot.Mapping?.Revision??0,active=Active(snapshot),registered=snapshot.Mapping is {Active:true},canRegister=CanRegister(snapshot),snapshotDigest=snapshot.SnapshotDigest};
                try{PracticeBankAudit.CheckReferences(JsonSerializer.SerializeToElement(safe,Json));}catch(PracticeBankAuditRejected){return Error(409,"PRACTICE_BANK_REGISTRATION_SCOPE");}
                return Results.Ok(safe);
            }
            if(!string.Equals(http.Request.ContentType,"application/json",StringComparison.OrdinalIgnoreCase)||http.Request.ContentLength is >MaxBody)return Error(400,"PRACTICE_BANK_REGISTRATION_REQUEST");
            using var body=new MemoryStream();await PracticeOwnerImportEndpoints.CopyBounded(http.Request.Body,body,MaxBody,ct);var bytes=body.ToArray();RegisterApply? submit=null;
            if(operation=="apply")submit=JsonSerializer.Deserialize<RegisterApply>(bytes,Json);
            var request=operation=="apply"?submit?.Request:JsonSerializer.Deserialize<RegisterRequest>(bytes,Json);
            if(!ValidRequest(request,snapshot))return Error(409,"PRACTICE_BANK_REGISTRATION_STALE");
            var requestDigest=Digest(new{version="tas-mathege-registry-request-v1",bankId=BankId,rawLabel=Label,sourceEvidenceSha256=ReceiptSha,request});var now=clock.GetUtcNow();
            if(operation=="plan")return Results.Ok(new{schema="tas-mathege-registry-plan-v1",bankId=BankId,rawLabel=Label,requestDigest,snapshotDigest=snapshot.SnapshotDigest,plan=signer.Create(w,member,requestDigest,snapshot.SnapshotDigest,now),expiresAt=now.AddSeconds(PracticeImportPlanSigner.LifetimeSeconds)});
            if(submit is null||!signer.Verify(submit.Plan,w,member,requestDigest,now,out var expected)||expected!=snapshot.SnapshotDigest)return Error(409,"PRACTICE_BANK_REGISTRATION_PLAN_MISMATCH");
            await RecordAsync(db,w,member,request!,snapshot,now,ct);await tx.CommitAsync(ct);
            return Results.Ok(new{schema="tas-mathege-registry-result-v1",bankId=BankId,rawLabel=Label,revision=request!.ExpectedRevision+1,active=request.Action=="register",requestDigest,sourceEvidenceSha256=ReceiptSha});
        }
        catch(JsonException){return Error(400,"PRACTICE_BANK_REGISTRATION_REQUEST");}
        catch(BadHttpRequestException e) when(e.StatusCode==413){return Error(413,"PRACTICE_BANK_REGISTRATION_REQUEST");}
        catch(IOException) when(!ct.IsCancellationRequested){return Error(400,"PRACTICE_BANK_REGISTRATION_REQUEST");}
        catch(PracticeImportRejected e){return Error(409,e.Message);}
    }
}
