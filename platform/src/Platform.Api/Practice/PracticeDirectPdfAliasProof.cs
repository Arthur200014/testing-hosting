using System.Text.Json;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // Explicit, stronger opt-in direct-card proof. Unlike filtered evidence there is a
    // real observed original UUID and no assumed filter. Source semantic equivalence is
    // independently reviewed; private current equality is enforced inside the lock.
    private const string DirectPdfV2Type="exact-pdf-source-card-v2";
    internal sealed record DirectPdfAliasProof(string OriginalPdfFile,string OriginalPdfSha256,int OriginalOrdinal,int OriginalExportCount,
        string OriginalPageUrl,int OriginalVisibleCount,string CapturedUtc,string SourceExam,string SourceSubject,StoredContent CurrentStoredContent);
    private static bool IsDirectPdfV2(Evidence evidence)=>evidence.Type==DirectPdfV2Type;
    private static bool DirectPdfV2Identity(Evidence review,Entry row)=>
        review.MatchKind=="reviewed-pdf-alias-v2"&&row.Provider=="bank-zadach-pdf"&&
        ValidSource(review.SourceRef)&&ValidText(review.ObservedSourceId,300)&&
        Guid.TryParseExact(review.ObservedSourceId,"D",out var observed)&&observed!=Guid.Empty&&
        review.SourceRef=="https://bank-zadach.ru/task/"+review.ObservedSourceId&&review.ObservedSourceId!=row.SourceId&&
        review.Checks is {Count:10}&&new[]{"identity","statement","answer","solution","figures","classification","bankBadge",
            "uniqueMatch","currentStoredContent","sourceScope"}.All(k=>review.Checks.TryGetValue(k,out bool ok)&&ok);

    private static async Task ValidateDirectPdfV2Async(string root,Entry row,Evidence review,byte[] capture,
        Dictionary<string,(string Sha,int Length)> verifiedPdfs,CancellationToken ct)
    {
        var p=review.DirectPdf!;var c=p.CurrentStoredContent;
        Need(c is not null&&AllowedTaxonomy(p.SourceExam,p.SourceSubject)&&p.SourceExam==c.Exam&&p.SourceSubject==c.Subject,
            "DIRECT_PDF_SOURCE_SCOPE");
        Need(ValidHash(p.OriginalPdfSha256)&&p.OriginalPdfFile=="pdfs/"+p.OriginalPdfSha256+".pdf"&&
            row.SourceId=="pdf:"+p.OriginalPdfSha256+":"+p.OriginalOrdinal&&p.OriginalOrdinal>0&&
            p.OriginalOrdinal<=p.OriginalExportCount&&p.OriginalExportCount<=p.OriginalVisibleCount&&p.OriginalVisibleCount<=10000&&
            ValidEvidencePage(p.OriginalPageUrl)&&Uri.TryCreate(p.OriginalPageUrl,UriKind.Absolute,out var page)&&page.Query.Length==0&&
            review.EvidencePageUrl==p.OriginalPageUrl&&ValidText(p.CapturedUtc,64)&&
            DateTimeOffset.TryParse(p.CapturedUtc,System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out var when)&&when.Offset==TimeSpan.Zero,
            "DIRECT_PDF_PROOF");
        Need(review.CaptureFile.EndsWith(".json",StringComparison.Ordinal)&&capture.Length<=64*1024,"DIRECT_PDF_CAPTURE");
        using(var doc=JsonDocument.Parse(capture))
        {
            var raw=doc.RootElement;
            Need(raw.ValueKind==JsonValueKind.Object&&UniqueKeys(raw),"DIRECT_PDF_CAPTURE");
            string? Get(string name)=>raw.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.String?x.GetString():null;
            bool AbsentOrNull(string name)=>!raw.TryGetProperty(name,out var x)||x.ValueKind==JsonValueKind.Null;
            int Number(string name)=>raw.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.Number&&x.TryGetInt32(out var n)?n:-1;
            // Existing observed base-math catalogue track is an exact legacy source scope, not a guessed subject.
            // Every other subject requires an explicit observed subject label.
            var observedSubject=Get("subject")==p.SourceSubject||
                AbsentOrNull("subject")&&Get("track")=="ege_math_base"&&p.SourceSubject==PracticeMathBlueprint.Subject&&p.SourceExam=="ЕГЭ (базовый уровень)";
            Need(Get("sourceUuid")==review.ObservedSourceId&&Get("sourceUrl")==review.SourceRef&&Get("rawBankBadge")==review.RawLabel&&
                ValidText(Get("rawBankBadgeStatus"),256)&&Get("thematicUrl")==p.OriginalPageUrl&&
                Get("expectedPdfSha256")==p.OriginalPdfSha256&&Get("reexportPdfSha256")==p.OriginalPdfSha256&&
                (!string.IsNullOrWhiteSpace(Get("sourceConditionLatex"))||!string.IsNullOrWhiteSpace(Get("sourceConditionText")))&&
                (!raw.TryGetProperty("capturedUtc",out _)||Get("capturedUtc")==p.CapturedUtc),"DIRECT_PDF_CAPTURE");
            Need(Get("exam")==p.SourceExam&&observedSubject&&Number("number")==c.Number&&Get("topic")==c.Topic&&Get("subtopic")==c.Subtopic,
                "DIRECT_PDF_SOURCE_SCOPE");
            try{PracticeBankAudit.CheckReferences(raw);}catch(PracticeBankAuditRejected){Need(false,"DIRECT_PDF_CAPTURE");}
        }
        await VerifyProofPdfAsync(root,p.OriginalPdfFile,p.OriginalPdfSha256,verifiedPdfs,"DIRECT_PDF_DIGEST",ct);
        ValidateStoredContentShape(c,"DIRECT_PDF_CONTENT_SHAPE");
    }
}
