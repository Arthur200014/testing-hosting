using System.Data;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeOwnerBankMetadataEndpoints
{
    private const string OrphanSchema="tas-practice-purge-orphans-v1";
    private const string OrphanConfirmation="УДАЛИТЬ НЕИСПОЛЬЗУЕМЫЕ ФАЙЛЫ БАНКА";
    private const int OrphanBatchSize=128;
    private sealed record OrphanTotals(int Count,long Bytes);
    private sealed record OrphanSnapshot(string Digest,int TotalCount,long TotalBytes,int BatchCount,long BatchBytes);
    private sealed record OrphanRequest(string? SnapshotDigest,string? Plan,string? Confirmation);
    private static string OrphanBinding(string digest)=>PracticeEndpoints.Digest(OrphanSchema+":"+digest);
    private static async Task<OrphanTotals> ReadOrphanTotalsAsync(PlatformDbContext db,Guid workspace,CancellationToken ct)
        =>await db.Database.SqlQuery<OrphanTotals>($"""
          SELECT count(*)::int AS "Count",COALESCE(sum(a.size_bytes),0)::bigint AS "Bytes"
          FROM platform."PracticeAssets" a WHERE a.workspace_id={workspace}
          AND NOT EXISTS(SELECT 1 FROM platform."PracticeTaskAssets" x WHERE (x.workspace_id,x.asset_id)=(a.workspace_id,a.id))
          AND NOT EXISTS(SELECT 1 FROM platform."PracticeSkillAssets" x WHERE (x.workspace_id,x.asset_id)=(a.workspace_id,a.id))
                        AND NOT EXISTS(SELECT 1 FROM platform."PracticePlacementAssets" x WHERE (x.workspace_id,x.asset_id)=(a.workspace_id,a.id))
                        AND NOT EXISTS(SELECT 1 FROM platform."PracticeOfficialDocumentOccurrenceAssets" x WHERE (x.workspace_id,x.asset_id)=(a.workspace_id,a.id))
          """).SingleAsync(ct);
    private static async Task<PracticeAssetRef[]> ReadOrphanBatchAsync(PlatformDbContext db,Guid workspace,CancellationToken ct)
        =>await db.Database.SqlQuery<PracticeAssetRef>($"""
          SELECT a.workspace_id AS "WorkspaceId",a.id AS "Id",a.sha256 AS "Sha256",a.media_type AS "MediaType",a.size_bytes AS "SizeBytes"
          FROM platform."PracticeAssets" a WHERE a.workspace_id={workspace}
          AND NOT EXISTS(SELECT 1 FROM platform."PracticeTaskAssets" x WHERE (x.workspace_id,x.asset_id)=(a.workspace_id,a.id))
          AND NOT EXISTS(SELECT 1 FROM platform."PracticeSkillAssets" x WHERE (x.workspace_id,x.asset_id)=(a.workspace_id,a.id))
                        AND NOT EXISTS(SELECT 1 FROM platform."PracticePlacementAssets" x WHERE (x.workspace_id,x.asset_id)=(a.workspace_id,a.id))
                        AND NOT EXISTS(SELECT 1 FROM platform."PracticeOfficialDocumentOccurrenceAssets" x WHERE (x.workspace_id,x.asset_id)=(a.workspace_id,a.id))
          ORDER BY a.id LIMIT {OrphanBatchSize}
          """).ToArrayAsync(ct);
    private static OrphanSnapshot MakeOrphanSnapshot(Guid workspace,OrphanTotals totals,PracticeAssetRef[] rows)
    {
        if(rows.Any(x=>!x.IsValid||x.WorkspaceId!=workspace))throw new PracticeImportRejected("PRACTICE_ORPHAN_INVALID_METADATA");
        var digest=PracticeEndpoints.Digest(JsonSerializer.Serialize(new{schema=OrphanSchema,workspace,totals,rows}));
        return new(digest,totals.Count,totals.Bytes,rows.Length,rows.Sum(x=>(long)x.SizeBytes));
    }
    private static async Task<IResult> OrphanPlan(HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IPracticeAssetStore store,
        IAuthorizationService authorization,IConfiguration cfg,IWebHostEnvironment env,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)
    {
        if(!Actor(p,out var w,out var member)||!ExactOrigin(http.Request)||!PracticeOwnerImportEndpoints.PrimaryBinding(cfg,env,w)||
            !await CurrentOwner(p,db,authorization,clock,ct))return Results.Forbid();
        try
        {
            await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead,ct);
            await db.Database.ExecuteSqlRawAsync("SET TRANSACTION READ ONLY",ct);
            var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock_shared(hashtextextended({key},0))",ct);
            var view=MakeOrphanSnapshot(w,await ReadOrphanTotalsAsync(db,w,ct),await ReadOrphanBatchAsync(db,w,ct));
            await tx.RollbackAsync(ct);
            var now=clock.GetUtcNow();var available=store.WritesTo(w);
            var token=available&&view.BatchCount>0?signer.Create(w,member,OrphanBinding(view.Digest),view.Digest,now):null;
            return Results.Ok(new{schema=OrphanSchema,snapshot=view,storageConfigured=available,plan=token,expiresAt=now.AddSeconds(PracticeImportPlanSigner.LifetimeSeconds)});
        }
        catch(PracticeImportRejected ex){return Error(409,ex.Message);}
    }
    private static async Task<IResult> OrphanApply(OrphanRequest request,HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IPracticeAssetStore store,
        IAuthorizationService authorization,IConfiguration cfg,IWebHostEnvironment env,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)
    {
        if(!Actor(p,out var w,out var member)||!ExactOrigin(http.Request)||!PracticeOwnerImportEndpoints.PrimaryBinding(cfg,env,w))return Results.Forbid();
        if(request is null||request.Confirmation!=OrphanConfirmation||!PracticeAssetRef.ValidDigest(request.SnapshotDigest)||
            !signer.Verify(request.Plan,w,member,OrphanBinding(request.SnapshotDigest!),clock.GetUtcNow(),out var signed)||signed!=request.SnapshotDigest)
            return Error(409,"PRACTICE_ORPHAN_PLAN_REJECTED");
        if(!store.WritesTo(w))return Error(409,"PRACTICE_ORPHAN_STORE_UNAVAILABLE");
        try
        {
            await using var tx=await db.Database.BeginTransactionAsync(ct);
            var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
            if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock,"workspace-owner"))return Results.Forbid();
            var candidate=await ReadOrphanBatchAsync(db,w,ct);
            var ids=candidate.Select(r=>r.Id).ToArray();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                SELECT id FROM platform."PracticeAssets" WHERE workspace_id={w} AND id=ANY({ids}) FOR UPDATE
                """,ct);
            // Lock all exact selected asset rows and check absence of both FK
            // reference types again. Imports use the same catalog lock.
            var rows=await ReadOrphanBatchAsync(db,w,ct);
            var view=MakeOrphanSnapshot(w,await ReadOrphanTotalsAsync(db,w,ct),rows);
            if(view.Digest!=request.SnapshotDigest||view.BatchCount==0||!rows.Select(r=>r.Id).SequenceEqual(ids))
                return Error(409,"PRACTICE_ORPHAN_SCOPE_STALE");
            int removed=0;long removedBytes=0;string? failure=null;
            for(var i=0;i<rows.Length;)
            {
                // A single real DeleteObject first proves that the configured
                // role permits this action. Stop after any failed wave.
                var wave=rows.Skip(i).Take(i==0?1:4).ToArray();
                var outcomes=await Task.WhenAll(wave.Select(r=>store.DeleteVerifiedAsync(r,ct)));
                for(var j=0;j<wave.Length;j++)
                {
                    if(outcomes[j]!=PracticeAssetDelete.VerifiedAbsent){failure??=outcomes[j].ToString();continue;}
                    var r=wave[j];
                    var n=await db.Database.ExecuteSqlInterpolatedAsync($"""
                        DELETE FROM platform."PracticeAssets" a WHERE a.workspace_id={w} AND a.id={r.Id}
                        AND a.sha256={r.Sha256} AND a.media_type={r.MediaType} AND a.size_bytes={r.SizeBytes}
                        AND NOT EXISTS(SELECT 1 FROM platform."PracticeTaskAssets" x WHERE (x.workspace_id,x.asset_id)=(a.workspace_id,a.id))
                        AND NOT EXISTS(SELECT 1 FROM platform."PracticeSkillAssets" x WHERE (x.workspace_id,x.asset_id)=(a.workspace_id,a.id))
                        AND NOT EXISTS(SELECT 1 FROM platform."PracticePlacementAssets" x WHERE (x.workspace_id,x.asset_id)=(a.workspace_id,a.id))
                        AND NOT EXISTS(SELECT 1 FROM platform."PracticeOfficialDocumentOccurrenceAssets" x WHERE (x.workspace_id,x.asset_id)=(a.workspace_id,a.id))
                        """,ct);
                    if(n!=1)throw new PracticeImportRejected("PRACTICE_ORPHAN_COUNT_MISMATCH");
                    removed+=n;removedBytes+=r.SizeBytes;
                }
                if(failure is not null)break;
                i+=wave.Length;
            }
            var after=await ReadOrphanTotalsAsync(db,w,ct);
            if(after.Count!=view.TotalCount-removed||after.Bytes!=view.TotalBytes-removedBytes)
                throw new PracticeImportRejected("PRACTICE_ORPHAN_POSTCONDITION");
            await tx.CommitAsync(ct);
            return Results.Ok(new{schema=OrphanSchema,snapshotDigest=view.Digest,deletedAssets=removed,deletedBytes=removedBytes,
                remainingAssets=after.Count,remainingBytes=after.Bytes,failure});
        }
        catch(PracticeImportRejected ex){return Error(409,ex.Message);}
        catch(Npgsql.PostgresException){return Error(409,"PRACTICE_ORPHAN_CONSTRAINT_REJECTED");}
    }
}
