using System.Data;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// One reversible, owner-controlled admission policy for the two existing free
// local AI capabilities. No commercial plan or additional actor. Revisions
// are append-only receipts; no new workspace role or support-data access.
internal static class WorkspaceAiFeatures
{
    internal enum Feature { Homework, Studio }
    internal sealed record State(int Revision, bool HomeworkEnabled, bool StudioEnabled,
        DateTimeOffset? ChangedAt, Guid? ChangedBy);
    internal sealed record Change(int Revision, Guid OperationId, bool HomeworkEnabled, bool StudioEnabled,
        DateTimeOffset ChangedAt, Guid ChangedBy, int CancelledHomework, int CancelledStudio);
    internal sealed record Input(Guid OperationId, int ExpectedRevision, bool HomeworkEnabled, bool StudioEnabled);
    internal const int RecentLimit=20;
    internal const int RevisionLimit=1_000_000_000;
    private static readonly State Initial=new(0,true,true,null,null);
    private static IQueryable<Change> Changes(PlatformDbContext db,Guid workspace) => db.Database.SqlQuery<Change>($"""
        SELECT revision AS "Revision",operation_id AS "OperationId",homework_enabled AS "HomeworkEnabled",
            studio_enabled AS "StudioEnabled",changed_at AS "ChangedAt",changed_by AS "ChangedBy",
            cancelled_homework AS "CancelledHomework",cancelled_studio AS "CancelledStudio"
        FROM platform."WorkspaceAiFeatureRevisions" WHERE workspace_id={workspace}
        """);
    private static State ToState(Change row)=>new(row.Revision,row.HomeworkEnabled,row.StudioEnabled,row.ChangedAt,row.ChangedBy);
    internal static async Task<State> ReadAsync(PlatformDbContext db,Guid workspace,CancellationToken ct)=>
        await Changes(db,workspace).OrderByDescending(x=>x.Revision).FirstOrDefaultAsync(ct) is {} row?ToState(row):Initial;
    internal static Task<List<Change>> RecentAsync(PlatformDbContext db,Guid workspace,CancellationToken ct)=>
        Changes(db,workspace).OrderByDescending(x=>x.Revision).Take(RecentLimit).ToListAsync(ct);

    // Called with the existing workspace admission lock for enqueue, or the
    // shared exclusive team-edit fence for a worker's authorization/receipt.
    // Current policy is checked even when processing a durable queued request.
    internal static async Task<bool> AllowedAsync(NpgsqlTransaction tx,Guid workspace,Feature feature,CancellationToken ct)
    {
        var c=tx.Connection??throw new InvalidOperationException("Feature admission requires a transaction.");
        var sql=feature switch
        {
            Feature.Homework=>"SELECT coalesce((SELECT homework_enabled FROM platform.\"WorkspaceAiFeatureRevisions\" WHERE workspace_id=@w ORDER BY revision DESC LIMIT 1),true)",
            Feature.Studio=>"SELECT coalesce((SELECT studio_enabled FROM platform.\"WorkspaceAiFeatureRevisions\" WHERE workspace_id=@w ORDER BY revision DESC LIMIT 1),true)",
            _=>throw new ArgumentOutOfRangeException(nameof(feature))
        };
        await using var q=new NpgsqlCommand(sql,c,tx);q.Parameters.AddWithValue("w",workspace);
        return await q.ExecuteScalarAsync(ct) is true;
    }

    // Caller has current owner and exact workspace/member under the exclusive
    // team-edit transaction. Acquire the SAME lock as both queue enqueues, so
    // a queued request cannot slip between a pause and the cancellation fence.
    internal static async Task<bool> SaveAsync(PlatformDbContext db,NpgsqlTransaction tx,Guid workspace,Guid owner,
        Input input,DateTimeOffset now,CancellationToken ct)
    {
        if(tx.IsolationLevel!=IsolationLevel.ReadCommitted||tx.Connection is not {} c)
            throw new InvalidOperationException("Feature controls require a read committed transaction.");
        await using(var admission=new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended(@key,0))",c,tx))
        {
            admission.Parameters.AddWithValue("key","tas-sa11-enqueue:"+workspace.ToString("N"));
            await admission.ExecuteNonQueryAsync(ct);
        }
        var prior=await Changes(db,workspace).SingleOrDefaultAsync(x=>x.OperationId==input.OperationId,ct);
        if(prior is not null)
            return prior.Revision==input.ExpectedRevision+1&&prior.ChangedBy==owner&&
                prior.HomeworkEnabled==input.HomeworkEnabled&&prior.StudioEnabled==input.StudioEnabled;
        var current=await ReadAsync(db,workspace,ct);
        if(current.Revision!=input.ExpectedRevision||current.Revision>=RevisionLimit)return false;
        // Every accepted explicit command binds its operation ID and revision,
        // even an unchanged pair of flags. Otherwise a lost no-op response
        // followed by a changed body under the same ID could mutate policy.
        var homework= current.HomeworkEnabled&&!input.HomeworkEnabled ? await CancelAsync(c,tx,workspace,Feature.Homework,ct):0;
        var studio= current.StudioEnabled&&!input.StudioEnabled ? await CancelAsync(c,tx,workspace,Feature.Studio,ct):0;
        var revision=current.Revision+1;
        var written=await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."WorkspaceAiFeatureRevisions" (workspace_id,revision,operation_id,homework_enabled,
                studio_enabled,changed_by,changed_at,cancelled_homework,cancelled_studio)
            VALUES ({workspace},{revision},{input.OperationId},{input.HomeworkEnabled},{input.StudioEnabled},{owner},
                {now},{homework},{studio})
            """,ct);
        return written==1;
    }

    private static async Task<int> CancelAsync(NpgsqlConnection c,NpgsqlTransaction tx,Guid workspace,Feature feature,CancellationToken ct)
    {
        // Existing result committed before queue ACK is not pending and must
        // remain available. No cancellation touches ready artifacts, manual
        // grades, drafts, published versions, usage reservations or other jobs.
        var sql=feature switch
        {
            Feature.Homework=>"""
                UPDATE tas_background_sa11.jobs j SET state='cancelled',lease_expires_at=NULL,finished_at=clock_timestamp()
                WHERE j.workspace_id=@w AND j.kind='sa11.homework.grade.v1' AND j.state IN ('queued','running')
                  AND NOT EXISTS (SELECT 1 FROM tas_background_sa11.results r WHERE r.workspace_id=j.workspace_id AND r.job_id=j.job_id)
                """,
            Feature.Studio=>"""
                UPDATE tas_background_sa11.jobs j SET state='cancelled',lease_expires_at=NULL,finished_at=clock_timestamp()
                WHERE j.workspace_id=@w AND j.kind='sa12.studio.generate.v1' AND j.state IN ('queued','running')
                  AND NOT EXISTS (SELECT 1 FROM tas_background_sa11.studio_results r WHERE r.workspace_id=j.workspace_id AND r.job_id=j.job_id)
                """,
            _=>throw new ArgumentOutOfRangeException(nameof(feature))
        };
        await using var command=new NpgsqlCommand(sql,c,tx);command.Parameters.AddWithValue("w",workspace);
        return await command.ExecuteNonQueryAsync(ct);
    }
}
