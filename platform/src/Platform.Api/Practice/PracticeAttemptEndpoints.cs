using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// Independent learner practice only: no assignments or official ledger writes.
// Actor identity is always derived from the authenticated student membership.
internal static class PracticeAttemptEndpoints
{
    private const int MaxTasks=500,MaxAttempts=2000,MaxItems=20_000,MaxPage=100;
    private static readonly JsonSerializerOptions Wire=new(JsonSerializerDefaults.Web){DefaultIgnoreCondition=JsonIgnoreCondition.WhenWritingNull};
    internal sealed record PinInput(Guid Id,int Revision,Guid? PlacementId);
    internal sealed record StartInput(Guid Id,string? Title,PinInput?[]? Tasks,int? Minutes=null,Guid? VariantId=null);
    internal sealed record SaveInput(int Version,int Index,int? Position=null,JsonElement Answer=default,JsonElement Rows=default,bool Check=false);
    internal sealed record FinishInput(int Version);
    private sealed record StudentActor(PracticeActor Actor,Guid Student)
    {
        internal Guid Workspace=>Actor.Workspace;
        internal Guid Member=>Actor.Membership;
    }
    private sealed record Header(Guid Id,string Title,int? Minutes,Guid? VariantId,int Index,int Version,int TaskCount,DateTimeOffset CreatedAt,DateTimeOffset UpdatedAt,DateTimeOffset? CompletedAt,string RequestDigest,string? LastSaveDigest);
    private sealed record Item(int Position,Guid Id,int Revision,Guid? PlacementId,string? ResponseJson,bool Answered,bool Checked,bool? Correct,string? Kind)
    {
        internal object Pin()=>new PracticeTaskPin(Id,Revision,PlacementId);
        internal object Draft()
        {
            var response=PracticeEndpoints.Json(ResponseJson!);
            return new {Position,answer=response.TryGetProperty("answer",out var a)?a:(JsonElement?)null,
                rows=response.TryGetProperty("rows",out var r)?r:(JsonElement?)null,Correct,Kind,Checked};
        }
        internal PracticeCheckInput CheckInput()
        {
            var response=PracticeEndpoints.Json(ResponseJson!);
            return new(Revision,response.TryGetProperty("answer",out var a)?a:default,response.TryGetProperty("rows",out var r)?r:default,PlacementId);
        }
    }
    private sealed record ResultCounts(int Total,int Answered,int Correct,int Incorrect,int Manual,int Unchecked);
    private sealed record SummaryRow(Guid Id,string Title,int? Minutes,Guid? VariantId,int Index,int Version,int Total,DateTimeOffset CreatedAt,DateTimeOffset UpdatedAt,DateTimeOffset? CompletedAt,int Answered,int Correct,int Incorrect,int Manual,int Unchecked);
    private sealed record Usage(int Attempts,int Items);
    private sealed record PublicAnswerShape(string Kind,string? SpecJson);
    private static StudentActor? Actor(ClaimsPrincipal p)=>PracticeActor.From(p) is {Role:"student"} a&&Guid.TryParse(p.FindFirstValue("sub"),out var student)&&student!=Guid.Empty?new(a,student):null;
    private static IResult Error(int status,string code)=>Results.Json(new{code},statusCode:status);
    private static IResult Invalid()=>Error(400,"invalid_request");
    private static IResult Conflict()=>Error(409,"attempt_version_conflict");

    internal static void Map(RouteGroupBuilder group,string reads,string writes)
    {
        var attempts=group.MapGroup("/attempts");
        attempts.MapGet("",List).RequireRateLimiting(reads);
        attempts.MapGet("/{id:guid}",Get).RequireRateLimiting(reads);
        attempts.MapPost("",Start).WithMetadata(new RequestSizeLimitAttribute(128*1024)).RequireRateLimiting(writes);
        attempts.MapPost("/{id:guid}/save",Save).WithMetadata(new RequestSizeLimitAttribute(64*1024)).RequireRateLimiting(writes);
        attempts.MapPost("/{id:guid}/finish",Finish).WithMetadata(new RequestSizeLimitAttribute(1024)).RequireRateLimiting(writes);
    }

