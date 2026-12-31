using System.Data;
using System.Text;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace TestingHosting.Platform.Practice;

// Owner-only structural audit; never grades, repairs or exports private content.
// All private JSON comparisons remain inside a single bounded read-only SQL snapshot.
internal static class PracticeBankQualityAudit
{
    internal const string Name="practiceQualityV1";
    private const int MaxTasks=50_000,MaxDetailRows=2_000,MaxRows=10_000,MaxOutputBytes=16*1024*1024,MaxRowBytes=256*1024,MaxInputBytes=1024*1024;
    private static readonly string[] Exams=["ЕГЭ","ОГЭ",PracticeMathBlueprint.ProfileExam,"ЕГЭ (базовый уровень)",PracticeMathBlueprint.ProfileCollectionExam,PracticeMathBlueprint.Profile2027Exam];
    private static void Need(bool condition,string code){if(!condition)throw new PracticeBankAuditRejected(code);}
    internal static async Task AuditAsync(NpgsqlConnection connection,Guid workspace,TextWriter output,CancellationToken ct)
    {
        Need(workspace!=Guid.Empty&&connection.State==ConnectionState.Open,"PRACTICE_AUDIT_WORKSPACE_REJECTED");
        await using var tx=await connection.BeginTransactionAsync(IsolationLevel.RepeatableRead,ct);
        await using(var readOnly=new NpgsqlCommand("SET TRANSACTION READ ONLY",connection,tx))
            await readOnly.ExecuteNonQueryAsync(ct);
        await using(var verify=new NpgsqlCommand("SHOW transaction_read_only",connection,tx))
            Need((string?)await verify.ExecuteScalarAsync(ct)=="on","PRACTICE_AUDIT_READONLY_REJECTED");
        await using(var limits=new NpgsqlCommand("SET LOCAL statement_timeout = '70s'; SET LOCAL lock_timeout = '5s'",connection,tx))
            await limits.ExecuteNonQueryAsync(ct);
        await using(var verify=new NpgsqlCommand("SELECT EXISTS(SELECT FROM platform.\"Workspaces\" WHERE \"Id\"=@workspace AND \"IsActive\")",connection,tx))
        {
            verify.Parameters.AddWithValue("workspace",NpgsqlDbType.Uuid,workspace);
            Need((bool?)await verify.ExecuteScalarAsync(ct)==true,"PRACTICE_AUDIT_WORKSPACE_REJECTED");
        }
        var rows=new List<string>();long bytes=0;var newline=Encoding.UTF8.GetByteCount(output.NewLine);
        void Count(string row)
        {
            var n=Encoding.UTF8.GetByteCount(row);
            Need(n<=MaxRowBytes&&n+newline<=MaxOutputBytes-bytes,"PRACTICE_AUDIT_OUTPUT_LIMIT");bytes+=n+newline;
            using var json=JsonDocument.Parse(row);PracticeBankAudit.CheckReferences(json.RootElement);
        }
        await using(var cmd=new NpgsqlCommand(QualitySql,connection,tx){CommandTimeout=70})
        {
            cmd.Parameters.AddWithValue("workspace",NpgsqlDbType.Uuid,workspace);
            cmd.Parameters.AddWithValue("exams",NpgsqlDbType.Array|NpgsqlDbType.Text,Exams);
            cmd.Parameters.AddWithValue("scopeLimit",NpgsqlDbType.Integer,MaxTasks+1);
            cmd.Parameters.AddWithValue("detailLimit",NpgsqlDbType.Integer,MaxDetailRows);
            cmd.Parameters.AddWithValue("maxInputBytes",NpgsqlDbType.Integer,MaxInputBytes);
            await using var reader=await cmd.ExecuteReaderAsync(CommandBehavior.SequentialAccess,ct);
            while(await reader.ReadAsync(ct))
            {
                Need(rows.Count<MaxRows&&!reader.IsDBNull(0),"PRACTICE_AUDIT_OUTPUT_LIMIT");
                var row=reader.GetString(0);using var doc=JsonDocument.Parse(row);
                var value=doc.RootElement;
                if(rows.Count==0)
                    Need(value.GetProperty("kind").GetString()=="summary"&&value.GetProperty("latestTasks").GetInt32()<=MaxTasks,
                        "PRACTICE_AUDIT_OUTPUT_LIMIT");
                Count(row);rows.Add(row);
            }
        }
        Need(rows.Count>0,"PRACTICE_AUDIT_OUTPUT_LIMIT");
        await tx.RollbackAsync(ct);
        var footer=JsonSerializer.Serialize(new{kind="complete",audit=Name,workspaceId=workspace,rows=rows.Count});
        Count(footer);
        foreach(var row in rows)await output.WriteLineAsync(row.AsMemory(),ct);
        await output.WriteLineAsync(footer.AsMemory(),ct);
    }

