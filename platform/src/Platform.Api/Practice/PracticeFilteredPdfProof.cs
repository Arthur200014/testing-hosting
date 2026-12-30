using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    internal const string FilteredEvidenceReceiptProvider="tas-bank-metadata-filtered-evidence-v1";
    private const string FilteredType="exact-filtered-pdf-occurrence";
    internal sealed record FilteredPdfProof(string OriginalPdfFile,string OriginalPdfSha256,int OriginalOrdinal,int OriginalExportCount,
        string OriginalPageUrl,int OriginalVisibleCount,string FilteredPdfFile,string FilteredPdfSha256,int FilteredOrdinal,
        int FilteredExportCount,string FilteredPageUrl,int FilteredVisibleCount,string CapturedUtc,
        string SourceObservationFile,string SourceObservationSha256,StoredContent CurrentStoredContent,string? SourceExam=null,string? SourceSubject=null);
    internal sealed record StoredContent(string Exam,string Subject,int Number,string Topic,string Subtopic,string? FamilyId,string? Difficulty,
        string? StimulusId,int? StimulusPosition,JsonElement Statement,JsonElement Answer,JsonElement Solutions,
        PracticeImportClassification[] Classifications,string[] AssetIds);
    internal sealed record FilterReceipt(string OriginalPageUrl,string FilteredPageUrl,string RawLabel,string CapturedUtc,
        string OriginalPdfSha256,string FilteredPdfSha256,int OriginalVisibleCount,int OriginalExportCount,int FilteredVisibleCount,int FilteredExportCount,string SourceObservationSha256,string? SourceExam=null,string? SourceSubject=null);
    private static bool IsFiltered(Evidence e)=>e.Type==FilteredType;
    private static string OccurrenceKey(FilteredPdfProof f)=>f.FilteredPdfSha256+":"+f.FilteredOrdinal;
    private static string FilteredSourceRef(FilteredPdfProof f)=>f.FilteredPageUrl+"#tas-pdf-occurrence="+f.FilteredPdfSha256+":"+f.FilteredOrdinal;
    private static bool FilteredChecks(Dictionary<string,bool>? checks,bool scoped)=>checks is not null&&checks.Count==(scoped?10:9)&&
        new[]{"identity","statement","answer","solution","figures","classification","bankFilter","uniqueMatch","currentStoredContent"}.All(k=>checks.TryGetValue(k,out bool ok)&&ok)&&
        (!scoped||checks.TryGetValue("sourceScope",out var scopedOk)&&scopedOk);
    // Exact current EGE/OGE subjects only. Special math exam tracks are not generic subject aliases.
    private static bool AllowedTaxonomy(string? exam,string? subject)=>ValidText(subject,200)&&
        (exam is "ЕГЭ" or "ОГЭ"||subject==PracticeMathBlueprint.Subject&&
          (exam is PracticeMathBlueprint.ProfileExam or PracticeMathBlueprint.ProfileCollectionExam or "ЕГЭ (базовый уровень)"));
    private static bool SameExamFamily(string a,string b)=>(a=="ОГЭ")==(b=="ОГЭ");
    private static bool ReviewIdentity(Evidence review,Entry row)
    {
        if(IsOriginalOccurrence(review))return OriginalOccurrenceIdentity(review,row);
        if(review.OriginalOccurrence is not null)return false;
        if(IsCurrentSource(review))return CurrentSourceIdentity(review,row);
        if(review.CurrentSource is not null)return false;
        if(IsAttribution(review))return review.DirectPdfV3 is null&&review.Filtered is null&&review.DirectPdf is null&&review.Homogeneous is null&&AttributionIdentity(review,row);
        if(review.Attribution is not null)return false;
        if(IsDirectPdfV3(review))return review.Filtered is null&&review.DirectPdf is null&&review.Homogeneous is null&&review.DirectPdfV3 is not null&&DirectPdfV3Identity(review,row);
        if(IsHomogeneous(review))return review.DirectPdfV3 is null&&review.Filtered is null&&review.DirectPdf is null&&review.Homogeneous is not null&&HomogeneousIdentity(review,row);
        if(IsFiltered(review))return review.DirectPdfV3 is null&&review.Homogeneous is null&&review.DirectPdf is null&&review.Filtered is not null&&review.ObservedSourceId is null&&review.MatchKind=="exact-filtered-pdf-occurrence";
        if(IsDirectPdfV2(review))return review.DirectPdfV3 is null&&review.Homogeneous is null&&review.Filtered is null&&review.DirectPdf is not null&&DirectPdfV2Identity(review,row);
        return review.DirectPdfV3 is null&&review.Homogeneous is null&&review.Filtered is null&&review.DirectPdf is null&&(review.Type is "source-card-badge" or "exact-filtered-source-card")&&ValidSource(review.SourceRef)&&
            ValidText(review.ObservedSourceId,300)&&Guid.TryParseExact(review.ObservedSourceId,"D",out var observed)&&observed!=Guid.Empty&&
            Uri.TryCreate(review.SourceRef,UriKind.Absolute,out var source)&&source.AbsolutePath=="/task/"+review.ObservedSourceId&&ValidReviewChecks(review.Checks)&&
            (review.MatchKind=="exact-source-id"&&review.ObservedSourceId==row.SourceId||
             review.MatchKind=="reviewed-pdf-alias"&&row.Provider=="bank-zadach-pdf"&&Regex.IsMatch(row.SourceId,@"\Apdf:[0-9a-f]{64}:[1-9][0-9]{0,8}\z")&&review.ObservedSourceId!=row.SourceId);
    }
    // Pilot permits only the independently observed exact source filter ФИПИ. Other filters stay quarantined until verified.
    private static bool UniqueKeys(JsonElement value)=>value.ValueKind switch
    {
        JsonValueKind.Object=>value.EnumerateObject().Select(p=>p.Name).Distinct(StringComparer.Ordinal).Count()==value.EnumerateObject().Count()&&value.EnumerateObject().All(p=>UniqueKeys(p.Value)),
        JsonValueKind.Array=>value.EnumerateArray().All(UniqueKeys),
        _=>true
    };
    private static bool SafePdf(byte[] bytes)=>bytes.Length>=16&&bytes.AsSpan().StartsWith("%PDF-"u8)&&
        bytes.AsSpan(Math.Max(0,bytes.Length-1024)).IndexOf("%%EOF"u8)>=0;
    private static async Task ValidateFilteredAsync(string root,Entry row,Evidence review,byte[] capture,Dictionary<string,(string Sha,int Length)> verifiedPdfs,CancellationToken ct)
    {
        var f=review.Filtered!;var c=f.CurrentStoredContent;
        var scoped=f.SourceExam is not null||f.SourceSubject is not null;
        // Legacy math-only pilot evidence remains valid. Every generalized proof must bind
        // the independently observed source taxonomy to the exact current primary taxonomy.
        Need(c is not null&&AllowedTaxonomy(c.Exam,c.Subject)&&
            (scoped?AllowedTaxonomy(f.SourceExam,f.SourceSubject)&&f.SourceExam==c.Exam&&f.SourceSubject==c.Subject:
                c.Subject==PracticeMathBlueprint.Subject),"FILTERED_SOURCE_SCOPE");
        Need(row.Provider=="bank-zadach-pdf"&&ValidHash(f.OriginalPdfSha256)&&ValidHash(f.FilteredPdfSha256)&&
            f.OriginalPdfSha256!=f.FilteredPdfSha256&&row.SourceId=="pdf:"+f.OriginalPdfSha256+":"+f.OriginalOrdinal&&
            f.OriginalOrdinal>0&&f.OriginalOrdinal<=f.OriginalExportCount&&f.OriginalExportCount<=f.OriginalVisibleCount&&f.OriginalVisibleCount<=10000&&
            f.FilteredOrdinal>0&&f.FilteredOrdinal<=f.FilteredExportCount&&f.FilteredExportCount==f.FilteredVisibleCount&&
            f.FilteredExportCount<=f.OriginalExportCount&&ValidEvidencePage(f.OriginalPageUrl)&&ValidEvidencePage(f.FilteredPageUrl)&&
            Uri.TryCreate(f.OriginalPageUrl,UriKind.Absolute,out var original)&&original.Query.Length==0&&
            Uri.TryCreate(f.FilteredPageUrl,UriKind.Absolute,out var filtered)&&filtered.AbsolutePath==original.AbsolutePath&&
            Regex.IsMatch(filtered.Query,@"\A\?bank=[A-Za-z0-9._-]{1,120}\z")&&
            filtered.Query=="?bank=bank-fipi"&&review.RawLabel=="ФИПИ"&&review.SourceRef==FilteredSourceRef(f)&&
            review.EvidencePageUrl==f.FilteredPageUrl&&FilteredChecks(review.Checks,scoped)&&review.Year is null&&review.SourceDate is null&&
            ValidText(f.CapturedUtc,64)&&DateTimeOffset.TryParse(f.CapturedUtc,System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.None,out var when)&&when.Offset==TimeSpan.Zero&&
            f.OriginalPdfFile=="pdfs/"+f.OriginalPdfSha256+".pdf"&&f.FilteredPdfFile=="pdfs/"+f.FilteredPdfSha256+".pdf"&&
            ValidHash(f.SourceObservationSha256)&&f.SourceObservationFile=="captures/"+f.SourceObservationSha256+".json", "FILTERED_PROOF");
        Need(review.CaptureFile.EndsWith(".json",StringComparison.Ordinal),"FILTERED_CAPTURE");
        var receipt=JsonSerializer.Deserialize<FilterReceipt>(capture,Json);
        Need(receipt is not null&&receipt==new FilterReceipt(f.OriginalPageUrl,f.FilteredPageUrl,review.RawLabel,f.CapturedUtc,
            f.OriginalPdfSha256,f.FilteredPdfSha256,f.OriginalVisibleCount,f.OriginalExportCount,f.FilteredVisibleCount,f.FilteredExportCount,f.SourceObservationSha256,f.SourceExam,f.SourceSubject),"FILTERED_CAPTURE");
        var observedBytes=await Bytes(SafeFile(root,f.SourceObservationFile),64*1024,ct);
        Need(Hash(observedBytes)==f.SourceObservationSha256&&f.SourceObservationSha256!=review.CaptureSha256,"FILTERED_CAPTURE");
        using(var doc=JsonDocument.Parse(observedBytes))
        {
            var raw=doc.RootElement;
            string? Get(string name)=>raw.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.String?x.GetString():null;
            int Count(string name)=>raw.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.Number&&x.TryGetInt32(out var n)?n:-1;
            bool AbsentOrNull(string name)=>!raw.TryGetProperty(name,out var x)||x.ValueKind==JsonValueKind.Null;
            Need(raw.ValueKind==JsonValueKind.Object&&UniqueKeys(raw)&&Get("thematicUrl")==f.OriginalPageUrl&&Get("filteredUrl")==f.FilteredPageUrl&&
                Get("selectedLabel")==review.RawLabel&&Get("reexportAllSha256")==f.OriginalPdfSha256&&Get("filteredSha256")==f.FilteredPdfSha256&&
                Count("visibleAllCount")==f.OriginalVisibleCount&&Count("visibleFilteredCount")==f.FilteredVisibleCount,"FILTERED_CAPTURE");
            Need(scoped?Get("exam")==f.SourceExam&&Get("subject")==f.SourceSubject:AbsentOrNull("exam")&&AbsentOrNull("subject"),
                "FILTERED_SOURCE_SCOPE");
            try{PracticeBankAudit.CheckReferences(raw);}catch(PracticeBankAuditRejected){Need(false,"FILTERED_CAPTURE");}
        }
        foreach(var (file,sha) in new[]{(f.OriginalPdfFile,f.OriginalPdfSha256),(f.FilteredPdfFile,f.FilteredPdfSha256)})
            await VerifyProofPdfAsync(root,file,sha,verifiedPdfs,"FILTERED_PDF_DIGEST",ct);
        ValidateStoredContentShape(c,"FILTERED_CONTENT_SHAPE");
    }
    private static async Task VerifyProofPdfAsync(string root,string file,string sha,Dictionary<string,(string Sha,int Length)> verifiedPdfs,string error,CancellationToken ct)
    {
        if(verifiedPdfs.TryGetValue(file,out var cached)){Need(cached.Sha==sha,error);return;}
        var bytes=await Bytes(SafeFile(root,file),8*1024*1024,ct);
        Need(SafePdf(bytes)&&Hash(bytes)==sha,error);
        Need(verifiedPdfs.Count<64&&verifiedPdfs.Values.Sum(x=>(long)x.Length)+bytes.Length<=16*1024*1024,"ARCHIVE_SIZE");
        verifiedPdfs.Add(file,(sha,bytes.Length));
    }
    private static void ValidateStoredContentShape(StoredContent c,string error)
    {
        Need(c.Number is >=1 and <=1000&&
            ValidText(c.Topic,300)&&c.Subtopic is {Length:<=300}&&c.Statement.ValueKind==JsonValueKind.Array&&c.Statement.GetArrayLength()>0&&
            c.Answer.ValueKind==JsonValueKind.Object&&c.Solutions.ValueKind==JsonValueKind.Array&&UniqueKeys(c.Statement)&&UniqueKeys(c.Answer)&&UniqueKeys(c.Solutions)&&c.Classifications is {Length:>=1 and <=128}&&
            c.Classifications.All(x=>x is not null&&AllowedTaxonomy(x.Exam,x.Subject)&&x.Subject==c.Subject&&SameExamFamily(x.Exam,c.Exam)&&x.Number is >=1 and <=1000&&ValidText(x.Topic,300)&&x.Subtopic is {Length:<=300})&&
            c.Classifications.Distinct().Count()==c.Classifications.Length&&c.Classifications.Contains(new(c.Exam,c.Subject,c.Number,c.Topic,c.Subtopic))&&
            c.AssetIds is {Length:<=128}&&c.AssetIds.All(ValidHash)&&c.AssetIds.Distinct(StringComparer.Ordinal).Count()==c.AssetIds.Length,error);
    }
    private static async Task RequireCurrentFilteredContentAsync(PlatformDbContext db,Guid workspace,Guid task,int revision,Evidence evidence,CancellationToken ct)
    {
        var f=evidence.Filtered!;
        await RequireCurrentPdfContentAsync(db,workspace,task,revision,f.OriginalPageUrl,f.CurrentStoredContent,"FILTERED_CURRENT_CONTENT_MISMATCH",ct);
        // A filtered occurrence must never be assigned to two stored tasks.
        var sha=f.FilteredPdfSha256;var ordinal=f.FilteredOrdinal.ToString(System.Globalization.CultureInfo.InvariantCulture);
        var conflict=await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" p
                WHERE p.workspace_id={workspace} AND p.provider={FilteredEvidenceReceiptProvider}
                  AND split_part(p.snapshot_id,':',1)<>{task.ToString("D")}
                  AND split_part(p.snapshot_id,':',4)={sha} AND split_part(p.snapshot_id,':',5)={ordinal}) AS "Value"
            """).SingleAsync(ct);
        Need(!conflict,"AMBIGUOUS_FILTERED_OCCURRENCE");
    }
    private static async Task RequireCurrentPdfContentAsync(PlatformDbContext db,Guid workspace,Guid task,int revision,string originalPageUrl,StoredContent c,string error,CancellationToken ct)
    {
        var statement=c.Statement.GetRawText();var answer=c.Answer.GetRawText();var solutions=c.Solutions.GetRawText();
        var classifications=JsonSerializer.Serialize(c.Classifications,Json);var assetIds=c.AssetIds;
        // Compare private content inside the locked transaction. No raw fields or low-entropy answer hashes are returned.
        var same=await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS(SELECT 1 FROM platform."PracticeTaskRevisions" r
              JOIN platform."PracticeTaskAnswers" a USING(workspace_id,task_id,revision)
              WHERE r.workspace_id={workspace} AND r.task_id={task} AND r.revision={revision}
                AND r.source_url={originalPageUrl} AND r.exam={c.Exam} AND r.subject={c.Subject} AND r.number={c.Number}
                AND r.topic={c.Topic} AND r.subtopic={c.Subtopic} AND r.family_id IS NOT DISTINCT FROM {c.FamilyId}
                AND r.difficulty IS NOT DISTINCT FROM {c.Difficulty} AND r.stimulus_id IS NOT DISTINCT FROM {c.StimulusId}
                AND r.stimulus_position IS NOT DISTINCT FROM {c.StimulusPosition}
                AND r.statement=CAST({statement} AS jsonb) AND a.answer=CAST({answer} AS jsonb) AND a.solutions=CAST({solutions} AS jsonb)
                AND r.answer_kind=a.answer->>'kind' AND r.choices IS NOT DISTINCT FROM NULLIF(a.answer->'choices','null'::jsonb)
                AND r.answer_spec IS NOT DISTINCT FROM NULLIF(a.answer->'spec','null'::jsonb)
                AND (SELECT coalesce(jsonb_agg(jsonb_build_object('exam',x.exam,'subject',x.subject,'number',x.number,'topic',x.topic,'subtopic',x.subtopic)
                       ORDER BY x.exam,x.subject,x.number,x.topic,x.subtopic),'[]'::jsonb)
                     FROM platform."PracticeTaskClassifications" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision))
                  = (SELECT jsonb_agg(x ORDER BY x->>'exam',x->>'subject',(x->>'number')::int,x->>'topic',x->>'subtopic') FROM jsonb_array_elements(CAST({classifications} AS jsonb)) x)
                AND ARRAY(SELECT x.asset_id FROM platform."PracticeTaskAssets" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision) ORDER BY x.asset_id)
                  = ARRAY(SELECT unnest({assetIds}) AS id ORDER BY id)) AS "Value"
            """).SingleAsync(ct);
        Need(same,error);
    }
}
