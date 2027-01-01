using System.Data;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;
using NpgsqlTypes;
using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.Practice;

// Explicit primary-site operator, never an HTTP endpoint or application startup task.
// Outputs only task/source attribution metadata and OGE linked-family integrity. Private
// content comparisons remain server-side booleans. No assets, migrations, imports or writes.
internal sealed class PracticeBankAuditRejected(string code):Exception(code);
internal static class PracticeBankAudit
{
    internal const string Command="--practice-audit-bank-provenance";
    private const int MaxRows=50_000,MaxRowBytes=256*1024,MaxOutputBytes=32*1024*1024;
    private const int TimeoutSeconds=120;
    private static readonly string[] Exams=["ОГЭ",PracticeMathBlueprint.ProfileExam,"ЕГЭ (базовый уровень)",PracticeMathBlueprint.ProfileCollectionExam,PracticeMathBlueprint.Profile2027Exam];
    private static readonly Regex SensitiveReference=new(@"(?:^|[?&#])(?:token|access[_-]?token|refresh[_-]?token|session|signature|secret|password|access[_-]?key|api[_-]?key|x-amz-credential|x-amz-signature|x-amz-security-token)=|authorization\s*:\s*bearer",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant,TimeSpan.FromMilliseconds(50));
    private static void Need(bool condition,string code){if(!condition)throw new PracticeBankAuditRejected(code);}
    internal static (Guid Workspace,string Exam) ParseArgs(string[] args)
    {
        Need(args.Length is 2 or 3&&args[0]==Command,"PRACTICE_AUDIT_COMMAND_REJECTED");
        Need(Guid.TryParseExact(args[1],"D",out var workspace)&&workspace!=Guid.Empty,"PRACTICE_AUDIT_COMMAND_REJECTED");
        var exam=args.Length==3?args[2]:"";
        Need(args.Length==2||Exams.Contains(exam,StringComparer.Ordinal),"PRACTICE_AUDIT_COMMAND_REJECTED");
        return(workspace,exam);
    }
    internal static bool PrimaryBinding(IHostEnvironment environment,IConfiguration config,Guid workspace)=>
        workspace!=Guid.Empty&&environment.IsProduction()&&config["BoardPrototype:HostedOrigin"]=="https://arthur200014-testing-hosting-8c4e.twc1.net"&&
        string.IsNullOrEmpty(config["StagingPilotGate:Origin"])&&Guid.TryParseExact(config["Sa09MaterialProducer:WorkspaceId"],"D",out var configured)&&configured==workspace;

