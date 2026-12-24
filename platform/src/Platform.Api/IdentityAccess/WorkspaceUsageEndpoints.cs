using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.AI;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.IdentityAccess;

// Owner-only aggregate view over existing enforced limits and durable ledgers.
// It is not a SaaS price, charge, support identity, or entitlement purchase.
// Never return user/resource IDs, private data, provider secrets or object keys.
internal static class WorkspaceUsageEndpoints
{
    private sealed record AiUsageRow(DateOnly BudgetDayUtc,int AcceptedToday,int GenerationToday,
        int Outstanding,int GenerationOutstanding,long ReservedTokens,long ReservedCostMicros);

    internal static void Map(RouteGroupBuilder access)
    {
        access.MapGet("/usage",Read).WithMetadata(RestrictedAccessPilot.Covered);
    }

    private static Task<AiUsageRow> ReadAi(PlatformDbContext db,Guid workspace,CancellationToken ct)=>
        db.Database.SqlQuery<AiUsageRow>($"""
            WITH today AS (SELECT (clock_timestamp() AT TIME ZONE 'UTC')::date AS budget_day),
            outstanding AS (
                SELECT count(*)::int AS all_jobs,
                    count(*) FILTER (WHERE kind='sa12.studio.generate.v1')::int AS generation_jobs
                FROM tas_background_sa11.jobs
                WHERE workspace_id={workspace} AND state IN ('queued','running')
            )
            SELECT today.budget_day AS "BudgetDayUtc",
                coalesce(b.accepted_count,0) AS "AcceptedToday",
                coalesce(b.generation_count,0) AS "GenerationToday",
                outstanding.all_jobs AS "Outstanding",outstanding.generation_jobs AS "GenerationOutstanding",
                coalesce(b.reserved_tokens,0)::bigint AS "ReservedTokens",
                coalesce(b.reserved_cost_micros,0)::bigint AS "ReservedCostMicros"
            FROM today CROSS JOIN outstanding
            LEFT JOIN tas_background_sa11.daily_budgets b
                ON b.workspace_id={workspace} AND b.day_utc=today.budget_day
            """).SingleAsync(ct);

    private static async Task<IResult> Read(ClaimsPrincipal p,PlatformDbContext db,IAuthorizationService authorization,
        TimeProvider clock,IConfiguration config,IWebHostEnvironment environment,HttpContext http,CancellationToken ct)
    {
        http.Response.Headers.CacheControl="no-store";
        if(StudioTeacher.FromClaims(p) is not { Owner:true } actor)return Results.Forbid();
        // Recheck identity and current feature policy AFTER acquiring the shared
        // team-edit fence. Read-committed avoids a pre-lock stale MVCC snapshot.
        // Aggregate values are informational; actual admissions own the
        // existing atomic quota transactions.
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        await WorkspaceAccessEndpoints.LockReadsAsync(db,ct);
        if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock,"workspace-owner"))return Results.Forbid();
        var asOf=clock.GetUtcNow();
        var w=actor.Workspace;
        var ai=await ReadAi(db,w,ct);
        var lessons=await StudioLessonStore.Count(db,actor,ct);
        var library=await db.TeacherFileAssets.AsNoTracking().Where(x=>x.WorkspaceId==w&&x.DeletedAt==null)
            .SumAsync(x=>(long?)x.SizeBytes,ct)??0;
        var homework=await NativeHomeworkAttachmentStore.UsedBytes(db,w,ct);
        var reservations=await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM platform."NativeHomeworkSubmissionAttachments"
            WHERE workspace_id={w}
            """).SingleAsync(ct);
        var policy=await WorkspaceAiFeatures.ReadAsync(db,w,ct);
        var local=AiGatewayModule.Enabled(config,environment);
        var libraryS3=http.RequestServices.GetService<IPrimaryTeacherMaterialStore>()?.WritesTo(w)==true;
        var attachments=http.RequestServices.GetService<IHomeworkAttachmentStore>()?.WritesTo(w)==true;
        await tx.CommitAsync(ct);
        return Results.Ok(new
        {
            asOf,
            ai=new
            {
                ai.BudgetDayUtc,available=local,provider=AiStudioGenerationContract.Provider,ai.AcceptedToday,
                dailyLimit=AiGatewayContract.DailyLimit,ai.GenerationToday,generationDailyLimit=AiStudioGenerationContract.DailyLimit,
                ai.Outstanding,outstandingLimit=AiGatewayContract.OutstandingLimit,ai.GenerationOutstanding,
                generationOutstandingLimit=AiStudioGenerationContract.OutstandingLimit,ai.ReservedTokens,ai.ReservedCostMicros
            },
            studio=new{lessonCount=lessons,lessonLimit=StudioLessonStore.LessonLimit,versionsPerLesson=StudioLessonStore.VersionLimit},
            storage=new
            {
                libraryBytes=library,homeworkReservedBytes=homework,combinedBytes=library+homework,
                combinedLimitBytes=TeacherFileService.MaxWorkspaceBytes,
                homeworkLimitBytes=NativeHomeworkAttachmentStore.MaxHomeworkWorkspaceBytes,
                maxFileBytes=TeacherFileService.MaxFileBytes,homeworkReservations=reservations,
                homeworkReservationLimit=NativeHomeworkAttachmentStore.MaxWorkspaceReservations
            },
            features=new
            {
                studio=true,localHomeworkEvaluation=local&&policy.HomeworkEnabled,
                localLessonGeneration=local&&policy.StudioEnabled,libraryDirectS3=libraryS3,
                homeworkAttachments=attachments,inAppReminders=true,
                externalAi=false,externalReminders=false,recordingAvailable=false,saasBillingEnabled=false
            }
        });
    }
}
