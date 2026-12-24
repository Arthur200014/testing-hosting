using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using TestingHosting.Platform.AI;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// Registered exclusively below the existing workspace-owner group. There is
// deliberately no support operator account, impersonation, billing or hidden
// tenant selector. The authenticated workspace is the only possible target.
internal static class WorkspaceAiFeatureEndpoints
{
    private const int BodyLimit=1024;
    private static IResult Error(int status,string code)=>Results.Json(new{code},statusCode:status);
    internal static void Map(RouteGroupBuilder access)
    {
        access.MapGet("/feature-controls",Read);
        access.MapPatch("/feature-controls",Save).WithMetadata(new RequestSizeLimitAttribute(BodyLimit))
            .RequireRateLimiting("sa11-ai-writes");
    }
    private static async Task<object> View(PlatformDbContext db,Guid workspace,IConfiguration config,IWebHostEnvironment environment,CancellationToken ct)
    {
        var recent=await WorkspaceAiFeatures.RecentAsync(db,workspace,ct);
        var row=recent.FirstOrDefault();
        return new{revision=row?.Revision??0,homeworkEnabled=row?.HomeworkEnabled??true,studioEnabled=row?.StudioEnabled??true,
            changedAt=(DateTimeOffset?)row?.ChangedAt,changedBy=(Guid?)row?.ChangedBy,localAvailable=AiGatewayModule.Enabled(config,environment),
            recent=recent.Select(x=>new{x.Revision,x.HomeworkEnabled,x.StudioEnabled,x.ChangedAt,x.ChangedBy,x.CancelledHomework,x.CancelledStudio})};
    }
    private static bool Actor(ClaimsPrincipal p,out Guid workspace,out Guid owner)
    {
        owner=Guid.Empty;
        return Guid.TryParse(p.FindFirstValue("workspace_id"),out workspace)&&workspace!=Guid.Empty&&
            Guid.TryParse(p.FindFirstValue("membership_id"),out owner)&&owner!=Guid.Empty&&p.FindFirstValue("workspace_role")=="owner";
    }
    private static async Task<IResult> Read(HttpRequest http,ClaimsPrincipal p,PlatformDbContext db,IConfiguration config,IWebHostEnvironment environment,
        IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(!Actor(p,out var workspace,out _))return Results.Forbid();
        if(http.Query.Count!=0)return Error(400,"invalid_request");
        using var lifetime=CancellationTokenSource.CreateLinkedTokenSource(ct);lifetime.CancelAfter(TimeSpan.FromSeconds(8));
        try
        {
            await using var tx=await db.Database.BeginTransactionAsync(lifetime.Token);
            // Current session even in legacy access mode. No use of legacy owner
            // shortcut, no cached permission or arbitrary workspace query.
            await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock_shared(8175201964312)",lifetime.Token);
            if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,lifetime.Token,clock,"workspace-owner"))return Results.Forbid();
            var value=await View(db,workspace,config,environment,lifetime.Token);
            await tx.CommitAsync(lifetime.Token);return Results.Ok(value);
        }
        catch(OperationCanceledException) when(!ct.IsCancellationRequested){return Error(503,"feature_control_unavailable");}
        catch(NpgsqlException e) when(e.IsTransient){return Error(503,"feature_control_unavailable");}
        catch(InvalidOperationException e) when(e.InnerException is NpgsqlException error&&error.IsTransient)
        {return Error(503,"feature_control_unavailable");}
    }
    private static async Task<IResult> Save(HttpRequest http,ClaimsPrincipal p,PlatformDbContext db,IConfiguration config,
        IWebHostEnvironment environment,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(!Actor(p,out var workspace,out var owner))return Results.Forbid();
        if(http.Query.Count!=0||await Parse(http,ct) is not {} input)return Error(400,"invalid_request");
        using var lifetime=CancellationTokenSource.CreateLinkedTokenSource(ct);lifetime.CancelAfter(TimeSpan.FromSeconds(8));
        try
        {
            var token=lifetime.Token;
            await using var tx=await db.Database.BeginTransactionAsync(token);
            await WorkspaceAccessEndpoints.LockEditsAsync(db,token);
            if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,token,clock,"workspace-owner"))return Results.Forbid();
            var npg=(NpgsqlTransaction)tx.GetDbTransaction();
            if(!await WorkspaceAiFeatures.SaveAsync(db,npg,workspace,owner,input,clock.GetUtcNow(),token))return Error(409,"feature_control_conflict");
            var value=await View(db,workspace,config,environment,token);
            await tx.CommitAsync(token);return Results.Ok(value);
        }
        catch(OperationCanceledException) when(!ct.IsCancellationRequested){return Error(503,"feature_control_unavailable");}
        catch(NpgsqlException e) when(e.IsTransient){return Error(503,"feature_control_unavailable");}
        catch(InvalidOperationException e) when(e.InnerException is NpgsqlException error&&error.IsTransient)
        {return Error(503,"feature_control_unavailable");}
    }
    private static async Task<WorkspaceAiFeatures.Input?> Parse(HttpRequest http,CancellationToken ct)
    {
        if(http.ContentLength is >BodyLimit||!http.HasJsonContentType())return null;
        var buffer=new byte[BodyLimit+1];var length=0;
        while(length<buffer.Length)
        {
            var n=await http.Body.ReadAsync(buffer.AsMemory(length),ct);if(n==0)break;length+=n;
        }
        if(length==0||length>BodyLimit)return null;
        try
        {
            using var json=JsonDocument.Parse(buffer.AsMemory(0,length),new JsonDocumentOptions{MaxDepth=2});
            var root=json.RootElement;
            if(root.ValueKind!=JsonValueKind.Object||root.EnumerateObject().Select(x=>x.Name).Order(StringComparer.Ordinal)
                .SequenceEqual(new[]{"expectedRevision","homeworkEnabled","operationId","studioEnabled"})==false||
                root.GetProperty("operationId").ValueKind!=JsonValueKind.String||
                !Guid.TryParseExact(root.GetProperty("operationId").GetString(),"D",out var id)||id==Guid.Empty||
                !root.GetProperty("expectedRevision").TryGetInt32(out var revision)||revision<0||revision>=WorkspaceAiFeatures.RevisionLimit||
                root.GetProperty("homeworkEnabled").ValueKind is not (JsonValueKind.True or JsonValueKind.False)||
                root.GetProperty("studioEnabled").ValueKind is not (JsonValueKind.True or JsonValueKind.False))return null;
            return new(id,revision,root.GetProperty("homeworkEnabled").GetBoolean(),root.GetProperty("studioEnabled").GetBoolean());
        }
        catch(JsonException){return null;}
        catch(InvalidOperationException){return null;}
    }
}
