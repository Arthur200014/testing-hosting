using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    private sealed record ReviewedTextPublicRow(Guid TaskId,string Statement);
    internal static async Task RequireReviewedTextUniqueAsync(PlatformDbContext db,Guid w,IEnumerable<Evidence> evidence,CancellationToken ct)
    {
        var selected=evidence.Where(x=>IsMixedInlineSource(x)||IsNumberedTextSource(x)||IsCompactNonfigureSource(x)||IsConstructTextSource(x)||IsComparisonFreshSource(x)||IsOfferFreshSource(x)).ToArray();if(selected.Length==0)return;
        var mode=selected[0].Attribution!.CorpusMode;Need(selected.All(x=>x.Attribution!.CorpusMode==mode),"MIXED_PROOF_TYPES");
        var prefix=mode switch
        {
            AttributionMixedInline=>"ATTRIBUTION_MIXED_INLINE_",AttributionNumberedText=>"ATTRIBUTION_NUMBERED_TEXT_",
            AttributionCompactNonfigure=>"ATTRIBUTION_COMPACT_NONFIGURE_",AttributionConstructText=>"ATTRIBUTION_CONSTRUCT_TEXT_",
            AttributionComparisonFresh=>"ATTRIBUTION_COMPARISON_FRESH_",AttributionOfferFresh=>"ATTRIBUTION_OFFER_",
            _=>throw new PracticeImportRejected("PRACTICE_BANK_METADATA_MIXED_PROOF_TYPES")
        };
        var exact=new Dictionary<string,Guid>(StringComparer.Ordinal);var reading=new Dictionary<string,Guid>(StringComparer.Ordinal);
        foreach(var item in selected)
        {
            var p=item.Attribution!;
            var read=mode switch
            {
                AttributionMixedInline=>p.MixedInlineSelection!.ReadingCandidateDigest,AttributionNumberedText=>p.NumberedTextSelection!.ReadingCandidateDigest,
                AttributionCompactNonfigure=>p.CompactNonfigureSelection!.ReadingCandidateDigest,AttributionConstructText=>p.ConstructTextSelection!.ReadingCandidateDigest,
                AttributionComparisonFresh=>p.ComparisonFreshSelection!.ReadingCandidateDigest,AttributionOfferFresh=>p.OfferFreshSelection!.ReadingCandidateDigest,
                _=>throw new PracticeImportRejected("PRACTICE_BANK_METADATA_MIXED_PROOF_TYPES")
            };
            Need(exact.TryAdd(p.StatementExactDigest,item.TaskId)&&reading.TryAdd(read,item.TaskId),prefix+"AMBIGUOUS_CURRENT");
        }
        // Selected adjacent prose blocks can only share the reading digest
        // with a text-only statement (possibly several adjacent text blocks).
        // Scan every matching latest public statement in this workspace,
        // irrespective of exam, subject, or taxonomy. The catalogue lock is
        // held by ExecuteAsync for both read-only plan and atomic apply.
        var rows=db.Database.SqlQuery<ReviewedTextPublicRow>($"""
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
            bytes+=Encoding.UTF8.GetByteCount(row.Statement);
            Need(++n<=25000&&bytes<=64L*1024*1024&&row.Statement!="null",prefix+"UNIQUE_SCOPE");
            PracticeAliasFingerprintV1.StatementResult fp;try{using var doc=JsonDocument.Parse(row.Statement);fp=PracticeAliasFingerprintV1.Statement(doc.RootElement);}
            catch(FormatException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_"+prefix+"UNIQUE_SCOPE");}
            var x=exact.TryGetValue(fp.StatementExactDigest,out var exactId);var y=reading.TryGetValue(fp.ReadingCandidateDigest,out var readingId);
            Need((!x||exactId==row.TaskId)&&(!y||readingId==row.TaskId),prefix+"AMBIGUOUS_CURRENT");
            if(x&&y)valid.Add(row.TaskId);
        }
        Need(valid.Count==selected.Length,prefix+"CURRENT_STATEMENT");
    }

}
