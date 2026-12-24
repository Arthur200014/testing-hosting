using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using TestingHosting.Platform.AI;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Studio;

internal static class StudioGenerationEndpoints
{
    private const int BodyLimit=4096;
    private const int PageSize=20;
    private const int MaxOffset=1000;
    private static IResult Error(int status,string code)=>Results.Json(new {code},statusCode:status);

    internal static void Map(WebApplication app)
    {
        var routes=app.MapGroup("/api/v1/teacher/studio/generations").RequireAuthorization("teacher")
            .RequireCors("studio-browser").WithMetadata(RestrictedAccessPilot.Covered)
            .AddEndpointFilter(async(context,next)=>{
                context.HttpContext.Response.Headers.CacheControl="no-store";
                return await next(context);
            });
        routes.MapGet("/capabilities",Capabilities);
        routes.MapGet("",List);
        routes.MapGet("/{id:guid}",Detail);
        routes.MapPost("",Create).WithMetadata(new RequestSizeLimitAttribute(BodyLimit)).RequireRateLimiting("sa11-ai-writes");
        routes.MapPost("/{id:guid}/cancel",Cancel).RequireRateLimiting("sa11-ai-writes");
        routes.MapPut("/{id:guid}/draft",Materialize).WithMetadata(new RequestSizeLimitAttribute(1024))
            .RequireRateLimiting("sa10-studio-writes");
    }

    private static async Task<IResult> Capabilities(ClaimsPrincipal p,PlatformDbContext db,IConfiguration config,IWebHostEnvironment environment,CancellationToken ct)
    {
        if(StudioTeacher.FromClaims(p) is not {} actor)return Results.Forbid();
        return Results.Ok(new {available=AiGatewayModule.Enabled(config,environment)&&(await WorkspaceAiFeatures.ReadAsync(db,actor.Workspace,ct)).StudioEnabled,provider=StudioGenerationTemplate.Provider,
            schemaVersion=1,maxBytes=BodyLimit,templates=StudioGenerationTemplate.Choices});
    }

    private static object View(AiStudioStatus status,StudioGenerationOriginStore.Origin? origin,bool includeDocument)=>new
    {
        status.Id,status.State,status.Title,status.Template,status.TemplateVersion,status.Provider,status.Model,
        status.InputSha256,status.DocumentSha256,document=includeDocument&&status.State=="ready"?status.Document:null,
        status.CreatedAt,status.CompletedAt,status.PromptVersion,status.PromptSha256,status.SchemaVersion,status.SchemaSha256,
        originLessonId=origin?.LessonId
    };

    private static async Task<IResult> List(int? offset,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        if(StudioTeacher.FromClaims(p) is not {} actor)return Results.Forbid();
        var start=offset??0;
        if(start is <0 or >MaxOffset)return Error(400,"invalid_request");
        var rows=await AiStudioGenerationQueue.ListAsync(db,actor,start,ct);
        var page=rows.Take(PageSize).ToArray();
        var origins=await StudioGenerationOriginStore.ReadPage(db,actor.Workspace,page.Select(r=>r.Id).ToArray(),ct);
        var byId=origins.ToDictionary(o=>o.RequestId);
        return Results.Ok(new {items=page.Select(r=>View(r,byId.GetValueOrDefault(r.Id),false)),
            nextOffset=rows.Count>PageSize&&start+PageSize<=MaxOffset?(int?)(start+PageSize):null});
    }

    private static async Task<IResult> Detail(Guid id,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        if(StudioTeacher.FromClaims(p) is not {} actor)return Results.Forbid();
        if(id==Guid.Empty)return Error(400,"invalid_request");
        var row=await AiStudioGenerationQueue.ReadAsync(db,actor,id,ct);
        if(row is null)return Error(404,"not_found");
        var origin=await StudioGenerationOriginStore.Read(db,actor.Workspace,id,ct);
        return Results.Ok(View(row,origin,true));
    }