    private static Task<Header?> ReadHeader(PlatformDbContext db,StudentActor a,Guid id,CancellationToken ct)=>db.Database.SqlQuery<Header>($"""
        SELECT id AS "Id",title AS "Title",minutes AS "Minutes",variant_id AS "VariantId",current_index AS "Index",version AS "Version",task_count AS "TaskCount",
            created_at AS "CreatedAt",updated_at AS "UpdatedAt",completed_at AS "CompletedAt",request_digest AS "RequestDigest",last_save_digest AS "LastSaveDigest"
        FROM platform."PracticeStudentAttempts" WHERE workspace_id={a.Workspace} AND membership_id={a.Member} AND student_id={a.Student} AND id={id}
        """).SingleOrDefaultAsync(ct);

    private static Task<Item[]> ReadItems(PlatformDbContext db,StudentActor a,Guid id,CancellationToken ct)=>db.Database.SqlQuery<Item>($"""
        SELECT position AS "Position",task_id AS "Id",revision AS "Revision",placement_id AS "PlacementId",response::text AS "ResponseJson",answered AS "Answered",checked AS "Checked",correct AS "Correct",checked_kind AS "Kind"
        FROM platform."PracticeStudentAttemptItems" WHERE workspace_id={a.Workspace} AND membership_id={a.Member} AND attempt_id={id} ORDER BY position
        """).ToArrayAsync(ct);

    private static async Task<IResult> Detail(PlatformDbContext db,StudentActor a,Header h,CancellationToken ct)
    {
        var items=await ReadItems(db,a,h.Id,ct);
        if(items.Length!=h.TaskCount)return Error(503,"attempt_unavailable");
        var result=new ResultCounts(items.Length,items.Count(x=>x.Answered),items.Count(x=>x.Correct==true),
            items.Count(x=>x.Correct==false),items.Count(x=>x.Checked&&x.Kind=="manual"),items.Count(x=>x.Answered&&!x.Checked));
        return Results.Ok(new{h.Id,h.Title,h.Minutes,h.VariantId,h.Index,h.Version,status=h.CompletedAt is null?"in_progress":"completed",
            h.CreatedAt,h.UpdatedAt,h.CompletedAt,tasks=items.Select(x=>x.Pin()).ToArray(),
            answers=items.Where(x=>x.ResponseJson is not null).Select(x=>x.Draft()).ToArray(),result});
    }

    private static Task<IResult> List(int? offset,int? limit,ClaimsPrincipal p,PlatformDbContext db,TimeProvider clock,CancellationToken ct) =>
        ListCore(offset,limit,p,db,clock,ct,false);