    internal static async Task RunOperatorAsync(string[] args)
    {
        var (workspace,exam)=ParseArgs(args);
        var builder=WebApplication.CreateBuilder([]);
        Need(PrimaryBinding(builder.Environment,builder.Configuration,workspace),"PRACTICE_AUDIT_PRIMARY_BINDING_REJECTED");
        // Read the same primary connection as the running application, not argv, a new
        // database or any fallback. No logging of the connection or exception messages.
        var connectionString=new NpgsqlConnectionStringBuilder(StartupConfiguration.GetConnectionString(builder.Configuration))
        { Pooling=false,Multiplexing=false,CommandTimeout=TimeoutSeconds,ApplicationName="tas-practice-readonly-audit" };
        using var lifetime=new CancellationTokenSource(TimeSpan.FromMinutes(5));
        await using var connection=new NpgsqlConnection(connectionString.ConnectionString);
        await connection.OpenAsync(lifetime.Token);
        await using var output=new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false,true),4096,leaveOpen:true){NewLine="\n"};
        await AuditAsync(connection,workspace,exam,output,lifetime.Token);await output.FlushAsync(lifetime.Token);
    }

    internal static async Task AuditAsync(NpgsqlConnection connection,Guid workspace,string exam,TextWriter output,CancellationToken ct,bool sourceRecovery=false)
    {
        Need(workspace!=Guid.Empty&&(exam==""||Exams.Contains(exam,StringComparer.Ordinal))&&connection.State==ConnectionState.Open,"PRACTICE_AUDIT_COMMAND_REJECTED");
        await using var transaction=await connection.BeginTransactionAsync(IsolationLevel.RepeatableRead,ct);
        // Fail closed: the FIRST database statement in the transaction is read-only.
        await using(var readOnly=new NpgsqlCommand("SET TRANSACTION READ ONLY",connection,transaction))
            await readOnly.ExecuteNonQueryAsync(ct);
        await using(var verify=new NpgsqlCommand("SHOW transaction_read_only",connection,transaction))
            Need((string?)await verify.ExecuteScalarAsync(ct)=="on","PRACTICE_AUDIT_READONLY_REJECTED");
        await using(var limits=new NpgsqlCommand("SET LOCAL statement_timeout = '120s'; SET LOCAL lock_timeout = '5s'",connection,transaction))
            await limits.ExecuteNonQueryAsync(ct);
        await using(var verifyWorkspace=new NpgsqlCommand("SELECT EXISTS(SELECT FROM platform.\"Workspaces\" WHERE \"Id\"=@workspace AND \"IsActive\")",connection,transaction))
        {
            verifyWorkspace.Parameters.AddWithValue("workspace",NpgsqlDbType.Uuid,workspace);
            Need((bool?)await verifyWorkspace.ExecuteScalarAsync(ct)==true,"PRACTICE_AUDIT_WORKSPACE_REJECTED");
        }
        var rows=new List<string>();long bytes=0;var newlineBytes=Encoding.UTF8.GetByteCount(output.NewLine);
        async Task Read(string sql,bool provenance)
        {
            await using var cmd=new NpgsqlCommand(sql,connection,transaction){CommandTimeout=TimeoutSeconds};
            cmd.Parameters.AddWithValue("workspace",NpgsqlDbType.Uuid,workspace);
            cmd.Parameters.AddWithValue("maxRowBytes",NpgsqlDbType.Integer,MaxRowBytes);
            cmd.Parameters.AddWithValue("rowLimit",NpgsqlDbType.Integer,MaxRows+1-rows.Count);
            if(provenance)
            {
                cmd.Parameters.AddWithValue("subject",NpgsqlDbType.Text,PracticeMathBlueprint.Subject);
                cmd.Parameters.AddWithValue("exam",NpgsqlDbType.Text,exam);
                cmd.Parameters.AddWithValue("exams",NpgsqlDbType.Array|NpgsqlDbType.Text,exam==""?Exams:new[]{exam});
            }
            await using var reader=await cmd.ExecuteReaderAsync(CommandBehavior.SequentialAccess,ct);
            while(await reader.ReadAsync(ct))
            {
                Need(!reader.IsDBNull(0)&&rows.Count<MaxRows,"PRACTICE_AUDIT_OUTPUT_LIMIT");
                var row=reader.GetString(0);bytes+=Encoding.UTF8.GetByteCount(row)+newlineBytes;
                Need(bytes<=MaxOutputBytes,"PRACTICE_AUDIT_OUTPUT_LIMIT");
                using var json=JsonDocument.Parse(row);
                CheckReferences(json.RootElement);
                rows.Add(row);
            }
        }
        if(sourceRecovery)await Read(SourceRecoverySql,false);
        else{await Read(ProvenanceSql,true);await Read(OgeGroupsSql,false);}
        await transaction.RollbackAsync(ct);
        // Emit nothing until both selections succeeded in ONE read-only snapshot.
        // The final marker lets the operator reject incomplete/truncated output.
        var complete=JsonSerializer.Serialize(new{kind="complete",audit=sourceRecovery?"practiceSourceRecovery":"practiceBankAudit",workspaceId=workspace,exam,rows=rows.Count});
        Need(bytes+Encoding.UTF8.GetByteCount(complete)+newlineBytes<=MaxOutputBytes,"PRACTICE_AUDIT_OUTPUT_LIMIT");
        foreach(var row in rows)await output.WriteLineAsync(row.AsMemory(),ct);
        await output.WriteLineAsync(complete.AsMemory(),ct);
    }
    // Exact evidence locators are needed, but credential-bearing URLs must never
    // leak into an audit text file. Fail closed rather than silently redact IDs.
    internal static void CheckReferences(JsonElement value)
    {
        if(value.ValueKind==JsonValueKind.Object)
            foreach(var p in value.EnumerateObject())
            {
                if(p.Value.ValueKind==JsonValueKind.String&&(p.Name.EndsWith("Url",StringComparison.Ordinal)||p.Name.EndsWith("Ref",StringComparison.Ordinal)))
                {
                    var reference=p.Value.GetString()!;
                    Need(!SensitiveReference.IsMatch(reference)&&!SensitiveReference.IsMatch(Uri.UnescapeDataString(reference))&&!(Uri.TryCreate(reference,UriKind.Absolute,out var uri)&&!string.IsNullOrEmpty(uri.UserInfo)),"PRACTICE_AUDIT_SENSITIVE_REFERENCE_REJECTED");
                }
                CheckReferences(p.Value);
            }
        else if(value.ValueKind==JsonValueKind.Array)foreach(var x in value.EnumerateArray())CheckReferences(x);
    }

    private const string ProvenanceSql="""
        WITH scope AS MATERIALIZED (
          SELECT t.workspace_id,t.id AS task_id,t.provider,t.source_id,r.revision,r.content_digest,
                 r.source_url,r.exam,r.subject,r.number,r.topic,r.subtopic,r.family_id,r.stimulus_id,r.stimulus_position,
                 r.statement,r.answer_kind,r.choices,r.answer_spec,r.difficulty
          FROM platform."PracticeTasks" t
          JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
          WHERE t.workspace_id=@workspace AND
            ((r.subject=@subject AND r.exam=ANY(@exams)) OR EXISTS (
              SELECT FROM platform."PracticeTaskClassifications" c
              WHERE (c.workspace_id,c.task_id,c.revision)=(r.workspace_id,r.task_id,r.revision)
                AND c.subject=@subject AND c.exam=ANY(@exams)))
        ), unknown AS MATERIALIZED (
          SELECT s.* FROM scope s WHERE EXISTS (
            SELECT FROM platform."PracticeTaskBanks" m
            WHERE (m.workspace_id,m.task_id,m.revision)=(s.workspace_id,s.task_id,s.revision)
              AND m.bank_id='bank-not-verified')
        ), prior AS MATERIALIZED (
          SELECT u.task_id,m.revision,m.bank_id,b.title,m.source_ref,m.year,r.source_url,
            (r.statement=u.statement AND r.answer_kind=u.answer_kind AND r.choices IS NOT DISTINCT FROM u.choices
              AND r.answer_spec IS NOT DISTINCT FROM u.answer_spec
              AND a.answer=cur.answer AND a.solutions=cur.solutions AND
              ARRAY(SELECT x.asset_id FROM platform."PracticeTaskAssets" x WHERE (x.workspace_id,x.task_id,x.revision)=(u.workspace_id,u.task_id,m.revision) ORDER BY x.asset_id)=
              ARRAY(SELECT x.asset_id FROM platform."PracticeTaskAssets" x WHERE (x.workspace_id,x.task_id,x.revision)=(u.workspace_id,u.task_id,u.revision) ORDER BY x.asset_id)) AS content_equal
          FROM unknown u
          JOIN platform."PracticeTaskBanks" m ON (m.workspace_id,m.task_id)=(u.workspace_id,u.task_id) AND m.revision<u.revision AND m.bank_id<>'bank-not-verified'
          JOIN platform."PracticeBanks" b ON (b.workspace_id,b.bank_id)=(m.workspace_id,m.bank_id)
          JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(m.workspace_id,m.task_id,m.revision)
          JOIN platform."PracticeTaskAnswers" a ON (a.workspace_id,a.task_id,a.revision)=(m.workspace_id,m.task_id,m.revision)
          JOIN platform."PracticeTaskAnswers" cur ON (cur.workspace_id,cur.task_id,cur.revision)=(u.workspace_id,u.task_id,u.revision)
        ), priors AS MATERIALIZED (
          SELECT task_id,bool_or(content_equal) AS any_equal,
            jsonb_agg(jsonb_build_object('revision',revision,'bankId',bank_id,'title',title,'sourceRef',source_ref,'year',year,'sourceUrl',source_url,'contentEqual',content_equal) ORDER BY revision DESC,bank_id,source_ref) AS evidence
          FROM prior GROUP BY task_id
        ), variants AS MATERIALIZED (
          SELECT u.task_id,bool_or(p.revision=u.revision) AS exact_revision,
            jsonb_agg(jsonb_build_object('variantId',v.id,'variantProvider',v.provider,'variantSourceId',v.source_id,'variantSourceUrl',v.source_url,
              'collectionId',v.collection_id,'title',v.title,'bankId',v.bank_id,'year',v.year,'position',p.position,'revision',p.revision,
              'exactCurrentRevision',p.revision=u.revision) ORDER BY v.id,p.position) AS evidence
          FROM unknown u
          JOIN platform."PracticeVariantTasks" p ON (p.workspace_id,p.task_id)=(u.workspace_id,u.task_id)
          JOIN platform."PracticeVariants" v ON (v.workspace_id,v.id)=(p.workspace_id,p.variant_id)
          WHERE p.placement_id IS NULL AND v.owner_role IS NULL AND v.bank_id IS NOT NULL AND v.bank_id<>'bank-not-verified'
          GROUP BY u.task_id
        ), results AS (
          SELECT 0 AS sort, ''::text AS identity, jsonb_build_object('kind','summary','exam',@exam,'subject',@subject,
            'allTasks',(SELECT count(*) FROM scope),'unknownTasks',count(*),'priorKnownBank',count(pr.task_id),
            'priorKnownBankSameContent',count(*) FILTER(WHERE pr.any_equal),'officialVariantEvidence',count(v.task_id),
            'officialVariantExactCurrentRevision',count(*) FILTER(WHERE v.exact_revision)) AS record
          FROM unknown u LEFT JOIN priors pr ON pr.task_id=u.task_id LEFT JOIN variants v ON v.task_id=u.task_id
          UNION ALL
          SELECT 1,u.task_id::text,jsonb_build_object('kind','unknownTask','id',u.task_id,'provider',u.provider,'sourceId',u.source_id,
            'sourceUrl',u.source_url,'revision',u.revision,'contentDigest',u.content_digest,'exam',u.exam,'subject',u.subject,'number',u.number,
            'topic',u.topic,'subtopic',u.subtopic,'familyId',u.family_id,'stimulusId',u.stimulus_id,'stimulusPosition',u.stimulus_position,
            'difficulty',u.difficulty,'banks',coalesce((SELECT jsonb_agg(jsonb_build_object('bankId',m.bank_id,'title',b.title,'sourceRef',m.source_ref,'year',m.year) ORDER BY m.bank_id,m.source_ref)
              FROM platform."PracticeTaskBanks" m JOIN platform."PracticeBanks" b ON (b.workspace_id,b.bank_id)=(m.workspace_id,m.bank_id)
              WHERE (m.workspace_id,m.task_id,m.revision)=(u.workspace_id,u.task_id,u.revision)),'[]'::jsonb),
            'priorBankEvidence',coalesce(pr.evidence,'[]'::jsonb),'officialVariantEvidence',coalesce(v.evidence,'[]'::jsonb))
          FROM unknown u LEFT JOIN priors pr ON pr.task_id=u.task_id LEFT JOIN variants v ON v.task_id=u.task_id
        )
        SELECT CASE WHEN octet_length(data)>@maxRowBytes THEN NULL ELSE data END FROM (
          SELECT (jsonb_build_object('audit','bankProvenance') || record)::text AS data,sort,identity FROM results
        ) bounded ORDER BY sort,identity LIMIT @rowLimit;
        """;

    private const string OgeGroupsSql="""
        WITH latest AS MATERIALIZED (
          SELECT t.workspace_id,t.id,t.provider,r.revision,r.number,r.stimulus_id,r.stimulus_position
          FROM platform."PracticeTasks" t
          JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
          WHERE t.workspace_id=@workspace AND r.exam='ОГЭ' AND r.subject='Математика'
        ), candidate AS (
          SELECT DISTINCT provider,stimulus_id FROM latest WHERE number BETWEEN 1 AND 5 AND coalesce(btrim(stimulus_id),'')<>''
        ), members AS MATERIALIZED (
          -- Deliberately include number 6+ sharing the same stimulus: a sixth row makes
          -- the API reject the family even when the five expected slots are also present.
          SELECT l.* FROM latest l JOIN candidate c USING(provider,stimulus_id)
        ), groups AS MATERIALIZED (
          SELECT provider,stimulus_id,count(*) AS member_count,count(DISTINCT id) AS unique_members,
            count(DISTINCT number) AS unique_numbers,count(DISTINCT stimulus_position) AS unique_positions,
            (count(*)=5 AND count(DISTINCT id)=5 AND count(DISTINCT number)=5 AND count(DISTINCT stimulus_position)=5
              AND bool_and(coalesce(number BETWEEN 1 AND 5 AND stimulus_position=number,false))) AS complete,
            jsonb_agg(jsonb_build_object('taskId',id,'number',number,'position',stimulus_position,'revision',revision)
              ORDER BY stimulus_position NULLS LAST,number,id) AS position_rows
          FROM members GROUP BY provider,stimulus_id
        ), bank_counts AS (
          SELECT m.provider,m.stimulus_id,b.bank_id,count(DISTINCT m.id) AS member_count
          FROM members m JOIN platform."PracticeTaskBanks" b ON (b.workspace_id,b.task_id,b.revision)=(m.workspace_id,m.id,m.revision)
          GROUP BY m.provider,m.stimulus_id,b.bank_id
        ), banks AS (
          SELECT provider,stimulus_id,jsonb_agg(jsonb_build_object('bankId',bank_id,'memberCount',member_count) ORDER BY bank_id) AS coverage
          FROM bank_counts GROUP BY provider,stimulus_id
        ), output AS (
          SELECT 0 AS sort,''::text AS provider,''::text AS stimulus_id,jsonb_build_object('kind','summary',
            'groups',count(*),'completeGroups',count(*) FILTER(WHERE complete),'brokenGroups',count(*) FILTER(WHERE NOT complete),
            'canonicalTasks1to5',(SELECT count(*) FROM latest WHERE number BETWEEN 1 AND 5),
            'ungroupableTasks',(SELECT count(*) FROM latest WHERE number BETWEEN 1 AND 5 AND coalesce(btrim(stimulus_id),'')='')) AS record
          FROM groups
          UNION ALL
          SELECT 1,g.provider,g.stimulus_id,jsonb_build_object('kind','linkedGroup','provider',g.provider,'stimulusId',g.stimulus_id,
            'memberCount',g.member_count,'uniqueMembers',g.unique_members,'uniqueNumbers',g.unique_numbers,'uniquePositions',g.unique_positions,
            'complete',g.complete,'positions',g.position_rows,'bankCoverage',coalesce(b.coverage,'[]'::jsonb))
          FROM groups g LEFT JOIN banks b USING(provider,stimulus_id)
        )
        SELECT CASE WHEN octet_length(data)>@maxRowBytes THEN NULL ELSE data END FROM (
          SELECT (jsonb_build_object('audit','ogeGroupIntegrity') || record)::text AS data,sort,provider,stimulus_id FROM output
        ) bounded ORDER BY sort,provider,stimulus_id LIMIT @rowLimit;
        """;
    // Narrow owner-only recovery snapshot; no original PDF bytes, keys, actor ids,
    // answers, text or proofs are reconstructed. Digests below are the existing
    // immutable ledger preimage commitments, not replacement authorizations.
    private const string SourceRecoverySql="""
        WITH corpora AS MATERIALIZED (
          SELECT pdf_sha256,size_bytes,descriptor_sha256,descriptor,verified_at
          FROM platform."PracticeSourceCorpora" WHERE workspace_id=@workspace AND verified_at IS NOT NULL AND
            pdf_sha256 IN ('2d630a9bd2ef819d595a988854730541b5fd5875440f1b7c935a728d978980a3',
                           '2b12d43cd00b03dfc9755140d6c78276fab8a9c0a3dff2f7483d60dc68711c8c')
        ), output AS (
          SELECT 0 AS sort,pdf_sha256,''::text AS source_id,
            jsonb_build_object('kind','registeredCorpus','pdfSha256',pdf_sha256,'pdfBytes',size_bytes,'descriptorSha256',descriptor_sha256,'descriptor',descriptor,'verifiedAt',verified_at) AS record
          FROM corpora
          UNION ALL
          SELECT 1,c.pdf_sha256,t.source_id,
            jsonb_build_object('kind','originalTaskReceipt','pdfSha256',c.pdf_sha256,'descriptorSha256',c.descriptor_sha256,
              'taskId',t.id,'provider',t.provider,'sourceId',t.source_id,'revision',r.revision,'contentDigest',r.content_digest,
              'receiptSha256',proof.manifest_digest,'exam',r.exam,'subject',r.subject,'number',r.number,
              'currentRevision',t.latest_revision,
              'active',EXISTS(SELECT FROM platform."PracticeCatalogTasks" active WHERE active.workspace_id=t.workspace_id AND active.id=t.id),
              'exactOriginalBank',EXISTS(SELECT FROM platform."PracticeTaskBanks" m WHERE (m.workspace_id,m.task_id,m.revision)=(r.workspace_id,r.task_id,r.revision) AND m.bank_id='user-pdf-sha256:'||c.pdf_sha256 AND m.source_ref=t.source_id))
          FROM corpora c
          JOIN platform."PracticeTasks" t ON t.workspace_id=@workspace AND t.provider='user-provided-pdf' AND starts_with(t.source_id,'user-pdf:'||c.pdf_sha256||':')
          JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,1)
          JOIN platform."PracticeImportReceipts" proof ON proof.workspace_id=t.workspace_id AND proof.provider='tas-bank-metadata-user-source-task-v1' AND proof.snapshot_id=t.id::text||':'||r.revision::text||':'||t.source_id
          UNION ALL
          SELECT DISTINCT 2,c.pdf_sha256,split_part(b.snapshot_id,':',3),
            jsonb_build_object('kind','originalBatchReceipt','pdfSha256',c.pdf_sha256,'descriptorSha256',c.descriptor_sha256,
              'originalManifestSha256',split_part(b.snapshot_id,':',3),
              'registrationReceiptSha256',b.manifest_digest,
              'committed',EXISTS(SELECT FROM platform."PracticeImportReceipts" imported WHERE imported.workspace_id=@workspace AND imported.provider='user-provided-pdf' AND imported.manifest_digest=split_part(b.snapshot_id,':',3)))
          FROM corpora c JOIN platform."PracticeImportReceipts" b ON b.workspace_id=@workspace AND b.provider='tas-bank-metadata-user-source-batch-v1' AND starts_with(b.snapshot_id,c.pdf_sha256||':'||c.descriptor_sha256||':')
        )
        SELECT CASE WHEN octet_length(data)>@maxRowBytes THEN NULL ELSE data END FROM (
          SELECT record::text AS data,sort,pdf_sha256,source_id FROM output
        ) bounded ORDER BY sort,pdf_sha256,source_id LIMIT @rowLimit;
        """;
}
