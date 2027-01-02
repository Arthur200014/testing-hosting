using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

internal readonly record struct PracticeActor(Guid Workspace, Guid Membership, string Role)
{
    internal static PracticeActor? From(ClaimsPrincipal p) =>
        Guid.TryParse(p.FindFirstValue("workspace_id"), out var workspace) && workspace != Guid.Empty &&
        Guid.TryParse(p.FindFirstValue("membership_id"), out var membership) && membership != Guid.Empty &&
        p.FindFirstValue("role") is "teacher" or "student"
            ? new(workspace, membership, p.FindFirstValue("role")!) : null;
}

internal sealed record PracticeTrack(string Exam, string Subject);
internal sealed record PracticeBank(string Id, string Title);
internal sealed record PracticeBankAvailabilityRow(string Kind,string? GroupId,string? Id,string? Title,int Count,int SelectedCount);
internal sealed record PracticeTopic(string Exam, string Subject, int Number, string Topic, string Subtopic, int Count);
internal sealed record PracticeVariantCollection(string Exam,string Subject,string? BankId,string Title,int Count,string? CollectionId);
internal sealed record PracticeSkillIdentity(string Provider,string SourceId);
internal sealed record PracticeSkillCategory(string Exam,string Subject,string Category,int Count);
internal sealed record PracticeTaskRow(Guid Id, int Revision, string SourceId, string? SourceUrl,
    string Exam, string Subject, int Number, string Topic, string Subtopic, string? FamilyId, string? Difficulty,
    string Provider, string BanksJson, string StatementJson, string AnswerKind, string? ChoicesJson, string? AnswerSpecJson, string? StimulusId, int? StimulusPosition, string ClassificationsJson, int Total)
{
    internal object View() => new { Id, Revision, SourceId, SourceUrl, Exam, Subject, Number, Topic, Subtopic,
        FamilyId, Difficulty, Provider, banks = PracticeEndpoints.Json(BanksJson), statement = PracticeEndpoints.Json(StatementJson),
        AnswerKind, StimulusId, StimulusPosition, maximumPoints=Provider==PracticeUserPdfProof.Provider&&SourceId==PracticeOgeProjectProof.NewSourceId&&Exam=="ОГЭ"?(int?)1:null, classifications=PracticeEndpoints.Json(ClassificationsJson),
        choices = ChoicesJson == null ? (JsonElement?)null : PracticeEndpoints.Json(ChoicesJson),
        answerSpec = AnswerSpecJson == null ? (JsonElement?)null : PracticeEndpoints.Json(AnswerSpecJson) };
}
internal sealed record PracticePrivateAnswer(string AnswerJson, string SolutionsJson, string Exam, string Subject,string AnswerKind,string? AnswerSpecJson);
internal sealed record PracticeVariantRow(Guid Id,string Title,string Exam,string Subject,string? BankId,int? Year,
    string? Difficulty,int? Minutes,int TaskCount,bool Personal,string RequestDigest,int Total,string? CollectionId=null,string? CollectionTitle=null,string? SourceUrl=null)
{
    internal object View() => new { Id, Title, Exam, Subject, BankId, Year, Difficulty, Minutes, TaskCount, Personal, CollectionId, CollectionTitle, SourceUrl, maximumPoints=CollectionId=="user-pdf-variants:"+PracticeOgeProjectProof.Pdf?(int?)31:null };
    internal object Detail(IReadOnlyList<PracticeTaskPin> tasks) => new { Id, Title, Exam, Subject, BankId,Year,
        Difficulty,Minutes,TaskCount,Personal,tasks,CollectionId,CollectionTitle,SourceUrl, maximumPoints=CollectionId=="user-pdf-variants:"+PracticeOgeProjectProof.Pdf?(int?)31:null };
}
internal sealed record PracticeTaskPin(Guid Id,int Revision)
{
    [System.ComponentModel.DataAnnotations.Schema.NotMapped,JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] public Guid? PlacementId{get;init;}
    internal PracticeTaskPin(Guid id,int revision,Guid? placementId):this(id,revision){PlacementId=placementId;}
}
internal sealed record PracticeStimulusMember(int Number,int Position);
internal sealed record PracticeStimulusDefinition(string Exam,string Subject,string Key,PracticeStimulusMember[] Members);
internal sealed record PracticeStimulusPin(string Provider,string StimulusId,int Number,int Position,Guid Id,int Revision,Guid? PlacementId);
internal sealed record PracticeSkillRow(Guid Id,string Title,string Exam,string Subject,string Category,int TaskCount,string TheoryJson,int Total,string? SourceUrl=null,string? TrainerRef=null)
{
    internal object View() => new {Id,Title,Exam,Subject,Category,TaskCount};
    internal object Detail(IReadOnlyList<PracticeTaskPin> tasks,IReadOnlyList<PracticeTaskPin> practiceTasks,string? nativeTrainerId) => new {Id,Title,Exam,Subject,Category,TaskCount,theory=PracticeEndpoints.Json(TheoryJson),tasks,SourceUrl,TrainerRef,practiceTasks,nativeTrainerId};
}
internal sealed record PracticeVariantSelection(int Number,string? Topic,string? Subtopic,int Count);
internal sealed record PracticeVariantInput(Guid Id,string? Title,string? Exam,string? Subject,PracticeVariantSelection?[]? Selections,
    string? BankId,string? Difficulty,int? Minutes,
    [property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] string?[]? BankIds=null);
internal sealed record PracticeCheckInput(int Revision,JsonElement Answer=default,JsonElement Rows=default,Guid? PlacementId=null);
internal sealed record PracticeCheckFeedback(bool? Correct,string Kind);

internal static class PracticeEndpoints
{
    internal static JsonSerializerOptions JsonOptions { get; } = new(JsonSerializerDefaults.Web);
    internal static JsonElement Json(string value) => JsonSerializer.Deserialize<JsonElement>(value);
    internal static string Digest(string value) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
    private const int PageLimit=100;
    private const int MaxOffset=100000;
    private const int MaxVariantTasks=50;
    private const int MaxBankFilters=50;
    // This is the only subject-specific definition. Positions are explicit, not
    // inferred from task numbers, so new coherent contexts may use any order.
    private static readonly PracticeStimulusDefinition[] StimulusGroups=
    [
        new("ОГЭ","Математика","oge-practical",[new(1,1),new(2,2),new(3,3),new(4,4),new(5,5)]),
        new("ЕГЭ","Информатика","ege-informatics-game",[new(19,19),new(20,20),new(21,21)])
    ];
    private const int BodyLimit=16*1024;
    private const int CheckBodyLimit=64*1024; // up to 8000 UTF-16 code units encoded as JSON escapes
    private const int ShortAnswerLimit=1000, ManualAnswerLimit=8000;
    private const string Cors="practice-browser";
    private const string Writes="practice-writes";
    private const string Reads="practice-reads";
    private const string Assets="practice-assets";
    internal static void Register(WebApplicationBuilder builder)
    {
        builder.Services.AddCors(options => options.AddPolicy(Cors,p => p.WithOrigins(StartupConfiguration.GetAllowedOrigins(builder.Configuration))
            .WithMethods("GET","POST").WithHeaders("Content-Type","Authorization")));
        builder.Services.AddRateLimiter(options =>
        {
            options.AddConcurrencyLimiter(Reads,o=> {o.PermitLimit=16;o.QueueLimit=0;});
            options.AddConcurrencyLimiter(Writes,o=> {o.PermitLimit=8;o.QueueLimit=0;});
            options.AddConcurrencyLimiter(Assets,o=> {o.PermitLimit=4;o.QueueLimit=0;});
            options.AddConcurrencyLimiter("practice-bank-audit",o=>{o.PermitLimit=1;o.QueueLimit=0;});
        });
        builder.Services.AddSingleton<IPracticeAssetStore,UnavailablePracticeAssetStore>();
        builder.Services.AddSingleton<IPracticeSourcePdfStore,UnavailablePracticeSourcePdfStore>();
        builder.Services.AddSingleton<PracticeImportPlanSigner>();
    }
    internal static void Map(WebApplication app)
    {
        foreach (var role in new[]{"teacher","student"})
        {
            var group=app.MapGroup("/api/v1/"+role+"/practice").RequireAuthorization(role).RequireCors(Cors)
                .WithMetadata(RestrictedAccessPilot.Covered).AddEndpointFilter(async (c,next)=>
                {
                    c.HttpContext.Response.Headers.CacheControl="no-store";
                    c.HttpContext.Response.Headers["X-Content-Type-Options"]="nosniff";
                    return await next(c);
                });
            group.MapGet("/catalog",Catalog).RequireRateLimiting(Reads);
            group.MapGet("/bank-availability",BankAvailability).RequireRateLimiting(Reads);
            group.MapGet("/tasks",Tasks).RequireRateLimiting(Reads);
            group.MapGet("/tasks/{id:guid}",TaskDetail).RequireRateLimiting(Reads);
            group.MapGet("/tasks/{id:guid}/solution",Solution).RequireRateLimiting(Reads);
            group.MapPost("/tasks/{id:guid}/check",Check).WithMetadata(new RequestSizeLimitAttribute(CheckBodyLimit)).RequireRateLimiting(Writes);
            group.MapGet("/tasks/{id:guid}/assets/{assetId}",TaskAsset).RequireRateLimiting(Assets);
            group.MapGet("/variants",Variants).RequireRateLimiting(Reads);
            group.MapGet("/variants/{id:guid}",VariantDetail).RequireRateLimiting(Reads);
            group.MapPost("/variants",CreateVariant).WithMetadata(new RequestSizeLimitAttribute(BodyLimit)).RequireRateLimiting(Writes);
            group.MapGet("/skills",Skills).RequireRateLimiting(Reads);
            group.MapGet("/skills/{id:guid}",SkillDetail).RequireRateLimiting(Reads);
            group.MapGet("/skills/{id:guid}/assets/{assetId}",SkillAsset).RequireRateLimiting(Assets);
            if(role=="student")PracticeAttemptEndpoints.Map(group,Reads,Writes);
        }
        PracticeOwnerImportEndpoints.Map(app);
        PracticeOwnerBankMetadataEndpoints.Map(app);
    }

