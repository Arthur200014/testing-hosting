using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    private sealed record ReviewedNativePublicRow(Guid TaskId,string Statement);
    // Shared for approved native prose/math source proof adapters only. Text
    // adjacent blocks may share a reading digest, so scan all latest workspace
    // public text/math statements, across subjects and exam numbers. No private
    // fields are selected. Caller holds the common catalogue advisory lock.
    internal static async Task RequireReviewedNativeUniqueAsync(PlatformDbContext db,Guid w,IEnumerable<Evidence> evidence,CancellationToken ct)
    {
        var selected=evidence.Where(x=>IsProfileNative(x)||IsFormulaProseSource(x)||IsReviewedDescriptor(x)||IsReviewedDescriptorV2(x)).ToArray();if(selected.Length==0)return;
        bool profile=IsProfileNative(selected[0]),descriptor=IsReviewedDescriptor(selected[0]),descriptorV2=IsReviewedDescriptorV2(selected[0]);Need(selected.All(x=>profile?IsProfileNative(x):descriptor?IsReviewedDescriptor(x):descriptorV2?IsReviewedDescriptorV2(x):IsFormulaProseSource(x)),"MIXED_PROOF_TYPES");
        var prefix=profile?"ATTRIBUTION_PROFILE_NATIVE_":descriptor?"ATTRIBUTION_DESCRIPTOR_":descriptorV2?"ATTRIBUTION_DESCRIPTOR_V2_":"ATTRIBUTION_FORMULA_PROSE_";
        var exact=new Dictionary<string,Guid>(StringComparer.Ordinal);var reading=new Dictionary<string,Guid>(StringComparer.Ordinal);
        foreach(var item in selected)Need(exact.TryAdd(item.Attribution!.StatementExactDigest,item.TaskId)&&reading.TryAdd(profile?item.Attribution!.ProfileNativeSelection!.ReadingCandidateDigest:(descriptor||descriptorV2)?item.Attribution!.ReviewedDescriptorSelection!.ReadingCandidateDigest:item.Attribution!.FormulaProseSelection!.ReadingCandidateDigest,item.TaskId),prefix+"AMBIGUOUS_CURRENT");
        var rows=db.Database.SqlQuery<ReviewedNativePublicRow>($"""
            SELECT t.id AS "TaskId", CASE WHEN octet_length(r.statement::text)<=16384 THEN r.statement::text ELSE 'null' END AS "Statement"
            FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r
             ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
            WHERE t.workspace_id={w} AND jsonb_typeof(r.statement)='array'
             AND jsonb_array_length(CASE WHEN jsonb_typeof(r.statement)='array' THEN r.statement ELSE '[]'::jsonb END)>0
             AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.statement)='array' THEN r.statement ELSE '[]'::jsonb END) b
               WHERE coalesce(b->>'type','') NOT IN ('text','math'))
             AND (SELECT count(*) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.statement)='array' THEN r.statement ELSE '[]'::jsonb END) b WHERE b->>'type'='math')<=1
            LIMIT 25001
            """).AsAsyncEnumerable();
        var valid=new HashSet<Guid>();int n=0;long bytes=0;
        await foreach(var row in rows.WithCancellation(ct))
        {
            bytes+=Encoding.UTF8.GetByteCount(row.Statement);
            Need(++n<=25000&&bytes<=64L*1024*1024&&row.Statement!="null",prefix+"UNIQUE_SCOPE");
            PracticeAliasFingerprintV1.StatementResult fp;try{using var doc=JsonDocument.Parse(row.Statement);fp=PracticeAliasFingerprintV1.Statement(doc.RootElement);}
            catch(FormatException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_"+prefix+"UNIQUE_SCOPE");}
            var x=exact.TryGetValue(fp.StatementExactDigest,out var exactId);var y=reading.TryGetValue(fp.ReadingCandidateDigest,out var readingId);
            Need((!x||exactId==row.TaskId)&&(!y||readingId==row.TaskId),prefix+"AMBIGUOUS_CURRENT");if(x&&y)valid.Add(row.TaskId);
        }
        Need(valid.Count==selected.Length,prefix+"CURRENT_STATEMENT");
    }
}
