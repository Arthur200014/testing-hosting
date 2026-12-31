using System.Data;
using System.Text;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace TestingHosting.Platform.Practice;

// Owner-only fixed read-only retrieval fingerprints. No private answer table
// access, no raw condition/choice/asset contents in the report, no candidate
// comparisons or bank updates. Hash equality alone is NOT alias proof.
internal static class PracticeBankFingerprintAudit
{
    internal const string Name="practiceAliasFingerprints",Version="tas-alias-fingerprint-v1";
    private const int MaxBankCatalogRows=5000,MaxRows=50_000,MaxRowBytes=256*1024,MaxOutputBytes=32*1024*1024,MaxInputRowBytes=1024*1024;
    private static readonly string[] Exams=["ОГЭ","ЕГЭ",PracticeMathBlueprint.ProfileExam,"ЕГЭ (базовый уровень)",PracticeMathBlueprint.ProfileCollectionExam,PracticeMathBlueprint.Profile2027Exam];
    private static readonly JsonSerializerOptions Json=new(JsonSerializerDefaults.Web);
    // Fixed exact literal labels only. Includes orphan/other-subject IDs that
    // are intentionally invisible in the existing mathematics bank catalog.
    private const int MaxRegistryScopeRows=2048;
    private static readonly string[] RegistryTitles=["ФИПИ","Профиматика","mathЕГЭ","MathЕГЭ"];
    internal sealed record BankIdentityScope(string Exam,string Subject,int Number,string Provider,long LatestTasks,long MembershipRows);
    internal sealed record BankIdentityRow(string BankId,string Title,long LatestTasks,long MembershipRows,BankIdentityScope[] Scopes);
    internal sealed record BankIdentityTitle(string Title,int RegistryRows,BankIdentityRow[] Banks);

    private static void Need(bool condition,string code){if(!condition)throw new PracticeBankAuditRejected(code);}
    internal sealed record BankCatalogOutput(string Kind,string Audit,string FingerprintVersion,string BankId,string Title,string Exam,string Provider,int Tasks);
    internal static BankCatalogOutput CreateBankCatalogRow(string bankId,string title,string exam,string provider,int tasks)
    {
        Need(!string.IsNullOrWhiteSpace(bankId)&&bankId.Length<=120&&!string.IsNullOrWhiteSpace(title)&&title.Length<=256&&
            Exams.Contains(exam,StringComparer.Ordinal)&&!string.IsNullOrWhiteSpace(provider)&&provider.Length<=100&&tasks is >0 and <=MaxRows,"PRACTICE_AUDIT_OUTPUT_LIMIT");
        return new("bankCatalog",Name,Version,bankId,title,exam,provider,tasks);
    }
    internal sealed record TaskMetadata(Guid TaskId,string Provider,string SourceId,int Revision,string ContentDigest,string? SourceUrl,
        string Exam,string Subject,int Number,string Topic,string Subtopic,string? FamilyId,string? StimulusId,int? StimulusPosition,
        bool UnknownBank,bool StatementMediaLinksPresent);
    internal sealed record TaskInput(TaskMetadata Metadata,bool StatementOverBound,string? StatementJson,string AnswerKind,
        bool PublicShapeOverBound,string? PublicChoicesJson,string? PublicSpecJson);
    internal sealed record TaskOutput(string Kind,string Audit,Guid TaskId,string Provider,string SourceId,int Revision,string ContentDigest,string? SourceUrl,
        string Exam,string Subject,int Number,string Topic,string Subtopic,string? FamilyId,string? StimulusId,int? StimulusPosition,
        bool UnknownBank,bool StatementMediaLinksPresent,string FingerprintState,string FingerprintVersion,
        string? StatementExactDigest,string? ReadingCandidateDigest,string? FigureShapeDigest,string? FigureByteRefDigest,
        int? StatementBlocks,int? StatementMediaBlocks,string AnswerKind,string? PublicAnswerShapeDigest,string? MathStructureVersion,string? MathStructureDigest);