    internal static async Task<IResult> ListCore(int? offset,int? limit,ClaimsPrincipal p,PlatformDbContext db,TimeProvider clock,CancellationToken ct,bool joinTransaction)
    {
        if(joinTransaction&&db.Database.CurrentTransaction is null)throw new InvalidOperationException("Missing Telegram transaction.");
        if(Actor(p) is not {} a)return Results.Forbid();
        var o=offset??0;var l=limit??30;
        if(o<0||o>MaxAttempts||l<1||l>MaxPage)return Invalid();
        await using var tx=joinTransaction?null:await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead,ct);
        if(!await HttpWriteAuthorization.LockStudentAsync(p,db,a.Workspace,clock,ct))return Results.Forbid();
        var rows=await db.Database.SqlQuery<SummaryRow>($"""
            SELECT h.id AS "Id",h.title AS "Title",h.minutes AS "Minutes",h.variant_id AS "VariantId",h.current_index AS "Index",h.version AS "Version",h.task_count AS "Total",h.created_at AS "CreatedAt",h.updated_at AS "UpdatedAt",h.completed_at AS "CompletedAt",
                s.answered AS "Answered",s.correct AS "Correct",s.incorrect AS "Incorrect",s.manual AS "Manual",s.unchecked AS "Unchecked"
            FROM (SELECT * FROM platform."PracticeStudentAttempts" WHERE workspace_id={a.Workspace} AND membership_id={a.Member} AND student_id={a.Student}
                  ORDER BY updated_at DESC,id LIMIT {l} OFFSET {o}) h
            CROSS JOIN LATERAL (SELECT count(*) FILTER(WHERE answered)::int AS answered,count(*) FILTER(WHERE correct=true)::int AS correct,
                count(*) FILTER(WHERE correct=false)::int AS incorrect,count(*) FILTER(WHERE checked AND checked_kind='manual')::int AS manual,
                count(*) FILTER(WHERE answered AND NOT checked)::int AS unchecked
                FROM platform."PracticeStudentAttemptItems" i WHERE (i.workspace_id,i.membership_id,i.attempt_id)=(h.workspace_id,h.membership_id,h.id)) s
            ORDER BY h.updated_at DESC,h.id
            """).ToArrayAsync(ct);
        var total=await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM platform."PracticeStudentAttempts" WHERE workspace_id={a.Workspace} AND membership_id={a.Member} AND student_id={a.Student}""").SingleAsync(ct);
        return Results.Ok(new{items=rows.Select(h=>new{h.Id,h.Title,h.Minutes,h.VariantId,h.Index,h.Version,status=h.CompletedAt is null?"in_progress":"completed",h.CreatedAt,h.UpdatedAt,h.CompletedAt,
            result=new ResultCounts(h.Total,h.Answered,h.Correct,h.Incorrect,h.Manual,h.Unchecked)}).ToArray(),total,offset=o,limit=l});
    }

    private static async Task<IResult> Get(Guid id,ClaimsPrincipal p,PlatformDbContext db,TimeProvider clock,CancellationToken ct)
    {
        if(Actor(p) is not {} a)return Results.Forbid();
        if(id==Guid.Empty)return Invalid();
        await using var tx=await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead,ct);
        if(!await HttpWriteAuthorization.LockStudentAsync(p,db,a.Workspace,clock,ct))return Results.Forbid();
        var h=await ReadHeader(db,a,id,ct);
        return h is null?Results.NotFound():await Detail(db,a,h,ct);
    }

    // Only the learner's own requests serialize with one another. The catalog
    // shared lock keeps immutable pins from racing a deliberate owner purge.
    private static Task LearnerLock(PlatformDbContext db,StudentActor a,CancellationToken ct)
    {
        var key=$"tas-practice:attempts:{a.Workspace:D}:{a.Member:D}";
        return db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
    }
    private static Task CatalogLock(PlatformDbContext db,StudentActor a,CancellationToken ct)
    {
        var key=$"tas-practice:catalog:{a.Workspace:D}";
        return db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock_shared(hashtextextended({key},0))",ct);
    }

    private static Task<IResult> Start(StartInput input,ClaimsPrincipal p,PlatformDbContext db,TimeProvider clock,CancellationToken ct) =>
        StartCore(input,p,db,clock,ct,false);

    internal static async Task<IResult> StartCore(StartInput input,ClaimsPrincipal p,PlatformDbContext db,TimeProvider clock,CancellationToken ct,bool joinTransaction)
    {
        if(joinTransaction&&db.Database.CurrentTransaction is null)throw new InvalidOperationException("Missing Telegram transaction.");
        if(Actor(p) is not {} a)return Results.Forbid();
        if(input.Id==Guid.Empty||input.Title is not {Length:<=256}||string.IsNullOrWhiteSpace(input.Title)||input.Title.Any(char.IsControl)||
            input.Minutes is <1 or >1440||input.VariantId==Guid.Empty||input.Tasks is not {Length:>=1 and <=MaxTasks} raw||
            raw.Any(t=>t is null||t.Id==Guid.Empty||t.Revision<1||t.PlacementId==Guid.Empty))return Invalid();
        var pins=raw.Select(t=>t!).ToArray();
        if(pins.Distinct().Count()!=pins.Length)return Invalid();
        var title=input.Title.Trim();var minutes=input.Minutes;
        var digest=PracticeEndpoints.Digest(JsonSerializer.Serialize(new{title,minutes,input.VariantId,tasks=pins},Wire));
        await using var tx=joinTransaction?null:await db.Database.BeginTransactionAsync(ct);
        if(!await HttpWriteAuthorization.LockStudentAsync(p,db,a.Workspace,clock,ct))return Results.Forbid();
        await LearnerLock(db,a,ct);
        var previous=await ReadHeader(db,a,input.Id,ct);
        if(previous is not null)return previous.RequestDigest==digest?await Detail(db,a,previous,ct):Error(409,"attempt_conflict");
        await CatalogLock(db,a,ct);
        if(input.VariantId is Guid variantId)
        {
            var variant=await PracticeEndpoints.ReadVariant(db,a.Actor,variantId,ct);
            if(variant is null)return Results.NotFound();
            var variantPins=await PracticeEndpoints.VariantPins(db,a.Actor,variantId,ct);
            if(!pins.SequenceEqual(variantPins.Select(t=>new PinInput(t.Id,t.Revision,t.PlacementId))))return Error(409,"attempt_pins_changed");
            title=variant.Title;minutes=variant.Minutes;
        }
        var usage=await db.Database.SqlQuery<Usage>($"""SELECT count(*)::int AS "Attempts",COALESCE(sum(task_count),0)::int AS "Items" FROM platform."PracticeStudentAttempts" WHERE workspace_id={a.Workspace} AND membership_id={a.Member}""").SingleAsync(ct);
        if(usage.Attempts>=MaxAttempts||usage.Items+pins.Length>MaxItems)return Error(409,"attempt_limit");
        // Source pins are public to this workspace only. Match all concrete
        // revisions and placement IDs in one bounded SQL query before insertion.
        var payload=JsonSerializer.Serialize(pins.Select((t,i)=>new{i,id=t.Id,revision=t.Revision,placement=t.PlacementId}),Wire);
        var count=await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM jsonb_to_recordset(CAST({payload} AS jsonb)) AS q(i int,id uuid,revision int,placement uuid)
            JOIN platform."PracticeTaskRevisions" r ON r.workspace_id={a.Workspace} AND r.task_id=q.id AND r.revision=q.revision
            WHERE q.placement IS NULL OR EXISTS(SELECT 1 FROM platform."PracticeCurriculumPlacements" c
              WHERE c.workspace_id={a.Workspace} AND c.id=q.placement AND c.task_id=q.id AND c.revision=q.revision)
            """).SingleAsync(ct);
        if(count!=pins.Length)return Results.NotFound();
        // Keep unpublished OGE material hidden here as in the catalog detail API.
        foreach(var pin in pins)
            if(await PracticeOgeProjectProof.Pending(db,a.Workspace,pin.Id,ct))return Results.NotFound();
        var now=clock.GetUtcNow();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeStudentAttempts"(workspace_id,membership_id,student_id,id,title,minutes,variant_id,request_digest,task_count,created_at,updated_at)
            VALUES({a.Workspace},{a.Member},{a.Student},{input.Id},{title},{minutes},{input.VariantId},{digest},{pins.Length},{now},{now})
            """,ct);
        var inserted=await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeStudentAttemptItems"(workspace_id,membership_id,attempt_id,position,task_id,revision,placement_id)
            SELECT {a.Workspace},{a.Member},{input.Id},i,id,revision,placement FROM jsonb_to_recordset(CAST({payload} AS jsonb)) AS q(i int,id uuid,revision int,placement uuid)
            """,ct);
        if(inserted!=pins.Length)throw new InvalidOperationException("Practice attempt pin count mismatch.");
        var h=(await ReadHeader(db,a,input.Id,ct))!;
        var result=await Detail(db,a,h,ct);
        if(tx is not null)await tx.CommitAsync(ct);return result;
    }

    // Drafts may be incomplete but must have the same kind, shape and length
    // bounds as the pinned task. Partial tables never become checked answers.
    private static async Task<(string Json,bool Answered)?> Draft(PlatformDbContext db,StudentActor a,Item item,SaveInput input,CancellationToken ct)
    {
        var shape=await db.Database.SqlQuery<PublicAnswerShape>($"""
            SELECT coalesce(c.answer_kind,r.answer_kind) AS "Kind",r.answer_spec::text AS "SpecJson"
            FROM platform."PracticeTaskRevisions" r LEFT JOIN platform."PracticeCurriculumPlacements" c
              ON c.workspace_id=r.workspace_id AND c.task_id=r.task_id AND c.revision=r.revision AND c.id={item.PlacementId}
            WHERE r.workspace_id={a.Workspace} AND r.task_id={item.Id} AND r.revision={item.Revision}
            """).SingleOrDefaultAsync(ct);
        if(shape is null)return null;
        if(shape.Kind==PracticeOrderedTable.Kind)
        {
            if(input.Answer.ValueKind!=JsonValueKind.Undefined||!PracticeOrderedTable.TryReadRows(input.Rows,out var rows)||shape.SpecJson is null)return null;
            PracticeOrderedTableSpec? spec;
            try{spec=JsonSerializer.Deserialize<PracticeOrderedTableSpec>(shape.SpecJson,Wire);}catch(JsonException){return null;}
            if(!PracticeOrderedTable.ValidSpec(spec)||rows.Length>spec!.MaxRows||rows.Any(r=>r.Length!=spec.Columns))return null;
            return (JsonSerializer.Serialize(new{rows},Wire),rows.Any(r=>r.Any(c=>!string.IsNullOrWhiteSpace(c))));
        }
        if(input.Rows.ValueKind!=JsonValueKind.Undefined||input.Answer.ValueKind!=JsonValueKind.String)return null;
        string? text;
        try{text=input.Answer.GetString();}catch(JsonException){return null;}catch(InvalidOperationException){return null;}
        if(shape.Kind is not ("manual" or "exact" or "choice")||text is null||
            text.Length>(shape.Kind=="manual"?8000:1000)||
            text.Any(c=>char.IsControl(c)&&(shape.Kind!="manual"||c is not ('\r' or '\n' or '\t'))))return null;
        return (JsonSerializer.Serialize(new{answer=text},Wire),!string.IsNullOrWhiteSpace(text));
    }
    private static string SaveDigest(SaveInput input)
    {
        // JsonElement.Undefined cannot be directly serialized. Normalize the
        // omission and the explicit empty draft separately.
        return PracticeEndpoints.Digest(JsonSerializer.Serialize(new{input.Version,input.Index,input.Position,input.Check,
            answer=input.Answer.ValueKind==JsonValueKind.Undefined?(JsonElement?)null:input.Answer,
            rows=input.Rows.ValueKind==JsonValueKind.Undefined?(JsonElement?)null:input.Rows},Wire));
    }
    private static Task<IResult> Save(Guid id,SaveInput input,ClaimsPrincipal p,PlatformDbContext db,TimeProvider clock,CancellationToken ct) =>
        SaveCore(id,input,p,db,clock,ct,false);

    internal static async Task<IResult> SaveCore(Guid id,SaveInput input,ClaimsPrincipal p,PlatformDbContext db,TimeProvider clock,CancellationToken ct,bool joinTransaction)
    {
        if(joinTransaction&&db.Database.CurrentTransaction is null)throw new InvalidOperationException("Missing Telegram transaction.");
        if(Actor(p) is not {} a)return Results.Forbid();
        var hasAnswer=input.Answer.ValueKind!=JsonValueKind.Undefined;var hasRows=input.Rows.ValueKind!=JsonValueKind.Undefined;
        if(id==Guid.Empty||input.Version<1||input.Index<0||input.Position<0||
            (input.Position.HasValue?hasAnswer==hasRows:hasAnswer||hasRows||input.Check))return Invalid();
        var digest=SaveDigest(input);
        await using var tx=joinTransaction?null:await db.Database.BeginTransactionAsync(ct);
        if(!await HttpWriteAuthorization.LockStudentAsync(p,db,a.Workspace,clock,ct))return Results.Forbid();
        await LearnerLock(db,a,ct);
        var h=await ReadHeader(db,a,id,ct);
        if(h is null)return Results.NotFound();
        if(h.CompletedAt is not null)return Error(409,"attempt_completed");
        if(h.Version!=input.Version)
            return h.Version==input.Version+1&&h.LastSaveDigest==digest?await Detail(db,a,h,ct):Conflict();
        if(input.Index>=h.TaskCount||input.Position>=h.TaskCount)return Invalid();
        if(input.Position is int position)
        {
            var item=(await ReadItems(db,a,id,ct)).SingleOrDefault(x=>x.Position==position);
            if(item is null)return Error(503,"attempt_unavailable");
            var draft=await Draft(db,a,item,input,ct);
            if(draft is null)return Invalid();
            PracticeCheckFeedback? feedback=null;
            if(input.Check)
            {
                if(!draft.Value.Answered)return Invalid();
                var schema=await PracticeRevealGuard.LockStudy(db,a.Workspace,a.Member,ct);
                var result=await PracticeEndpoints.CheckCore(item.Id,new(item.Revision,input.Answer,input.Rows,item.PlacementId),a.Actor,db,clock,ct,schema);
                if(result is not IValueHttpResult {Value:PracticeCheckFeedback grade})return result;
                feedback=grade;
            }
            // Navigating or resaving an unchanged raw draft must not clear the
            // student's previous feedback. Any actual edit invalidates it.
            var unchanged=item.ResponseJson is not null&&JsonElement.DeepEquals(PracticeEndpoints.Json(item.ResponseJson),PracticeEndpoints.Json(draft.Value.Json));
            if(!unchanged||feedback is not null)
            {
                var checkedValue=feedback is not null;
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    UPDATE platform."PracticeStudentAttemptItems" SET response=CAST({draft.Value.Json} AS jsonb),answered={draft.Value.Answered},checked={checkedValue},correct={feedback?.Correct},checked_kind={feedback?.Kind}
                    WHERE workspace_id={a.Workspace} AND membership_id={a.Member} AND attempt_id={id} AND position={position}
                    """,ct);
            }
        }
        var now=clock.GetUtcNow();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."PracticeStudentAttempts" SET current_index={input.Index},version=version+1,updated_at=greatest(updated_at,{now}),last_save_digest={digest}
            WHERE workspace_id={a.Workspace} AND membership_id={a.Member} AND student_id={a.Student} AND id={id} AND version={input.Version} AND completed_at IS NULL
            """,ct);
        var view=await Detail(db,a,(await ReadHeader(db,a,id,ct))!,ct);
        if(tx is not null)await tx.CommitAsync(ct);return view;
    }

    private static Task<IResult> Finish(Guid id,FinishInput input,ClaimsPrincipal p,PlatformDbContext db,TimeProvider clock,CancellationToken ct) =>
        FinishCore(id,input,p,db,clock,ct,false);

    internal static async Task<IResult> FinishCore(Guid id,FinishInput input,ClaimsPrincipal p,PlatformDbContext db,TimeProvider clock,CancellationToken ct,bool joinTransaction)
    {
        if(joinTransaction&&db.Database.CurrentTransaction is null)throw new InvalidOperationException("Missing Telegram transaction.");
        if(Actor(p) is not {} a)return Results.Forbid();
        if(id==Guid.Empty||input.Version<1)return Invalid();
        await using var tx=joinTransaction?null:await db.Database.BeginTransactionAsync(ct);
        if(!await HttpWriteAuthorization.LockStudentAsync(p,db,a.Workspace,clock,ct))return Results.Forbid();
        await LearnerLock(db,a,ct);
        var h=await ReadHeader(db,a,id,ct);
        if(h is null)return Results.NotFound();
        if(h.CompletedAt is not null)return await Detail(db,a,h,ct);
        if(h.Version!=input.Version)return Conflict();
        var items=await ReadItems(db,a,id,ct);
        if(items.Length!=h.TaskCount)return Error(503,"attempt_unavailable");
        var schema=await PracticeRevealGuard.LockStudy(db,a.Workspace,a.Member,ct);
        foreach(var item in items.Where(x=>x.Answered&&!x.Checked))
        {
            var result=await PracticeEndpoints.CheckCore(item.Id,item.CheckInput(),a.Actor,db,clock,ct,schema);
            if(result is IValueHttpResult {Value:PracticeCheckFeedback grade})
            {
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    UPDATE platform."PracticeStudentAttemptItems" SET checked=true,correct={grade.Correct},checked_kind={grade.Kind}
                    WHERE workspace_id={a.Workspace} AND membership_id={a.Member} AND attempt_id={id} AND position={item.Position}
                    """,ct);
            }
            else if(result is IStatusCodeHttpResult {StatusCode:400 or 404})continue; // partial draft or protected task: never expose new feedback
            else return result; // unavailable rubric: rollback and permit retry
        }
        var now=clock.GetUtcNow();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
             UPDATE platform."PracticeStudentAttempts" SET version=version+1,last_save_digest=NULL,updated_at=greatest(updated_at,{now}),completed_at=greatest(updated_at,{now})
             WHERE workspace_id={a.Workspace} AND membership_id={a.Member} AND student_id={a.Student} AND id={id} AND version={input.Version} AND completed_at IS NULL
             """,ct);
        var view=await Detail(db,a,(await ReadHeader(db,a,id,ct))!,ct);
        if(tx is not null)await tx.CommitAsync(ct);return view;
    }
}
