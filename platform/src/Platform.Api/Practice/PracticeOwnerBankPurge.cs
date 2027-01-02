using System.Data;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
namespace TestingHosting.Platform.Practice;

// Deliberate primary-owner action, separate from import/repair. No tenant or row
// selector, backups, implicit cleanup, or access to non-Practice data. External
// homework pins always fail closed; linked personal variants require explicit scope; no destructive S3 prefix action.
internal static partial class PracticeOwnerBankMetadataEndpoints
{
    private const string PurgeSchema="tas-practice-purge-all-v2";
    private const string PurgeConfirmation="УДАЛИТЬ БАНК ЗАДАЧ";
    private const string PurgePersonalConfirmation="УДАЛИТЬ БАНК И СВЯЗАННЫЕ ЛИЧНЫЕ ВАРИАНТЫ";
    private const int PurgeInventoryCap=200_000;
    private sealed record PurgeRow(string Kind,string Key,int Revision,string Digest,long Bytes);
    internal sealed record PurgeSnapshot(string SnapshotDigest,int Tasks,int Revisions,int OfficialVariants,int Skills,
        int PersonalVariants,int PersonalTeacherVariantsLinked,int PersonalStudentVariantsLinked,int PersonalVariantPins,int HomeworkTaskPins,int HomeworkAssignmentPins,int Assets,long AssetBytes,
        int ImportReceipts,bool IncludePersonalVariants,bool CanApply);
    private sealed record PurgePlanRequest(bool IncludePersonalVariants=false);
    private sealed record PurgeRequest(string? SnapshotDigest,string? Plan,string? Confirmation,bool IncludePersonalVariants=false);
    private static string PurgeBinding(string digest,bool personal)=>PracticeEndpoints.Digest(PurgeSchema+":"+(personal?"linked-personal":"preserve-personal")+":"+digest);
    internal static async Task<PurgeSnapshot> ReadPurgeSnapshotAsync(PlatformDbContext db,Guid w,CancellationToken ct,bool includePersonalVariants=false)
    {
        // Metadata only; no task statements, solutions, answers, student names,
        // or material content leaves the database. Bind the exact immutable set.
        var rows=await db.Database.SqlQuery<PurgeRow>($"""
            SELECT * FROM (
              SELECT 'task' AS "Kind",id::text AS "Key",latest_revision AS "Revision",provider||':'||source_id AS "Digest",0::bigint AS "Bytes" FROM platform."PracticeTasks" WHERE workspace_id={w}
              UNION ALL SELECT 'revision',task_id::text,revision,content_digest,0::bigint FROM platform."PracticeTaskRevisions" WHERE workspace_id={w}
              UNION ALL SELECT CASE WHEN v.owner_role IS NULL THEN 'officialVariant'
                WHEN EXISTS(SELECT 1 FROM platform."PracticeVariantTasks" p WHERE (p.workspace_id,p.variant_id)=(v.workspace_id,v.id))
                  THEN CASE WHEN v.owner_role='teacher' THEN 'personalTeacherLinked' ELSE 'personalStudentLinked' END
                ELSE 'personalVariantUnlinked' END,v.id::text,0,v.request_digest,0::bigint FROM platform."PracticeVariants" v WHERE v.workspace_id={w}
              UNION ALL SELECT CASE WHEN v.owner_role IS NULL THEN 'officialVariantPin' ELSE 'personalVariantPin' END,p.variant_id::text||':'||p.position::text,p.revision,p.task_id::text,0::bigint FROM platform."PracticeVariantTasks" p JOIN platform."PracticeVariants" v ON (v.workspace_id,v.id)=(p.workspace_id,p.variant_id) WHERE p.workspace_id={w}
              UNION ALL SELECT 'skill',id::text,0,content_digest,0::bigint FROM platform."PracticeSkills" WHERE workspace_id={w}
              UNION ALL SELECT 'skillPin',skill_id::text||':'||position::text,revision,task_id::text,0::bigint FROM platform."PracticeSkillTasks" WHERE workspace_id={w}
              UNION ALL SELECT 'homeworkTaskPin',native_task_id::text||':'||position::text,revision,practice_task_id::text,0::bigint FROM platform."NativeHomeworkTaskPracticePins" WHERE workspace_id={w}
              UNION ALL SELECT 'homeworkAssignmentPin',assignment_id::text||':'||position::text,revision,practice_task_id::text,0::bigint FROM platform."NativeHomeworkAssignmentPracticePins" WHERE workspace_id={w}
              UNION ALL SELECT 'asset',id,0,media_type||':'||sha256,size_bytes::bigint FROM platform."PracticeAssets" WHERE workspace_id={w}
              UNION ALL SELECT 'attemptPin',attempt_id::text||':'||membership_id::text||':'||position::text,revision,task_id::text,0::bigint FROM platform."PracticeStudentAttemptItems" WHERE workspace_id={w}
              UNION ALL SELECT 'duplicateLedger',duplicate_id::text,duplicate_revision,archive_snapshot,0::bigint FROM platform."PracticeCatalogSuppressions" WHERE workspace_id={w}
              UNION ALL SELECT 'receipt',provider||':'||snapshot_id,0,manifest_digest,0::bigint FROM platform."PracticeImportReceipts" WHERE workspace_id={w}
            ) q ORDER BY "Kind","Key","Revision","Digest","Bytes" LIMIT {PurgeInventoryCap+1}
            """).ToArrayAsync(ct);
        if(rows.Length>PurgeInventoryCap)throw new PracticeImportRejected("PRACTICE_PURGE_SCOPE_LIMIT");
        int C(string k)=>rows.Count(x=>x.Kind==k);
        var hash=PracticeEndpoints.Digest(JsonSerializer.Serialize(new{kind=PurgeSchema,workspace=w,includePersonalVariants,rows}));
        return new(hash,C("task"),C("revision"),C("officialVariant"),C("skill"),C("personalVariantUnlinked")+C("personalTeacherLinked")+C("personalStudentLinked"),C("personalTeacherLinked"),C("personalStudentLinked"),C("personalVariantPin"),C("homeworkTaskPin"),C("homeworkAssignmentPin"),C("asset"),rows.Where(x=>x.Kind=="asset").Sum(x=>x.Bytes),C("receipt"),includePersonalVariants,(includePersonalVariants||C("personalVariantPin")==0)&&C("homeworkTaskPin")==0&&C("homeworkAssignmentPin")==0&&C("duplicateLedger")==0&&C("attemptPin")==0&&rows.Any(x=>x.Kind is "task" or "officialVariant" or "skill" or "receipt"));
    }
    private static async Task<IResult> PurgePlan(PurgePlanRequest? request,HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IAuthorizationService authorization,IConfiguration cfg,IWebHostEnvironment env,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)
    {
        if(!Actor(p,out var w,out var member)||!ExactOrigin(http.Request)||!PracticeOwnerImportEndpoints.PrimaryBinding(cfg,env,w)||!await CurrentOwner(p,db,authorization,clock,ct))return Results.Forbid();
        try{
            await using var tx=await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead,ct);
            await db.Database.ExecuteSqlRawAsync("SET TRANSACTION READ ONLY",ct);
            var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock_shared(hashtextextended({key},0))",ct);
            if(await db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeStudentAttempts" WHERE workspace_id={w}) AS "Value" """).SingleAsync(ct))return Error(409,"PRACTICE_PURGE_ATTEMPTS_PROTECTED");
            if(await db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeCurriculumPlacements" WHERE workspace_id={w}) AS "Value" """).SingleAsync(ct))return Error(409,"PRACTICE_PURGE_PLACEMENTS_PROTECTED");
            if(await db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeOfficialDocumentOccurrences" WHERE workspace_id={w}) AS "Value" """).SingleAsync(ct))return Error(409,"PRACTICE_PURGE_OFFICIAL_DOCUMENTS_PROTECTED");
            var view=await ReadPurgeSnapshotAsync(db,w,ct,request?.IncludePersonalVariants==true);await tx.RollbackAsync(ct);
            var now=clock.GetUtcNow();var token=view.CanApply?signer.Create(w,member,PurgeBinding(view.SnapshotDigest,view.IncludePersonalVariants),view.SnapshotDigest,now):null;
            return Results.Ok(new{schema=PurgeSchema,snapshot=view,plan=token,expiresAt=now.AddSeconds(PracticeImportPlanSigner.LifetimeSeconds)});
        }catch(PracticeImportRejected ex){return Error(409,ex.Message);}
    }
    private static async Task<IResult> PurgeApply(PurgeRequest request,HttpContext http,ClaimsPrincipal p,PlatformDbContext db,IAuthorizationService authorization,IConfiguration cfg,IWebHostEnvironment env,TimeProvider clock,PracticeImportPlanSigner signer,CancellationToken ct)
    {
        if(!Actor(p,out var w,out var member)||!ExactOrigin(http.Request)||!PracticeOwnerImportEndpoints.PrimaryBinding(cfg,env,w))return Results.Forbid();
        if(request is null||request.Confirmation!=(request.IncludePersonalVariants?PurgePersonalConfirmation:PurgeConfirmation)||!PracticeAssetRef.ValidDigest(request.SnapshotDigest)||!signer.Verify(request.Plan,w,member,PurgeBinding(request.SnapshotDigest!,request.IncludePersonalVariants),clock.GetUtcNow(),out var signed)||signed!=request.SnapshotDigest)return Error(409,"PRACTICE_PURGE_PLAN_REJECTED");
        try{
            await using var tx=await db.Database.BeginTransactionAsync(ct);
            var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
            if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock,"workspace-owner"))return Results.Forbid();
            if(await db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeStudentAttempts" WHERE workspace_id={w}) AS "Value" """).SingleAsync(ct))return Error(409,"PRACTICE_PURGE_ATTEMPTS_PROTECTED");
            if(await db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeCurriculumPlacements" WHERE workspace_id={w}) AS "Value" """).SingleAsync(ct))return Error(409,"PRACTICE_PURGE_PLACEMENTS_PROTECTED");
            if(await db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeOfficialDocumentOccurrences" WHERE workspace_id={w}) AS "Value" """).SingleAsync(ct))return Error(409,"PRACTICE_PURGE_OFFICIAL_DOCUMENTS_PROTECTED");
            if(await db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeCatalogSuppressions" WHERE workspace_id={w}) AS "Value" """).SingleAsync(ct))return Error(409,"PRACTICE_PURGE_DUPLICATE_LEDGER_PROTECTED");
            // Row locks on this workspace's exact referenced revisions prevent
            // a new FK pin from racing the check/delete. Do not lock other
            // workspaces' homework tables. FK RESTRICT remains the final guard.
            await db.Database.ExecuteSqlInterpolatedAsync($"""SELECT task_id FROM platform."PracticeTaskRevisions" WHERE workspace_id={w} FOR UPDATE""",ct);
            var view=await ReadPurgeSnapshotAsync(db,w,ct,request.IncludePersonalVariants);
            if(view.SnapshotDigest!=request.SnapshotDigest||!view.CanApply)return Error(409,"PRACTICE_PURGE_SCOPE_STALE_OR_PROTECTED");
            // The authorized expanded scope removes only personal variants actually
            // linked to the old bank. Preserve all unlinked personal variants.
            var personalVariants=0;
            if(request.IncludePersonalVariants){
                personalVariants=await db.Database.ExecuteSqlInterpolatedAsync($"""
                    WITH linked_personal_pins AS (
                      DELETE FROM platform."PracticeVariantTasks" p USING platform."PracticeVariants" v
                      WHERE p.workspace_id={w} AND (v.workspace_id,v.id)=(p.workspace_id,p.variant_id) AND v.owner_role IS NOT NULL
                      RETURNING p.variant_id
                    )
                    DELETE FROM platform."PracticeVariants" v WHERE v.workspace_id={w} AND v.owner_role IS NOT NULL
                      AND v.id IN(SELECT variant_id FROM linked_personal_pins)
                    """,ct);
                if(personalVariants!=view.PersonalTeacherVariantsLinked+view.PersonalStudentVariantsLinked)throw new PracticeImportRejected("PRACTICE_PURGE_PERSONAL_COUNT_MISMATCH");
            }
            await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeVariantTasks" p USING platform."PracticeVariants" v WHERE p.workspace_id={w} AND (v.workspace_id,v.id)=(p.workspace_id,p.variant_id) AND v.owner_role IS NULL""",ct);
            var variants=await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeVariants" WHERE workspace_id={w} AND owner_role IS NULL""",ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeSkillTasks" WHERE workspace_id={w}""",ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeSkillAssets" WHERE workspace_id={w}""",ct);
            var skills=await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeSkills" WHERE workspace_id={w}""",ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeTaskBanks" WHERE workspace_id={w}""",ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeTaskAnswers" WHERE workspace_id={w}""",ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeTaskAssets" WHERE workspace_id={w}""",ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeTaskClassifications" WHERE workspace_id={w}""",ct);
            // Both sides of the circular FK are deleted within ONE statement.
            // PostgreSQL end-of-statement referential checks remain enabled.
            var tasks=await db.Database.ExecuteSqlInterpolatedAsync($"""
              WITH old_revisions AS (DELETE FROM platform."PracticeTaskRevisions" WHERE workspace_id={w} RETURNING task_id)
              DELETE FROM platform."PracticeTasks" t WHERE t.workspace_id={w} AND t.id IN(SELECT task_id FROM old_revisions)
              """,ct);
            // All prior import replay and alias receipts belonged to this now
            // entirely removed catalog. Keep canonical bank registry tables.
            var receipts=await db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."PracticeImportReceipts" WHERE workspace_id={w}""",ct);
            if(tasks!=view.Tasks||variants!=view.OfficialVariants||skills!=view.Skills||receipts!=view.ImportReceipts)throw new PracticeImportRejected("PRACTICE_PURGE_COUNT_MISMATCH");
            var after=await ReadPurgeSnapshotAsync(db,w,ct,request.IncludePersonalVariants);
            if(after.Tasks!=0||after.Revisions!=0||after.OfficialVariants!=0||after.Skills!=0||after.ImportReceipts!=0||after.PersonalVariants!=view.PersonalVariants-personalVariants||after.PersonalTeacherVariantsLinked!=0||after.PersonalStudentVariantsLinked!=0||after.PersonalVariantPins!=0||after.HomeworkTaskPins!=0||after.HomeworkAssignmentPins!=0)throw new PracticeImportRejected("PRACTICE_PURGE_POSTCONDITION");
            // Keep unreferenced asset metadata until verified exact-key S3
            // deletion is separately supported. No false storage reclamation.
            await tx.CommitAsync(ct);
            return Results.Ok(new{schema=PurgeSchema,snapshotDigest=view.SnapshotDigest,deletedTasks=tasks,deletedVariants=variants,deletedPersonalVariants=personalVariants,deletedPersonalTeacherVariants=request.IncludePersonalVariants?view.PersonalTeacherVariantsLinked:0,deletedPersonalStudentVariants=request.IncludePersonalVariants?view.PersonalStudentVariantsLinked:0,deletedSkills=skills,deletedImportReceipts=receipts,remainingTasks=after.Tasks,preservedPersonalVariants=after.PersonalVariants,pendingPracticeAssets=after.Assets,pendingPracticeAssetBytes=after.AssetBytes,storageObjectsDeleted=0});
        }catch(PracticeImportRejected ex){return Error(409,ex.Message);}
        catch(Npgsql.PostgresException){return Error(409,"PRACTICE_PURGE_CONSTRAINT_REJECTED");}
    }
}