    // Only current revisions. No owner membership, attempts, scores or personal variants.
    // Unknown JSON forms and oversized input are explicitly not inspected, never declared healthy.
    internal const string QualitySql="""
      WITH scope AS MATERIALIZED (
        SELECT t.id,t.workspace_id,t.provider,r.revision,r.exam,r.subject,r.number,r.stimulus_id,r.stimulus_position,
          r.answer_kind,r.choices,r.answer_spec,r.statement,a.answer,a.solutions,a.task_id IS NULL AS answer_row_missing,
          (coalesce(octet_length(r.statement::text),0)+coalesce(octet_length(a.answer::text),0)+coalesce(octet_length(a.solutions::text),0)
             +coalesce(octet_length(r.choices::text),0)+coalesce(octet_length(r.answer_spec::text),0)>@maxInputBytes) AS over_bound,
          EXISTS(SELECT FROM platform."PracticeTaskBanks" b WHERE (b.workspace_id,b.task_id,b.revision)=(r.workspace_id,r.task_id,r.revision)
              AND b.bank_id='bank-not-verified') AS unknown_bank,
          EXISTS(SELECT FROM platform."PracticeTaskBanks" b WHERE (b.workspace_id,b.task_id,b.revision)=(r.workspace_id,r.task_id,r.revision)
              AND b.bank_id<>'bank-not-verified') AS known_bank
        FROM platform."PracticeTasks" t
        JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
        LEFT JOIN platform."PracticeTaskAnswers" a ON (a.workspace_id,a.task_id,a.revision)=(r.workspace_id,r.task_id,r.revision)
        WHERE t.workspace_id=@workspace AND r.exam=ANY(@exams)
        ORDER BY t.id LIMIT @scopeLimit
      ), statement_blocks AS MATERIALIZED (
        SELECT s.id,b.block FROM scope s CROSS JOIN LATERAL
          jsonb_array_elements(CASE WHEN NOT s.over_bound AND jsonb_typeof(s.statement)='array' THEN s.statement ELSE '[]'::jsonb END) b(block)
      ), solution_items AS MATERIALIZED (
        SELECT s.id,j.sol FROM scope s CROSS JOIN LATERAL
          jsonb_array_elements(CASE WHEN NOT s.over_bound AND jsonb_typeof(s.solutions)='array' THEN s.solutions ELSE '[]'::jsonb END) j(sol)
      ), solution_item_summary AS (
        SELECT id,count(*) AS item_count,bool_or(jsonb_typeof(sol->'blocks') IS DISTINCT FROM 'array') AS bad_blocks
        FROM solution_items GROUP BY id
      ), solution_blocks AS MATERIALIZED (
        SELECT i.id,b.block FROM solution_items i CROSS JOIN LATERAL
          jsonb_array_elements(CASE WHEN jsonb_typeof(i.sol->'blocks')='array' THEN i.sol->'blocks' ELSE '[]'::jsonb END) b(block)
      ), all_blocks AS MATERIALIZED (
        SELECT id,block,'statement'::text AS location FROM statement_blocks
        UNION ALL SELECT id,block,'solution' FROM solution_blocks
      ), block_shape AS MATERIALIZED (
        SELECT id,location,block,
          (CASE block->>'type'
            WHEN 'text' THEN jsonb_typeof(block->'text')='string' AND btrim(block->>'text')<>''
            WHEN 'math' THEN jsonb_typeof(block->'latex')='string' AND btrim(block->>'latex')<>''
            WHEN 'image' THEN jsonb_typeof(block->'assetId')='string' AND block->>'assetId'~'^[0-9a-f]{64}$'
            WHEN 'attachment' THEN jsonb_typeof(block->'assetId')='string' AND block->>'assetId'~'^[0-9a-f]{64}$'
            ELSE false END) IS TRUE AS valid,
          (block->>'type'='text' AND lower(regexp_replace(btrim(block->>'text'),'[[:space:]]+',' ','g'))~'^(решение (не добавлено|отсутствует)|нет решения)[.!]?$') IS TRUE AS placeholder
        FROM all_blocks
      ), block_summary AS (
        SELECT id,
          count(*) FILTER(WHERE location='statement') AS statement_count,
          count(*) FILTER(WHERE location='solution') AS solution_count,
          bool_or(NOT valid) AS bad_block,
          bool_or(location='solution' AND valid AND NOT placeholder) AS substantive_solution,
          bool_or(location='solution' AND placeholder) AS placeholder_solution
        FROM block_shape GROUP BY id
      ), media_refs AS MATERIALIZED (
        SELECT DISTINCT id,block->>'assetId' AS asset_id,block->>'type' AS kind FROM all_blocks
        WHERE block->>'type' IN ('image','attachment')
      ), media_summary AS (
        SELECT m.id,
          bool_or(a.asset_id IS NULL OR v.id IS NULL) AS missing_link_or_row,
          bool_or(v.id IS NOT NULL AND (
             v.id<>v.sha256 OR v.id!~'^[0-9a-f]{64}$' OR v.size_bytes<=0 OR
             CASE WHEN m.kind='image' THEN v.media_type NOT IN('image/png','image/jpeg') OR v.size_bytes>5242880
              ELSE v.media_type NOT IN('text/plain','application/vnd.oasis.opendocument.spreadsheet') OR v.size_bytes>1048576 END)) AS invalid_media
        FROM media_refs m JOIN scope s ON s.id=m.id
        LEFT JOIN platform."PracticeTaskAssets" a ON (a.workspace_id,a.task_id,a.revision,a.asset_id)=(s.workspace_id,s.id,s.revision,m.asset_id)
        LEFT JOIN platform."PracticeAssets" v ON (v.workspace_id,v.id)=(s.workspace_id,a.asset_id)
        GROUP BY m.id
      ), extra_media_links AS (
        SELECT DISTINCT s.id FROM scope s JOIN platform."PracticeTaskAssets" a
          ON (a.workspace_id,a.task_id,a.revision)=(s.workspace_id,s.id,s.revision)
        LEFT JOIN media_refs m ON (m.id,m.asset_id)=(s.id,a.asset_id)
        WHERE m.id IS NULL AND NOT s.over_bound
      ), flags AS MATERIALIZED (
        SELECT s.*,
          CASE WHEN s.over_bound THEN ARRAY['over_input_bound']::text[] ELSE array_remove(ARRAY[
           CASE WHEN s.answer_row_missing THEN 'answer_row_missing' END,
           CASE WHEN NOT s.answer_row_missing AND (jsonb_typeof(s.answer) IS DISTINCT FROM 'object' OR s.answer->>'kind' IS DISTINCT FROM s.answer_kind) THEN 'answer_kind_or_shape' END,
           CASE WHEN s.answer_kind IN ('exact','choice') AND
                (CASE WHEN jsonb_typeof(s.answer->'accepted')='array' THEN jsonb_array_length(s.answer->'accepted')=0 OR EXISTS(
                   SELECT FROM jsonb_array_elements(s.answer->'accepted') x(value) WHERE jsonb_typeof(x.value)<>'string' OR btrim(x.value#>>'{}')='') ELSE true END)
                THEN 'automatic_answer_empty_or_bad_shape' END,
           CASE WHEN s.answer_kind='ordered-table' AND
                (CASE WHEN jsonb_typeof(s.answer->'acceptedTables')='array' THEN jsonb_array_length(s.answer->'acceptedTables')=0 ELSE true END)
                THEN 'automatic_answer_empty_or_bad_shape' END,
           CASE WHEN s.answer_kind NOT IN ('exact','choice','manual','ordered-table') THEN 'unsupported_answer_kind' END,
           CASE WHEN s.choices IS DISTINCT FROM NULLIF(s.answer->'choices','null'::jsonb) OR
                     s.answer_spec IS DISTINCT FROM NULLIF(s.answer->'spec','null'::jsonb) THEN 'public_private_answer_shape' END,
           CASE WHEN jsonb_typeof(s.statement) IS DISTINCT FROM 'array' OR coalesce(b.statement_count,0)=0 THEN 'statement_empty_or_bad_shape' END,
           CASE WHEN NOT s.answer_row_missing AND jsonb_typeof(s.solutions) IS DISTINCT FROM 'array' THEN 'solution_bad_shape' END,
           CASE WHEN jsonb_typeof(s.solutions)='array' AND coalesce(i.item_count,0)=0 THEN 'solution_missing' END,
           CASE WHEN coalesce(i.bad_blocks,false) THEN 'solution_bad_blocks_shape' END,
           CASE WHEN coalesce(i.item_count,0)>0 AND coalesce(b.solution_count,0)=0 THEN 'solution_blocks_empty' END,
           CASE WHEN coalesce(b.placeholder_solution,false) AND NOT coalesce(b.substantive_solution,false) THEN 'solution_placeholder_only' END,
           CASE WHEN coalesce(b.bad_block,false) THEN 'invalid_content_block' END,
           CASE WHEN coalesce(m.missing_link_or_row,false) THEN 'media_reference_missing' END,
           CASE WHEN coalesce(m.invalid_media,false) THEN 'media_metadata_invalid' END,
           CASE WHEN extra.id IS NOT NULL THEN 'media_unreferenced_link' END,
           CASE WHEN NOT s.unknown_bank AND NOT s.known_bank THEN 'bank_membership_missing' END
          ],NULL) END AS issue_flags,
          coalesce(b.substantive_solution,false) AS substantive_solution
        FROM scope s LEFT JOIN block_summary b USING(id) LEFT JOIN media_summary m USING(id) LEFT JOIN solution_item_summary i USING(id) LEFT JOIN extra_media_links extra USING(id)
      ), track_totals AS (
        SELECT exam,subject,count(*) AS tasks,count(*) FILTER(WHERE answer_kind='manual') AS manual_only,
          count(*) FILTER(WHERE answer_kind IN ('exact','choice','ordered-table')) AS automatic_declared,
          count(*) FILTER(WHERE substantive_solution AND NOT over_bound) AS solution_nonempty,
          count(*) FILTER(WHERE cardinality(issue_flags)>0) AS affected,
          count(*) FILTER(WHERE unknown_bank) AS unknown_bank,
          count(*) FILTER(WHERE NOT unknown_bank AND NOT known_bank) AS no_bank,
          count(*) FILTER(WHERE known_bank) AS known_bank,
          count(*) FILTER(WHERE over_bound) AS not_inspected
        FROM flags GROUP BY exam,subject
      ), issue_counts AS (
        SELECT exam,subject,f AS flag,count(*) AS tasks FROM flags CROSS JOIN LATERAL unnest(issue_flags) f GROUP BY exam,subject,f
      ), duplicate_keys AS (
        SELECT exam,subject,number,md5(statement::text) AS bucket
        FROM scope WHERE NOT over_bound AND jsonb_typeof(statement)='array'
        GROUP BY exam,subject,number,md5(statement::text) HAVING count(*)>1
      ), exact_duplicate_groups AS MATERIALIZED (
        SELECT s.exam,s.subject,s.number,count(*) AS tasks,count(DISTINCT jsonb_build_array(
                  s.answer_kind,s.choices,s.answer_spec,s.answer,s.solutions)) AS distinct_payloads,
                count(*) FILTER(WHERE s.answer_row_missing) AS missing_answers,
                min(s.id::text) AS group_key
        FROM scope s JOIN duplicate_keys k ON (k.exam,k.subject,k.number,k.bucket)=(s.exam,s.subject,s.number,md5(s.statement::text))
        WHERE NOT s.over_bound GROUP BY s.exam,s.subject,s.number,s.statement HAVING count(*)>1
      ), rules AS (
        SELECT * FROM (VALUES('ОГЭ','Математика',1,5),('ЕГЭ','Информатика',19,21)) v(exam,subject,first_number,last_number)
      ), candidate_groups AS (
        SELECT DISTINCT s.exam,s.subject,s.provider,s.stimulus_id,r.first_number,r.last_number
        FROM scope s JOIN rules r USING(exam,subject)
        WHERE s.number BETWEEN r.first_number AND r.last_number AND coalesce(btrim(s.stimulus_id),'')<>''
      ), linked_groups AS MATERIALIZED (
        SELECT c.exam,c.subject,c.provider,c.stimulus_id,count(*) AS tasks,
          count(*)=c.last_number-c.first_number+1 AND count(DISTINCT s.number)=c.last_number-c.first_number+1
          AND count(DISTINCT s.stimulus_position)=c.last_number-c.first_number+1
          AND bool_and(coalesce(s.number BETWEEN c.first_number AND c.last_number AND s.number=s.stimulus_position,false)) AS complete
        FROM candidate_groups c JOIN scope s USING(exam,subject,provider,stimulus_id)
        GROUP BY c.exam,c.subject,c.provider,c.stimulus_id,c.first_number,c.last_number
      ), shared_variant_integrity AS (
        SELECT v.id,count(p.task_id) AS pins,count(*) FILTER(WHERE p.task_id IS NOT NULL AND r.task_id IS NULL) AS broken
        FROM platform."PracticeVariants" v LEFT JOIN platform."PracticeVariantTasks" p
          ON (p.workspace_id,p.variant_id)=(v.workspace_id,v.id)
        LEFT JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(p.workspace_id,p.task_id,p.revision)
        WHERE v.workspace_id=@workspace AND v.exam=ANY(@exams) AND v.owner_role IS NULL GROUP BY v.id
      ), skill_integrity AS (
        SELECT k.id,count(p.task_id) AS pins,count(*) FILTER(WHERE p.task_id IS NOT NULL AND r.task_id IS NULL) AS broken
        FROM platform."PracticeSkills" k LEFT JOIN platform."PracticeSkillTasks" p
          ON (p.workspace_id,p.skill_id)=(k.workspace_id,k.id)
        LEFT JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(p.workspace_id,p.task_id,p.revision)
        WHERE k.workspace_id=@workspace AND k.exam=ANY(@exams) GROUP BY k.id
      ), ungroupable AS (
        SELECT s.exam,s.subject,count(*) AS tasks FROM scope s JOIN rules r USING(exam,subject)
        WHERE s.number BETWEEN r.first_number AND r.last_number AND coalesce(btrim(s.stimulus_id),'')='' GROUP BY s.exam,s.subject
      ), details AS (
        SELECT id,revision,exam,subject,issue_flags FROM flags WHERE cardinality(issue_flags)>0 ORDER BY id LIMIT @detailLimit
      ), output AS (
        SELECT 0 AS sort,''::text AS key,jsonb_build_object('kind','summary','latestTasks',count(*),
          'mathLatest',count(*) FILTER(WHERE subject='Математика'),'affectedTasks',count(*) FILTER(WHERE cardinality(issue_flags)>0),
          'detailRows',(SELECT count(*) FROM details),'detailOmitted',count(*) FILTER(WHERE cardinality(issue_flags)>0)-(SELECT count(*) FROM details),
          'structuralPresenceOnly',true,'storageBytesChecked',false,'overInputBound',count(*) FILTER(WHERE over_bound)) AS record FROM flags
        UNION ALL
        SELECT 1,exam||subject,jsonb_build_object('kind','track','exam',exam,'subject',subject,'latestTasks',tasks,
          'manualOnly',manual_only,'automaticDeclared',automatic_declared,'solutionNonempty',solution_nonempty,'affectedTasks',affected,
          'unknownBank',unknown_bank,'noMembership',no_bank,'knownBank',known_bank,'overInputBound',not_inspected) FROM track_totals
        UNION ALL
        SELECT 2,exam||subject||flag,jsonb_build_object('kind','flagCount','exam',exam,'subject',subject,'flag',flag,'tasks',tasks) FROM issue_counts
        UNION ALL
        SELECT 3,'',jsonb_build_object('kind','duplicateSummary','statementCandidateGroups',count(*),
          'candidateTasks',coalesce(sum(tasks),0),'equalAnswerSolutionGroups',count(*) FILTER(WHERE distinct_payloads=1 AND missing_answers=0),
          'mixedOrMissingAnswerSolutionGroups',count(*) FILTER(WHERE distinct_payloads<>1 OR missing_answers<>0),'assetLinksCompared',false) FROM exact_duplicate_groups
        UNION ALL
        SELECT 4,r.exam||r.subject,jsonb_build_object('kind','linkedSummary','exam',r.exam,'subject',r.subject,'groups',count(g.stimulus_id),
          'complete',count(*) FILTER(WHERE g.complete),'broken',count(*) FILTER(WHERE NOT g.complete),
          'ungroupable',coalesce(u.tasks,0))
          FROM rules r LEFT JOIN linked_groups g USING(exam,subject) LEFT JOIN ungroupable u USING(exam,subject)
          GROUP BY r.exam,r.subject,u.tasks
        UNION ALL
        SELECT 4,'sharedReferences',jsonb_build_object('kind','sharedReferenceSummary',
          'sharedVariants',(SELECT count(*) FROM shared_variant_integrity),
          'emptySharedVariants',(SELECT count(*) FROM shared_variant_integrity WHERE pins=0),
          'brokenSharedVariantPins',(SELECT coalesce(sum(broken),0) FROM shared_variant_integrity),
          'skills',(SELECT count(*) FROM skill_integrity),
          'emptySkills',(SELECT count(*) FROM skill_integrity WHERE pins=0),
          'brokenSkillPins',(SELECT coalesce(sum(broken),0) FROM skill_integrity))
        UNION ALL
        SELECT 5,id::text,jsonb_build_object('kind','taskIssue','taskId',id,'revision',revision,'exam',exam,'subject',subject,'flags',issue_flags) FROM details
      )
      SELECT (jsonb_build_object('audit','practiceQualityV1')||record)::text FROM output ORDER BY sort,key;
      """;
}
