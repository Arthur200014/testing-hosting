using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.Practice;

// A narrow learner membership gate linearizes new Studio assessment activation,
// final submission and open-study answer/asset reads. Never holds a lock over
// remote asset storage. Existing native homework policy remains authoritative.
internal static class PracticeRevealGuard
{
    internal enum BankSchema { Absent, Ready, Partial }
    internal static BankSchema Classify(bool assessment,bool items,bool answers,bool applied,bool columnsReady,bool cancellationApplied) =>
        assessment&&items&&answers&&applied&&columnsReady&&cancellationApplied?BankSchema.Ready:
        !assessment&&!items&&!answers&&!applied&&!columnsReady&&!cancellationApplied?BankSchema.Absent:BankSchema.Partial;
    private sealed record SchemaProbe(bool Assessment,bool Items,bool Answers,bool Applied,bool ColumnsReady,bool CancellationApplied);
    internal static async Task<BankSchema> Schema(PlatformDbContext db,CancellationToken ct)
    {
        // Metadata probe only: an older database without the isolated migration
        // must never execute a query against any of the new bank tables.
        if(!await StudioSchemaReadiness.HistoryReadable(db,ct))return BankSchema.Partial;
        var probe=await db.Database.SqlQueryRaw<SchemaProbe>("""
          WITH rel AS (
            SELECT to_regclass('platform."StudioBankAssessments"') AS a,
              to_regclass('platform."StudioBankAssessmentItems"') AS i,
              to_regclass('platform."StudioBankAssessmentAnswers"') AS s
          )
          SELECT a IS NOT NULL AS "Assessment", i IS NOT NULL AS "Items", s IS NOT NULL AS "Answers",
            EXISTS(SELECT 1 FROM public."__EFMigrationsHistory" WHERE "MigrationId"='20261231023000_StudioBankAssessment') AS "Applied",
            EXISTS(SELECT 1 FROM public."__EFMigrationsHistory" WHERE "MigrationId"='20261231024500_StudioBankAssessmentCancellation') AS "CancellationApplied",
            ((SELECT count(*) FROM pg_class WHERE oid IN(a,i,s) AND relkind='r')=3
              AND (SELECT count(*) FROM pg_attribute WHERE attrelid=a AND attnum>0 AND NOT attisdropped AND attname IN
                ('workspace_id','assignment_id','recipient_membership_id','recipient_student_id','studio_lesson_id','published_version',
                 'created_by_membership_id','created_at','request_digest','submitted_at','submission_operation_id','submission_digest',
                 'cancelled_at','cancellation_operation_id','cancelled_by_membership_id','cancellation_reason'))=16
              AND (SELECT count(*) FROM pg_attribute WHERE attrelid=i AND attnum>0 AND NOT attisdropped AND attname IN
                ('workspace_id','assignment_id','item_id','position','task_id','task_revision','statement_sha256','task_digest','rubric_digest','answer_kind'))=10
              AND (SELECT count(*) FROM pg_attribute WHERE attrelid=s AND attnum>0 AND NOT attisdropped AND attname IN
                ('workspace_id','assignment_id','item_id','answer','correct','kind','submitted_at'))=7) AS "ColumnsReady"
          FROM rel
          """).SingleAsync(ct);
        return Classify(probe.Assessment,probe.Items,probe.Answers,probe.Applied,probe.ColumnsReady,probe.CancellationApplied);
    }
    private static string Key(Guid workspace,Guid member)=>$"tas-studio-bank-study:{workspace:N}:{member:N}";
    internal static async Task<BankSchema> LockStudy(PlatformDbContext db,Guid workspace,Guid member,CancellationToken ct)
    {
        var schema=await Schema(db,ct);
        if(schema!=BankSchema.Absent)
            await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock_shared(hashtextextended({Key(workspace,member)},0))",ct);
        return schema;
    }
    internal static async Task LockAssessment(PlatformDbContext db,Guid workspace,Guid member,CancellationToken ct)
    {
        if(await Schema(db,ct)!=BankSchema.Ready)throw new InvalidOperationException("Bank assessment schema unavailable.");
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({Key(workspace,member)},0))",ct);
    }

    internal static async Task<bool> StudioTaskProtected(PlatformDbContext db,Guid workspace,Guid member,Guid task,CancellationToken ct,BankSchema? lockedSchema=null)
    {
        var schema=lockedSchema??await Schema(db,ct);
        if(schema!=BankSchema.Ready)return schema==BankSchema.Partial; // partial schema is a broken migration, fail closed
        return await db.Database.SqlQuery<bool>($"""
          SELECT EXISTS(SELECT 1 FROM platform."StudioBankAssessments" a JOIN platform."StudioBankAssessmentItems" i
            ON (a.workspace_id,a.assignment_id)=(i.workspace_id,i.assignment_id)
            WHERE a.workspace_id={workspace} AND a.recipient_membership_id={member} AND a.submitted_at IS NULL AND a.cancelled_at IS NULL AND i.task_id={task}) AS "Value"
          """).SingleAsync(ct);
    }

    // A native assignment can contain fifty tasks. Read active protection for
    // all its pins in one bounded query under the caller's existing study lock.
    // No cross-request cache: an activation or final submission changes state.
    internal static async Task<HashSet<Guid>> StudioProtectedTasks(PlatformDbContext db,Guid workspace,Guid member,Guid[] tasks,CancellationToken ct)
    {
        if(tasks.Length==0)return [];
        var schema=await Schema(db,ct);
        if(schema==BankSchema.Absent)return [];
        if(schema==BankSchema.Partial)return tasks.ToHashSet();
        var rows=await db.Database.SqlQuery<Guid>($"""
          SELECT DISTINCT i.task_id AS "Value" FROM platform."StudioBankAssessments" a JOIN platform."StudioBankAssessmentItems" i
            ON (a.workspace_id,a.assignment_id)=(i.workspace_id,i.assignment_id)
            WHERE a.workspace_id={workspace} AND a.recipient_membership_id={member} AND a.submitted_at IS NULL AND a.cancelled_at IS NULL AND i.task_id=ANY({tasks})
          """).ToListAsync(ct);
        return rows.ToHashSet();
    }
    private static async Task<bool> StudioAssetProtected(PlatformDbContext db,Guid workspace,Guid member,Guid? task,string asset,CancellationToken ct,BankSchema? lockedSchema)
    {
        var schema=lockedSchema??await Schema(db,ct);
        if(schema!=BankSchema.Ready)return schema==BankSchema.Partial;
        var requestedTask=task??Guid.Empty;
        return await db.Database.SqlQuery<bool>($"""
          SELECT EXISTS(SELECT 1 FROM platform."StudioBankAssessments" a JOIN platform."StudioBankAssessmentItems" i
            ON (a.workspace_id,a.assignment_id)=(i.workspace_id,i.assignment_id)
            WHERE a.workspace_id={workspace} AND a.recipient_membership_id={member} AND a.submitted_at IS NULL AND a.cancelled_at IS NULL
              AND (i.task_id={requestedTask} OR EXISTS(SELECT 1 FROM platform."PracticeTaskAssets" pa
                WHERE pa.workspace_id=i.workspace_id AND pa.task_id=i.task_id AND pa.asset_id={asset}) OR EXISTS(SELECT 1 FROM platform."PracticeCurriculumPlacements" cp JOIN platform."PracticePlacementAssets" pa ON (pa.workspace_id,pa.placement_id)=(cp.workspace_id,cp.id) WHERE cp.workspace_id=i.workspace_id AND cp.task_id=i.task_id AND pa.asset_id={asset}))) AS "Value"
          """).SingleAsync(ct);
    }

    internal static Task<bool> NativeTaskProtected(PlatformDbContext db,PracticeActor a,Guid id,DateTimeOffset now,CancellationToken ct)
    {
        if(a.Role!="student")return Task.FromResult(false);
        return db.Database.SqlQuery<bool>($"""
          SELECT EXISTS (
            SELECT 1 FROM platform."NativeHomeworkAssignments" assignment
            JOIN platform."NativeHomeworkTasks" task ON task."WorkspaceId"=assignment."WorkspaceId" AND task."Id"=assignment."TaskId" AND task."ProgramId"=assignment."ProgramId"
            WHERE assignment."WorkspaceId"={a.Workspace} AND assignment."MembershipId"={a.Membership}
              AND ((assignment."StructuredVariant" IS NULL AND EXISTS (SELECT 1 FROM platform."NativeHomeworkTaskPracticePins" pin
                  WHERE pin.workspace_id=assignment."WorkspaceId" AND pin.native_task_id=assignment."TaskId" AND pin.practice_task_id={id}))
                OR EXISTS (SELECT 1 FROM platform."NativeHomeworkAssignmentPracticePins" pin WHERE pin.workspace_id=assignment."WorkspaceId" AND pin.assignment_id=assignment."Id" AND pin.practice_task_id={id}))
              AND (assignment."SubmittedAt" IS NULL OR NOT COALESCE(task."StructuredSpec"::jsonb->'policy'->>'reveal'='afterSubmission' OR
                (task."StructuredSpec"::jsonb->'policy'->>'reveal'='afterDeadline' AND assignment."DeadlineAt"<={now}) OR
                (task."StructuredSpec"::jsonb->'policy'->>'reveal'='afterGrading' AND assignment."GradedAt" IS NOT NULL),false))) AS "Value"
          """).SingleAsync(ct);
    }

    // A caller may reuse metadata captured by LockStudy in this same short
    // transaction only. Actual active rows are still read under that lock;
    // never cache either readiness or protection across requests/storage I/O.
    internal static async Task<bool> TaskProtected(PlatformDbContext db,PracticeActor a,Guid id,DateTimeOffset now,CancellationToken ct,BankSchema? lockedSchema=null)=>
        a.Role=="student"&&(await StudioTaskProtected(db,a.Workspace,a.Membership,id,ct,lockedSchema)||await NativeTaskProtected(db,a,id,now,ct));

    internal static async Task<bool> AssetProtected(PlatformDbContext db,PracticeActor a,Guid? task,int? revision,string asset,DateTimeOffset now,CancellationToken ct,BankSchema? lockedSchema=null)
    {
        if(a.Role!="student")return false;
        // Sourced Studio sidecar initially admits text-only tasks. Block all
        // linked assets of any revision, even if guessed through other task or
        // skill routes by content hash, until the same learner submits.
        if(await StudioAssetProtected(db,a.Workspace,a.Membership,task,asset,ct,lockedSchema))return true;
        // Native homework still needs its exact assigned statement assets.
        // A requested historical/alternate revision must not reveal a solution.
        // Also fence solution-only refs through other task or skill routes.
        var directNative=task is Guid nativeId&&await NativeTaskProtected(db,a,nativeId,now,ct);
        var requestedTask=task??Guid.Empty;var requestedRevision=revision??0;
        return await db.Database.SqlQuery<bool>($"""
          WITH active AS (
            SELECT a."WorkspaceId" AS w,a."Id" AS id,a."TaskId" AS native_task,a."StructuredVariant" AS variant
            FROM platform."NativeHomeworkAssignments" a JOIN platform."NativeHomeworkTasks" t
              ON (t."WorkspaceId",t."Id",t."ProgramId")=(a."WorkspaceId",a."TaskId",a."ProgramId")
            WHERE a."WorkspaceId"={a.Workspace} AND a."MembershipId"={a.Membership}
              AND (a."SubmittedAt" IS NULL OR NOT COALESCE(t."StructuredSpec"::jsonb->'policy'->>'reveal'='afterSubmission' OR
                (t."StructuredSpec"::jsonb->'policy'->>'reveal'='afterDeadline' AND a."DeadlineAt"<={now}) OR
                (t."StructuredSpec"::jsonb->'policy'->>'reveal'='afterGrading' AND a."GradedAt" IS NOT NULL),false))
          ), pins AS (
            SELECT p.workspace_id,p.practice_task_id AS task_id,p.revision FROM active a JOIN platform."NativeHomeworkAssignmentPracticePins" p ON (p.workspace_id,p.assignment_id)=(a.w,a.id)
            UNION
            SELECT p.workspace_id,p.practice_task_id AS task_id,p.revision FROM active a JOIN platform."NativeHomeworkTaskPracticePins" p ON (p.workspace_id,p.native_task_id)=(a.w,a.native_task) WHERE a.variant IS NULL
          ), linked AS (
            SELECT p.task_id,p.revision,EXISTS(SELECT 1 FROM jsonb_array_elements(r.statement) block WHERE block->>'assetId'={asset} AND block->>'type' IN ('image','attachment')) AS public_statement
            FROM pins p JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(p.workspace_id,p.task_id,p.revision)
            JOIN platform."PracticeTaskAssets" x ON (x.workspace_id,x.task_id,x.revision)=(p.workspace_id,p.task_id,p.revision)
            WHERE x.asset_id={asset}
            UNION ALL SELECT p.task_id,p.revision,false AS public_statement FROM pins p JOIN platform."PracticeCurriculumPlacements" cp ON (cp.workspace_id,cp.task_id)=(p.workspace_id,p.task_id) JOIN platform."PracticePlacementAssets" pa ON (pa.workspace_id,pa.placement_id)=(cp.workspace_id,cp.id) WHERE pa.asset_id={asset}
          ) SELECT CASE WHEN {directNative} THEN NOT EXISTS(
            SELECT 1 FROM linked WHERE public_statement AND task_id={requestedTask} AND revision=
              CASE WHEN {requestedRevision}=0 THEN COALESCE((SELECT latest_revision FROM platform."PracticeTasks" WHERE workspace_id={a.Workspace} AND id={requestedTask}),0) ELSE {requestedRevision} END
          ) ELSE EXISTS(SELECT 1 FROM linked WHERE NOT public_statement) END AS "Value"
          """).SingleAsync(ct);
    }
}
