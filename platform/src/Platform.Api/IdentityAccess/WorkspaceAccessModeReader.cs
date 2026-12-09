using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// Storage foundation only. Do not use this as an enforcement switch until
// every HTTP, realtime and worker consumer uses the same durable decision.
public enum WorkspaceAccessMode { Legacy, Restricted }

public sealed record WorkspaceAccessModeState(WorkspaceAccessMode Mode, long Revision);

public static class WorkspaceAccessModeReader
{
    private sealed class Row
    {
        public string Mode { get; set; } = "";
        public long Revision { get; set; }
    }

    public static async Task<WorkspaceAccessModeState> ReadAsync(
        PlatformDbContext db, Guid workspace, CancellationToken ct)
        => await TryReadAsync(db,workspace,ct)
            ?? throw new InvalidOperationException("Workspace access mode is unavailable.");

    // Missing/inactive workspace is an authorization denial, not legacy mode.
    // Database errors and invalid persisted state still propagate fail closed.
    internal static async Task<WorkspaceAccessModeState?> TryReadAsync(
        PlatformDbContext db, Guid workspace, CancellationToken ct)
    {
        // No cache and no exception-to-legacy fallback. Only an existing
        // workspace with no explicit row receives the legacy default.
        var row = await db.Database.SqlQuery<Row>($"""
            SELECT COALESCE(m.mode,'legacy') AS "Mode",
                   COALESCE(m.revision,0::bigint) AS "Revision"
            FROM platform."Workspaces" w
            LEFT JOIN platform."WorkspaceAccessModes" m ON m.workspace_id=w."Id"
            WHERE w."Id"={workspace} AND w."IsActive"
            """).SingleOrDefaultAsync(ct);

        return row switch
        {
            { Mode: "legacy", Revision: >= 0 } => new(WorkspaceAccessMode.Legacy,row.Revision),
            { Mode: "restricted", Revision: > 0 } => new(WorkspaceAccessMode.Restricted,row.Revision),
            null => null,
            _ => throw new InvalidOperationException("Workspace access mode is invalid.")
        };
    }
}
