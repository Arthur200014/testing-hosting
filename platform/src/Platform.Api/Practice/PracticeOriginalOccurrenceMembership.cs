using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
using Original=TestingHosting.Platform.Practice.PracticeReviewedOriginalOccurrence;
namespace TestingHosting.Platform.Practice;
internal static partial class PracticeBankMetadataBackfill
{
    private const string OriginalOccurrenceType=Original.Mode,OriginalOccurrenceCorpusProvider="tas-bank-original-occurrence-corpus-v1",OriginalOccurrenceAliasProvider="tas-bank-original-occurrence-alias-v1";
    internal sealed record OriginalOccurrenceProof(string Mode,string Scope,string SourcePdfFile,string SourcePdfSha256,int PdfOrdinal,string ReceiptFile,string ReceiptSha256,string ReviewFile,string ReviewSha256,string SelectionFile,string SelectionSha256,string CurrentStatementExactDigest,string CurrentReadingDigest,[property:JsonRequired] bool HistoricalPdfOccurrenceVerified,[property:JsonRequired] bool SourceHrefHistoricalIdentityVerified,[property:JsonRequired] bool CurrentContentEqualityVerified,[property:JsonRequired] bool PrivateContentReviewed);
    // Distinct immutable new source-original scope registry; earlier rejected
    // and current-source-only modes are not accepted here. No caller pins.
    private static readonly Original.Pin[] OriginalOccurrenceScopes=[
        new("circle", "https://bank-zadach.ru/tasks/2ddfd347-949b-4b80-ba59-2b33777efe14", 10, "Текстовые задачи", "Движение по окружности", "0dd29919ad231ec21c553860713fcff142e9450bf5214bd90f69e82ffede0374", "75f664e8dd1a8cbc2687b0018eb2d9b3c1284a14cb97886e86a2a13aaf965e33", "691d645f898b5b69c19480de5727e3cd1c3cfea53562a1a80b54c23a0c934774", "ac783cc8ffdff925c96dfc368b8dc5b557d197971ee8b2eda382289b465a30e0", "25b64e270c5e08ff244eece64b1fb0a1b2fa11be0814f14ac991336dece2795a", "04f1cc3a6bc661e00e0c284a7adeb1ff9880476da6486adf1e5ba324c9160471", "4dfa1b557a5bd76e4a6515e944d36f23b8ec1b74b7e1e53e0a70918dea51a426", 5, 5, 5, 3, 3658, 1151, 111050, 11745, 9441, "rechecked-original-v1"),
        new("exp", "https://bank-zadach.ru/tasks/d1cc397c-22eb-4dae-aee0-6f40e65168a0", 12, "Исследование функций", "Показательная функция", "37c94b9328dd829113817702e905f86ba4b0193609177b4a1394caf6d039e42b", "ae7caed056560f7505de1294daf8cb2e7297af43ebffc21c1ae559c2448ede86", "9df0c81397ac69b381d31eeeac4a1ead622d77f30d41ecd47849047b32ca3247", "05d0e52d9ee6a8d00a62c96839330ab5a17bc70fc10e563356cde1c6807fe347", "ebddf2086c1925de515d4309b5d102c8c0356b6fa075723a50cd7963a43259fd", "04f1cc3a6bc661e00e0c284a7adeb1ff9880476da6486adf1e5ba324c9160471", "4dfa1b557a5bd76e4a6515e944d36f23b8ec1b74b7e1e53e0a70918dea51a426", 16, 15, 14, 1, 4649, 1163, 227562, 22772, 95484, "historical-original-pdf-v1"),
        new("trig", "https://bank-zadach.ru/tasks/8431ba4d-04b0-43ea-b648-95ad62510c62", 12, "Исследование функций", "Тригонометрическая функция", "f6c063310dedc7b13430cb897395270d55a45873c7f842c40bb41142b91665be", "8de741a993dad5886dbacee396aad67b25d280c9c6d9b7641e66ef1690bf6ce5", "51e53a16da507f0f69b04a0fafcafacbf1766d0aeadc7dbb671e74106acc42d4", "05d0e52d9ee6a8d00a62c96839330ab5a17bc70fc10e563356cde1c6807fe347", "ce40a37eb0d24617792af335391160d150b1755046b7d79a8f8a8bf3aaf7dfb1", "04f1cc3a6bc661e00e0c284a7adeb1ff9880476da6486adf1e5ba324c9160471", "4dfa1b557a5bd76e4a6515e944d36f23b8ec1b74b7e1e53e0a70918dea51a426", 16, 15, 15, 4, 5742, 1173, 220887, 22772, 148131, "historical-original-pdf-v1"),
        new("log", "https://bank-zadach.ru/tasks/6a5aea3f-4990-4d40-9d44-1c66aaef5332", 12, "Исследование функций", "Логарифмическая функция", "1959facf8c2d30b0f9df8dc5ba4c0fa810f34d22121266572e2b2658ba537731", "cb3418bb51474cd0c5668995d54a6f60cbafbbbf275335cff7196317c0550eac", "331d40db615293d3b7a62ed08915d63c86afa9878289b3f4f20610cc0c9d83ef", "b639985317ab0c254f702646085b7a497920bdecac7d6adb50e27b102f48aa42", "4e234aad50e9fd38c07ada5c6d82e0e0ff21e6c96a1a1648909e72f51a2389e2", "04f1cc3a6bc661e00e0c284a7adeb1ff9880476da6486adf1e5ba324c9160471", "4dfa1b557a5bd76e4a6515e944d36f23b8ec1b74b7e1e53e0a70918dea51a426", 26, 22, 22, 15, 7403, 1167, 368564, 194532, 86561, "historical-original-pdf-v1")];
    internal static bool IsOriginalOccurrence(Evidence e)=>e.Type==OriginalOccurrenceType;
    private static Original.Pin? FindOriginalOccurrence(Evidence e)=>OriginalOccurrenceScopes.SingleOrDefault(x=>x.Name==e.OriginalOccurrence?.Scope);
    internal static bool OriginalOccurrenceIdentity(Evidence e,Entry row)
    {
        var p=e.OriginalOccurrence;var scope=FindOriginalOccurrence(e);
        return IsOriginalOccurrence(e)&&p is not null&&scope is not null&&p.Mode==Original.Mode&&e.CurrentSource is null&&e.Attribution is null&&e.DirectPdfV3 is null&&e.DirectPdf is null&&e.Filtered is null&&e.Homogeneous is null&&
            !BulkNeverRoutes.Contains(scope.Route,StringComparer.Ordinal)&&!BulkNeverHistoricalPrefixes.Any(x=>row.SourceId.StartsWith(x,StringComparison.Ordinal))&&
            e.TaskId==row.TaskId&&e.Provider==row.Provider&&row.Provider=="bank-zadach-pdf"&&e.SourceId==row.SourceId&&e.ExpectedRevision==row.ExpectedRevision&&e.ExpectedDigest==row.ExpectedDigest&&
            p.PdfOrdinal>=1&&p.PdfOrdinal<=scope.PdfCount&&row.SourceId=="pdf:"+scope.PdfSha+":"+p.PdfOrdinal.ToString(CultureInfo.InvariantCulture)&&e.ObservedSourceId is {} observed&&observed.Length is >=3 and <=160&&!Guid.TryParse(observed,out _)&&Regex.IsMatch(observed,@"\A[a-z0-9]+(?:-[a-z0-9]+)+\z",RegexOptions.CultureInvariant)&&e.SourceRef=="https://bank-zadach.ru/task/"+observed&&
            e.MatchKind=="reviewed-exact-original-pdf-occurrence-metadata-only"&&e.ReviewStatus=="reviewed-original-pdf-occurrence-metadata-only"&&e.Reviewer=="TAS source observation agent"&&e.IndependentReviewer=="TAS independent original PDF occurrence reviewer"&&e.EvidencePageUrl==scope.Route&&e.Year is null&&e.SourceDate is null&&
            e.CaptureSha256==scope.RawSha&&e.CaptureFile=="captures/"+scope.RawSha+".json"&&p.SourcePdfSha256==scope.PdfSha&&p.SourcePdfFile=="pdfs/"+scope.PdfSha+".pdf"&&p.ReceiptSha256==scope.ReceiptSha&&p.ReceiptFile=="captures/"+scope.ReceiptSha+".json"&&p.ReviewSha256==scope.ReviewSha&&p.ReviewFile=="captures/"+scope.ReviewSha+".json"&&p.SelectionSha256==scope.SelectionSha&&p.SelectionFile=="captures/"+scope.SelectionSha+".json"&&
            p.HistoricalPdfOccurrenceVerified&&!p.SourceHrefHistoricalIdentityVerified&&!p.CurrentContentEqualityVerified&&!p.PrivateContentReviewed&&ValidHash(p.CurrentStatementExactDigest)&&ValidHash(p.CurrentReadingDigest)&&e.Checks is {Count:6}&&new[]{"identity","originalPdfOccurrence","bankBadge","sourceCorpus","currentScope","currentCas"}.All(k=>e.Checks.TryGetValue(k,out var v)&&v);
    }
    private static bool OriginalOccurrenceMatches(Evidence e,Original.Item x)=>e.TaskId==x.TaskId&&e.SourceId==x.SourceId&&e.ExpectedRevision==x.Revision&&e.ExpectedDigest==x.Digest&&e.SourceRef==x.Href&&e.ObservedSourceId==x.Href["https://bank-zadach.ru/task/".Length..]&&e.BankId==x.Bank&&e.RawLabel==x.Label&&e.OriginalOccurrence!.PdfOrdinal==x.PdfOrdinal&&e.OriginalOccurrence.CurrentStatementExactDigest==x.Exact&&e.OriginalOccurrence.CurrentReadingDigest==x.Reading;
    private static async Task ValidateOriginalOccurrenceAsync(string root,Entry row,Evidence e,byte[] raw,Dictionary<string,Original.Corpus> corpora,CancellationToken ct)
    {
        Need(OriginalOccurrenceIdentity(e,row),"ORIGINAL_OCCURRENCE_IDENTITY");var scope=FindOriginalOccurrence(e)!;var p=e.OriginalOccurrence!;
        if(!corpora.TryGetValue(scope.Name,out var corpus))
        {
            var receipt=await Bytes(SafeFile(root,p.ReceiptFile),64*1024,ct);var review=await Bytes(SafeFile(root,p.ReviewFile),4*1024*1024,ct);var selection=await Bytes(SafeFile(root,p.SelectionFile),4*1024*1024,ct);var pdf=await Bytes(SafeFile(root,p.SourcePdfFile),8*1024*1024,ct);
            try{corpus=Original.Parse(scope,raw,receipt,pdf,review,selection,ct);}catch(Exception ex) when(ex is FormatException or InvalidOperationException or KeyNotFoundException or ArgumentException or OverflowException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ORIGINAL_OCCURRENCE_CORPUS");}
            Need(corpora.Count<16,"ORIGINAL_OCCURRENCE_BATCH");corpora.Add(scope.Name,corpus);
        }
        Need(corpus.Rows.TryGetValue(row.TaskId,out var x)&&OriginalOccurrenceMatches(e,x),"ORIGINAL_OCCURRENCE_ASSOCIATION");
    }
    private static void RequireOriginalOccurrenceBatch(Evidence[] all,int entries,Dictionary<string,Original.Corpus> corpora)
    {
        Need(all.Length==entries&&all.All(IsOriginalOccurrence)&&entries<=Original.MaximumBatch,"ORIGINAL_OCCURRENCE_BATCH");var items=new List<Original.Item>();
        foreach(var e in all){var s=FindOriginalOccurrence(e);Need(s is not null&&corpora.TryGetValue(s.Name,out _),"ORIGINAL_OCCURRENCE_BATCH");var c=corpora[s.Name];Need(c.Rows.TryGetValue(e.TaskId,out var x)&&OriginalOccurrenceMatches(e,x),"ORIGINAL_OCCURRENCE_ASSOCIATION");items.Add(x);}
        try{Original.RequireBatch(corpora.Values.ToArray(),items);}catch(FormatException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ORIGINAL_OCCURRENCE_BATCH");}
    }
    private static bool ValidOriginalOccurrenceBlocks(JsonElement b)=>b.ValueKind==JsonValueKind.Array&&b.GetArrayLength()>0&&UniqueKeys(b)&&b.EnumerateArray().All(x=>x.ValueKind==JsonValueKind.Object&&x.TryGetProperty("type",out var t)&&t.ValueKind==JsonValueKind.String&&t.GetString() is "text" or "math");
    private static string OriginalOccurrenceCorpusDigest(Original.Pin p)=>Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=OriginalOccurrenceCorpusProvider,p.Name,p.Route,p.RawSha,p.ReceiptSha,p.PdfSha,p.ReviewSha,p.SelectionSha,p.FingerprintSha,p.AuditSha,p.SourceCount,p.PdfCount,p.CurrentHistoricalCount,p.SelectedCount,historicalPdfOccurrenceVerified=true,sourceHrefHistoricalIdentityVerified=false,currentContentEqualityVerified=false,privateContentReviewed=false},Json));
    private static string OriginalOccurrenceAliasDigest(Evidence e)=>Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=OriginalOccurrenceAliasProvider,e.TaskId,e.Provider,e.SourceId,e.ObservedSourceId,e.SourceRef},Json));
    private static async Task RequireOriginalOccurrenceReceiptAsync(PlatformDbContext db,Guid w,Evidence[] items,CancellationToken ct)
    {
        foreach(var group in items.GroupBy(x=>FindOriginalOccurrence(x)!.Name,StringComparer.Ordinal))
        {
            var s=FindOriginalOccurrence(group.First())!;var prefix="pdf:"+s.PdfSha+":";
            var originals=await db.Database.SqlQuery<string>($"""
                SELECT t.source_id AS "Value" FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r
                ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
                WHERE t.workspace_id={w} AND t.provider='bank-zadach-pdf' AND left(t.source_id,length({prefix}))={prefix}
                LIMIT {s.PdfCount+1}
                """).ToArrayAsync(ct);
            Need(originals.Length==s.CurrentHistoricalCount&&originals.Distinct(StringComparer.Ordinal).Count()==originals.Length&&originals.All(id=>id.StartsWith(prefix,StringComparison.Ordinal)&&int.TryParse(id[prefix.Length..],NumberStyles.None,CultureInfo.InvariantCulture,out var ordinal)&&ordinal>=1&&ordinal<=s.PdfCount&&id==prefix+ordinal.ToString(CultureInfo.InvariantCulture)),"ORIGINAL_OCCURRENCE_ORIGINAL_CATALOG_COUNT");
            Need(!await db.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
                WHERE t.workspace_id={w} AND t.provider='bank-zadach-pdf' AND left(t.source_id,length({prefix}))={prefix} AND (r.source_url IS DISTINCT FROM {s.Route} OR r.exam<>{PracticeMathBlueprint.ProfileExam} OR r.subject<>{PracticeMathBlueprint.Subject} OR r.number<>{s.Number} OR r.topic<>{s.Topic} OR r.subtopic<>{s.Subtopic})) AS "Value"
                """).SingleAsync(ct),"ORIGINAL_OCCURRENCE_ORIGINAL_CATALOG_SCOPE");
            var previous=await db.Database.SqlQuery<string>($"""SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={OriginalOccurrenceCorpusProvider} AND snapshot_id={s.PdfSha}""").SingleOrDefaultAsync(ct);Need(previous is null||previous==OriginalOccurrenceCorpusDigest(s),"ORIGINAL_OCCURRENCE_CORPUS_CONFLICT");
        }
        foreach(var e in items)
        {
            var relative="/task/"+e.ObservedSourceId;var slugAlias="slug:"+e.ObservedSourceId;var slugField=":"+slugAlias+":";var hrefField=":"+e.SourceRef+":";var oldField=":"+e.SourceId+":";var archived=e.SourceId[4..68];var archivedOrdinal=e.SourceId[69..];
            var alias=await db.Database.SqlQuery<string>($"""SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={OriginalOccurrenceAliasProvider} AND snapshot_id={e.ObservedSourceId}""").SingleOrDefaultAsync(ct);Need(alias is null||alias==OriginalOccurrenceAliasDigest(e),"ORIGINAL_OCCURRENCE_ALIAS_CONFLICT");
            Need(!await db.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" r WHERE workspace_id={w} AND provider IN ('tas-bank-current-source-bulk-identity-v1','tas-bank-current-source-slug-identity-v1',{OriginalOccurrenceAliasProvider}) AND snapshot_id IN ({e.ObservedSourceId},{relative},{slugAlias},{e.SourceRef},{e.SourceId}) AND (provider<>{OriginalOccurrenceAliasProvider} OR snapshot_id<>{e.ObservedSourceId} OR manifest_digest<>{OriginalOccurrenceAliasDigest(e)})) AS "Value"
                """).SingleAsync(ct),"ORIGINAL_OCCURRENCE_ALIAS_CONFLICT");
            Need(!await db.Database.SqlQuery<bool>($"""
                SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" r WHERE workspace_id={w} AND provider IN ({EvidenceReceiptProvider},{FilteredEvidenceReceiptProvider},{HomogeneousEvidenceReceiptProvider}) AND split_part(snapshot_id,':',1)<>{e.TaskId.ToString("D")} AND (split_part(snapshot_id,':',4) IN ({e.ObservedSourceId},{relative},{slugAlias},{e.SourceId}) OR strpos(snapshot_id,{slugField})>0 OR strpos(snapshot_id,{hrefField})>0 OR strpos(snapshot_id,{oldField})>0 OR (provider={HomogeneousEvidenceReceiptProvider} AND split_part(snapshot_id,':',4)={archived} AND split_part(snapshot_id,':',5)={archivedOrdinal}))) AS "Value"
                """).SingleAsync(ct),"ORIGINAL_OCCURRENCE_ALIAS_CONFLICT");
        }
    }
    private static async Task InsertOriginalOccurrenceReceiptAsync(PlatformDbContext db,Guid w,Evidence[] items,CancellationToken ct)
    {
        foreach(var group in items.GroupBy(x=>FindOriginalOccurrence(x)!.Name,StringComparer.Ordinal)){var s=FindOriginalOccurrence(group.First())!;await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{OriginalOccurrenceCorpusProvider},{s.PdfSha},{OriginalOccurrenceCorpusDigest(s)},{DateTimeOffset.UtcNow}) ON CONFLICT DO NOTHING""",ct);}
        foreach(var e in items)await db.Database.ExecuteSqlInterpolatedAsync($"""INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at) VALUES({w},{OriginalOccurrenceAliasProvider},{e.ObservedSourceId},{OriginalOccurrenceAliasDigest(e)},{DateTimeOffset.UtcNow}) ON CONFLICT DO NOTHING""",ct);
    }
    private static async Task RequireOriginalOccurrenceMembershipAsync(PlatformDbContext db,Guid w,Guid id,int rev,Evidence evidence,CancellationToken ct)
    {
        var scope=FindOriginalOccurrence(evidence);Need(scope is not null,"ORIGINAL_OCCURRENCE_REVIEWED_CORPUS");
        var p=evidence.OriginalOccurrence!;var href=evidence.SourceRef;var observed=evidence.ObservedSourceId;var relative="/task/"+observed;var slugAlias="slug:"+observed;var oldSource=evidence.SourceId;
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
        Need(content is not null,"ORIGINAL_OCCURRENCE_CURRENT_SCOPE");
        using var doc=JsonDocument.Parse(content);var statement=doc.RootElement;
        var fp=PracticeAliasFingerprintV1.Statement(statement);
        Need(ValidOriginalOccurrenceBlocks(statement)&&fp.StatementExactDigest==p.CurrentStatementExactDigest&&fp.ReadingCandidateDigest==p.CurrentReadingDigest,"ORIGINAL_OCCURRENCE_CURRENT_STATEMENT");
    }

    private sealed record OriginalOccurrencePublicRow(Guid TaskId,string Statement);
    internal static async Task RequireOriginalOccurrenceUniqueAsync(PlatformDbContext db,Guid w,IEnumerable<Evidence> evidence,CancellationToken ct)
    {
        var selected=evidence.Where(IsOriginalOccurrence).ToArray();if(selected.Length==0)return;Need(selected.All(x=>FindOriginalOccurrence(x) is not null),"ORIGINAL_OCCURRENCE_FULL_SELECTION");
        var exact=new Dictionary<string,Guid>(StringComparer.Ordinal);var reading=new Dictionary<string,Guid>(StringComparer.Ordinal);foreach(var x in selected)Need(exact.TryAdd(x.OriginalOccurrence!.CurrentStatementExactDigest,x.TaskId)&&reading.TryAdd(x.OriginalOccurrence!.CurrentReadingDigest,x.TaskId),"ORIGINAL_OCCURRENCE_AMBIGUOUS_CURRENT");
        var rows=db.Database.SqlQuery<OriginalOccurrencePublicRow>($"""
            SELECT t.id AS "TaskId", CASE WHEN octet_length(r.statement::text)<=16384 THEN r.statement::text ELSE 'null' END AS "Statement"
            FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r
             ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
            WHERE t.workspace_id={w} AND jsonb_typeof(r.statement)='array'
             AND jsonb_array_length(CASE WHEN jsonb_typeof(r.statement)='array' THEN r.statement ELSE '[]'::jsonb END)>0
             AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.statement)='array' THEN r.statement ELSE '[]'::jsonb END) b WHERE coalesce(b->>'type','') NOT IN ('text','math'))
            LIMIT 25001
            """).AsAsyncEnumerable();
        var valid=new HashSet<Guid>();int n=0;long bytes=0;
        await foreach(var row in rows.WithCancellation(ct))
        {
            bytes+=Encoding.UTF8.GetByteCount(row.Statement);Need(++n<=25000&&bytes<=64L*1024*1024&&row.Statement!="null","ORIGINAL_OCCURRENCE_UNIQUE_SCOPE");PracticeAliasFingerprintV1.StatementResult fp;try{using var doc=JsonDocument.Parse(row.Statement);fp=PracticeAliasFingerprintV1.Statement(doc.RootElement);}catch(FormatException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ORIGINAL_OCCURRENCE_UNIQUE_SCOPE");}
            var x=exact.TryGetValue(fp.StatementExactDigest,out var exactId);var y=reading.TryGetValue(fp.ReadingCandidateDigest,out var readingId);Need((!x||exactId==row.TaskId)&&(!y||readingId==row.TaskId),"ORIGINAL_OCCURRENCE_AMBIGUOUS_CURRENT");if(x&&y)valid.Add(row.TaskId);
        }
        Need(valid.Count==selected.Length,"ORIGINAL_OCCURRENCE_CURRENT_STATEMENT");
    }
}
