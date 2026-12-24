using System.Data;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TestingHosting.Platform.BackgroundJobs;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.AI;

// The only durable AI recommendation/usage writer. Official homework grades
// and teacher review are exclusively outside this module. The domain caller
// owns current identity/class/recipient locks and the transaction's commit.
internal static class AiGradeQueue
{
    private sealed record Existing(Guid Id, Guid OperationId, Guid AssignmentId, Guid SubmissionId,
        int RubricVersion, string InputSha256, string RubricSha256, string PromptVersion,
        string PromptSha256, string EvaluatorVersion, string Provider, string Model);
    private sealed record StatusRow(Guid Id, string JobState, Guid SubmissionId, int RubricVersion,
        string PromptVersion, string EvaluatorVersion, string Provider, string Model, string InputSha256,
        string RubricSha256, string PromptSha256, string Snapshot, string? Evidence, DateTimeOffset CreatedAt, DateTimeOffset? CompletedAt);
    internal sealed record WorkRow(Guid RequestId, AiNumericWork? Work, bool AlreadyCompleted);

    private static NpgsqlCommand Command(NpgsqlConnection c, NpgsqlTransaction? tx, Guid workspace, string sql)
    {
        var q = new NpgsqlCommand(sql, c, tx);
        q.Parameters.AddWithValue("w", workspace);
        return q;
    }

    internal static async Task<bool> OperationMatchesAsync(NpgsqlTransaction tx, Guid workspaceId, Guid operationId,
        Guid assignmentId, Guid submissionId, CancellationToken ct)
    {
        var c=tx.Connection ?? throw new InvalidOperationException("AI operation check requires transaction.");
        await using var q=Command(c,tx,workspaceId,"""
            SELECT NOT EXISTS (SELECT 1 FROM tas_background_sa11.requests WHERE workspace_id=@w AND operation_id=@op
              AND (assignment_id<>@assignment OR submission_id<>@submission))
            """);
        q.Parameters.AddWithValue("op",operationId);
        q.Parameters.AddWithValue("assignment",assignmentId);
        q.Parameters.AddWithValue("submission",submissionId);
        return await q.ExecuteScalarAsync(ct) is true;
    }

