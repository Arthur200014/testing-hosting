using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Billing;

internal static class ClassPriceEndpoints
{
    internal sealed record PriceRow(Guid Id,string Kind,decimal? PriceAmount,string? PriceCurrency,string? PriceBasis,int Revision,bool IsArchived);
    internal sealed record PriceWrite(int ExpectedRevision,decimal? PriceAmount,string? PriceCurrency,string? PriceBasis);

    internal static void Map(WebApplication app)
    {
        var group=app.MapGroup("/api/v1/teacher/finance/class-prices").RequireAuthorization("teacher")
            .WithMetadata(RestrictedAccessPilot.Covered);
        group.AddEndpointFilter((ctx,next)=>TeacherFinanceShadowEndpoints.GuardReal(ctx,next));
        group.MapGet("",async(ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)=>
        {
            var workspace=TeacherOperationalMutations.Workspace(p);
            var individual=db.TeacherClasses.AsNoTracking().Where(x=>x.WorkspaceId==workspace)
                .Select(x=>new{x.Id,Kind="individual",x.PriceAmount,x.PriceCurrency,x.PriceBasis,x.Revision,x.IsArchived});
            var groups=db.TeacherGroupClasses.AsNoTracking().Where(x=>x.WorkspaceId==workspace)
                .Select(x=>new{x.Id,Kind="group",x.PriceAmount,x.PriceCurrency,x.PriceBasis,x.Revision,x.IsArchived});
            return Results.Ok(await individual.Concat(groups).OrderBy(x=>x.Kind).ThenBy(x=>x.Id)
                .Select(x=>new PriceRow(x.Id,x.Kind,x.PriceAmount,x.PriceCurrency,x.PriceBasis,x.Revision,x.IsArchived)).ToListAsync(ct));
        });
        group.MapPatch("/{kind}/{id:guid}",Update);
    }

    private static async Task<IResult> Update(string kind,Guid id,PriceWrite request,ClaimsPrincipal p,PlatformDbContext db,CancellationToken ct)
    {
        if(kind is not ("individual" or "group")||id==Guid.Empty)return Results.NotFound();
        var currency=string.IsNullOrWhiteSpace(request.PriceCurrency)?null:request.PriceCurrency.Trim().ToUpperInvariant();
        var basis=string.IsNullOrWhiteSpace(request.PriceBasis)?null:request.PriceBasis.Trim().ToLowerInvariant();
        if(request.ExpectedRevision<1||request.ExpectedRevision==int.MaxValue)
            return Results.ValidationProblem(new Dictionary<string,string[]>{{"expectedRevision",["Positive revision required."]}});
        if(request.PriceAmount is decimal amount
            ?amount<0||amount>10000000m||amount!=decimal.Round(amount,2)||currency is not ("RUB" or "EUR" or "USD")||basis is not ("lesson" or "month")
            :currency is not null||basis is not null)
            return Results.ValidationProblem(new Dictionary<string,string[]>{{"priceAmount",["Invalid price, currency or billing basis."]}});
        var workspace=TeacherOperationalMutations.Workspace(p);
        // Existing full class edit remains owner-only in restricted mode. This
        // route cannot change title, roster, invitations or any non-price fields.
        try
        {
            if(kind=="individual")
            {
                var row=await db.TeacherClasses.SingleOrDefaultAsync(x=>x.WorkspaceId==workspace&&x.Id==id,ct);
                if(row is null)return Results.NotFound();
                if(row.IsArchived||row.Revision!=request.ExpectedRevision)return Results.Conflict();
                if(row.PriceAmount!=request.PriceAmount||row.PriceCurrency!=currency||row.PriceBasis!=basis)
                {
                    row.PriceAmount=request.PriceAmount;row.PriceCurrency=currency;row.PriceBasis=basis;row.Revision++;
                    await db.SaveChangesAsync(ct);
                }
                return Results.Ok(new PriceRow(id,kind,row.PriceAmount,row.PriceCurrency,row.PriceBasis,row.Revision,row.IsArchived));
            }
            else
            {
                var row=await db.TeacherGroupClasses.SingleOrDefaultAsync(x=>x.WorkspaceId==workspace&&x.Id==id,ct);
                if(row is null)return Results.NotFound();
                if(row.IsArchived||row.Revision!=request.ExpectedRevision)return Results.Conflict();
                if(row.PriceAmount!=request.PriceAmount||row.PriceCurrency!=currency||row.PriceBasis!=basis)
                {
                    row.PriceAmount=request.PriceAmount;row.PriceCurrency=currency;row.PriceBasis=basis;row.Revision++;
                    await db.SaveChangesAsync(ct);
                }
                return Results.Ok(new PriceRow(id,kind,row.PriceAmount,row.PriceCurrency,row.PriceBasis,row.Revision,row.IsArchived));
            }
        }
        catch(DbUpdateConcurrencyException){return Results.Conflict();}
    }
}
