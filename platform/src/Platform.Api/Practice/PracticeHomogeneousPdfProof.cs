using System.Text;
using System.Text.Json;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // This mode asserts source-bank origin only. It never asserts which current
    // UUID corresponds to a PDF occurrence. The reviewed PDF transcription is
    // not an automatic PDF semantic parser; preserve both complete artifacts.
    internal const string HomogeneousEvidenceReceiptProvider="tas-bank-metadata-homogeneous-evidence-v1";
    private const string HomogeneousType="homogeneous-source-pdf-origin-v1";
    private const string LegacyCaptureSchema="hydrated-card-jsonl-v1";
    private const string LatexCaptureSchemaA="hydrated-card-latex-jsonl-v1";
    private const string LatexCaptureSchemaB="hydrated-card-latex-jsonl-v2";
    internal sealed record HomogeneousPdfProof(string OriginalPdfFile,string OriginalPdfSha256,int OriginalOrdinal,int OriginalExportCount,
        string OriginalPageUrl,string SourceExam,string SourceSubject,string MapFile,string MapSha256,string ReceiptFile,string ReceiptSha256,StoredContent CurrentStoredContent);
    internal sealed record HomogeneousOccurrence(int Ordinal,string SourceCondition,string? NormalizedKaTex);
    internal sealed record HomogeneousMap(int SchemaVersion,string CaptureSchema,string CaptureSha256,string OriginalPdfSha256,
        string OriginalPageUrl,string SourceExam,string SourceSubject,int Number,string Topic,string Subtopic,string RawLabel,string BankId,
        string ObservedAt,string ExportedAt,int VisibleCount,string ReceiptSha256,HomogeneousOccurrence[] PdfOccurrences);
    internal sealed record HomogeneousCaptureReceipt(int ObservedCount,string BankBadge,int FigureCount,string Time,string PdfExportTime,
        string ThematicUrl,string SelectedFilter,string ExportOptions,string PdfSha256,int PdfPages,string CompactRowsFnv1a32,int CompactRowsChars,string Warning);
    internal sealed record HomogeneousLatexCaptureReceipt(int SourceCardsObserved,int DistinctSourceUuids,string SelectedFilter,
        Dictionary<string,int> RawBadges,int ConditionFigures,string ObservedAt,string DownloadedAt,string Source,string PdfSha256,
        int PdfPages,bool PdfHashMatchesHistorical,string PdfOptions,string UiConditionWithRawRenderedTexFNV1a32,
        int UiConditionPacketCharacters,string ManifestSha256,string Caveat);
    private static readonly string[] LatexCardFields=["observedOrdinal","sourceUuid","sourceUrl","topic","subtopic","number",
        "exam","subject","thematicUrl","selectedFilter","rawBankBadge","sourceConditionLatex","sourceFigureCount","observedAt",
        "exportedAt","reexportPdfSha256","sourceProof"];
    private static readonly string[] LatexReceiptFieldsA=["observedCount","bankBadge","figureCount","time","pdfExportTime",
        "thematicUrl","selectedFilter","exportOptions","pdfSha256","pdfPages","compactRowsFnv1a32","compactRowsChars","warning"];
    private static readonly string[] LatexReceiptFieldsB=["source","sourceCardsObserved","distinctSourceUuids","selectedFilter",
        "rawBadges","conditionFigures","observedAt","downloadedAt","pdfSha256","pdfPages","pdfHashMatchesHistorical","pdfOptions",
        "uiConditionWithRawRenderedTexFNV1a32","uiConditionPacketCharacters","manifestSha256","caveat"];
    private static bool ExactHomogeneousFields(JsonElement raw,string[] expected)=>raw.ValueKind==JsonValueKind.Object&&
        UniqueKeys(raw)&&raw.EnumerateObject().Select(x=>x.Name).ToHashSet(StringComparer.Ordinal).SetEquals(expected);
    private static void RequireHomogeneousReceiptFields(byte[] bytes,string[] expected)
    {
        using var doc=JsonDocument.Parse(bytes);
        Need(ExactHomogeneousFields(doc.RootElement,expected),"HOMOGENEOUS_RECEIPT");
    }
    private static bool IsHomogeneous(Evidence e)=>e.Type==HomogeneousType;
    private static string HomogeneousSourceRef(HomogeneousPdfProof p)=>p.OriginalPageUrl+"#tas-pdf-origin="+p.OriginalPdfSha256+":"+p.OriginalOrdinal;
    private static bool HomogeneousIdentity(Evidence e,Entry row)=>e.MatchKind=="reviewed-homogeneous-export-v1"&&e.ObservedSourceId is null&&
        row.Provider=="bank-zadach-pdf"&&e.RawLabel=="ФИПИ"&&e.Year is null&&e.SourceDate is null&&
        e.Checks is {Count:10}&&new[]{"identity","statement","answer","solution","figures","classification","bankBadge",
            "wholeMultiset","currentStoredContent","sourceScope"}.All(k=>e.Checks.TryGetValue(k,out bool ok)&&ok);

    private static bool ExactUtc(string? s)=>ValidText(s,64)&&DateTimeOffset.TryParse(s,System.Globalization.CultureInfo.InvariantCulture,
        System.Globalization.DateTimeStyles.None,out var time)&&time.Offset==TimeSpan.Zero;

    private static async Task ValidateHomogeneousAsync(string root,Entry row,Evidence review,byte[] capture,
        Dictionary<string,(string Sha,int Length)> verifiedPdfs,CancellationToken ct)
    {
        var p=review.Homogeneous!;var c=p.CurrentStoredContent;
        Need(c is not null&&AllowedTaxonomy(p.SourceExam,p.SourceSubject)&&p.SourceExam==c.Exam&&p.SourceSubject==c.Subject&&
            c.AssetIds is {Length:0}&&c.StimulusId is null&&c.StimulusPosition is null,"HOMOGENEOUS_SOURCE_SCOPE");
        Need(ValidHash(p.OriginalPdfSha256)&&p.OriginalPdfFile=="pdfs/"+p.OriginalPdfSha256+".pdf"&&
            row.SourceId=="pdf:"+p.OriginalPdfSha256+":"+p.OriginalOrdinal&&p.OriginalOrdinal>0&&
            p.OriginalOrdinal<=p.OriginalExportCount&&p.OriginalExportCount<=10000&&ValidEvidencePage(p.OriginalPageUrl)&&
            Uri.TryCreate(p.OriginalPageUrl,UriKind.Absolute,out var page)&&page.Query.Length==0&&review.EvidencePageUrl==p.OriginalPageUrl&&
            review.SourceRef==HomogeneousSourceRef(p)&&review.CaptureFile=="captures/"+review.CaptureSha256+".jsonl"&&
            ValidHash(p.MapSha256)&&p.MapFile=="captures/"+p.MapSha256+".json"&&p.MapSha256!=review.CaptureSha256&&ValidHash(p.ReceiptSha256)&&p.ReceiptFile=="captures/"+p.ReceiptSha256+".json"&&
            p.ReceiptSha256!=p.MapSha256&&p.ReceiptSha256!=review.CaptureSha256,
            "HOMOGENEOUS_PROOF");
        var mapBytes=await Bytes(SafeFile(root,p.MapFile),4*1024*1024,ct);
        Need(Hash(mapBytes)==p.MapSha256,"HOMOGENEOUS_MAP_DIGEST");
        var map=JsonSerializer.Deserialize<HomogeneousMap>(mapBytes,Json);
        Need(map is {SchemaVersion:1}&&(map.CaptureSchema is LegacyCaptureSchema or LatexCaptureSchemaA or LatexCaptureSchemaB)&&map.CaptureSha256==review.CaptureSha256&&
            map.OriginalPdfSha256==p.OriginalPdfSha256&&map.OriginalPageUrl==p.OriginalPageUrl&&map.SourceExam==p.SourceExam&&
            map.SourceSubject==p.SourceSubject&&map.Number==c.Number&&map.Topic==c.Topic&&map.Subtopic==c.Subtopic&&
            map.RawLabel==review.RawLabel&&map.BankId==review.BankId&&ExactUtc(map.ObservedAt)&&ExactUtc(map.ExportedAt)&&
            DateTimeOffset.Parse(map.ObservedAt,System.Globalization.CultureInfo.InvariantCulture)<=DateTimeOffset.Parse(map.ExportedAt,System.Globalization.CultureInfo.InvariantCulture)&&
            map.VisibleCount==p.OriginalExportCount&&map.ReceiptSha256==p.ReceiptSha256&&map.PdfOccurrences is not null&&map.PdfOccurrences.Length==map.VisibleCount,
            "HOMOGENEOUS_MAP");
        var receiptBytes=await Bytes(SafeFile(root,p.ReceiptFile),64*1024,ct);
        Need(Hash(receiptBytes)==p.ReceiptSha256,"HOMOGENEOUS_RECEIPT_DIGEST");
        var latex=map!.CaptureSchema!=LegacyCaptureSchema;
        string receiptFnv;int receiptChars;
        if(map.CaptureSchema==LatexCaptureSchemaB)
        {
            // Complete observed rendered-TeX packet. The original receipt
            // binds the exact raw manifest, not a rewritten legacy JSONL.
            RequireHomogeneousReceiptFields(receiptBytes,LatexReceiptFieldsB);
            var receipt=JsonSerializer.Deserialize<HomogeneousLatexCaptureReceipt>(receiptBytes,Json);
            Need(receipt is not null&&receipt.SourceCardsObserved==map.VisibleCount&&
                receipt.DistinctSourceUuids==map.VisibleCount&&receipt.RawBadges is {Count:1}&&
                receipt.RawBadges.TryGetValue(map.RawLabel,out var rawCount)&&rawCount==map.VisibleCount&&
                receipt.ConditionFigures==0&&receipt.ObservedAt==map.ObservedAt&&receipt.DownloadedAt==map.ExportedAt&&
                receipt.Source==map.OriginalPageUrl&&receipt.SelectedFilter=="Все банки"&&receipt.PdfHashMatchesHistorical&&
                receipt.PdfOptions=="С решениями; Основной способ; Включить пояснения OFF"&&receipt.PdfSha256==map.OriginalPdfSha256&&
                receipt.PdfPages is >=1 and <=10000&&receipt.ManifestSha256==map.CaptureSha256&&
                ValidText(receipt.Caveat,2000),"HOMOGENEOUS_RECEIPT");
            receiptFnv=receipt!.UiConditionWithRawRenderedTexFNV1a32;receiptChars=receipt.UiConditionPacketCharacters;
        }
        else
        {
            // A uses the originally observed English receipt shape but its
            // browser packet used rendered TeX and unpadded JS FNV.
            // Legacy retains its existing schema and padded x8 behavior.
            if(latex)RequireHomogeneousReceiptFields(receiptBytes,LatexReceiptFieldsA);
            var receipt=JsonSerializer.Deserialize<HomogeneousCaptureReceipt>(receiptBytes,Json);
            Need(receipt is not null&&receipt.ObservedCount==map.VisibleCount&&receipt.BankBadge==map.RawLabel+" (all "+map.VisibleCount+" observed independently, not inferred from selected filter)"&&
                receipt.FigureCount==0&&receipt.Time==map.ObservedAt&&receipt.PdfExportTime==map.ExportedAt&&receipt.ThematicUrl==map.OriginalPageUrl&&
                receipt.SelectedFilter=="Все банки"&&receipt.ExportOptions=="solutions ON, main method, explanations OFF"&&receipt.PdfSha256==map.OriginalPdfSha256&&
                receipt.PdfPages is >=1 and <=10000&&ValidText(receipt.Warning,2000),"HOMOGENEOUS_RECEIPT");
            receiptFnv=receipt!.CompactRowsFnv1a32;receiptChars=receipt.CompactRowsChars;
        }
        RequireHomogeneousMultiset(map,receiptFnv,receiptChars,latex,capture);
        await VerifyProofPdfAsync(root,p.OriginalPdfFile,p.OriginalPdfSha256,verifiedPdfs,"HOMOGENEOUS_PDF_DIGEST",ct);
        ValidateStoredContentShape(c,"HOMOGENEOUS_CONTENT_SHAPE");
    }

    private static void RequireHomogeneousMultiset(HomogeneousMap map,string receiptFnv,int receiptChars,bool latex,byte[] capture)
    {
        var ids=new HashSet<string>(StringComparer.Ordinal);var ordinals=new HashSet<int>();
        var counts=new Dictionary<(string,string?),int>();var compactRows=new SortedDictionary<int,string>();
        // JSONL bytes must be the captured complete card set, not a rewritten array.
        // Explicitly support the actually observed fields; no invented v2 fields.
        string text;
        try{text=new UTF8Encoding(false,true).GetString(capture);}
        catch(DecoderFallbackException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_HOMOGENEOUS_CAPTURE");}
        using var lines=new StringReader(text);
        string? line;
        while((line=lines.ReadLine()) is not null)
        {
            Need(line.Length is >0 and <=65536&&ids.Count<map.VisibleCount,"HOMOGENEOUS_CAPTURE");
            using var doc=JsonDocument.Parse(line);var r=doc.RootElement;
            Need(r.ValueKind==JsonValueKind.Object&&UniqueKeys(r),"HOMOGENEOUS_CAPTURE");
            if(latex)Need(ExactHomogeneousFields(r,LatexCardFields),"HOMOGENEOUS_CAPTURE");
            string? Get(string name)=>r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.String?x.GetString():null;
            int Number(string name)=>r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.Number&&x.TryGetInt32(out var n)?n:-1;
            var uuid=Get("sourceUuid");var ordinal=Number("observedOrdinal");var condition=Get(latex?"sourceConditionLatex":"sourceCondition");var formula=latex?null:Get("normalizedKaTex");
            Need(Guid.TryParseExact(uuid,"D",out var parsed)&&parsed!=Guid.Empty&&uuid==parsed.ToString("D")&&ids.Add(uuid!)&&
                Get("sourceUrl")=="https://bank-zadach.ru/task/"+uuid&&ordinal>=1&&ordinal<=map.VisibleCount&&ordinals.Add(ordinal)&&
                Get("rawBankBadge")==map.RawLabel&&Get("selectedFilter")=="Все банки"&&Get("thematicUrl")==map.OriginalPageUrl&&
                Get("reexportPdfSha256")==map.OriginalPdfSha256&&Get("exam")==map.SourceExam&&Get("subject")==map.SourceSubject&&
                Number("number")==map.Number&&Get("topic")==map.Topic&&Get("subtopic")==map.Subtopic&&Number("sourceFigureCount")==0&&
                Get("observedAt")==map.ObservedAt&&Get("exportedAt")==map.ExportedAt&&ValidText(Get("sourceProof"),2000)&&
                ValidText(condition,8192)&&(!r.TryGetProperty("normalizedKaTex",out var rawFormula)||
                    rawFormula.ValueKind==JsonValueKind.String&&ValidText(formula,8192)),"HOMOGENEOUS_CAPTURE");
            try{PracticeBankAudit.CheckReferences(r);}catch(PracticeBankAuditRejected){Need(false,"HOMOGENEOUS_CAPTURE");}
            var key=(condition!,formula);counts[key]=counts.GetValueOrDefault(key)+1;
            compactRows.Add(ordinal,ordinal.ToString(System.Globalization.CultureInfo.InvariantCulture)+"\t"+uuid+"\t"+(formula??condition));
        }
        Need(ids.Count==map.VisibleCount&&ordinals.Count==map.VisibleCount,"HOMOGENEOUS_COUNT");
        // Recreate the actual browser's compact observation independently. FNV is
        // only a capture-completeness check; archive SHA-256 binds all bytes.
        var compact=string.Join("\n",compactRows.Values);uint fnv=2166136261;
        foreach(var ch in compact)fnv=unchecked((fnv^ch)*16777619u);
        Need(compact.Length==receiptChars&&fnv.ToString(latex?"x":"x8",System.Globalization.CultureInfo.InvariantCulture)==receiptFnv,"HOMOGENEOUS_RECEIPT");
        ordinals.Clear();
        foreach(var occurrence in map.PdfOccurrences)
        {
            Need(occurrence is not null&&occurrence.Ordinal>=1&&occurrence.Ordinal<=map.VisibleCount&&ordinals.Add(occurrence.Ordinal)&&
                ValidText(occurrence.SourceCondition,8192)&&(occurrence.NormalizedKaTex is null||!latex&&ValidText(occurrence.NormalizedKaTex,8192)),
                "HOMOGENEOUS_ORDINAL");
            var key=(occurrence.SourceCondition,occurrence.NormalizedKaTex);
            Need(counts.TryGetValue(key,out var count)&&count>0,"HOMOGENEOUS_MULTISET");
            if(count==1)counts.Remove(key);else counts[key]=count-1;
        }
        Need(ordinals.Count==map.VisibleCount&&counts.Count==0,"HOMOGENEOUS_MULTISET");
    }
}
