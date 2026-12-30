using System.Globalization;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
using Bulk=TestingHosting.Platform.Practice.PracticeReviewedCurrentBulkSource;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    private const string BulkCorpusProvider="tas-bank-reviewed-current-bulk-corpus-v1",BulkAliasProvider="tas-bank-current-source-bulk-identity-v1";
    internal sealed record CurrentBulkDescriptorProof(string Mode,string Scope,string SourcePdfFile,string SourcePdfSha256);
    // New scopes only. This registry is compiled, not caller supplied. Each
    // exact corpus selection must have been independently reviewed; extending
    // this list is a separate reviewed code change, never bypass of old holds.
    private static readonly Bulk.ScopePin[] BulkScopes=[
        new("profile10-concentration-fresh-1230", "https://bank-zadach.ru/tasks/ddf28525-be2e-4534-8a5b-ef3036128be9", 10, "Текстовые задачи", "Концентрация", "c8aaf89076ff5e82244b8703336b219d7f9c7b8c0e281f26278bea6a7c7bb60e", "e44aa6fc5ab52130cfca10da0d8008e106406a9f6b0d6f142302e8891a90ed83", "cf3a8f481941ab9dc26b31bacca90ba1f0d655d4886282935aa8416dd6fc40bc", "5f1bcfa85dabcfdd90629eea2ca3b90e77537842d9addce7cf35ab37d7244121", "04f1cc3a6bc661e00e0c284a7adeb1ff9880476da6486adf1e5ba324c9160471", "4dfa1b557a5bd76e4a6515e944d36f23b8ec1b74b7e1e53e0a70918dea51a426", 19, 8, 11820, 985, 336439, 31835)];
    private static readonly string[] BulkNeverRoutes=[
        "https://bank-zadach.ru/tasks/6e18b7b9-7298-4416-a905-6a414f1b238f",
        "https://bank-zadach.ru/tasks/4843cc3d-5e8f-49c9-88e5-82443e03c9da",
        "https://bank-zadach.ru/tasks/4193db0b-64a5-4291-90c2-395661c3b8d7",
        "https://bank-zadach.ru/tasks/c77fad85-bc01-4366-85c3-ebc7aac389c9"];
    private static readonly string[] BulkNeverHistoricalPrefixes=[
        "pdf:d84729fca69f4beef7acc5937fec0a2a76c2fdcde76bbbf197328aed4e8fc676:",
        "pdf:009917f7db46200a4a622d0ca1257547377a2628ad494f44155d090150ed0557:",
        "pdf:1fcc43f6f0bf38868191689df9f4756223ca2b0f93162a6effea827167c47999:",
        "pdf:eac387d05e9dd425ac0f19cbc4ced9aa6d520d65f44c54fb7aa6c60ed5bf1140:"];
    internal static bool IsCurrentBulkSource(Evidence e)=>IsCurrentSource(e)&&e.CurrentSource?.BulkDescriptor is not null;
    private static Bulk.ScopePin? FindBulk(Evidence e)=>BulkScopes.SingleOrDefault(x=>x.Name==e.CurrentSource?.BulkDescriptor?.Scope);
    internal static bool CurrentBulkIdentity(Evidence e,Entry row)
    {
        var scope=FindBulk(e);var p=e.CurrentSource;var q=p?.BulkDescriptor;
        return IsCurrentBulkSource(e)&&scope is not null&&p is not null&&q is not null&&q.Mode==Bulk.Mode&&p.TextDescriptor is null&&p.SlugDescriptor is null&&e.Attribution is null&&e.DirectPdfV3 is null&&e.DirectPdf is null&&e.Filtered is null&&e.Homogeneous is null&&
            !BulkNeverRoutes.Contains(scope.Route,StringComparer.Ordinal)&&!BulkNeverHistoricalPrefixes.Any(x=>row.SourceId.StartsWith(x,StringComparison.Ordinal))&&
            e.TaskId==row.TaskId&&e.Provider==row.Provider&&row.Provider=="bank-zadach-pdf"&&e.SourceId==row.SourceId&&e.ExpectedRevision==row.ExpectedRevision&&e.ExpectedDigest==row.ExpectedDigest&&
            e.ObservedSourceId is {} observed&&Bulk.SourceId(observed)&&e.SourceRef=="https://bank-zadach.ru/task/"+observed&&e.MatchKind=="exact-reviewed-current-statement"&&e.ReviewStatus=="current-source-membership-only-reviewed"&&
            e.Reviewer=="TAS source observation agent"&&e.IndependentReviewer=="TAS independent public text reviewer"&&e.EvidencePageUrl==scope.Route&&e.Year is null&&e.SourceDate is null&&
            e.CaptureSha256==scope.RawSha&&e.CaptureFile=="captures/"+scope.RawSha+".json"&&p.WitnessSha256==scope.SelectionSha&&p.WitnessFile=="captures/"+scope.SelectionSha+".json"&&p.ObservationSha256==scope.ReceiptSha&&p.ObservationFile=="captures/"+scope.ReceiptSha+".json"&&q.SourcePdfSha256==scope.PdfSha&&q.SourcePdfFile=="pdfs/"+scope.PdfSha+".pdf"&&
            !p.HistoricalImportOriginVerified&&!p.PrivateContentReviewed&&ValidHash(p.StatementExactDigest)&&ValidHash(p.ReadingDigest)&&e.Checks is {Count:6}&&new[]{"identity","statement","figures","bankBadge","sourceCorpus","currentScope"}.All(k=>e.Checks.TryGetValue(k,out var v)&&v);
    }
    private static bool CurrentBulkMatches(Evidence e,Bulk.Selected x)=>e.TaskId==x.TaskId&&e.SourceId==x.HistoricalSourceId&&e.ExpectedRevision==x.ExpectedRevision&&e.ExpectedDigest==x.ExpectedContentDigest&&e.ObservedSourceId==x.SourceId&&e.SourceRef==x.SourceHref&&e.BankId==x.BankId&&e.RawLabel==x.RawLabel&&e.CurrentSource!.StatementExactDigest==x.Exact&&e.CurrentSource.ReadingDigest==x.Reading;
    private static async Task ValidateCurrentBulkAsync(string root,Entry row,Evidence e,byte[] raw,Dictionary<string,Bulk.Corpus> corpora,CancellationToken ct)
    {
        Need(CurrentBulkIdentity(e,row),"CURRENT_BULK_IDENTITY");var scope=FindBulk(e)!;var p=e.CurrentSource!;
        if(!corpora.TryGetValue(scope.Name,out var corpus))
        {
            var receipt=await Bytes(SafeFile(root,p.ObservationFile),64*1024,ct);var witness=await Bytes(SafeFile(root,p.WitnessFile),512*1024,ct);var pdf=await Bytes(SafeFile(root,p.BulkDescriptor!.SourcePdfFile),8*1024*1024,ct);
            try{corpus=Bulk.Parse(scope,raw,receipt,pdf,witness,ct);}catch(Exception ex) when(ex is FormatException or InvalidOperationException or KeyNotFoundException or ArgumentException or OverflowException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_CURRENT_BULK_CORPUS");}
            Need(corpora.Count<16,"CURRENT_BULK_BATCH");corpora.Add(scope.Name,corpus);
        }
        Need(corpus.Rows.TryGetValue(row.TaskId,out var x)&&CurrentBulkMatches(e,x),"CURRENT_BULK_ASSOCIATION");
    }
    private static void RequireCurrentBulkBatch(Evidence[] all,int entries,Dictionary<string,Bulk.Corpus> corpora)
    {
        Need(all.Length==entries&&all.All(IsCurrentBulkSource)&&entries<=Bulk.MaximumBatch,"CURRENT_BULK_BATCH");
        var items=new List<Bulk.Selected>();foreach(var e in all){var s=FindBulk(e);Need(s is not null&&corpora.TryGetValue(s.Name,out _),"CURRENT_BULK_BATCH");var c=corpora[s.Name];Need(c.Rows.TryGetValue(e.TaskId,out var x)&&CurrentBulkMatches(e,x),"CURRENT_BULK_ASSOCIATION");items.Add(x);}
        try{Bulk.RequireBatch(corpora.Values.ToArray(),items);}catch(FormatException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_CURRENT_BULK_BATCH");}
    }
    private static bool ValidBulkBlocks(JsonElement b)=>b.ValueKind==JsonValueKind.Array&&b.GetArrayLength()==1&&UniqueKeys(b)&&DescriptorTextBlock(b[0]);
    private static string CurrentBulkCorpusDigest(Bulk.ScopePin p)=>Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=BulkCorpusProvider,p.Name,p.Route,p.RawSha,p.ReceiptSha,p.PdfSha,p.SelectionSha,p.FingerprintSha,p.AuditSha,p.RawCount,p.SelectedCount,historicalImportOriginVerified=false,privateContentReviewed=false},Json));
    private static string CurrentBulkAliasDigest(Evidence e)=>Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=BulkAliasProvider,e.TaskId,e.Provider,e.SourceId,e.ObservedSourceId,e.SourceRef},Json));
    private static async Task RequireCurrentBulkReceiptAsync(PlatformDbContext db,Guid w,Evidence[] items,CancellationToken ct)
    {
        foreach(var group in items.GroupBy(x=>FindBulk(x)!.Name,StringComparer.Ordinal))
        {
            var s=FindBulk(group.First())!;var previous=await db.Database.SqlQuery<string>($"""
                SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={BulkCorpusProvider} AND snapshot_id={s.RawSha}
                """).SingleOrDefaultAsync(ct);Need(previous is null||previous==CurrentBulkCorpusDigest(s),"CURRENT_BULK_CORPUS_CONFLICT");
        }
        foreach(var e in items)
        {
            var relative="/task/"+e.ObservedSourceId;var slugAlias="slug:"+e.ObservedSourceId;var slugField=":"+slugAlias+":";var hrefField=":"+e.SourceRef+":";var oldField=":"+e.SourceId+":";var archived=e.SourceId[4..68];var archivedOrdinal=e.SourceId[69..];
            var alias=await db.Database.SqlQuery<string>($"""SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={BulkAliasProvider} AND snapshot_id={e.ObservedSourceId}""").SingleOrDefaultAsync(ct);
            Need(alias is null||alias==CurrentBulkAliasDigest(e),"CURRENT_BULK_ALIAS_CONFLICT");
            Need(!await db.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" r WHERE workspace_id={w} AND provider IN ('tas-bank-current-source-slug-identity-v1','tas-bank-original-occurrence-alias-v1',{BulkAliasProvider}) AND snapshot_id IN ({e.ObservedSourceId},{relative},{slugAlias},{e.SourceRef},{e.SourceId}) AND (provider<>{BulkAliasProvider} OR snapshot_id<>{e.ObservedSourceId} OR manifest_digest<>{CurrentBulkAliasDigest(e)})) AS "Value"
                """).SingleAsync(ct),"CURRENT_BULK_ALIAS_CONFLICT");
            Need(!await db.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" r WHERE workspace_id={w} AND provider IN ({EvidenceReceiptProvider},{FilteredEvidenceReceiptProvider},{HomogeneousEvidenceReceiptProvider}) AND split_part(snapshot_id,':',1)<>{e.TaskId.ToString("D")} AND (split_part(snapshot_id,':',4) IN ({e.ObservedSourceId},{relative},{slugAlias},{e.SourceId}) OR strpos(snapshot_id,{slugField})>0 OR strpos(snapshot_id,{hrefField})>0 OR strpos(snapshot_id,{oldField})>0 OR (provider={HomogeneousEvidenceReceiptProvider} AND split_part(snapshot_id,':',4)={archived} AND split_part(snapshot_id,':',5)={archivedOrdinal}))) AS "Value"
                """).SingleAsync(ct),"CURRENT_BULK_ALIAS_CONFLICT");
        }
    }
    private static async Task InsertCurrentBulkReceiptAsync(PlatformDbContext db,Guid w,Evidence[] items,CancellationToken ct)
    {
        foreach(var group in items.GroupBy(x=>FindBulk(x)!.Name,StringComparer.Ordinal))
        {
            var s=FindBulk(group.First())!;await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{BulkCorpusProvider},{s.RawSha},{CurrentBulkCorpusDigest(s)},{DateTimeOffset.UtcNow}) ON CONFLICT DO NOTHING""",ct);
        }
        foreach(var e in items)await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{BulkAliasProvider},{e.ObservedSourceId},{CurrentBulkAliasDigest(e)},{DateTimeOffset.UtcNow}) ON CONFLICT DO NOTHING""",ct);
    }
    private static async Task RequireCurrentBulkMembershipAsync(PlatformDbContext db,Guid w,Guid id,int rev,Evidence evidence,CancellationToken ct)
    {
        var scope=FindBulk(evidence);Need(scope is not null,"CURRENT_BULK_REVIEWED_CORPUS");
        var p=evidence.CurrentSource!;var href=evidence.SourceRef;var observed=evidence.ObservedSourceId;var relative="/task/"+observed;var slugAlias="slug:"+observed;var oldSource=evidence.SourceId;
        // Exact current statement fingerprint, never expose private fields.
        var content=await db.Database.SqlQuery<string>($"""
            SELECT r.statement::text AS "Value" FROM platform."PracticeTaskRevisions" r
             JOIN platform."PracticeTaskAnswers" a USING(workspace_id,task_id,revision)
             WHERE r.workspace_id={w} AND r.task_id={id} AND r.revision={rev}
              AND r.source_url={scope.Route} AND r.exam={PracticeMathBlueprint.ProfileExam} AND r.subject={PracticeMathBlueprint.Subject} AND r.number={scope.Number} AND r.topic={scope.Topic} AND r.subtopic={scope.Subtopic}
              AND r.stimulus_id IS NULL AND r.stimulus_position IS NULL AND r.family_id IS NULL
              AND r.answer_kind='exact' AND r.choices IS NULL AND r.answer_spec IS NULL AND a.answer->>'kind'='exact'
              AND jsonb_typeof(a.answer->'accepted')='array' AND jsonb_array_length(CASE WHEN jsonb_typeof(a.answer->'accepted')='array' THEN a.answer->'accepted' ELSE '[]'::jsonb END)>0
              AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(a.answer->'accepted')='array' THEN a.answer->'accepted' ELSE '[]'::jsonb END) v WHERE jsonb_typeof(v)<>'string')
              AND NOT EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(a.answer)='object' THEN a.answer ELSE jsonb_build_object() END) k WHERE k NOT IN ('kind','accepted','choices','spec','acceptedTables'))
              AND NULLIF(a.answer->'choices','null'::jsonb) IS NULL AND NULLIF(a.answer->'spec','null'::jsonb) IS NULL
              AND NULLIF(a.answer->'acceptedTables','null'::jsonb) IS NULL
              AND jsonb_typeof(a.solutions)='array' AND jsonb_array_length(CASE WHEN jsonb_typeof(a.solutions)='array' THEN a.solutions ELSE '[]'::jsonb END)>0
              AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(a.solutions)='array' THEN a.solutions ELSE '[]'::jsonb END) s WHERE jsonb_typeof(s)<>'object'
                OR jsonb_typeof(s->'blocks') IS DISTINCT FROM 'array' OR jsonb_array_length(CASE WHEN jsonb_typeof(s->'blocks')='array' THEN s->'blocks' ELSE '[]'::jsonb END)=0
                OR NULLIF(s->'title','null'::jsonb) IS NOT NULL AND jsonb_typeof(s->'title')<>'string'
                OR EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(s)='object' THEN s ELSE jsonb_build_object() END) k WHERE k NOT IN ('title','blocks'))
                OR EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s->'blocks')='array' THEN s->'blocks' ELSE '[]'::jsonb END) b WHERE
                   jsonb_typeof(b)<>'object' OR coalesce(b->>'type','') NOT IN ('text','math')
                   OR NULLIF(b->'assetId','null'::jsonb) IS NOT NULL OR NULLIF(b->'alt','null'::jsonb) IS NOT NULL
                   OR (b->>'type'='text' AND jsonb_typeof(b->'text') IS DISTINCT FROM 'string')
                   OR (b->>'type'='math' AND jsonb_typeof(b->'latex') IS DISTINCT FROM 'string')
                   OR EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(b)='object' THEN b ELSE jsonb_build_object() END) k WHERE k NOT IN ('type','text','latex','assetId','display','alt'))))
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskAssets" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision))
              AND (SELECT count(*) FROM platform."PracticeTaskClassifications" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision))=1
              AND EXISTS(SELECT FROM platform."PracticeTaskClassifications" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision)
                 AND (x.exam,x.subject,x.number,x.topic,x.subtopic)=(r.exam,r.subject,r.number,r.topic,r.subtopic))
              AND (NOT EXISTS(SELECT FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" s
                 ON (t.workspace_id,t.id,t.latest_revision)=(s.workspace_id,s.task_id,s.revision)
                 WHERE t.workspace_id={w} AND t.id<>{id} AND s.statement=r.statement))
              AND NOT EXISTS(SELECT FROM platform."PracticeTasks" t WHERE t.workspace_id={w} AND t.id<>{id} AND t.source_id IN ({href},{observed},{relative},{slugAlias},{oldSource}))
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskRevisions" s WHERE s.workspace_id={w} AND s.task_id<>{id} AND s.source_url IN ({href},{relative},{observed},{slugAlias},{oldSource}))
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskBanks" b WHERE b.workspace_id={w} AND b.task_id<>{id} AND b.source_ref IN ({href},{relative},{observed},{slugAlias},{oldSource}))
            """).SingleOrDefaultAsync(ct);
        Need(content is not null,"CURRENT_BULK_CURRENT_SCOPE");
        using var doc=JsonDocument.Parse(content);var statement=doc.RootElement;
        var fp=PracticeAliasFingerprintV1.Statement(statement);
        Need(ValidBulkBlocks(statement)&&fp.StatementExactDigest==p.StatementExactDigest&&fp.ReadingCandidateDigest==p.ReadingDigest,"CURRENT_BULK_CURRENT_STATEMENT");
    }

    private sealed record CurrentBulkPublicRow(Guid TaskId,string Statement);
    internal static async Task RequireCurrentBulkUniqueAsync(PlatformDbContext db,Guid w,IEnumerable<Evidence> evidence,CancellationToken ct)
    {
        var selected=evidence.Where(IsCurrentBulkSource).ToArray();if(selected.Length==0)return;Need(selected.All(x=>FindBulk(x) is not null),"CURRENT_BULK_FULL_SELECTION");
        var exact=new Dictionary<string,Guid>(StringComparer.Ordinal);var reading=new Dictionary<string,Guid>(StringComparer.Ordinal);foreach(var x in selected)Need(exact.TryAdd(x.CurrentSource!.StatementExactDigest,x.TaskId)&&reading.TryAdd(x.CurrentSource!.ReadingDigest,x.TaskId),"CURRENT_BULK_AMBIGUOUS_CURRENT");
        var rows=db.Database.SqlQuery<CurrentBulkPublicRow>($"""
            SELECT t.id AS "TaskId", CASE WHEN octet_length(r.statement::text)<=16384 THEN r.statement::text ELSE 'null' END AS "Statement"
            FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r
             ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
            WHERE t.workspace_id={w} AND jsonb_typeof(r.statement)='array'
             AND jsonb_array_length(CASE WHEN jsonb_typeof(r.statement)='array' THEN r.statement ELSE '[]'::jsonb END)>0
             AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.statement)='array' THEN r.statement ELSE '[]'::jsonb END) b WHERE b->>'type' IS DISTINCT FROM 'text')
            LIMIT 25001
            """).AsAsyncEnumerable();
        var valid=new HashSet<Guid>();int n=0;long bytes=0;
        await foreach(var row in rows.WithCancellation(ct))
        {
            bytes+=Encoding.UTF8.GetByteCount(row.Statement);Need(++n<=25000&&bytes<=64L*1024*1024&&row.Statement!="null","CURRENT_BULK_UNIQUE_SCOPE");PracticeAliasFingerprintV1.StatementResult fp;try{using var doc=JsonDocument.Parse(row.Statement);fp=PracticeAliasFingerprintV1.Statement(doc.RootElement);}catch(FormatException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_CURRENT_BULK_UNIQUE_SCOPE");}
            var x=exact.TryGetValue(fp.StatementExactDigest,out var exactId);var y=reading.TryGetValue(fp.ReadingCandidateDigest,out var readingId);Need((!x||exactId==row.TaskId)&&(!y||readingId==row.TaskId),"CURRENT_BULK_AMBIGUOUS_CURRENT");if(x&&y)valid.Add(row.TaskId);
        }
        Need(valid.Count==selected.Length,"CURRENT_BULK_CURRENT_STATEMENT");
    }
}