    private static async Task<bool> AuthorizeWrite(ClaimsPrincipal p,PlatformDbContext db,IAuthorizationService authorization,
        TimeProvider clock,CancellationToken ct)
    {
        await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
        return await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock);
    }

    private static NpgsqlTransaction Transaction(PlatformDbContext db) =>
        (NpgsqlTransaction)(db.Database.CurrentTransaction?.GetDbTransaction()??throw new InvalidOperationException("Studio generation requires a transaction."));

    private static async Task<IResult> Create(HttpRequest http,ClaimsPrincipal p,PlatformDbContext db,
        IConfiguration config,IWebHostEnvironment environment,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(StudioTeacher.FromClaims(p) is not {} actor||!Guid.TryParse(p.FindFirstValue("sub"),out var user)||user==Guid.Empty)
            return Results.Forbid();
        var payload=await ReadBody(http,BodyLimit,ct);
        if(payload.Error is {} failed)return failed;
        using var root=payload.Body!;
        if(!Shape(root.RootElement,"operationId","spec")||
            !GuidField(root.RootElement,"operationId",out var operation)||operation==Guid.Empty)
            return Error(400,"invalid_request");
        var spec=Encoding.UTF8.GetBytes(root.RootElement.GetProperty("spec").GetRawText());
        if(!StudioGenerationTemplate.TryNormalizeRequest(spec,out var canonical,out _,out _))
            return Error(400,"invalid_spec");
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        if(!await AuthorizeWrite(p,db,authorization,clock,ct))return Results.Forbid();
        if(!AiGatewayModule.Enabled(config,environment))return Error(503,"generation_unavailable");
        var result=await AiStudioGenerationQueue.EnqueueInTransactionAsync(Transaction(db),actor,user,operation,
            Encoding.UTF8.GetBytes(canonical!),ct);
        if(result.Status is not (200 or 202)||result.RequestId is not Guid id)return Error(result.Status,result.Code??"generation_conflict");
        await tx.CommitAsync(ct);
        return Results.Json(new {requestId=id,code=(string?)null},statusCode:result.Status);
    }

    private static async Task<IResult> Cancel(Guid id,ClaimsPrincipal p,PlatformDbContext db,
        IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(StudioTeacher.FromClaims(p) is not {} actor)return Results.Forbid();
        if(id==Guid.Empty)return Error(400,"invalid_request");
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        if(!await AuthorizeWrite(p,db,authorization,clock,ct))return Results.Forbid();
        if(await AiStudioGenerationQueue.ReadAsync(db,actor,id,ct) is null)return Error(404,"not_found");
        if(!await AiStudioGenerationQueue.CancelInTransactionAsync(Transaction(db),actor,id,ct))
            return Error(409,"generation_conflict");
        await tx.CommitAsync(ct);
        return Results.Ok(new {id,state="cancelled"});
    }

    private static async Task<IResult> Materialize(Guid id,HttpRequest http,ClaimsPrincipal p,PlatformDbContext db,
        IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(StudioTeacher.FromClaims(p) is not {} actor)return Results.Forbid();
        if(id==Guid.Empty)return Error(400,"invalid_request");
        var payload=await ReadBody(http,1024,ct);
        if(payload.Error is {} failed)return failed;
        using var root=payload.Body!;
        if(!Shape(root.RootElement,"lessonId")||!GuidField(root.RootElement,"lessonId",out var lessonId)||lessonId==Guid.Empty)
            return Error(400,"invalid_request");
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        if(!await AuthorizeWrite(p,db,authorization,clock,ct))return Results.Forbid();
        await StudioGenerationOriginStore.Lock(db,actor.Workspace,id,ct);
        var status=await AiStudioGenerationQueue.ReadAsync(db,actor,id,ct);
        if(status is null)return Error(404,"not_found");
        if(status.State!="ready"||status.Document is not JsonElement doc||status.DocumentSha256 is not string digest)
            return Error(409,"generation_not_ready");
        // Even a validated queue receipt must match the immutable hash and
        // admitted Studio document. No model-created external media or URLs.
        if(StudioDocument.Validate(doc).Count!=0||
            doc.GetProperty("pages").EnumerateArray().SelectMany(page=>page.GetProperty("blocks").EnumerateArray())
                .Any(block=>block.GetProperty("type").ValueEquals("media"))||
            doc.GetProperty("title").GetString()!=status.Title)
            return Error(503,"generation_invalid");
        var canonical=StudioDocument.CanonicalJson(doc);
        if(Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(canonical)))!=digest)
            return Error(503,"generation_invalid");
        var origin=await StudioGenerationOriginStore.Read(db,actor.Workspace,id,ct);
        if(origin is not null)
        {
            if(origin.LessonId!=lessonId||origin.OutputSha256!=digest)return Error(409,"generation_materialized");
            var current=await StudioLessonStore.Read(db,actor,lessonId,true,ct);
            if(current is null)return Error(404,"not_found");
            await tx.CommitAsync(ct);
            return Results.Ok(current.ToDetail());
        }
        var creator=await StudioGenerationOriginStore.ActiveCreator(db,actor.Workspace,status.CreatorMembershipId,ct);
        if(creator is null)return Error(409,"generation_author_unavailable");
        // Exactly the existing workspace creation cap/lock, never overwrite
        // or claim a pre-existing draft even if its contents are identical.
        await StudioLessonStore.LockWorkspaceCreate(db,actor,ct);
        if(await StudioLessonStore.Read(db,actor,lessonId,true,ct) is not null)return Error(409,"lesson_id_conflict");
        if(await StudioLessonStore.Count(db,actor,ct)>=StudioLessonStore.LessonLimit)return Error(409,"lesson_limit");
        if(!await StudioMediaPolicy.TeacherAllowed(p,db,actor.Workspace,doc,ct))return Error(409,"material_unavailable");
        var now=clock.GetUtcNow();
        if(await StudioLessonStore.Insert(db,creator.Value,lessonId,status.Title,canonical,now,ct)!=1)return Error(404,"not_found");
        if(await StudioGenerationOriginStore.Insert(db,actor,lessonId,id,digest,now,ct)!=1)
            throw new InvalidOperationException("Studio generation origin receipt missing.");
        var draft=await StudioLessonStore.Read(db,actor,lessonId,false,ct);
        if(draft is null)throw new InvalidOperationException("Studio generated draft missing.");
        await tx.CommitAsync(ct);
        return Results.Json(draft.ToDetail(),statusCode:201);
    }

    private static bool GuidField(JsonElement value,string field,out Guid id)
    {
        id=Guid.Empty;
        return value.TryGetProperty(field,out var raw)&&raw.ValueKind==JsonValueKind.String&&raw.TryGetGuid(out id);
    }

    private static bool Shape(JsonElement value,params string[] fields)=>value.ValueKind==JsonValueKind.Object&&
        value.EnumerateObject().Select(f=>f.Name).Order(StringComparer.Ordinal).SequenceEqual(fields.Order(StringComparer.Ordinal),StringComparer.Ordinal);

    private static async Task<(JsonDocument? Body,IResult? Error)> ReadBody(HttpRequest http,int limit,CancellationToken ct)
    {
        if(http.ContentLength>limit)return (null,Error(413,"request_too_large"));
        if(!http.HasJsonContentType())return (null,Error(415,"json_required"));
        var buffer=new byte[limit+1];
        try
        {
            int read=0;
            while(read<buffer.Length)
            {
                var n=await http.Body.ReadAsync(buffer.AsMemory(read),ct);
                if(n==0)break;
                read+=n;
            }
            if(read>limit)return (null,Error(413,"request_too_large"));
            return (JsonDocument.Parse(buffer.AsMemory(0,read),new JsonDocumentOptions{MaxDepth=12}),null);
        }
        catch(JsonException){return (null,Error(400,"invalid_request"));}
        catch(BadHttpRequestException e) when(e.StatusCode==413){return (null,Error(413,"request_too_large"));}
    }
}