    internal static async Task<AiGradeEnqueue> EnqueueInTransactionAsync(NpgsqlTransaction tx, Guid workspaceId,
        Guid operationId, Guid assignmentId, Guid submissionId, int rubricVersion, NumericHomeworkRubric rubric,
        string exactAnswer, CancellationToken ct)
    {
        if (workspaceId == Guid.Empty || operationId == Guid.Empty || assignmentId == Guid.Empty ||
            submissionId == Guid.Empty || rubricVersion < 1 || exactAnswer is not { Length: >= 1 and <= 10000 } ||
            !NumericHomeworkEvaluator.TryNormalizeRubric(rubric, out var normalized) || normalized != rubric)
            return new(409, null, "ai_request_conflict");
        if (tx.IsolationLevel != IsolationLevel.ReadCommitted || tx.Connection is not { State: ConnectionState.Open } c)
            throw new InvalidOperationException("AI enqueue requires caller-owned read committed transaction.");
        var inputSha = NumericHomeworkEvaluator.AnswerSha256(exactAnswer);
        var rubricSha = NumericHomeworkEvaluator.RubricSha256(rubric);
        var snapshot = JsonSerializer.Serialize(AiGatewayContract.Prepare(exactAnswer, rubric), AiGatewayContract.Wire);

        // The small workspace admission lock serializes idempotency, daily
        // quota and outstanding cap with every other enqueue in that tenant.
        await using (var guard = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended(@key, 0))", c, tx))
        {
            guard.Parameters.AddWithValue("key", "tas-sa11-enqueue:" + workspaceId.ToString("N"));
            await guard.ExecuteNonQueryAsync(ct);
        }
        var existing = new List<Existing>();
        await using (var q = Command(c, tx, workspaceId, """
            SELECT id,operation_id,assignment_id,submission_id,rubric_version,input_sha256,rubric_sha256,
              prompt_version,prompt_sha256,evaluator_version,provider_alias,model_alias
            FROM tas_background_sa11.requests WHERE workspace_id=@w AND
                (operation_id=@op OR (assignment_id=@a AND submission_id=@s)) LIMIT 2
            """))
        {
            q.Parameters.AddWithValue("op", operationId);
            q.Parameters.AddWithValue("a", assignmentId);
            q.Parameters.AddWithValue("s", submissionId);
            await using var reader = await q.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct)) existing.Add(new(reader.GetGuid(0), reader.GetGuid(1), reader.GetGuid(2),
                reader.GetGuid(3), reader.GetInt32(4), reader.GetString(5), reader.GetString(6), reader.GetString(7),
                reader.GetString(8), reader.GetString(9), reader.GetString(10), reader.GetString(11)));
        }
        if (existing.Count > 0)
        {
            var e = existing[0];
            return existing.Count == 1 && e.AssignmentId == assignmentId && e.SubmissionId == submissionId &&
                e.RubricVersion == rubricVersion && e.InputSha256 == inputSha && e.RubricSha256 == rubricSha &&
                e.PromptVersion == AiGatewayContract.PromptVersion && e.PromptSha256 == AiGatewayContract.PromptSha256 &&
                e.EvaluatorVersion == AiGatewayContract.Evaluator && e.Provider == AiGatewayContract.Provider &&
                e.Model == AiGatewayContract.Model ? new(200, e.Id, null) : new(409, null, "ai_request_conflict");
        }

        if(!await WorkspaceAiFeatures.AllowedAsync(tx,workspaceId,WorkspaceAiFeatures.Feature.Homework,ct))
            return new(503,null,"evaluation_unavailable");
        DateOnly day;
        await using (var date = new NpgsqlCommand("SELECT (clock_timestamp() AT TIME ZONE 'UTC')::date", c, tx))
        {
            await using var dateReader = await date.ExecuteReaderAsync(ct);
            if (!await dateReader.ReadAsync(ct)) throw new InvalidOperationException("AI budget date unavailable.");
            day = dateReader.GetFieldValue<DateOnly>(0);
        }
        // Count only outstanding jobs. The bounded admission lock prevents
        // concurrent enqueues racing the cap; workers merely decrease it.
        await using (var count = Command(c, tx, workspaceId, """
            SELECT count(*)::int FROM tas_background_sa11.jobs WHERE workspace_id=@w AND state IN ('queued','running')
            """))
            if ((int)(await count.ExecuteScalarAsync(ct))! >= AiGatewayContract.OutstandingLimit)
                return new(429, null, "ai_quota_exceeded");
        await using (var budget = Command(c, tx, workspaceId, """
            INSERT INTO tas_background_sa11.daily_budgets(workspace_id,day_utc) VALUES(@w,@day)
            ON CONFLICT (workspace_id,day_utc) DO NOTHING
            """))
        {
            budget.Parameters.AddWithValue("day", day);
            await budget.ExecuteNonQueryAsync(ct);
        }
        await using (var reserve = Command(c, tx, workspaceId, """
            UPDATE tas_background_sa11.daily_budgets SET accepted_count=accepted_count+1
            WHERE workspace_id=@w AND day_utc=@day AND accepted_count<50
            RETURNING accepted_count
            """))
        {
            reserve.Parameters.AddWithValue("day", day);
            if (await reserve.ExecuteScalarAsync(ct) is not int) return new(429, null, "ai_quota_exceeded");
        }
        var requestId = Guid.NewGuid();
        var job = await PostgresBackgroundJobQueue.EnqueueInTransactionAsync(tx, workspaceId, AiGatewayContract.Kind,
            "ai-grade:" + requestId.ToString("D"), JsonSerializer.Serialize(new { requestId }), 3, ct, BackgroundQueueSchema.Ai);
        if (job.Disposition != BackgroundJobEnqueueDisposition.Created)
            throw new InvalidOperationException("AI request did not create its own durable job.");
        await using var insert = Command(c, tx, workspaceId, """
            INSERT INTO tas_background_sa11.requests(workspace_id,id,job_id,operation_id,assignment_id,submission_id,
              rubric_version,input_sha256,rubric_sha256,prompt_version,prompt_sha256,evaluator_version,provider_alias,model_alias,
              snapshot,budget_day)
            VALUES(@w,@id,@job,@op,@a,@s,@version,@input,@rubric,@promptVersion,@promptHash,@evaluator,@provider,@model,
              CAST(@snapshot AS jsonb),@day)
            """);
        insert.Parameters.AddWithValue("id", requestId);
        insert.Parameters.AddWithValue("job", job.JobId);
        insert.Parameters.AddWithValue("op", operationId);
        insert.Parameters.AddWithValue("a", assignmentId);
        insert.Parameters.AddWithValue("s", submissionId);
        insert.Parameters.AddWithValue("version", rubricVersion);
        insert.Parameters.AddWithValue("input", inputSha);
        insert.Parameters.AddWithValue("rubric", rubricSha);
        insert.Parameters.AddWithValue("promptVersion", AiGatewayContract.PromptVersion);
        insert.Parameters.AddWithValue("promptHash", AiGatewayContract.PromptSha256);
        insert.Parameters.AddWithValue("evaluator", AiGatewayContract.Evaluator);
        insert.Parameters.AddWithValue("provider", AiGatewayContract.Provider);
        insert.Parameters.AddWithValue("model", AiGatewayContract.Model);
        insert.Parameters.AddWithValue("snapshot", snapshot);
        insert.Parameters.AddWithValue("day", day);
        if (await insert.ExecuteNonQueryAsync(ct) != 1) throw new InvalidOperationException("AI request was not stored.");
        return new(202, requestId, null);
    }

    internal static Task<AiGradeStatus?> ReadAsync(PlatformDbContext db, Guid workspaceId, Guid assignmentId,
        Guid submissionId, Guid requestId, CancellationToken ct) => Status(db, workspaceId, assignmentId, submissionId, requestId, ct);
    internal static Task<AiGradeStatus?> FindAsync(PlatformDbContext db, Guid workspaceId, Guid assignmentId,
        Guid submissionId, CancellationToken ct) => Status(db, workspaceId, assignmentId, submissionId, null, ct);

    private static async Task<AiGradeStatus?> Status(PlatformDbContext db, Guid w, Guid assignment, Guid submission,
        Guid? id, CancellationToken ct)
    {
        var row = await db.Database.SqlQuery<StatusRow>($"""
            SELECT r.id AS "Id",j.state AS "JobState",r.submission_id AS "SubmissionId",r.rubric_version AS "RubricVersion",
              r.prompt_version AS "PromptVersion",r.evaluator_version AS "EvaluatorVersion",r.provider_alias AS "Provider",
              r.model_alias AS "Model",r.input_sha256 AS "InputSha256",r.rubric_sha256 AS "RubricSha256",
              r.prompt_sha256 AS "PromptSha256",r.snapshot::text AS "Snapshot",v.evidence::text AS "Evidence",
              r.created_at AS "CreatedAt",coalesce(v.completed_at,j.finished_at) AS "CompletedAt"
            FROM tas_background_sa11.requests r JOIN tas_background_sa11.jobs j
              ON j.workspace_id=r.workspace_id AND j.job_id=r.job_id
            LEFT JOIN tas_background_sa11.results v ON v.workspace_id=r.workspace_id AND v.request_id=r.id AND v.job_id=r.job_id
            WHERE r.workspace_id={w} AND r.assignment_id={assignment} AND r.submission_id={submission}
              AND ({!id.HasValue} OR r.id={id ?? Guid.Empty})
            """).SingleOrDefaultAsync(ct);
        if (row is null) return null;
        NumericHomeworkEvidence? evidence = null;
        if (row.Evidence is { } raw)
        {
            try { evidence = JsonSerializer.Deserialize<NumericHomeworkEvidence>(raw, AiGatewayContract.Wire); }
            catch (JsonException) { }
        }
        // A durable proposal is authoritative even if a worker crashed between
        // result commit and queue ACK. Corrupt/incomplete results fail closed.
        var work = row.Evidence is null ? null : AiGatewayContract.ReadWork(row.Snapshot);
        var validEvidence = AiGatewayContract.Plausible(evidence) && work is not null &&
            row.PromptVersion == AiGatewayContract.PromptVersion && row.PromptSha256 == AiGatewayContract.PromptSha256 &&
            row.EvaluatorVersion == AiGatewayContract.Evaluator && row.Provider == AiGatewayContract.Provider && row.Model == AiGatewayContract.Model &&
            NumericHomeworkEvaluator.RubricSha256(work.Rubric) == row.RubricSha256 &&
            (work.NumericAnswer is null || NumericHomeworkEvaluator.AnswerSha256(work.NumericAnswer) == row.InputSha256) &&
            AiGatewayContract.Evaluate(work).Evidence == evidence;
        var state = validEvidence ? "ready" : row.Evidence is not null ? "failed" : row.JobState switch
        {
            "queued" => "queued", "running" => "running", "cancelled" => "cancelled", _ => "failed"
        };
        return new(row.Id, state, row.SubmissionId, row.RubricVersion, row.PromptVersion, row.EvaluatorVersion,
            row.Provider, row.Model, row.InputSha256, row.RubricSha256, validEvidence ? evidence : null,
            row.CreatedAt, row.CompletedAt);
    }

    internal static async Task<bool> CancelInTransactionAsync(NpgsqlTransaction tx, Guid workspaceId, Guid requestId,
        Guid assignmentId, Guid submissionId, CancellationToken ct)
    {
        var c = tx.Connection ?? throw new InvalidOperationException("Cancellation requires transaction.");
        Guid jobId; string state;
        await using (var query = Command(c, tx, workspaceId, """
            SELECT j.job_id,j.state FROM tas_background_sa11.requests r JOIN tas_background_sa11.jobs j
              ON j.workspace_id=r.workspace_id AND j.job_id=r.job_id
            WHERE r.workspace_id=@w AND r.id=@id AND r.assignment_id=@assignment AND r.submission_id=@submission
            FOR UPDATE OF j
            """))
        {
            query.Parameters.AddWithValue("id", requestId);
            query.Parameters.AddWithValue("assignment", assignmentId);
            query.Parameters.AddWithValue("submission", submissionId);
            await using var reader = await query.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct)) return false;
            jobId = reader.GetGuid(0); state = reader.GetString(1);
        }
        if (state == "cancelled") return true;
        if (state is not ("queued" or "running")) return false;
        // Re-read receipt AFTER row lock (a result may have committed while
        // the first command waited). Never erase or cancel a durable proposal.
        await using var cancel = Command(c, tx, workspaceId, """
            UPDATE tas_background_sa11.jobs SET state='cancelled',lease_expires_at=NULL,finished_at=clock_timestamp()
            WHERE workspace_id=@w AND job_id=@job AND state IN ('queued','running') AND NOT EXISTS
              (SELECT 1 FROM tas_background_sa11.results WHERE workspace_id=@w AND request_id=@request AND job_id=@job)
            """);
        cancel.Parameters.AddWithValue("job", jobId);
        cancel.Parameters.AddWithValue("request", requestId);
        return await cancel.ExecuteNonQueryAsync(ct) == 1;
    }

    internal static async Task<Guid?> NextWorkspaceAsync(NpgsqlDataSource data, Guid after, CancellationToken ct)
    {
        await using var query = data.CreateCommand("""
            SELECT workspace_id FROM tas_background_sa11.jobs
            WHERE kind IN ('sa11.homework.grade.v1','sa12.studio.generate.v1') AND ((state='queued' AND available_at<=statement_timestamp()) OR
              (state='running' AND lease_expires_at<=statement_timestamp()))
            ORDER BY (workspace_id<=@after),workspace_id,available_at,job_id LIMIT 1
            """);
        query.Parameters.AddWithValue("after", after);
        return await query.ExecuteScalarAsync(ct) is Guid workspace ? workspace : null;
    }

    internal static async Task<WorkRow?> LoadWorkAsync(NpgsqlDataSource data, BackgroundJobLease lease, Guid requestId,
        CancellationToken ct)
    {
        await using var c = await data.OpenConnectionAsync(ct);
        // An existing receipt is already committed and needs no new evaluator
        // call. Acknowledge it even if the original requester later lost scope.
        // Verify the stored bounded snapshot/receipt locally; no child or new proposal.
        await using (var prior = Command(c,null,lease.WorkspaceId,"""
            SELECT v.evidence::text,r.snapshot::text,r.input_sha256,r.rubric_sha256,r.prompt_version,r.prompt_sha256,
              r.evaluator_version,r.provider_alias,r.model_alias FROM tas_background_sa11.requests r JOIN tas_background_sa11.jobs j
              ON j.workspace_id=r.workspace_id AND j.job_id=r.job_id
            JOIN tas_background_sa11.results v ON v.workspace_id=r.workspace_id AND v.request_id=r.id AND v.job_id=r.job_id
            WHERE r.workspace_id=@w AND r.id=@request AND r.job_id=@job AND j.kind='sa11.homework.grade.v1'
              AND j.state='running' AND j.attempts=@generation AND j.lease_expires_at>clock_timestamp()
            """))
        {
            prior.Parameters.AddWithValue("request",requestId);prior.Parameters.AddWithValue("job",lease.JobId);
            prior.Parameters.AddWithValue("generation",lease.Generation);
            await using var saved=await prior.ExecuteReaderAsync(ct);
            if(await saved.ReadAsync(ct))
            {
                try
                {
                    var existingWork=AiGatewayContract.ReadWork(saved.GetString(1));
                    var evidence=JsonSerializer.Deserialize<NumericHomeworkEvidence>(saved.GetString(0),AiGatewayContract.Wire);
                    return existingWork is not null && saved.GetString(4)==AiGatewayContract.PromptVersion && saved.GetString(5)==AiGatewayContract.PromptSha256 &&
                        saved.GetString(6)==AiGatewayContract.Evaluator && saved.GetString(7)==AiGatewayContract.Provider && saved.GetString(8)==AiGatewayContract.Model &&
                        NumericHomeworkEvaluator.RubricSha256(existingWork.Rubric)==saved.GetString(3) &&
                        (existingWork.NumericAnswer is null || NumericHomeworkEvaluator.AnswerSha256(existingWork.NumericAnswer)==saved.GetString(2)) &&
                        evidence==AiGatewayContract.Evaluate(existingWork).Evidence ? new(requestId,null,true):null;
                }
                catch(JsonException){return null;}
            }
        }
        await using var tx=await c.BeginTransactionAsync(IsolationLevel.ReadCommitted,ct);
        if(!await AiHomeworkAuthority.RequireAsync(c,tx,lease,requestId,ct)) return null;
        await using var q = Command(c, tx, lease.WorkspaceId, """
            SELECT r.snapshot::text,r.input_sha256,r.rubric_sha256,r.prompt_version,r.prompt_sha256,r.evaluator_version,
              r.provider_alias,r.model_alias,v.evidence::text
            FROM tas_background_sa11.requests r JOIN tas_background_sa11.jobs j
              ON j.workspace_id=r.workspace_id AND j.job_id=r.job_id
            LEFT JOIN tas_background_sa11.results v ON v.workspace_id=r.workspace_id AND v.request_id=r.id AND v.job_id=r.job_id
            WHERE r.workspace_id=@w AND r.id=@request AND r.job_id=@job AND j.kind='sa11.homework.grade.v1'
              AND j.state='running' AND j.attempts=@generation AND j.lease_expires_at>clock_timestamp()
            """);
        q.Parameters.AddWithValue("request", requestId);
        q.Parameters.AddWithValue("job", lease.JobId);
        q.Parameters.AddWithValue("generation", lease.Generation);
        await using var reader = await q.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct)) return null;
        if (reader.GetString(3) != AiGatewayContract.PromptVersion || reader.GetString(4) != AiGatewayContract.PromptSha256 ||
            reader.GetString(5) != AiGatewayContract.Evaluator || reader.GetString(6) != AiGatewayContract.Provider ||
            reader.GetString(7) != AiGatewayContract.Model) return null;
        try
        {
            var work = AiGatewayContract.ReadWork(reader.GetString(0));
            if (work is null || NumericHomeworkEvaluator.RubricSha256(work.Rubric) != reader.GetString(2) ||
                work.NumericAnswer is { } answer && NumericHomeworkEvaluator.AnswerSha256(answer) != reader.GetString(1)) return null;
            if (!reader.IsDBNull(8))
            {
                var receipt = JsonSerializer.Deserialize<NumericHomeworkEvidence>(reader.GetString(8), AiGatewayContract.Wire);
                return receipt == AiGatewayContract.Evaluate(work).Evidence ? new(requestId, null, true) : null;
            }
            await reader.DisposeAsync();
            await tx.CommitAsync(ct);
            return new(requestId, work, false);
        }
        catch (JsonException) { return null; }
    }

    internal static async Task<bool> CommitResultAsync(NpgsqlDataSource data, BackgroundJobLease lease, Guid requestId,
        AiNumericResult result, CancellationToken ct)
    {
        if (!AiGatewayContract.Plausible(result.Evidence) || result.InputTokens != 0 || result.OutputTokens != 0 || result.CostMicros != 0)
            return false;
        var json = JsonSerializer.Serialize(result.Evidence, AiGatewayContract.Wire);
        await using var c = await data.OpenConnectionAsync(ct);
        await using var tx = await c.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        if(!await AiHomeworkAuthority.RequireAsync(c,tx,lease,requestId,ct)) return false;
        // One database lock is the uncertainty boundary shared by renew, cancel
        // and terminal effects. Test expiry only after obtaining this row lock.
        await using (var guard = Command(c, tx, lease.WorkspaceId, """
            SELECT r.snapshot::text,r.input_sha256,r.rubric_sha256,r.prompt_version,r.prompt_sha256,r.evaluator_version,
              r.provider_alias,r.model_alias FROM tas_background_sa11.jobs j JOIN tas_background_sa11.requests r
              ON r.workspace_id=j.workspace_id AND r.job_id=j.job_id
            WHERE j.workspace_id=@w AND j.job_id=@job AND r.id=@request AND j.kind='sa11.homework.grade.v1'
              AND j.state='running' AND j.attempts=@generation FOR UPDATE OF j
            """))
        {
            Bind(guard);
            await using var reader = await guard.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct)) return false;
            var work = AiGatewayContract.ReadWork(reader.GetString(0));
            if (work is null || reader.GetString(3) != AiGatewayContract.PromptVersion || reader.GetString(4) != AiGatewayContract.PromptSha256 ||
                reader.GetString(5) != AiGatewayContract.Evaluator || reader.GetString(6) != AiGatewayContract.Provider ||
                reader.GetString(7) != AiGatewayContract.Model || NumericHomeworkEvaluator.RubricSha256(work.Rubric) != reader.GetString(2) ||
                work.NumericAnswer is { } answer && NumericHomeworkEvaluator.AnswerSha256(answer) != reader.GetString(1) ||
                !AiGatewayContract.ValidResult(work, result)) return false;
        }
        await using (var current = Command(c, tx, lease.WorkspaceId, """
            SELECT lease_expires_at>clock_timestamp() FROM tas_background_sa11.jobs WHERE workspace_id=@w AND job_id=@job
            """))
        {
            current.Parameters.AddWithValue("job", lease.JobId);
            if (await current.ExecuteScalarAsync(ct) is not true) return false;
        }
        int inserted;
        await using (var write = Command(c, tx, lease.WorkspaceId, """
            INSERT INTO tas_background_sa11.results(workspace_id,request_id,job_id,attempt_generation,evidence)
            VALUES(@w,@request,@job,@generation,CAST(@evidence AS jsonb)) ON CONFLICT(workspace_id,request_id) DO NOTHING
            """))
        {
            Bind(write); write.Parameters.AddWithValue("evidence", json);
            inserted = await write.ExecuteNonQueryAsync(ct);
        }
        if (inserted == 0)
        {
            await using var receipt = Command(c, tx, lease.WorkspaceId, """
                SELECT evidence=CAST(@evidence AS jsonb) FROM tas_background_sa11.results
                WHERE workspace_id=@w AND request_id=@request AND job_id=@job
                """);
            receipt.Parameters.AddWithValue("request", requestId);
            receipt.Parameters.AddWithValue("job", lease.JobId);
            receipt.Parameters.AddWithValue("evidence", json);
            if (await receipt.ExecuteScalarAsync(ct) is not true) return false;
        }
        await tx.CommitAsync(ct);
        return true;

        void Bind(NpgsqlCommand q)
        {
            q.Parameters.AddWithValue("job", lease.JobId);
            q.Parameters.AddWithValue("request", requestId);
            q.Parameters.AddWithValue("generation", lease.Generation);
        }
    }
}
