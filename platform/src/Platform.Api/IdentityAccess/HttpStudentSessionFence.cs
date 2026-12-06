using System.Security.Claims;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// HTTP counterpart to the realtime student fence. Call inside the same
// transaction as the write, before it touches result/submission rows.
// The shared session lock is held through commit and serializes with logout.
internal static class HttpStudentSessionFence
{
    internal static async Task<bool> AuthorizeAsync(ClaimsPrincipal principal,PlatformDbContext db,
        TimeProvider clock,CancellationToken ct)
    {
        if(!Guid.TryParse(principal.FindFirstValue("workspace_id"),out var workspace))return false;
        if(!db.IsRestrictedPilotWorkspace(workspace))return true;
        if(db.Database.CurrentTransaction?.GetDbTransaction() is not NpgsqlTransaction tx ||
            db.Database.GetDbConnection() is not NpgsqlConnection connection)
            throw new InvalidOperationException("Student HTTP session fence requires the write transaction.");
        try
        {
            var scope=RealtimeWriteIdentity.FromClaims(principal,workspace);
            await RealtimeWriteIdentity.RequireStudentAsync(connection,tx,scope,clock,ct);
            return true;
        }
        catch(HubException error) when(error.Message=="ACCESS_DENIED")
        {
            return false;
        }
    }
}
