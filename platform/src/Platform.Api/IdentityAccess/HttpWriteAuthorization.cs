using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// Reuse the proven identity row locks without changing either realtime writer.
// Only the isolated HTTP pilot calls these guards. All locks belong to the
// existing EF transaction; a revoke cannot finish before an authorized commit.
internal static class HttpWriteAuthorization
{
    private static (NpgsqlConnection Connection,NpgsqlTransaction Transaction) Current(PlatformDbContext db) =>
        ((NpgsqlConnection)db.Database.GetDbConnection(),
         (NpgsqlTransaction)(db.Database.CurrentTransaction?.GetDbTransaction()
             ?? throw new InvalidOperationException("Write authorization requires an active transaction.")));

    internal static async Task<bool> TeacherAsync(ClaimsPrincipal p,PlatformDbContext db,
        IAuthorizationService authorization,CancellationToken ct,TimeProvider? clock=null,string policy="teacher")
    {
        try
        {
            var (c,tx)=Current(db);
            var identity=RealtimeWriteIdentity.FromClaims(p,TeacherOperationalMutations.Workspace(p));
            await RealtimeWriteIdentity.RequireTeacherRowsAsync(c,tx,identity,ct);
            await RealtimeWriteIdentity.RequireTeacherSessionAsync(c,tx,identity,clock??TimeProvider.System,ct);
            return (await authorization.AuthorizeAsync(p,null,policy)).Succeeded;
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return false;}
    }

    // Owner grant writes already use the team transaction. Keep legacy
    // shadow behavior outside the exact restricted pilot.
    internal static async Task<bool> OwnerAsync(ClaimsPrincipal p,PlatformDbContext db,
        IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(!await db.IsRestrictedWorkspaceAsync(TeacherOperationalMutations.Workspace(p),ct))
            return (await authorization.AuthorizeAsync(p,null,"workspace-owner")).Succeeded;
        return await TeacherAsync(p,db,authorization,ct,clock,"workspace-owner");
    }

    internal static async Task<bool> StudentAsync(ClaimsPrincipal p,PlatformDbContext db,
        Guid workspace,TimeProvider clock,CancellationToken ct)
    {
        if(!await db.IsRestrictedWorkspaceAsync(workspace,ct))return true;
        return await LockStudentAsync(p, db, workspace, clock, ct);
    }

    internal static async Task<bool> LockStudentAsync(ClaimsPrincipal p, PlatformDbContext db,
        Guid workspace, TimeProvider clock, CancellationToken ct)
    {
        try
        {
            var (c,tx)=Current(db);
            await RealtimeWriteIdentity.RequireStudentAsync(c,tx,
                RealtimeWriteIdentity.FromClaims(p,workspace),clock,ct);
            return true;
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return false;}
    }

    // Invitations also change the pupil roster. Keep the student identity
    // valid through the service's SaveChanges and the HTTP commit.
    internal static async ValueTask<object?> GuardStudentMutation(
        EndpointFilterInvocationContext context, EndpointFilterDelegate next)
    {
        var http = context.HttpContext;
        var db = http.RequestServices.GetRequiredService<PlatformDbContext>();
        var workspace = Guid.Parse(http.User.FindFirstValue("workspace_id")!);
        var ct = http.RequestAborted;
        if (!await db.IsRestrictedWorkspaceAsync(workspace,ct)) return await next(context);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (!await StudentAsync(http.User, db, workspace,
                http.RequestServices.GetRequiredService<TimeProvider>(), ct))
            return Results.Unauthorized();
        var result = await next(context);
        if (result is IStatusCodeHttpResult status && status.StatusCode is >= 200 and < 300)
            await tx.CommitAsync(ct);
        return result;
    }

    internal static async Task<bool> ParticipantsAsync(PlatformDbContext db,Guid workspace,
        Guid? individual,Guid? group,Guid[] members,CancellationToken ct)
    {
        if(individual.HasValue==group.HasValue)return false;
        try
        {
            var (c,tx)=Current(db);
            await RestrictedTeacherClassWrite.RequireParticipantsAsync(c,tx,workspace,
                individual??group!.Value,individual.HasValue?"individual":"group",members,ct);
            return true;
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return false;}
    }
}
