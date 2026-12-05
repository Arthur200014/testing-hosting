using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Subscriptions;

namespace TestingHosting.Platform.Billing;

// Isolated shadow API only. Explicit finance grant is workspace-wide, never
// derived from a pupil or class assignment. Write implies read because write
// responses contain financial data. Real cabinet routes use the same guard
// for persisted restricted workspaces; legacy workspaces stay unchanged.
internal static class TeacherFinanceShadowEndpoints
{
    internal static async Task<bool> Allowed(ClaimsPrincipal p,PlatformDbContext db,bool write,CancellationToken ct)
    {
        var role=p.FindFirstValue("workspace_role");
        if(p.Identity?.IsAuthenticated!=true || p.FindFirstValue("role")!="teacher" ||
            role is not ("owner" or "teacher") ||
            !Guid.TryParse(p.FindFirstValue("workspace_id"),out var workspace) || workspace==Guid.Empty ||
            !Guid.TryParse(p.FindFirstValue("membership_id"),out var member) || member==Guid.Empty ||
            !Guid.TryParse(p.FindFirstValue("sub"),out var actor) || actor==Guid.Empty)
            return false;
        if(!await db.WorkspaceMemberships.AnyAsync(m=>m.WorkspaceId==workspace && m.Id==member &&
            m.TeacherUserId==actor && m.Role==role && m.IsActive && m.TeacherUser.IsActive && m.Workspace.IsActive,ct))
            return false;
        if(role=="owner") return true;
        return await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS (SELECT 1 FROM platform."TeacherFinanceGrants"
                WHERE workspace_id={workspace} AND teacher_membership_id={member} AND revoked_at IS NULL
                    AND (permission='finance.write' OR (NOT {write} AND permission='finance.read'))) AS "Value"
            """).SingleAsync(ct);
    }

    internal static void Map(WebApplication app)
    {
        var finance=app.MapGroup("/api/v1/teacher/finance-shadow").RequireAuthorization("teacher")
            .WithMetadata(RestrictedAccessPilot.Covered);
        finance.AddEndpointFilter((ctx,next)=>AuthorizeAndRun(ctx,next,true));
        TuitionLedgerEndpoints.MapRoutes(finance.MapGroup("/invoices"));
        finance.MapGet("/subscriptions",async(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)=>
            Results.Ok(await db.SubscriptionSnapshots.AsNoTracking().Where(x=>x.WorkspaceId==Workspace(p))
                .OrderBy(x=>x.MembershipId).Select(x=>new TeacherSubscriptionView(x.MembershipId,x.StudentId,x.ProgramId,
                    x.PackageSize,x.ResetAt,x.UpdatedAt,x.LessonPrice,x.BaseLessonCount)).ToArrayAsync(ct)));
        finance.MapPost("/subscriptions/{id:guid}",async(Guid id,TeacherSubscriptionWriteRequest request,
            ClaimsPrincipal p,TeacherSubscriptionService service,CancellationToken ct)=>{
            var result=await service.SaveAsync(Workspace(p),id,request,ct);
            return result.Status switch
            {
                TeacherSubscriptionWriteStatus.Created=>Results.Json(result.Response,statusCode:201),
                TeacherSubscriptionWriteStatus.Updated or TeacherSubscriptionWriteStatus.Duplicate=>Results.Ok(result.Response),
                TeacherSubscriptionWriteStatus.NotFound=>Results.NotFound(),
                TeacherSubscriptionWriteStatus.InvalidRequest=>Results.ValidationProblem(result.Errors!),
                _=>Results.Conflict()
            };
        });
        finance.MapGet("/class-prices",async(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)=>
            Results.Ok(await db.TeacherClasses.AsNoTracking().Where(x=>x.WorkspaceId==Workspace(p))
                .Select(x=>new {x.Id,Kind="individual",x.PriceAmount,x.PriceCurrency,x.PriceBasis})
                .Concat(db.TeacherGroupClasses.AsNoTracking().Where(x=>x.WorkspaceId==Workspace(p))
                    .Select(x=>new {x.Id,Kind="group",x.PriceAmount,x.PriceCurrency,x.PriceBasis}))
                .OrderBy(x=>x.Kind).ThenBy(x=>x.Id).ToArrayAsync(ct)));
    }
    private static async ValueTask<object?> AuthorizeAndRun(EndpointFilterInvocationContext ctx,EndpointFilterDelegate next,bool shadow)
    {
            var http=ctx.HttpContext;
            http.Response.Headers.CacheControl="no-store";
            var db=http.RequestServices.GetRequiredService<PlatformDbContext>();
            var ct=http.RequestAborted;
            if(!shadow&&!await db.IsRestrictedTeacherAsync(http.User,ct)) return await next(ctx);
            var authorization=http.RequestServices.GetRequiredService<IAuthorizationService>();
            var write=!HttpMethods.IsGet(http.Request.Method);
            await using var tx=await db.Database.BeginTransactionAsync(ct);
            // Existing team lock also serializes grant/revoke and the protected
            // operation. A grant cannot disappear between check and commit.
            await WorkspaceAccessEndpoints.LockEditsAsync(db,ct);
            if(!await HttpWriteAuthorization.TeacherAsync(http.User,db,authorization,ct,http.RequestServices.GetRequiredService<TimeProvider>()) ||
                !await Allowed(http.User,db,write,ct)) return Results.Forbid();
            var result=await next(ctx);
            if(result is IStatusCodeHttpResult status && status.StatusCode is >=200 and <300)
                await tx.CommitAsync(ct);
            return result;
    }

    internal static ValueTask<object?> GuardReal(EndpointFilterInvocationContext ctx,EndpointFilterDelegate next)=>
        AuthorizeAndRun(ctx,next,false);

    private static Guid Workspace(ClaimsPrincipal p)=>Guid.Parse(p.FindFirstValue("workspace_id")!);
}
