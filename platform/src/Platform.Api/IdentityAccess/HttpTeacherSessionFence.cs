using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// HTTP counterpart to the realtime fence. Must run inside the actual
// mutation transaction AFTER the existing team advisory lock. Logout and
// password changes do not use that lock, so hold identity and session rows
// through commit. Reuse the realtime identity ordering (account, member,
// session), and the existing authorization handler's injected clock.
internal static class HttpTeacherSessionFence
{
    internal static async Task<bool> AuthorizeAsync(ClaimsPrincipal p,PlatformDbContext db,
        IAuthorizationService authorization,string policy,CancellationToken ct)
    {
        if(!Guid.TryParse(p.FindFirstValue("workspace_id"),out var workspace))return false;
        if(!db.IsRestrictedPilotWorkspace(workspace))
            return (await authorization.AuthorizeAsync(p,null,policy)).Succeeded;
        if(db.Database.CurrentTransaction?.GetDbTransaction() is not NpgsqlTransaction tx ||
            db.Database.GetDbConnection() is not NpgsqlConnection c)
            throw new InvalidOperationException("HTTP session fence requires the mutation transaction.");
        try
        {
            var scope=RealtimeWriteIdentity.FromClaims(p,workspace);
            await RealtimeWriteIdentity.RequireTeacherRowsAsync(c,tx,scope,ct);
            if(!Guid.TryParse(scope.Session,out var session)||session==Guid.Empty)return false;
            await using var q=new NpgsqlCommand("""
                SELECT 1 FROM platform."TeacherSessions"
                WHERE "Id"=@session AND "MembershipId"=@member AND "RevokedAt" IS NULL FOR SHARE
                """,c,tx);
            q.Parameters.AddWithValue("session",session);
            q.Parameters.AddWithValue("member",scope.Member);
            if(await q.ExecuteScalarAsync(ct) is null)return false;
            // The active-session handler checks current expiry and policy,
            // on the same scoped DbContext and transaction.
            return (await authorization.AuthorizeAsync(p,null,policy)).Succeeded;
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return false;}
    }
}