    private static bool ValidPage(int? offset,int? limit) => (offset??0) is >=0 and <=MaxOffset && (limit??30) is >=1 and <=PageLimit;
    private static bool ValidFilter(string? s,int size=300) => s is null || s.Length<=size && !s.Any(char.IsControl);
    private static bool Required(string? s,int size=300) => ValidFilter(s,size) && !string.IsNullOrWhiteSpace(s);
    private static bool ValidRevision(int? r) => r is null or >0;
    private static string Filter(string? s) => s??"";
    // The old empty scalar means unrestricted. Optional repeated query values
    // and JSON arrays are explicit selections: never widen a malformed filter.
    // Normalize order and duplicates before building SQL or a new request digest.
    internal static bool TryBanks(string? bankId,string?[]? bankIds,out string[] banks)
    {
        banks=[];
        var supplied=bankIds??[];
        var hasScalar=bankId is {Length:>0};
        if(supplied.Length+(hasScalar?1:0)>MaxBankFilters||
            (hasScalar&&!Required(bankId,120))||
            supplied.Any(id=>!Required(id,120)))return false;
        banks=supplied.Select(id=>id!.Trim()).Concat(hasScalar?new[]{bankId!.Trim()}:[])
            .Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal).ToArray();
        return true;
    }
    private static IResult Invalid() => Results.BadRequest(new {code="invalid_request"});
    private static IResult Page<T>(IEnumerable<T> rows,int total,int offset,int limit) => Results.Ok(new {items=rows,total,offset,limit});

    internal static async Task<IResult> Catalog(string? bankId,[FromQuery] string[]? bankIds,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        if(PracticeActor.From(p) is not {} a)return Results.Forbid();
        if(!TryBanks(bankId,bankIds,out var selectedBanks))return Invalid();
        var tracks=await db.Database.SqlQuery<PracticeTrack>($"""
            SELECT DISTINCT exam AS "Exam", subject AS "Subject"
              FROM platform."PracticeCatalogTasks" t JOIN platform."PracticeTaskRevisions" r
                ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
             WHERE t.workspace_id={a.Workspace}
            UNION SELECT c.exam,c.subject FROM platform."PracticeTaskClassifications" c JOIN platform."PracticeCatalogTasks" t ON
               (c.workspace_id,c.task_id,c.revision)=(t.workspace_id,t.id,t.latest_revision) WHERE c.workspace_id={a.Workspace}
            UNION SELECT exam,subject FROM platform."Practice2027CatalogOccurrences" WHERE workspace_id={a.Workspace}
            UNION SELECT exam,subject FROM platform."PracticeVariants" WHERE workspace_id={a.Workspace} AND owner_role IS NULL
            UNION SELECT exam,subject FROM platform."PracticeSkills" WHERE workspace_id={a.Workspace}
            ORDER BY "Exam","Subject"
            """).ToListAsync(ct);
        var banks=await db.Database.SqlQuery<PracticeBank>($"""
            SELECT bank_id AS "Id",title AS "Title" FROM platform."PracticeBanks" WHERE workspace_id={a.Workspace} ORDER BY title,bank_id
            """).ToListAsync(ct);
        var topics=await db.Database.SqlQuery<PracticeTopic>($"""
            SELECT exam AS "Exam",subject AS "Subject",number AS "Number",topic AS "Topic",subtopic AS "Subtopic",count(*)::int AS "Count"
            FROM (
              SELECT r.task_id,r.exam,r.subject,r.number,r.topic,r.subtopic
              FROM platform."PracticeCatalogTasks" t JOIN platform."PracticeTaskRevisions" r
                ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
              WHERE t.workspace_id={a.Workspace} AND ({selectedBanks.Length}=0 OR EXISTS(
                SELECT 1 FROM platform."PracticeTaskBanks" m
                WHERE (m.workspace_id,m.task_id,m.revision)=(r.workspace_id,r.task_id,r.revision)
                  AND m.bank_id=ANY({selectedBanks})))
              UNION SELECT c.task_id,c.exam,c.subject,c.number,c.topic,c.subtopic
              FROM platform."PracticeCatalogTasks" t JOIN platform."PracticeTaskClassifications" c
                ON (c.workspace_id,c.task_id,c.revision)=(t.workspace_id,t.id,t.latest_revision)
              WHERE t.workspace_id={a.Workspace} AND ({selectedBanks.Length}=0 OR EXISTS(
                SELECT 1 FROM platform."PracticeTaskBanks" m
                WHERE (m.workspace_id,m.task_id,m.revision)=(c.workspace_id,c.task_id,c.revision)
                  AND m.bank_id=ANY({selectedBanks})))
              UNION SELECT task_id,exam,subject,number,topic,subtopic FROM platform."Practice2027CatalogOccurrences" WHERE workspace_id={a.Workspace} AND ({selectedBanks.Length}=0 OR bank_id=ANY({selectedBanks}))
            ) taxonomy
            GROUP BY exam,subject,number,topic,subtopic ORDER BY exam,subject,number,topic,subtopic
            """).ToListAsync(ct);
        var difficulties=await db.Database.SqlQuery<string>($"""
            SELECT DISTINCT r.difficulty AS "Value" FROM platform."PracticeCatalogTasks" t JOIN platform."PracticeTaskRevisions" r
                ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
            WHERE t.workspace_id={a.Workspace} AND r.difficulty IS NOT NULL AND r.difficulty<>''
              AND ({selectedBanks.Length}=0 OR EXISTS(
                SELECT 1 FROM platform."PracticeTaskBanks" m
                WHERE (m.workspace_id,m.task_id,m.revision)=(r.workspace_id,r.task_id,r.revision)
                  AND m.bank_id=ANY({selectedBanks})))
            UNION SELECT DISTINCT difficulty AS "Value" FROM platform."Practice2027CatalogOccurrences" WHERE workspace_id={a.Workspace} AND difficulty IS NOT NULL AND ({selectedBanks.Length}=0 OR bank_id=ANY({selectedBanks})) ORDER BY "Value"
            """).ToListAsync(ct);
        var variantCollections=await db.Database.SqlQuery<PracticeVariantCollection>($"""
            SELECT v.exam AS "Exam",v.subject AS "Subject",v.bank_id AS "BankId",COALESCE(v.collection_title,b.title,'Без банка') AS "Title",count(*)::int AS "Count",v.collection_id AS "CollectionId"
            FROM platform."PracticeVariants" v LEFT JOIN platform."PracticeBanks" b ON (b.workspace_id,b.bank_id)=(v.workspace_id,v.bank_id)
            WHERE v.workspace_id={a.Workspace} AND v.owner_role IS NULL AND NOT starts_with(COALESCE(v.source_id,''),{PracticeImport.SkillPracticePrefix}) AND NOT starts_with(COALESCE(v.collection_id,''),{PracticeImport.SkillPracticePrefix})
              AND ({selectedBanks.Length}=0 OR v.bank_id=ANY({selectedBanks})) GROUP BY v.exam,v.subject,v.bank_id,b.title,v.collection_id,v.collection_title ORDER BY v.exam,v.subject,b.title,v.collection_title
            """).ToListAsync(ct);
        var skillCategories=await db.Database.SqlQuery<PracticeSkillCategory>($"""
            SELECT exam AS "Exam",subject AS "Subject",category AS "Category",count(*)::int AS "Count"
            FROM platform."PracticeSkills" WHERE workspace_id={a.Workspace} GROUP BY exam,subject,category ORDER BY exam,subject,category
            """).ToListAsync(ct);
        difficulties=difficulties.OrderBy(x=>PracticeReviewedClassification.DifficultyOrder(x)).ThenBy(x=>x,StringComparer.Ordinal).ToList();
        return Results.Ok(new {tracks,banks,topics,difficulties,variantCollections,skillCategories});
    }

    // The catalog's legacy banks list is a registry, not a list of selectable
    // sources. A scoped facet is computed from matching CURRENT task revisions.
    // Selected banks affect selectedTotal only, never the offered bank options.
    private static async Task<IResult> BankAvailability(string? exam,string? subject,int? number,string? topic,string? subtopic,
        string? bankId,[FromQuery] string[]? bankIds,string? difficulty,string? search,bool? includeRelatedProfile,
        ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        if(PracticeActor.From(p) is not {} a)return Results.Forbid();
        var related=includeRelatedProfile==true;
        if(!Required(exam,128)||!Required(subject,200)||number is <1 or >1000||
            !ValidFilter(topic)||!ValidFilter(subtopic)||!ValidFilter(difficulty,100)||!ValidFilter(search,100)||
            !TryBanks(bankId,bankIds,out var selectedBanks)||!PracticeMathBlueprint.ValidRelatedProfile(related,exam,subject,number,topic,subtopic))return Invalid();
        var e=Filter(exam);var s=Filter(subject);var n=number??0;var t=Filter(topic);var st=Filter(subtopic);
        var d=Filter(difficulty);var q=Filter(search);
        if(await PracticePlacementCatalog.Enabled(db,a.Workspace,e,s,ct))return await PracticePlacementCatalog.BankAvailability(db,a.Workspace,e,n,t,st,d,q,selectedBanks,ct);
        var rows=await db.Database.SqlQuery<PracticeBankAvailabilityRow>($"""
            WITH source_scope AS (
                SELECT r.workspace_id,r.task_id,r.revision,
                    (((r.exam={e}) AND (r.subject={s})
                    AND ({n}=0 OR r.number={n}) AND ({t}='' OR r.topic={t}) AND ({st}='' OR r.subtopic={st})) OR EXISTS (
                    SELECT 1 FROM platform."PracticeTaskClassifications" c WHERE
                      (c.workspace_id,c.task_id,c.revision)=(r.workspace_id,r.task_id,r.revision)
                      AND c.exam={e} AND c.subject={s} AND ({n}=0 OR c.number={n})
                      AND ({t}='' OR c.topic={t}) AND ({st}='' OR c.subtopic={st}))) AS primary_match,
                    ({related} AND ((r.exam={PracticeMathBlueprint.ProfileCollectionExam} AND r.subject={s}) OR EXISTS (
                      SELECT 1 FROM platform."PracticeTaskClassifications" c WHERE
                        (c.workspace_id,c.task_id,c.revision)=(r.workspace_id,r.task_id,r.revision)
                        AND c.exam={PracticeMathBlueprint.ProfileCollectionExam} AND c.subject={s}))) AS related_match
                FROM platform."PracticeCatalogTasks" t JOIN platform."PracticeTaskRevisions" r
                    ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
                WHERE t.workspace_id={a.Workspace}
                    AND ({d}='' OR r.difficulty={d}) AND ({q}='' OR strpos(lower(t.source_id),lower({q}))>0 OR
                        strpos(lower(r.statement::text),lower({q}))>0)
            ), applicable AS (
                SELECT * FROM source_scope WHERE primary_match OR related_match
            ), memberships AS (
                SELECT a.task_id,m.bank_id,b.title,
                    CASE
                      WHEN b.bank_id='bank-not-verified' THEN 'unverified'
                      WHEN b.title IN ('ЕГКР','ЕГКР (из варианта)') THEN 'egkr'
                      WHEN b.title IN ('ЕГЭ прошлых лет','ЕГЭ прошлых лет (из варианта)','ЕГЭ 2025 (резерв досрока)') THEN 'ege-past'
                      WHEN b.title IN ('СтатГрад','СтатГрад (из варианта)') THEN 'statgrad'
                      WHEN b.title='Профиматика' THEN 'profimatika'
                      WHEN b.title='ФИПИ' THEN 'fipi'
                      ELSE 'other'
                    END AS group_id
                FROM applicable a JOIN platform."PracticeTaskBanks" m
                  ON (m.workspace_id,m.task_id,m.revision)=(a.workspace_id,a.task_id,a.revision)
                JOIN platform."PracticeBanks" b ON (b.workspace_id,b.bank_id)=(m.workspace_id,m.bank_id)
                WHERE a.primary_match
            ), matched_selected AS (
                SELECT DISTINCT task_id FROM memberships WHERE bank_id=ANY({selectedBanks})
            )
            SELECT 'total' AS "Kind",NULL::text AS "GroupId",NULL::text AS "Id",NULL::text AS "Title",
              count(*)::int AS "Count",count(*) FILTER(WHERE a.related_match OR {selectedBanks.Length}=0 OR picked.task_id IS NOT NULL)::int AS "SelectedCount"
              FROM applicable a LEFT JOIN matched_selected picked ON picked.task_id=a.task_id
            UNION ALL
            SELECT 'related',NULL::text,NULL::text,NULL::text,count(*)::int,0 FROM applicable WHERE related_match
            UNION ALL
            SELECT 'bank',group_id,bank_id,title,count(DISTINCT task_id)::int,0 FROM memberships GROUP BY group_id,bank_id,title
            UNION ALL
            SELECT 'group',group_id,NULL::text,NULL::text,count(DISTINCT task_id)::int,0 FROM memberships GROUP BY group_id
            """).ToListAsync(ct);
        var total=rows.Single(x=>x.Kind=="total");
        var banks=rows.Where(x=>x.Kind=="bank").OrderBy(x=>x.Title,StringComparer.Ordinal).ThenBy(x=>x.Id,StringComparer.Ordinal)
            .Select(x=>new {id=x.Id,title=x.Title,groupId=x.GroupId,count=x.Count}).ToArray();
        var labels=new Dictionary<string,string>(StringComparer.Ordinal)
            {{"egkr","ЕГКР"},{"ege-past","ЕГЭ прошлых лет"},{"statgrad","СтатГрад"},{"profimatika","Профиматика"},{"fipi","ФИПИ"},{"unverified","PDF без подтверждённого банка"},{"other","Другие источники"}};
        var groups=labels.Where(entry=>rows.Any(x=>x.Kind=="group"&&x.GroupId==entry.Key)).Select(entry=>new{
            id=entry.Key,title=entry.Value,count=rows.Single(x=>x.Kind=="group"&&x.GroupId==entry.Key).Count,
            bankIds=banks.Where(x=>x.groupId==entry.Key).Select(x=>x.id).ToArray()
        }).ToArray();
        return Results.Ok(new{exam=e,subject=s,total=total.Count,selectedTotal=total.SelectedCount,banks,groups,
            relatedSource=related?new{exam=PracticeMathBlueprint.ProfileCollectionExam,title="Ященко 2027",count=rows.Single(x=>x.Kind=="related").Count}:null});
    }

    internal static async Task<IResult> Tasks(string? exam,string? subject,int? number,string? topic,string? subtopic,string? bankId,[FromQuery] string[]? bankIds,
        string? difficulty,string? search,int? offset,int? limit,string? provider,string? stimulusId,bool? includeRelatedProfile,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        if(PracticeActor.From(p) is not {} a)return Results.Forbid();
        var related=includeRelatedProfile==true;
        if(!TryBanks(bankId,bankIds,out var b)||!PracticeMathBlueprint.ValidRelatedProfile(related,exam,subject,number,topic,subtopic)||
            related&&(provider is not null||stimulusId is not null))return Invalid();
        // Exact coherent OGE family is teacher-only and bounded to one public five-task shell.
        // Ordinary Practice pagination and student allowlists remain unchanged.
        if(provider is not null||stimulusId is not null)
        {
            if(a.Role!="teacher")return Results.Forbid();
            if(!PracticeLinkedFamily.ValidRequest(provider,stimulusId,exam,subject,number,topic,subtopic,difficulty,search,offset,limit))
                return Invalid();
            return await PracticeLinkedFamily.ReadAsync(db,a,provider!,stimulusId!,b,ct);
        }
        if(!ValidPage(offset,limit)||!ValidFilter(exam,128)||!ValidFilter(subject,200)||number is <1 or >1000||
            !ValidFilter(topic)||!ValidFilter(subtopic)||!ValidFilter(difficulty,100)||!ValidFilter(search,100))return Invalid();
        var o=offset??0;var l=limit??30;var e=Filter(exam);var s=Filter(subject);var n=number??0;var t=Filter(topic);var st=Filter(subtopic);
        var d=Filter(difficulty);var q=Filter(search);
        if(await PracticePlacementCatalog.Enabled(db,a.Workspace,e,s,ct)){var placed=await PracticePlacementCatalog.Tasks(db,a.Workspace,e,n,t,st,d,q,b,o,l,ct);return Page(placed.Rows.Select(x=>x.View()),placed.Total,o,l);}
        var rows=await db.Database.SqlQuery<PracticeTaskRow>($"""
            SELECT t.id AS "Id", r.revision AS "Revision",t.source_id AS "SourceId",r.source_url AS "SourceUrl",
              r.exam AS "Exam", r.subject AS "Subject", r.number AS "Number",r.topic AS "Topic",r.subtopic AS "Subtopic",
              r.family_id AS "FamilyId",r.difficulty AS "Difficulty",t.provider AS "Provider",
              COALESCE((SELECT jsonb_agg(jsonb_build_object('bankId',m.bank_id,'title',bk.title,'sourceRef',m.source_ref,'year',m.year)
                         ORDER BY m.bank_id,m.source_ref) FROM platform."PracticeTaskBanks" m JOIN platform."PracticeBanks" bk
                       ON (m.workspace_id,m.bank_id)=(bk.workspace_id,bk.bank_id)
                       WHERE (m.workspace_id,m.task_id,m.revision)=(r.workspace_id,r.task_id,r.revision)), '[]'::jsonb)::text AS "BanksJson",
              r.statement::text AS "StatementJson",r.answer_kind AS "AnswerKind",r.choices::text AS "ChoicesJson",r.answer_spec::text AS "AnswerSpecJson",
              r.stimulus_id AS "StimulusId",r.stimulus_position AS "StimulusPosition",
              COALESCE((SELECT jsonb_agg(jsonb_build_object('exam',c.exam,'subject',c.subject,'number',c.number,'topic',c.topic,'subtopic',c.subtopic)
                     ORDER BY c.exam,c.subject,c.number,c.topic,c.subtopic)
                   FROM platform."PracticeTaskClassifications" c
                   WHERE (c.workspace_id,c.task_id,c.revision)=(r.workspace_id,r.task_id,r.revision)),'[]'::jsonb)::text AS "ClassificationsJson",
              (count(*) OVER())::int AS "Total"
            FROM platform."PracticeCatalogTasks" t JOIN platform."PracticeTaskRevisions" r
              ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
            WHERE t.workspace_id={a.Workspace} AND ((((({e}='' OR r.exam={e}) AND ({s}='' OR r.subject={s})
              AND ({n}=0 OR r.number={n}) AND ({t}='' OR r.topic={t}) AND ({st}='' OR r.subtopic={st})) OR EXISTS (
                SELECT 1 FROM platform."PracticeTaskClassifications" c WHERE
                (c.workspace_id,c.task_id,c.revision)=(r.workspace_id,r.task_id,r.revision)
                AND ({e}='' OR c.exam={e}) AND ({s}='' OR c.subject={s}) AND ({n}=0 OR c.number={n})
                AND ({t}='' OR c.topic={t}) AND ({st}='' OR c.subtopic={st})))
              AND ({b.Length}=0 OR EXISTS (SELECT 1 FROM platform."PracticeTaskBanks" m WHERE
                   (m.workspace_id,m.task_id,m.revision)=(r.workspace_id,r.task_id,r.revision) AND m.bank_id=ANY({b})))) OR ({related} AND ((r.exam={PracticeMathBlueprint.ProfileCollectionExam} AND r.subject={s}) OR EXISTS (
                SELECT 1 FROM platform."PracticeTaskClassifications" c WHERE
                (c.workspace_id,c.task_id,c.revision)=(r.workspace_id,r.task_id,r.revision)
                AND c.exam={PracticeMathBlueprint.ProfileCollectionExam} AND c.subject={s}))))
              AND ({d}='' OR r.difficulty={d}) AND ({q}='' OR strpos(lower(t.source_id),lower({q}))>0 OR
                strpos(lower(r.statement::text),lower({q}))>0)
            ORDER BY r.exam,r.subject,r.number,r.topic,r.subtopic,t.id LIMIT {l} OFFSET {o}
            """).ToListAsync(ct);
        var total=rows.FirstOrDefault()?.Total??(o==0?0:await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."PracticeCatalogTasks" t JOIN platform."PracticeTaskRevisions" r
              ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
            WHERE t.workspace_id={a.Workspace} AND ((((({e}='' OR r.exam={e}) AND ({s}='' OR r.subject={s})
              AND ({n}=0 OR r.number={n}) AND ({t}='' OR r.topic={t}) AND ({st}='' OR r.subtopic={st})) OR EXISTS (
                SELECT 1 FROM platform."PracticeTaskClassifications" c WHERE
                (c.workspace_id,c.task_id,c.revision)=(r.workspace_id,r.task_id,r.revision)
                AND ({e}='' OR c.exam={e}) AND ({s}='' OR c.subject={s}) AND ({n}=0 OR c.number={n})
                AND ({t}='' OR c.topic={t}) AND ({st}='' OR c.subtopic={st})))
              AND ({b.Length}=0 OR EXISTS (SELECT 1 FROM platform."PracticeTaskBanks" m WHERE
                    (m.workspace_id,m.task_id,m.revision)=(r.workspace_id,r.task_id,r.revision) AND m.bank_id=ANY({b})))) OR ({related} AND ((r.exam={PracticeMathBlueprint.ProfileCollectionExam} AND r.subject={s}) OR EXISTS (
                SELECT 1 FROM platform."PracticeTaskClassifications" c WHERE
                (c.workspace_id,c.task_id,c.revision)=(r.workspace_id,r.task_id,r.revision)
                AND c.exam={PracticeMathBlueprint.ProfileCollectionExam} AND c.subject={s}))))
              AND ({d}='' OR r.difficulty={d}) AND ({q}='' OR strpos(lower(t.source_id),lower({q}))>0 OR
                strpos(lower(r.statement::text),lower({q}))>0)
            """).SingleAsync(ct));
        return Page(rows.Select(x=>x.View()),total,o,l);
    }

    internal static async Task<PracticeTaskRow?> ReadTask(PlatformDbContext db,PracticeActor a,Guid id,int? revision,CancellationToken ct)
    {
        if(await PracticeOgeProjectProof.Pending(db,a.Workspace,id,ct))return null;
        var v=revision??0;
        return await db.Database.SqlQuery<PracticeTaskRow>($"""
            SELECT t.id AS "Id",r.revision AS "Revision",t.source_id AS "SourceId",r.source_url AS "SourceUrl",
              r.exam AS "Exam",r.subject AS "Subject",r.number AS "Number",r.topic AS "Topic",r.subtopic AS "Subtopic",
              r.family_id AS "FamilyId",r.difficulty AS "Difficulty",t.provider AS "Provider",
              COALESCE((SELECT jsonb_agg(jsonb_build_object('bankId',m.bank_id,'title',bk.title,'sourceRef',m.source_ref,'year',m.year)
                         ORDER BY m.bank_id,m.source_ref) FROM platform."PracticeTaskBanks" m JOIN platform."PracticeBanks" bk
                       ON (m.workspace_id,m.bank_id)=(bk.workspace_id,bk.bank_id)
                       WHERE (m.workspace_id,m.task_id,m.revision)=(r.workspace_id,r.task_id,r.revision)),'[]'::jsonb)::text AS "BanksJson",
              r.statement::text AS "StatementJson",r.answer_kind AS "AnswerKind",r.choices::text AS "ChoicesJson",r.answer_spec::text AS "AnswerSpecJson",
              r.stimulus_id AS "StimulusId",r.stimulus_position AS "StimulusPosition",
              COALESCE((SELECT jsonb_agg(jsonb_build_object('exam',c.exam,'subject',c.subject,'number',c.number,'topic',c.topic,'subtopic',c.subtopic)
                     ORDER BY c.exam,c.subject,c.number,c.topic,c.subtopic)
                   FROM platform."PracticeTaskClassifications" c
                   WHERE (c.workspace_id,c.task_id,c.revision)=(r.workspace_id,r.task_id,r.revision)),'[]'::jsonb)::text AS "ClassificationsJson",1 AS "Total"
            FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r
              ON r.workspace_id=t.workspace_id AND r.task_id=t.id AND r.revision=CASE WHEN {v}=0 THEN t.latest_revision ELSE {v} END
            WHERE t.workspace_id={a.Workspace} AND t.id={id}
            """).SingleOrDefaultAsync(ct);
    }
    private static async Task<IResult> TaskDetail(Guid id,int? revision,Guid? placementId,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        if(PracticeActor.From(p) is not {} a)return Results.Forbid();
        if(id==Guid.Empty||!ValidRevision(revision))return Invalid();
        if(placementId is Guid pid){var placed=await PracticePlacementCatalog.Detail(db,a.Workspace,id,revision,pid,ct);return placed is null?Results.NotFound():Results.Ok(placed.View());}
        var row=await ReadTask(db,a,id,revision,ct);
        return row is null?Results.NotFound():Results.Ok(row.View());
    }
    internal static Task<PracticePrivateAnswer?> ReadAnswer(PlatformDbContext db,PracticeActor a,Guid id,int? revision,CancellationToken ct)
    {
        var v=revision??0;
        return db.Database.SqlQuery<PracticePrivateAnswer>($"""
            SELECT a.answer::text AS "AnswerJson",a.solutions::text AS "SolutionsJson",r.exam AS "Exam",r.subject AS "Subject",
                   r.answer_kind AS "AnswerKind",r.answer_spec::text AS "AnswerSpecJson"
            FROM platform."PracticeTasks" t JOIN platform."PracticeTaskAnswers" a ON
               a.workspace_id=t.workspace_id AND a.task_id=t.id AND a.revision=CASE WHEN {v}=0 THEN t.latest_revision ELSE {v} END
            JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(a.workspace_id,a.task_id,a.revision)
            WHERE t.workspace_id={a.Workspace} AND t.id={id}
            """).SingleOrDefaultAsync(ct);
    }
    // Open study may not bypass an active native/Studio assessment. The
    // membership gate serializes Studio activation/final submission with reads.
    private static async Task<IResult> Solution(Guid id,int? revision,Guid? placementId,ClaimsPrincipal p,PlatformDbContext db,TimeProvider clock,CancellationToken ct)
    {
        if(PracticeActor.From(p) is not {} a)return Results.Forbid();
        if(id==Guid.Empty||!ValidRevision(revision))return Invalid();
        await using var study=a.Role=="student"?await db.Database.BeginTransactionAsync(ct):null;
        var schema=study is null?(PracticeRevealGuard.BankSchema?)null:await PracticeRevealGuard.LockStudy(db,a.Workspace,a.Membership,ct);
        if(placementId is Guid pid&&!await PracticePlacementCatalog.Matches(db,a.Workspace,id,revision,pid,ct))return Results.NotFound();
        if(await PracticeOgeProjectProof.Pending(db,a.Workspace,id,ct)||await PracticeRevealGuard.TaskProtected(db,a,id,clock.GetUtcNow(),ct,schema))return Results.NotFound();
        var row=await ReadAnswer(db,a,id,revision,ct);
        if(row is null)return Results.NotFound();var overlay=placementId is Guid placed?await PracticePlacementCatalog.Solutions(db,a.Workspace,id,revision,placed,ct):null;
        var effective=placementId is Guid e?await PracticePlacementCatalog.Detail(db,a.Workspace,id,revision,e,ct):null;
        var effectiveAnswer=effective is {AnswerKind:"manual"}?Json("{\"kind\":\"manual\",\"accepted\":[]}"):Json(row.AnswerJson);var solutions=Json(overlay??row.SolutionsJson);
        if(effective is {Exam:"ОГЭ",Number:22}&&effective.SourceId=="user-pdf:"+PracticeOgeProjectProof.Pdf+":position:22:example:1"&&overlay is not null){var graph=Json(row.SolutionsJson).EnumerateArray().SelectMany(s=>s.GetProperty("blocks").EnumerateArray()).Where(b=>b.TryGetProperty("assetId",out var asset)&&asset.GetString()==PracticeOgeProjectProof.GraphAsset&&b.GetProperty("type").GetString()=="image").Take(2).ToArray();if(graph.Length!=1)return Results.Json(new{code="answer_unavailable"},statusCode:503);solutions=JsonSerializer.SerializeToElement(solutions.EnumerateArray().Append(JsonSerializer.SerializeToElement(new{title="График TAS по исходной формуле",blocks=graph},JsonOptions)),JsonOptions);}
        return Results.Ok(new{answer=effectiveAnswer,solutions});
    }
    // Retain the exact scalar contract. Only a complete signed ASCII decimal
    // with one comma has an equivalent decimal-point spelling; no arithmetic,
    // thousands grouping, rounding, trailing-zero or sign normalization.
    internal static string NormalizeScalarAnswer(string text,bool foldDecimalSeparator)
    {
        var canonical=text.Trim().Replace('−','-').Normalize(NormalizationForm.FormC);
        if(!foldDecimalSeparator)return canonical;
        var separator=canonical.IndexOf(',');
        var first=canonical.Length>0&&canonical[0] is ('+' or '-')?1:0;
        if(separator<=first||separator==canonical.Length-1)return canonical;
        for(var i=first;i<canonical.Length;i++)
            if(i!=separator&&canonical[i] is (< '0' or > '9'))return canonical;
        return canonical.Replace(',','.');
    }

    private static async Task<IResult> Check(Guid id,PracticeCheckInput input,ClaimsPrincipal p,PlatformDbContext db,TimeProvider clock,CancellationToken ct)
    {
        if(PracticeActor.From(p) is not {} a)return Results.Forbid();
        await using var study=a.Role=="student"?await db.Database.BeginTransactionAsync(ct):null;
        var schema=study is null?(PracticeRevealGuard.BankSchema?)null:await PracticeRevealGuard.LockStudy(db,a.Workspace,a.Membership,ct);
        return await CheckCore(id,input,a,db,clock,ct,schema);
    }

    // The persistent practice writer holds the same study fence in its write
    // transaction; share the exact checker, never a weaker second rubric.
    internal static async Task<IResult> CheckCore(Guid id,PracticeCheckInput input,PracticeActor a,
        PlatformDbContext db,TimeProvider clock,CancellationToken ct,PracticeRevealGuard.BankSchema? schema)
    {
        var hasScalar=input.Answer.ValueKind!=JsonValueKind.Undefined;
        var hasRows=input.Rows.ValueKind!=JsonValueKind.Undefined;
        if(id==Guid.Empty||input.Revision<=0||hasScalar==hasRows)return Invalid();
        if(input.PlacementId is Guid pid&&!await PracticePlacementCatalog.Matches(db,a.Workspace,id,input.Revision,pid,ct))return Results.NotFound();
        if(await PracticeOgeProjectProof.Pending(db,a.Workspace,id,ct)||await PracticeRevealGuard.TaskProtected(db,a,id,clock.GetUtcNow(),ct,schema))return Results.NotFound();
        string? submitted=null;
        string[][] rows=[];
        if(hasScalar)
        {
            if(input.Answer.ValueKind!=JsonValueKind.String)return Invalid();
            try{submitted=input.Answer.GetString();}
            catch(InvalidOperationException){return Invalid();}
            catch(JsonException){return Invalid();}
            if(submitted is not {Length:<=ManualAnswerLimit}||string.IsNullOrWhiteSpace(submitted)||
                submitted.Any(c=>char.IsControl(c)&&c is not ('\r' or '\n' or '\t')))return Invalid();
        }
        else if(!PracticeOrderedTable.TryReadRows(input.Rows,out rows))return Invalid();
        var row=await ReadAnswer(db,a,id,input.Revision,ct);
        if(row is null)return Results.NotFound();
        var answer=Json(row.AnswerJson);
        var kind=answer.GetProperty("kind").GetString();
        if(kind==PracticeOrderedTable.Kind||row.AnswerKind==PracticeOrderedTable.Kind)
        {
            if(hasScalar)return Invalid();
            PracticeImportAnswer? table;
            PracticeOrderedTableSpec? publicSpec;
            try
            {
                table=answer.Deserialize<PracticeImportAnswer>(JsonOptions);
                publicSpec=row.AnswerSpecJson is {} specJson?JsonSerializer.Deserialize<PracticeOrderedTableSpec>(specJson,JsonOptions):null;
            }
            catch(JsonException){return Results.Json(new{code="answer_unavailable"},statusCode:503);}
            if(row.AnswerKind!=PracticeOrderedTable.Kind||table?.Kind!=PracticeOrderedTable.Kind||table.Spec!=publicSpec||
                table.Accepted is not null||table.Choices is not null||!PracticeOrderedTable.ValidAccepted(publicSpec,table.AcceptedTables))
                return Results.Json(new{code="answer_unavailable"},statusCode:503);
            if(!PracticeOrderedTable.TryNormalize(publicSpec,rows,true,out var normalized))return Invalid();
            return Results.Ok(new PracticeCheckFeedback(PracticeOrderedTable.Matches(publicSpec!,table.AcceptedTables!,normalized),kind!));
        }
        if(hasRows||submitted is null)return Invalid();
        if(input.PlacementId is Guid effective&&await PracticePlacementCatalog.Detail(db,a.Workspace,id,input.Revision,effective,ct) is {AnswerKind:"manual"})return Results.Ok(new PracticeCheckFeedback(null,"manual"));
        if(kind=="manual")return Results.Ok(new PracticeCheckFeedback(null,kind));
        if(!Required(submitted,ShortAnswerLimit))return Invalid();
        if(kind is not ("exact" or "choice")||!answer.TryGetProperty("accepted",out var accepted)||accepted.ValueKind!=JsonValueKind.Array)
            return Results.Json(new{code="answer_unavailable"},statusCode:503);
        // Deliberately conservative; do not score arbitrary algebra by guessing equivalence.
        // Russian EGE forms do not score letter case. Retain the existing exact
        // spelling, internal spacing, punctuation and Unicode canonical form.
        if(input.PlacementId is not null&&kind=="exact")return Results.Ok(new PracticeCheckFeedback(PracticeCurriculumPlacement.Numeric(submitted,out var given)&&accepted.EnumerateArray().Any(v=>v.ValueKind==JsonValueKind.String&&PracticeCurriculumPlacement.Numeric(v.GetString()!,out var expected)&&given==expected),kind));
        var comparison=kind=="exact"&&row.Exam=="ЕГЭ"&&row.Subject=="Русский язык"?StringComparison.OrdinalIgnoreCase:StringComparison.Ordinal;
        return Results.Ok(new PracticeCheckFeedback(accepted.EnumerateArray().Any(v=>v.ValueKind==JsonValueKind.String&&
            string.Equals(NormalizeScalarAnswer(v.GetString()!,kind=="exact"),NormalizeScalarAnswer(submitted,kind=="exact"),comparison)),kind));
    }

    private static async Task<IResult> TaskAsset(Guid id,string assetId,int? revision,Guid? placementId,ClaimsPrincipal p,PlatformDbContext db,
        IPracticeAssetStore store,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(PracticeActor.From(p)is not {} a)return Results.Forbid();
        if(id==Guid.Empty||!ValidRevision(revision)||!PracticeAssetRef.ValidDigest(assetId))return Invalid();
        if(await PracticeOgeProjectProof.Pending(db,a.Workspace,id,ct))return Results.NotFound();
        if(placementId is Guid pid){
            if(!await PracticePlacementCatalog.Matches(db,a.Workspace,id,revision,pid,ct)||await AssetBlockedBeforeRead(db,a,id,revision,assetId,clock,ct,true))return Results.NotFound();
            var placedAsset=await db.Database.SqlQuery<PracticeAssetRef>($"""SELECT a.workspace_id AS "WorkspaceId",a.id AS "Id",a.sha256 AS "Sha256",a.media_type AS "MediaType",a.size_bytes AS "SizeBytes" FROM platform."PracticeAssets" a WHERE a.workspace_id={a.Workspace} AND a.id={assetId} AND (EXISTS(SELECT 1 FROM platform."PracticePlacementAssets" l WHERE (l.workspace_id,l.asset_id)=(a.workspace_id,a.id) AND l.placement_id={pid}) OR EXISTS(SELECT 1 FROM platform."PracticeTaskAnswers" ans JOIN platform."PracticeTaskAssets" l ON (l.workspace_id,l.task_id,l.revision)=(ans.workspace_id,ans.task_id,ans.revision) WHERE ans.workspace_id={a.Workspace} AND ans.task_id={id} AND ans.revision={revision} AND l.asset_id={assetId} AND EXISTS(SELECT 1 FROM jsonb_array_elements(ans.solutions) s CROSS JOIN LATERAL jsonb_array_elements(s->'blocks') b WHERE b->>'assetId'={assetId})))""").SingleOrDefaultAsync(ct);
            return await ReturnAsset(placedAsset,store,p,a,authorization,db,clock,id,revision,ct,true);
        }
        if(await AssetBlockedBeforeRead(db,a,id,revision,assetId,clock,ct))return Results.NotFound();
        var v=revision??0;
        var asset=await db.Database.SqlQuery<PracticeAssetRef>($"""
            SELECT a.workspace_id AS "WorkspaceId",a.id AS "Id",a.sha256 AS "Sha256",a.media_type AS "MediaType",a.size_bytes AS "SizeBytes"
             FROM platform."PracticeTasks" t JOIN platform."PracticeTaskAssets" l ON
                l.workspace_id=t.workspace_id AND l.task_id=t.id AND l.revision=CASE WHEN {v}=0 THEN t.latest_revision ELSE {v} END
             JOIN platform."PracticeAssets" a ON (l.workspace_id,l.asset_id)=(a.workspace_id,a.id)
             WHERE t.workspace_id={a.Workspace} AND t.id={id} AND a.id={assetId}
            """).SingleOrDefaultAsync(ct);
        return await ReturnAsset(asset,store,p,a,authorization,db,clock,id,revision,ct);
    }
    private static async Task<IResult> SkillAsset(Guid id,string assetId,ClaimsPrincipal p,PlatformDbContext db,
        IPracticeAssetStore store,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(PracticeActor.From(p)is not {} a)return Results.Forbid();
        if(id==Guid.Empty||!PracticeAssetRef.ValidDigest(assetId))return Invalid();
        if(await AssetBlockedBeforeRead(db,a,null,null,assetId,clock,ct))return Results.NotFound();
        var asset=await db.Database.SqlQuery<PracticeAssetRef>($"""
            SELECT a.workspace_id AS "WorkspaceId",a.id AS "Id",a.sha256 AS "Sha256",a.media_type AS "MediaType",a.size_bytes AS "SizeBytes"
             FROM platform."PracticeSkillAssets" l JOIN platform."PracticeAssets" a ON (l.workspace_id,l.asset_id)=(a.workspace_id,a.id)
             WHERE l.workspace_id={a.Workspace} AND l.skill_id={id} AND a.id={assetId}
            """).SingleOrDefaultAsync(ct);
        return await ReturnAsset(asset,store,p,a,authorization,db,clock,null,null,ct);
    }
    private static async Task<bool> AssetBlockedBeforeRead(PlatformDbContext db,PracticeActor a,Guid? task,int? revision,string asset,
        TimeProvider clock,CancellationToken ct,bool placementContext=false)
    {
        if(a.Role!="student")return false;
        await using var study=await db.Database.BeginTransactionAsync(ct);
        var schema=await PracticeRevealGuard.LockStudy(db,a.Workspace,a.Membership,ct);
        return placementContext&&task is Guid id&&await PracticeRevealGuard.TaskProtected(db,a,id,clock.GetUtcNow(),ct,schema)||await PracticeRevealGuard.AssetProtected(db,a,task,revision,asset,clock.GetUtcNow(),ct,schema);
    }
    private static async Task<IResult> ReturnAsset(PracticeAssetRef? asset,IPracticeAssetStore store,ClaimsPrincipal p,
        PracticeActor a,IAuthorizationService authorization,PlatformDbContext db,TimeProvider clock,Guid? task,int? revision,CancellationToken ct,bool placementContext=false)
    {
        if(asset is null)return Results.NotFound();
        var data=await store.ReadVerifiedAsync(asset,ct);
        // Recheck after remote I/O under the short membership gate; do not hold
        // database locks while awaiting the private object store.
        await using var study=a.Role=="student"?await db.Database.BeginTransactionAsync(ct):null;
        var schema=study is null?(PracticeRevealGuard.BankSchema?)null:await PracticeRevealGuard.LockStudy(db,a.Workspace,a.Membership,ct);
        if(!(await authorization.AuthorizeAsync(p,null,a.Role)).Succeeded)return Results.Forbid();
        if(placementContext&&task is Guid id&&await PracticeRevealGuard.TaskProtected(db,a,id,clock.GetUtcNow(),ct,schema)||await PracticeRevealGuard.AssetProtected(db,a,task,revision,asset.Id,clock.GetUtcNow(),ct,schema))return Results.NotFound();
        if(data is null||!asset.Matches(data))return Results.Json(new{code="asset_unavailable"},statusCode:503);
        // Force inert downloads. The untrusted display name remains presentation-only.
        return PracticeAssetRef.IsAttachment(asset.MediaType)?Results.File(data,asset.MediaType,"practice-data"+PracticeAssetRef.Extension(asset.MediaType)):Results.File(data,asset.MediaType);
    }

    private static async Task<IResult> Variants(string? exam,string? subject,string? bankId,[FromQuery] string[]? bankIds,string? difficulty,string? search,string? collectionId,
        int? offset,int? limit,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        if(PracticeActor.From(p)is not {} a)return Results.Forbid();
        if(!ValidPage(offset,limit)||!ValidFilter(exam,128)||!ValidFilter(subject,200)||!TryBanks(bankId,bankIds,out var b)||
            !ValidFilter(difficulty,100)||!ValidFilter(search,100)||!ValidFilter(collectionId,300))return Invalid();
        var e=Filter(exam);var s=Filter(subject);var d=Filter(difficulty);var q=Filter(search);var c=Filter(collectionId);
        var o=offset??0;var l=limit??30;
        var rows=await db.Database.SqlQuery<PracticeVariantRow>($"""
            SELECT v.id AS "Id",v.title AS "Title",v.exam AS "Exam",v.subject AS "Subject",v.bank_id AS "BankId",
                v.year AS "Year",v.difficulty AS "Difficulty",v.minutes AS "Minutes",
                (SELECT count(*)::int FROM platform."PracticeVariantTasks" t WHERE (t.workspace_id,t.variant_id)=(v.workspace_id,v.id)) AS "TaskCount",
                (v.owner_role IS NOT NULL) AS "Personal",v.request_digest AS "RequestDigest",(count(*) OVER())::int AS "Total",v.collection_id AS "CollectionId",v.collection_title AS "CollectionTitle",v.source_url AS "SourceUrl"
            FROM platform."PracticeVariants" v WHERE v.workspace_id={a.Workspace} AND NOT starts_with(COALESCE(v.source_id,''),{PracticeImport.SkillPracticePrefix}) AND NOT starts_with(COALESCE(v.collection_id,''),{PracticeImport.SkillPracticePrefix}) AND
                (v.owner_role IS NULL OR (v.owner_role={a.Role} AND v.owner_membership_id={a.Membership})) AND
                ({e}='' OR v.exam={e}) AND ({s}='' OR v.subject={s}) AND ({b.Length}=0 OR v.bank_id=ANY({b}) OR (v.bank_id IS NULL AND v.owner_role IS NOT NULL AND EXISTS(
                  SELECT 1 FROM platform."PracticeVariantTasks" pt LEFT JOIN platform."PracticeTaskBanks" m
                    ON pt.placement_id IS NULL AND (m.workspace_id,m.task_id,m.revision)=(pt.workspace_id,pt.task_id,pt.revision)
                  LEFT JOIN platform."PracticeCurriculumPlacements" p ON (p.workspace_id,p.id)=(pt.workspace_id,pt.placement_id)
                  WHERE (pt.workspace_id,pt.variant_id)=(v.workspace_id,v.id) AND COALESCE(p.bank_id,m.bank_id)=ANY({b})))) AND
                ({d}='' OR v.difficulty={d}) AND ({c}='' OR v.collection_id={c}) AND ({q}='' OR strpos(lower(v.title),lower({q}))>0)
            ORDER BY v.created_at DESC,v.id LIMIT {l} OFFSET {o}
            """).ToListAsync(ct);
        var total=rows.FirstOrDefault()?.Total??(o==0?0:await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."PracticeVariants" v WHERE v.workspace_id={a.Workspace} AND NOT starts_with(COALESCE(v.source_id,''),{PracticeImport.SkillPracticePrefix}) AND NOT starts_with(COALESCE(v.collection_id,''),{PracticeImport.SkillPracticePrefix}) AND
              (v.owner_role IS NULL OR (v.owner_role={a.Role} AND v.owner_membership_id={a.Membership})) AND
              ({e}='' OR v.exam={e}) AND ({s}='' OR v.subject={s}) AND ({b.Length}=0 OR v.bank_id=ANY({b}) OR (v.bank_id IS NULL AND v.owner_role IS NOT NULL AND EXISTS(
                  SELECT 1 FROM platform."PracticeVariantTasks" pt LEFT JOIN platform."PracticeTaskBanks" m
                    ON pt.placement_id IS NULL AND (m.workspace_id,m.task_id,m.revision)=(pt.workspace_id,pt.task_id,pt.revision)
                  LEFT JOIN platform."PracticeCurriculumPlacements" p ON (p.workspace_id,p.id)=(pt.workspace_id,pt.placement_id)
                  WHERE (pt.workspace_id,pt.variant_id)=(v.workspace_id,v.id) AND COALESCE(p.bank_id,m.bank_id)=ANY({b})))) AND
              ({d}='' OR v.difficulty={d}) AND ({c}='' OR v.collection_id={c}) AND ({q}='' OR strpos(lower(v.title),lower({q}))>0)
            """).SingleAsync(ct));
        return Page(rows.Select(x=>x.View()),total,o,l);
    }
    internal static Task<PracticeVariantRow?> ReadVariant(PlatformDbContext db,PracticeActor a,Guid id,CancellationToken ct) =>
        db.Database.SqlQuery<PracticeVariantRow>($"""
            SELECT v.id AS "Id",v.title AS "Title",v.exam AS "Exam",v.subject AS "Subject",v.bank_id AS "BankId",v.year AS "Year",
                v.difficulty AS "Difficulty",v.minutes AS "Minutes",
                (SELECT count(*)::int FROM platform."PracticeVariantTasks" t WHERE (t.workspace_id,t.variant_id)=(v.workspace_id,v.id)) AS "TaskCount",
                (v.owner_role IS NOT NULL) AS "Personal",v.request_digest AS "RequestDigest",1 AS "Total",v.collection_id AS "CollectionId",v.collection_title AS "CollectionTitle",v.source_url AS "SourceUrl"
            FROM platform."PracticeVariants" v WHERE v.workspace_id={a.Workspace} AND v.id={id} AND
                (v.owner_role IS NULL OR (v.owner_role={a.Role} AND v.owner_membership_id={a.Membership}))
            """).SingleOrDefaultAsync(ct);
    internal static async Task<List<PracticeTaskPin>> VariantPins(PlatformDbContext db,PracticeActor a,Guid id,CancellationToken ct)=>
        (await db.Database.SqlQuery<PracticePlacedPinRow>($"""
            SELECT task_id AS "Id",revision AS "Revision",placement_id AS "PlacementId" FROM platform."PracticeVariantTasks"
            WHERE workspace_id={a.Workspace} AND variant_id={id} ORDER BY position
            """).ToListAsync(ct)).Select(p=>p.Pin()).ToList();
    private static async Task<IResult> VariantDetail(Guid id,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        if(PracticeActor.From(p)is not {} a)return Results.Forbid();
        if(id==Guid.Empty)return Invalid();
        var row=await ReadVariant(db,a,id,ct);
        return row is null?Results.NotFound():Results.Ok(row.Detail(await VariantPins(db,a,id,ct)));
    }
    private static async Task<IResult> CreateVariant(PracticeVariantInput input,ClaimsPrincipal p,PlatformDbContext db,
        IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(PracticeActor.From(p)is not {} a)return Results.Forbid();
        if(input.Id==Guid.Empty||!Required(input.Title,200)||!Required(input.Exam,128)||!Required(input.Subject,200)||
            !TryBanks(input.BankId,input.BankIds,out var b)||!ValidFilter(input.Difficulty,100)||input.Minutes is <1 or >1440||
            input.Selections is not{Length:>=1 and <=MaxVariantTasks} selections||
            selections.Any(x=>x is null||x.Number is <1 or >1000||x.Count is <1 or >MaxVariantTasks||
                !ValidFilter(x.Topic)||!ValidFilter(x.Subtopic))||selections.Sum(x=>x!.Count)>MaxVariantTasks)return Invalid();
        var title=input.Title!.Trim();var e=input.Exam!.Trim();var s=input.Subject!.Trim();var d=Filter(input.Difficulty);
        // Keep old retry digests byte-identical by omitting the new property
        // when absent; equivalent new array orders/duplicates hash identically.
        var storedBank=b.Length==1?b[0]:null;
        var normalizedInput=input.BankIds is null?input:
            input with {BankId=storedBank,BankIds=b.Length>1?b:null};
        var digest=Digest(JsonSerializer.Serialize(normalizedInput,JsonOptions));
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var authorized=a.Role=="teacher"?await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock):
            await HttpWriteAuthorization.LockStudentAsync(p,db,a.Workspace,clock,ct);
        if(!authorized)return Results.Forbid();
        // Actor-scoped creation cap and idempotent retry, including concurrent requests.
        var key=$"tas-practice:variant:{a.Workspace:D}:{a.Role}:{a.Membership:D}";
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
        var previous=await ReadVariant(db,a,input.Id,ct);
        if(previous is not null)
            return previous.Personal&&previous.RequestDigest==digest?Results.Ok(previous.Detail(await VariantPins(db,a,input.Id,ct))):
                Results.Conflict(new {code="variant_conflict"});
        var existing=await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."PracticeVariants" WHERE workspace_id={a.Workspace} AND
                owner_role={a.Role} AND owner_membership_id={a.Membership}
            """).SingleAsync(ct);
        if(existing>=500)return Results.Conflict(new {code="variant_limit"});
        var catalogKey=$"tas-practice:catalog:{a.Workspace:D}";
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock_shared(hashtextextended({catalogKey},0))",ct);
        // A registered block is coherent if at least two of its numbers are requested.
        // A single number is ordinary independent practice. Never fall back to mixing
        // families for an ambiguous or impossible coherent request.
        var usePlacement=await PracticePlacementCatalog.Enabled(db,a.Workspace,e,s,ct);
        var groupedRules=new HashSet<int>();
        var groupChoices=new List<Dictionary<int,PracticeTaskPin>[]>();
        foreach(var definition in StimulusGroups.Where(g=>g.Exam==e&&g.Subject==s))
        {
            var numbers=definition.Members.Select(m=>m.Number).ToArray();
            var requests=selections.Select((rule,index)=>(Rule:rule!,Index:index))
                .Where(x=>numbers.Contains(x.Rule.Number)).ToArray();
            if(requests.Select(x=>x.Rule.Number).Distinct().Count()<2)continue;
            if(requests.Any(x=>x.Rule.Count!=1)||requests.Select(x=>x.Rule.Number).Distinct().Count()!=requests.Length)
                return Results.Conflict(new {code="insufficient_stimulus_group",reason="ambiguous_selections",numbers});
            var expectedJson=JsonSerializer.Serialize(definition.Members,JsonOptions);
            var requestsJson=JsonSerializer.Serialize(requests.Select(x=>new
                {number=x.Rule.Number,topic=Filter(x.Rule.Topic),subtopic=Filter(x.Rule.Subtopic)}),JsonOptions);
            var groupSeed=input.Id.ToString("D")+"/"+definition.Key;
            // Each current task has one provider/stimulus and one primary position.
            // A complete family must have exactly the declared members, and all
            // members must satisfy bank/difficulty, even if only a subset is picked.
            // Requested members additionally respect the same topic/subtopic alias
            // filters as ordinary selections, without allowing an alias to replace
            // a required primary number/position.
            // Distinct candidate families are disjoint task sets. With at most
            // MaxVariantTasks ordinary slots, retaining MaxVariantTasks+1 families
            // suffices to find one disjoint from any feasible ordinary assignment.
            var groupPins=usePlacement&&PracticeOgeProjectProof.IsTrack(e,s)?(await PracticePlacementCatalog.OgeGroupCandidates(db,a.Workspace,expectedJson,requestsJson,d,b,groupSeed,MaxVariantTasks+1,ct)).ToList():await db.Database.SqlQuery<PracticeStimulusPin>($"""
                WITH expected AS (
                    SELECT number,position FROM jsonb_to_recordset(CAST({expectedJson} AS jsonb)) AS x(number int,position int)
                ), requested AS (
                    SELECT number,topic,subtopic FROM jsonb_to_recordset(CAST({requestsJson} AS jsonb)) AS x(number int,topic text,subtopic text)
                ), families AS (
                    SELECT t.provider,r.stimulus_id FROM platform."PracticeCatalogTasks" t
                    JOIN platform."PracticeTaskRevisions" r
                        ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
                    WHERE t.workspace_id={a.Workspace} AND r.exam={e} AND r.subject={s}
                        AND r.stimulus_id IS NOT NULL AND r.stimulus_id<>''
                    GROUP BY t.provider,r.stimulus_id
                    HAVING count(*)={definition.Members.Length}
                        AND count(DISTINCT r.stimulus_position)={definition.Members.Length}
                        AND bool_and(EXISTS (SELECT 1 FROM expected x WHERE x.number=r.number AND x.position=r.stimulus_position))
                        AND bool_and(({d}='' OR r.difficulty={d}) AND ({b.Length}=0 OR EXISTS(
                            SELECT 1 FROM platform."PracticeTaskBanks" m WHERE
                            (m.workspace_id,m.task_id,m.revision)=(r.workspace_id,r.task_id,r.revision) AND m.bank_id=ANY({b}))))
                        AND bool_and(NOT EXISTS (
                            SELECT 1 FROM requested q WHERE q.number=r.number AND NOT (
                                ((q.topic='' OR r.topic=q.topic) AND (q.subtopic='' OR r.subtopic=q.subtopic)) OR EXISTS (
                                    SELECT 1 FROM platform."PracticeTaskClassifications" c
                                     WHERE (c.workspace_id,c.task_id,c.revision)=(r.workspace_id,r.task_id,r.revision)
                                       AND c.exam={e} AND c.subject={s} AND c.number=q.number
                                       AND (q.topic='' OR c.topic=q.topic) AND (q.subtopic='' OR c.subtopic=q.subtopic)))))
                    ORDER BY md5(t.provider || '/' || r.stimulus_id || {groupSeed}),t.provider,r.stimulus_id
                    LIMIT {MaxVariantTasks+1}
                )
                SELECT t.provider AS "Provider",r.stimulus_id AS "StimulusId",r.number AS "Number",
                       r.stimulus_position AS "Position",t.id AS "Id",r.revision AS "Revision",NULL::uuid AS "PlacementId"
                FROM families f JOIN platform."PracticeCatalogTasks" t ON t.provider=f.provider AND t.workspace_id={a.Workspace}
                JOIN platform."PracticeTaskRevisions" r
                    ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
                    AND r.stimulus_id=f.stimulus_id AND r.exam={e} AND r.subject={s}
                JOIN requested q ON q.number=r.number
                ORDER BY md5(t.provider || '/' || r.stimulus_id || {groupSeed}),t.provider,r.stimulus_id,r.stimulus_position
                """).ToListAsync(ct);
            var choices=groupPins.GroupBy(x=>(x.Provider,x.StimulusId)).Select(group=>requests.ToDictionary(
                request=>selections.Take(request.Index).Sum(x=>x!.Count),
                request=>{var pin=group.Single(x=>x.Number==request.Rule.Number);return new PracticeTaskPin(pin.Id,pin.Revision,pin.PlacementId);}))
                .ToArray();
            if(choices.Length==0)return Results.Conflict(new {code="insufficient_stimulus_group",reason="no_compatible_family",numbers});
            groupChoices.Add(choices);
            foreach(var request in requests)groupedRules.Add(request.Index);
        }
        var slots=new List<PracticeTaskPin[]>();
        for(var selectionIndex=0;selectionIndex<selections.Length;selectionIndex++)
        {
            var rule=selections[selectionIndex]!;var t=Filter(rule.Topic);var st=Filter(rule.Subtopic);
            if(groupedRules.Contains(selectionIndex)){slots.Add([]);continue;}
            var seed=input.Id.ToString("D")+"/"+selectionIndex;
            // Each rule needs at most 50 distinct candidates because the entire
            // variant contains at most 50 slots. Matching over these bounded pools
            // finds a solution even for overlapping broad and specific selectors.
            var rows=usePlacement?await PracticePlacementCatalog.Candidates(db,a.Workspace,e,rule.Number,t,st,d,b,seed,ct):await db.Database.SqlQuery<PracticeTaskPin>($"""
                SELECT t.id AS "Id",r.revision AS "Revision" FROM platform."PracticeCatalogTasks" t JOIN platform."PracticeTaskRevisions" r
                    ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
                WHERE t.workspace_id={a.Workspace} AND ((r.exam={e} AND r.subject={s} AND r.number={rule.Number}
                  AND ({t}='' OR r.topic={t}) AND ({st}='' OR r.subtopic={st})) OR EXISTS (
                    SELECT 1 FROM platform."PracticeTaskClassifications" c WHERE
                    (c.workspace_id,c.task_id,c.revision)=(r.workspace_id,r.task_id,r.revision)
                    AND c.exam={e} AND c.subject={s} AND c.number={rule.Number}
                    AND ({t}='' OR c.topic={t}) AND ({st}='' OR c.subtopic={st})))
                  AND ({d}='' OR r.difficulty={d})
                  AND ({b.Length}=0 OR EXISTS(SELECT 1 FROM platform."PracticeTaskBanks" m WHERE
                    (m.workspace_id,m.task_id,m.revision)=(r.workspace_id,r.task_id,r.revision) AND m.bank_id=ANY({b})))
                ORDER BY md5(t.id::text || {seed}),t.id LIMIT {MaxVariantTasks}
                """).ToListAsync(ct);
            if(rows.Count<rule.Count)return Results.Conflict(new {code="insufficient_tasks",number=rule.Number,requested=rule.Count,available=rows.Count});
            var candidates=rows.ToArray();
            for(var i=0;i<rule.Count;i++)slots.Add(candidates);
        }
        List<PracticeTaskPin>? pins=null;
        bool MatchAll()
        {
            var assigned=new PracticeTaskPin?[slots.Count];
            var ownerByTask=new Dictionary<Guid,int>();
            bool Match(int slot,HashSet<Guid> seen)
            {
                foreach(var candidate in slots[slot])
                {
                    if(!seen.Add(candidate.Id))continue;
                    if(ownerByTask.TryGetValue(candidate.Id,out var prior)&&!Match(prior,seen))continue;
                    ownerByTask[candidate.Id]=slot;
                    assigned[slot]=candidate;
                    return true;
                }
                return false;
            }
            for(var slot=0;slot<slots.Count;slot++)
                if(!Match(slot,new HashSet<Guid>()))return false;
            pins=assigned.Select(x=>x!).ToList();
            return true;
        }
        // A grouped slot has a singleton candidate within each family. Reusing the
        // existing matching handles collisions with ordinary/alias selections; try
        // a different deterministic family rather than returning a false conflict.
        bool MatchGroups(int index)
        {
            if(index==groupChoices.Count)return MatchAll();
            foreach(var choice in groupChoices[index])
            {
                foreach(var (slot,pin) in choice)slots[slot]=[pin];
                if(MatchGroups(index+1))return true;
            }
            return false;
        }
        if(!MatchGroups(0)||pins is null)return Results.Conflict(new{code="insufficient_distinct_tasks",requested=slots.Count});
        // All selections resolved; only now create the private variant and pins.
        if(await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeVariants"(workspace_id,id,owner_role,owner_membership_id,title,exam,subject,bank_id,difficulty,minutes,request_digest,created_at)
            VALUES({a.Workspace},{input.Id},{a.Role},{a.Membership},{title},{e},{s},{storedBank},NULLIF({d},''),{input.Minutes},{digest},{clock.GetUtcNow()})
            ON CONFLICT(workspace_id,id) DO NOTHING
            """,ct)!=1)return Results.Conflict(new {code="variant_conflict"});
        for(var i=0;i<pins.Count;i++)
        {
            var pin=pins[i];
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeVariantTasks"(workspace_id,variant_id,position,task_id,revision,placement_id)
                VALUES({a.Workspace},{input.Id},{i+1},{pin.Id},{pin.Revision},{pin.PlacementId})
                """,ct);
        }
        await tx.CommitAsync(ct);
        return Results.Created("/api/v1/"+a.Role+"/practice/variants/"+input.Id.ToString("D"),
            new PracticeVariantRow(input.Id,title,e,s,storedBank,null,input.Difficulty,input.Minutes,pins.Count,true,digest,1).Detail(pins));
    }

    private static async Task<IResult> Skills(string? exam,string? subject,string? category,string? search,int? offset,int? limit,
        ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        if(PracticeActor.From(p)is not {} a)return Results.Forbid();
        if(!ValidPage(offset,limit)||!ValidFilter(exam,128)||!ValidFilter(subject,200)||!ValidFilter(category,200)||!ValidFilter(search,100))return Invalid();
        var e=Filter(exam);var s=Filter(subject);var c=Filter(category);var q=Filter(search);var o=offset??0;var l=limit??30;
        var rows=await db.Database.SqlQuery<PracticeSkillRow>($"""
            SELECT k.id AS "Id",k.title AS "Title",k.exam AS "Exam",k.subject AS "Subject",k.category AS "Category",
                (SELECT count(*)::int FROM platform."PracticeSkillTasks" t WHERE (t.workspace_id,t.skill_id)=(k.workspace_id,k.id)) AS "TaskCount",
                '[]' AS "TheoryJson",(count(*) OVER())::int AS "Total",NULL::text AS "SourceUrl",NULL::text AS "TrainerRef" FROM platform."PracticeSkills" k
            WHERE k.workspace_id={a.Workspace} AND ({e}='' OR k.exam={e}) AND ({s}='' OR k.subject={s})
                 AND ({c}='' OR k.category={c}) AND ({q}='' OR strpos(lower(k.title),lower({q}))>0)
            ORDER BY k.category,k.title,k.id LIMIT {l} OFFSET {o}
            """).ToListAsync(ct);
        var total=rows.FirstOrDefault()?.Total??(o==0?0:await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."PracticeSkills" k WHERE k.workspace_id={a.Workspace} AND
                ({e}='' OR k.exam={e}) AND ({s}='' OR k.subject={s}) AND ({c}='' OR k.category={c})
                AND ({q}='' OR strpos(lower(k.title),lower({q}))>0)
            """).SingleAsync(ct));
        return Page(rows.Select(x=>x.View()),total,o,l);
    }
    private static async Task<IResult> SkillDetail(Guid id,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        if(PracticeActor.From(p)is not {} a)return Results.Forbid();
        if(id==Guid.Empty)return Invalid();
        var row=await db.Database.SqlQuery<PracticeSkillRow>($"""
            SELECT k.id AS "Id",k.title AS "Title",k.exam AS "Exam",k.subject AS "Subject",k.category AS "Category",
                (SELECT count(*)::int FROM platform."PracticeSkillTasks" t WHERE (t.workspace_id,t.skill_id)=(k.workspace_id,k.id)) AS "TaskCount",
                k.theory::text AS "TheoryJson",1 AS "Total",k.source_url AS "SourceUrl",k.trainer_ref AS "TrainerRef" FROM platform."PracticeSkills" k
            WHERE k.workspace_id={a.Workspace} AND k.id={id}
            """).SingleOrDefaultAsync(ct);
        if(row is null)return Results.NotFound();
        var pins=await db.Database.SqlQuery<PracticeTaskPin>($"""
            SELECT task_id AS "Id",revision AS "Revision" FROM platform."PracticeSkillTasks" WHERE workspace_id={a.Workspace} AND skill_id={id} ORDER BY position
            """).ToListAsync(ct);
        var skillIdentity=await db.Database.SqlQuery<PracticeSkillIdentity>($"""
            SELECT provider AS "Provider",source_id AS "SourceId" FROM platform."PracticeSkills"
            WHERE workspace_id={a.Workspace} AND id={id}
            """).SingleAsync(ct);
        var bundleSourceId=PracticeImport.SkillPracticeSourceId(skillIdentity.Provider,skillIdentity.SourceId);
        var bundleId=PracticeImport.StableId(a.Workspace,"tas-original","variant",bundleSourceId);
        var practiceTasks=await db.Database.SqlQuery<PracticeTaskPin>($"""
            SELECT t.task_id AS "Id",t.revision AS "Revision" FROM platform."PracticeVariants" v
            JOIN platform."PracticeVariantTasks" t ON (t.workspace_id,t.variant_id)=(v.workspace_id,v.id)
            WHERE v.workspace_id={a.Workspace} AND v.id={bundleId} AND v.provider='tas-original'
              AND v.owner_role IS NULL AND v.source_id={bundleSourceId} AND v.collection_id={bundleSourceId}
              AND v.exam={row.Exam} AND v.subject={row.Subject}
            ORDER BY t.position
            """).ToListAsync(ct);
        var nativeTrainer=PracticeSkillTrainerRegistry.Resolve(skillIdentity.Provider,skillIdentity.SourceId,row.Exam,row.Subject,row.SourceUrl);
        return Results.Ok(row.Detail(pins,practiceTasks,nativeTrainer));
    }
}