    // All raw input stays internal to the owner server. Explicit result shape
    // has no private-answer field, no statement text or choice values.
    internal static TaskOutput CreateRow(TaskInput input)
    {
        var m=input.Metadata;PracticeAliasFingerprintV1.StatementResult? statement=null;
        PracticeAliasFingerprintV1.PublicAnswerResult? shape=null;
        var state="ready";string? mathStructure=null;
        if(input.StatementOverBound||input.PublicShapeOverBound)state="over_input_bound";
        else
        {
            try
            {
                if(input.StatementJson is null)throw new FormatException("NO_STATEMENT");
                using var doc=JsonDocument.Parse(input.StatementJson);
                statement=PracticeAliasFingerprintV1.Statement(doc.RootElement);
                if(m.Exam=="ЕГЭ (базовый уровень)"&&m.Subject==PracticeMathBlueprint.Subject&&m.FamilyId is null&&m.StimulusId is null&&m.StimulusPosition is null&&
                    statement.StatementMediaBlocks==0)mathStructure=PracticeMathStructureV1.Digest(doc.RootElement,m.Number);
                using var choices=input.PublicChoicesJson is null?null:JsonDocument.Parse(input.PublicChoicesJson);
                using var spec=input.PublicSpecJson is null?null:JsonDocument.Parse(input.PublicSpecJson);
                shape=PracticeAliasFingerprintV1.PublicAnswer(input.AnswerKind,choices?.RootElement??default,spec?.RootElement??default);
            }
            catch(Exception e) when(e is FormatException or JsonException or ArgumentException or InvalidOperationException)
            {state="unsupported_public_shape";statement=null;shape=null;mathStructure=null;}
        }
        return new("taskFingerprint",Name,m.TaskId,m.Provider,m.SourceId,m.Revision,m.ContentDigest,m.SourceUrl,
            m.Exam,m.Subject,m.Number,m.Topic,m.Subtopic,m.FamilyId,m.StimulusId,m.StimulusPosition,m.UnknownBank,m.StatementMediaLinksPresent,
            state,Version,statement?.StatementExactDigest,statement?.ReadingCandidateDigest,statement?.FigureShapeDigest,
            statement?.FigureByteRefDigest,statement?.StatementBlocks,statement?.StatementMediaBlocks,input.AnswerKind,shape?.PublicAnswerShapeDigest,mathStructure is null?null:PracticeMathStructureV1.Version,mathStructure);
    }
    internal static async Task AuditAsync(NpgsqlConnection connection,Guid workspace,TextWriter output,CancellationToken ct)
    {
        Need(workspace!=Guid.Empty&&connection.State==ConnectionState.Open,"PRACTICE_AUDIT_WORKSPACE_REJECTED");
        await using var tx=await connection.BeginTransactionAsync(IsolationLevel.RepeatableRead,ct);
        // Same read-only fence as PracticeBankAudit. No migrations/S3/import calls.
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
        var known=0;var unknown=0;var unsupported=0;var tracks=new SortedDictionary<string,int>(StringComparer.Ordinal);
        void Count(string row)
        {
            var n=Encoding.UTF8.GetByteCount(row);Need(n<=MaxRowBytes&&n+newline<=MaxOutputBytes-bytes,"PRACTICE_AUDIT_OUTPUT_LIMIT");
            bytes+=n+newline;
            using var doc=JsonDocument.Parse(row);
            PracticeBankAudit.CheckReferences(doc.RootElement); // fail closed; never leak credentials
        }
        await using(var cmd=new NpgsqlCommand(FingerprintSql,connection,tx){CommandTimeout=70})
        {
            cmd.Parameters.AddWithValue("workspace",NpgsqlDbType.Uuid,workspace);
            cmd.Parameters.AddWithValue("exams",NpgsqlDbType.Array|NpgsqlDbType.Text,Exams);
            cmd.Parameters.AddWithValue("subject",NpgsqlDbType.Text,PracticeMathBlueprint.Subject);
            cmd.Parameters.AddWithValue("maxInputRowBytes",NpgsqlDbType.Integer,MaxInputRowBytes);
            cmd.Parameters.AddWithValue("rowLimit",NpgsqlDbType.Integer,MaxRows);
            await using var reader=await cmd.ExecuteReaderAsync(CommandBehavior.SequentialAccess,ct);
            string? Str(int i)=>reader.IsDBNull(i)?null:reader.GetString(i);
            while(await reader.ReadAsync(ct))
            {
                // Reserve one header row. A truncated result is never delivered.
                Need(rows.Count<MaxRows-1,"PRACTICE_AUDIT_OUTPUT_LIMIT");
                var m=new TaskMetadata(reader.GetGuid(0),reader.GetString(1),reader.GetString(2),reader.GetInt32(3),reader.GetString(4),
                    Str(5),reader.GetString(6),reader.GetString(7),reader.GetInt32(8),reader.GetString(9),reader.GetString(10),
                    Str(11),Str(12),reader.IsDBNull(13)?null:reader.GetInt32(13),reader.GetBoolean(14),reader.GetBoolean(15));
                var input=new TaskInput(m,reader.GetBoolean(16),Str(17),reader.GetString(18),reader.GetBoolean(19),Str(20),Str(21));
                var result=CreateRow(input);var row=JsonSerializer.Serialize(result,Json);Count(row);rows.Add(row);
                if(m.UnknownBank)unknown++;else known++;
                if(result.FingerprintState!="ready")unsupported++;
                tracks[m.Exam]=tracks.GetValueOrDefault(m.Exam)+1;
            }
        }
        var latestTasks=rows.Count;var bankCatalogRows=0;
        await using(var cmd=new NpgsqlCommand(BankCatalogSql,connection,tx){CommandTimeout=70})
        {
            cmd.Parameters.AddWithValue("workspace",NpgsqlDbType.Uuid,workspace);
            cmd.Parameters.AddWithValue("exams",NpgsqlDbType.Array|NpgsqlDbType.Text,Exams);
            cmd.Parameters.AddWithValue("subject",NpgsqlDbType.Text,PracticeMathBlueprint.Subject);
            cmd.Parameters.AddWithValue("bankLimit",NpgsqlDbType.Integer,MaxBankCatalogRows+1);
            await using var reader=await cmd.ExecuteReaderAsync(CommandBehavior.SequentialAccess,ct);
            while(await reader.ReadAsync(ct))
            {
                Need(bankCatalogRows<MaxBankCatalogRows&&rows.Count<MaxRows-1,"PRACTICE_AUDIT_OUTPUT_LIMIT");
                var result=CreateBankCatalogRow(reader.GetString(0),reader.GetString(1),reader.GetString(2),reader.GetString(3),reader.GetInt32(4));
                var row=JsonSerializer.Serialize(result,Json);Count(row);rows.Add(row);bankCatalogRows++;
            }
        }
        // This is observation only. Do not select, rename, merge or create a
        // bank. Report the exact workspace rows behind the existing title count.
        var identities=await ReadBankIdentitiesAsync(connection,tx,workspace,ct);
        await tx.RollbackAsync(ct);
        var header=JsonSerializer.Serialize(new{kind="summary",audit=Name,fingerprintVersion=Version,exam="",subject=PracticeMathBlueprint.Subject,
            latestTasks,knownTasks=known,unknownTasks=unknown,notReady=unsupported,bankCatalogRows,tracks,bankIdentityRegistryVersion="tas-bank-title-registry-v1",bankIdentityRegistry=identities},Json);
        var footer=JsonSerializer.Serialize(new{kind="complete",audit=Name,fingerprintVersion=Version,workspaceId=workspace,exam="",rows=rows.Count+1},Json);
        Count(header);Count(footer);
        await output.WriteLineAsync(header.AsMemory(),ct);
        foreach(var row in rows)await output.WriteLineAsync(row.AsMemory(),ct);
        await output.WriteLineAsync(footer.AsMemory(),ct);
    }
    private static async Task<BankIdentityTitle[]> ReadBankIdentitiesAsync(NpgsqlConnection connection,NpgsqlTransaction tx,Guid workspace,CancellationToken ct)
    {
        var all=new Dictionary<(string Title,string Id),List<BankIdentityScope>>();
        await using var cmd=new NpgsqlCommand(BankIdentityRegistrySql,connection,tx){CommandTimeout=70};
        cmd.Parameters.AddWithValue("workspace",NpgsqlDbType.Uuid,workspace);
        cmd.Parameters.AddWithValue("titles",NpgsqlDbType.Array|NpgsqlDbType.Text,RegistryTitles);
        cmd.Parameters.AddWithValue("limit",NpgsqlDbType.Integer,MaxRegistryScopeRows+1);
        await using var reader=await cmd.ExecuteReaderAsync(CommandBehavior.SequentialAccess,ct);
        int count=0;
        while(await reader.ReadAsync(ct))
        {
            Need(++count<=MaxRegistryScopeRows,"PRACTICE_AUDIT_OUTPUT_LIMIT");
            var id=reader.GetString(0);var title=reader.GetString(1);
            string? exam=reader.IsDBNull(2)?null:reader.GetString(2),subject=reader.IsDBNull(3)?null:reader.GetString(3);
            int? number=reader.IsDBNull(4)?null:reader.GetInt32(4);
            var provider=reader.IsDBNull(5)?null:reader.GetString(5);
            long latest=reader.GetInt64(6),memberships=reader.GetInt64(7);
            Need(id.Length is >0 and <=120&&RegistryTitles.Contains(title,StringComparer.Ordinal)&&latest>=0&&memberships>=latest,"PRACTICE_AUDIT_OUTPUT_LIMIT");
            var key=(title,id);
            if(!all.TryGetValue(key,out var scopes)){scopes=[];all.Add(key,scopes);}
            if(memberships==0)
            {
                Need(latest==0&&exam is null&&subject is null&&number is null&&provider is null,"PRACTICE_AUDIT_OUTPUT_LIMIT");
                continue;
            }
            Need(exam is {Length:>0 and <=120}&&subject is {Length:>0 and <=120}&&number is >=0 and <=10000&&provider is {Length:>0 and <=100},"PRACTICE_AUDIT_OUTPUT_LIMIT");
            scopes.Add(new(exam!,subject!,number!.Value,provider!,latest,memberships));
        }
        return RegistryTitles.Select(title=>{
            var banks=all.Where(x=>x.Key.Title==title).OrderBy(x=>x.Key.Id,StringComparer.Ordinal).Select(x=>new BankIdentityRow(
                x.Key.Id,title,x.Value.Sum(v=>v.LatestTasks),x.Value.Sum(v=>v.MembershipRows),x.Value.ToArray())).ToArray();
            return new BankIdentityTitle(title,banks.Length,banks);
        }).ToArray();
    }
    // Same exact workspace/title comparison as BANK_LABEL_CONFLICT. The
    // LEFT JOIN retains unreferenced registry rows and all subject/exam scopes.
    // No answer/solution/learner/statement values; no selection or mutation.
    internal const string BankIdentityRegistrySql="""
        SELECT b.bank_id,b.title,r.exam,r.subject,r.number,t.provider,
          count(DISTINCT m.task_id) FILTER (WHERE t.latest_revision=m.revision)::bigint,
          count(m.task_id)::bigint
        FROM platform."PracticeBanks" b
        LEFT JOIN platform."PracticeTaskBanks" m ON (m.workspace_id,m.bank_id)=(b.workspace_id,b.bank_id)
        LEFT JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(m.workspace_id,m.task_id,m.revision)
        LEFT JOIN platform."PracticeTasks" t ON (t.workspace_id,t.id)=(m.workspace_id,m.task_id)
        WHERE b.workspace_id=@workspace AND b.title=ANY(@titles)
        GROUP BY b.bank_id,b.title,r.exam,r.subject,r.number,t.provider
        ORDER BY b.title,b.bank_id,r.exam,r.subject,r.number,t.provider LIMIT @limit;
        """;
    internal const string BankCatalogSql="""
        SELECT b.bank_id,b.title,r.exam,t.provider,count(DISTINCT t.id)::int
        FROM platform."PracticeTasks" t
        JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
        JOIN platform."PracticeTaskBanks" m ON (m.workspace_id,m.task_id,m.revision)=(r.workspace_id,r.task_id,r.revision)
        JOIN platform."PracticeBanks" b ON (b.workspace_id,b.bank_id)=(m.workspace_id,m.bank_id)
        WHERE t.workspace_id=@workspace AND r.exam=ANY(@exams) AND r.subject=@subject
        GROUP BY b.bank_id,b.title,r.exam,t.provider
        ORDER BY b.bank_id,b.title,r.exam,t.provider LIMIT @bankLimit;
        """;
    internal const string FingerprintSql="""
        SELECT t.id,t.provider,t.source_id,r.revision,r.content_digest,r.source_url,r.exam,r.subject,r.number,r.topic,r.subtopic,
               r.family_id,r.stimulus_id,r.stimulus_position,
               EXISTS(SELECT FROM platform."PracticeTaskBanks" b
                   WHERE (b.workspace_id,b.task_id,b.revision)=(r.workspace_id,r.task_id,r.revision)
                     AND b.bank_id='bank-not-verified'),
               NOT EXISTS(SELECT FROM jsonb_array_elements(r.statement) AS b(block)
                   WHERE b.block->>'type' IN ('image','attachment') AND
                     NOT EXISTS(SELECT FROM platform."PracticeTaskAssets" a
                       JOIN platform."PracticeAssets" m ON (m.workspace_id,m.id)=(a.workspace_id,a.asset_id)
                       WHERE (a.workspace_id,a.task_id,a.revision)=(r.workspace_id,r.task_id,r.revision)
                         AND a.asset_id=b.block->>'assetId' AND m.sha256=m.id)),
               octet_length(r.statement::text)>@maxInputRowBytes,
               CASE WHEN octet_length(r.statement::text)<=@maxInputRowBytes THEN r.statement::text ELSE NULL END,
               r.answer_kind,
               (coalesce(octet_length(r.choices::text),0)>65536 OR coalesce(octet_length(r.answer_spec::text),0)>65536),
               CASE WHEN coalesce(octet_length(r.choices::text),0)<=65536 THEN r.choices::text ELSE NULL END,
               CASE WHEN coalesce(octet_length(r.answer_spec::text),0)<=65536 THEN r.answer_spec::text ELSE NULL END
        FROM platform."PracticeTasks" t
        JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
        WHERE t.workspace_id=@workspace AND r.exam=ANY(@exams) AND r.subject=@subject
        ORDER BY r.exam,t.id LIMIT @rowLimit;
        """;
}
