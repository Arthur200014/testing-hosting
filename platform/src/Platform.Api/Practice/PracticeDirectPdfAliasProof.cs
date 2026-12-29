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
    // v3 preserves the actual broad catalogue topic and separately observed
    // selected source heading. The pipe representation is specific to the
    // reviewed source capture of each visible sibling badge span, not a
    // generic splitter for arbitrary bank names. Original raw bytes stay intact.
    private const string DirectPdfV3Type="exact-pdf-source-card-v3";
    internal sealed record DirectPdfAliasV3Proof(DirectPdfAliasProof Original,string RawTopic,string? ObservedSourceHeading,
        string HeadingMode,string BadgeEncoding,string[] ObservedBadgeTokens,string? SourceHrefMode=null,DirectCaptureManifest? CaptureManifest=null);
    private static bool IsDirectPdfV2(Evidence evidence)=>evidence.Type==DirectPdfV2Type;
    private static bool IsDirectPdfV3(Evidence evidence)=>evidence.Type==DirectPdfV3Type;
    private static bool DirectPdfIdentity(Evidence review,Entry row)=>
        row.Provider=="bank-zadach-pdf"&&ValidSource(review.SourceRef)&&ValidText(review.ObservedSourceId,300)&&
        Guid.TryParseExact(review.ObservedSourceId,"D",out var observed)&&observed!=Guid.Empty&&
        review.SourceRef=="https://bank-zadach.ru/task/"+review.ObservedSourceId&&review.ObservedSourceId!=row.SourceId;
    private static bool DirectPdfV2Identity(Evidence review,Entry row)=>
        review.MatchKind=="reviewed-pdf-alias-v2"&&DirectPdfIdentity(review,row)&&
        review.Checks is {Count:10}&&new[]{"identity","statement","answer","solution","figures","classification","bankBadge",
            "uniqueMatch","currentStoredContent","sourceScope"}.All(k=>review.Checks.TryGetValue(k,out bool ok)&&ok);
    private const string DirectV3SlugMode="hydrated-card-root-slug-v1";
    private const string DirectV3BadgeEncodingV1="visible-sibling-span-pipe-v1";
    private const string DirectV3BadgeEncodingV2="visible-sibling-span-token-array-v2";
    // A second historically observed shape has an explicit per-span array.
    // Accept only on the already stronger same-card UUID + slug proof, and
    // require the literal capture status and exact ordered array. Never split
    // a pipe-delimited badge into inferred bank labels.
    private static bool ValidDirectV3Encoding(DirectPdfAliasV3Proof proof)=>
        proof.BadgeEncoding==DirectV3BadgeEncodingV1||
        proof.BadgeEncoding==DirectV3BadgeEncodingV2&&proof.SourceHrefMode==DirectV3SlugMode;
    internal static bool DirectV3BadgeCaptureMatches(JsonElement raw,string encoding,string? hrefMode,string[] tokens,string capturedUtc)
    {
        if(raw.ValueKind!=JsonValueKind.Object||!UniqueKeys(raw)||tokens is not {Length:>=1 and <=16}||
            !tokens.All(DirectV3Badge)||tokens.Distinct(StringComparer.Ordinal).Count()!=tokens.Length)return false;
        string? Value(string name)=>raw.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.String?x.GetString():null;
        bool ExactArray(JsonElement array)=>array.ValueKind==JsonValueKind.Array&&
            array.EnumerateArray().All(x=>x.ValueKind==JsonValueKind.String)&&
            array.EnumerateArray().Select(x=>x.GetString()!).SequenceEqual(tokens,StringComparer.Ordinal);
        if(Value("rawBankBadge")!=string.Join("|",tokens)||Value("observedUtc")!=capturedUtc)return false;
        if(encoding==DirectV3BadgeEncodingV1)
        {
            if(Value("rawBankBadgeStatus")!="observed from fully hydrated card")return false;
        }
        else if(encoding==DirectV3BadgeEncodingV2&&hrefMode==DirectV3SlugMode)
        {
            if(Value("rawBankBadgeStatus")!="observed from distinct sibling spans in same fully hydrated card; pipe is capture delimiter"||
                !raw.TryGetProperty("rawBankBadgeTokens",out var tokenArray)||!ExactArray(tokenArray))return false;
        }
        else return false;
        return !raw.TryGetProperty("rawBankBadges",out var observedBadges)||ExactArray(observedBadges);
    }
    private static bool IsDirectV3Slug(Evidence review)=>review.DirectPdfV3?.SourceHrefMode==DirectV3SlugMode;
    // The slug and the UUID are different independently observed fields;
    // this is literal same-origin href validation, not a slug→UUID conversion.
    private static bool DirectV3SlugIdentity(Evidence review,Entry row)
    {
        const string prefix="https://bank-zadach.ru/task/";
        if(row.Provider!="bank-zadach-pdf"||!ValidText(review.ObservedSourceId,36)||
            !Guid.TryParseExact(review.ObservedSourceId,"D",out var observed)||observed==Guid.Empty||
            review.ObservedSourceId!=observed.ToString("D")||review.ObservedSourceId==row.SourceId||
            !ValidText(review.SourceRef,prefix.Length+200)||!review.SourceRef.StartsWith(prefix,StringComparison.Ordinal))return false;
        var slug=review.SourceRef[prefix.Length..];
        return System.Text.RegularExpressions.Regex.IsMatch(slug,@"\A[a-z0-9]+(?:-[a-z0-9]+)+\z")&&
            !Guid.TryParse(slug,out _)&&!slug.All(c=>char.IsAsciiHexDigit(c)||c=='-');
    }
    private static bool DirectPdfV3Identity(Evidence review,Entry row)=>
        review.MatchKind=="reviewed-pdf-alias-v3"&&review.Year is null&&review.SourceDate is null&&
        (review.DirectPdfV3?.SourceHrefMode is null&&DirectPdfIdentity(review,row)||
         IsDirectV3Slug(review)&&DirectV3SlugIdentity(review,row))&&
        review.Checks is {} checks&&checks.Count==(IsDirectV3Slug(review)?13:12)&&new[]{"identity","statement","answer","solution","figures","classification","bankBadge",
            "uniqueMatch","currentStoredContent","sourceScope","sourceHeading","separateObservedBadges"}.All(k=>checks.TryGetValue(k,out bool ok)&&ok)&&
        (!IsDirectV3Slug(review)||checks.TryGetValue("sameCardUuidAndHref",out bool sameCard)&&sameCard);
    private static bool DirectV3Badge(string? s)=>s is not null&&ValidText(s,256)&&!s.Contains('|')&&
        !s.Contains("МЦКО",StringComparison.OrdinalIgnoreCase)&&!s.Contains("MCKO",StringComparison.OrdinalIgnoreCase)&&
        !s.Contains("(из варианта)",StringComparison.Ordinal)&&!s.Contains("не установлен",StringComparison.OrdinalIgnoreCase)&&
        s is not ("Другие источники" or "Все банки" or "Неизвестно" or "Неизвестный банк");
    private static void RequireDirectV3Memberships(List<Evidence> list)
    {
        Need(list.All(IsDirectPdfV3),"MIXED_PROOF_TYPES");
        var first=list[0];var p=first.DirectPdfV3!;
        var labels=p.ObservedBadgeTokens;
        // Atomic complete literal observed set: do not leave the task marked
        // as repaired with only the easiest bank among ambiguous/missing tags.
        var descriptor=Hash(JsonSerializer.SerializeToUtf8Bytes(p,Json));
        Need(list.Count==labels.Length&&list.Select(x=>x.BankId).Distinct(StringComparer.Ordinal).Count()==list.Count&&
            list.Select(x=>x.RawLabel).ToHashSet(StringComparer.Ordinal).SetEquals(labels)&&
            list.All(x=>x.CaptureSha256==first.CaptureSha256&&x.CaptureFile==first.CaptureFile&&x.SourceRef==first.SourceRef&&
                Hash(JsonSerializer.SerializeToUtf8Bytes(x.DirectPdfV3,Json))==descriptor),"DIRECT_PDF_V3_BADGE_SET");
    }

    private static Task ValidateDirectPdfV2Async(string root,Entry row,Evidence review,byte[] capture,
        Dictionary<string,(string Sha,int Length)> verifiedPdfs,CancellationToken ct)
        =>ValidateDirectPdfAsync(root,row,review,capture,verifiedPdfs,review.DirectPdf!,null,ct);
    private static Task ValidateDirectPdfV3Async(string root,Entry row,Evidence review,byte[] capture,
        Dictionary<string,(string Sha,int Length)> verifiedPdfs,CancellationToken ct)
    {
        var v3=review.DirectPdfV3!;
        Need(v3.Original is not null&&ValidText(v3.RawTopic,300)&&
            (v3.CaptureManifest is null?ValidDirectV3Encoding(v3):v3.BadgeEncoding==MixedDirectBadgeEncoding&&v3.SourceHrefMode is null)&&v3.ObservedBadgeTokens is {Length:>=1 and <=16}&&
            v3.ObservedBadgeTokens.All(DirectV3Badge)&&v3.ObservedBadgeTokens.Distinct(StringComparer.Ordinal).Count()==v3.ObservedBadgeTokens.Length&&
            v3.ObservedBadgeTokens.Contains(review.RawLabel,StringComparer.Ordinal),"DIRECT_PDF_V3_BADGE_SET");
        return ValidateDirectPdfAsync(root,row,review,capture,verifiedPdfs,v3.Original,v3,ct);
    }
    private static async Task ValidateDirectPdfAsync(string root,Entry row,Evidence review,byte[] capture,
        Dictionary<string,(string Sha,int Length)> verifiedPdfs,DirectPdfAliasProof p,DirectPdfAliasV3Proof? v3,CancellationToken ct)
    {
        var c=p.CurrentStoredContent;
        Need(c is not null&&AllowedTaxonomy(p.SourceExam,p.SourceSubject)&&p.SourceExam==c.Exam&&p.SourceSubject==c.Subject,
            "DIRECT_PDF_SOURCE_SCOPE");
        Need(ValidHash(p.OriginalPdfSha256)&&p.OriginalPdfFile=="pdfs/"+p.OriginalPdfSha256+".pdf"&&
            row.SourceId=="pdf:"+p.OriginalPdfSha256+":"+p.OriginalOrdinal&&p.OriginalOrdinal>0&&
            p.OriginalOrdinal<=p.OriginalExportCount&&p.OriginalExportCount<=p.OriginalVisibleCount&&p.OriginalVisibleCount<=10000&&
            ValidEvidencePage(p.OriginalPageUrl)&&Uri.TryCreate(p.OriginalPageUrl,UriKind.Absolute,out var page)&&page.Query.Length==0&&
            review.EvidencePageUrl==p.OriginalPageUrl&&ValidText(p.CapturedUtc,64)&&
            DateTimeOffset.TryParse(p.CapturedUtc,System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out var when)&&when.Offset==TimeSpan.Zero,
            "DIRECT_PDF_PROOF");
        if(v3?.CaptureManifest is not null)
            await ValidateMixedDirectCaptureAsync(root,review,capture,v3,ct);
        else
        {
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
                v3 is null&&AbsentOrNull("subject")&&Get("track")=="ege_math_base"&&p.SourceSubject==PracticeMathBlueprint.Subject&&p.SourceExam=="ЕГЭ (базовый уровень)";
            var rawBadge=Get("rawBankBadge");
            if(v3 is not null)
            {
                // Both headings must be actual raw values. In selected-heading
                // mode only the literal separately observed selected heading
                // may match the existing task topic; no taxonomy is rewritten.
                Need(Get("topic")==v3.RawTopic&&
                    (v3.ObservedSourceHeading is null?AbsentOrNull("observedSourceHeading"):Get("observedSourceHeading")==v3.ObservedSourceHeading)&&
                    (v3.HeadingMode=="selected-heading"&&v3.RawTopic!=c.Topic&&ValidText(v3.ObservedSourceHeading,300)&&v3.ObservedSourceHeading==c.Topic||
                     v3.HeadingMode=="exact-topic"&&v3.RawTopic==c.Topic&&(v3.ObservedSourceHeading is null||v3.ObservedSourceHeading==c.Topic)),
                    "DIRECT_PDF_V3_HEADING");
                // Reviewers attest the actual DOM sibling-span capture; the
                // server verifies the encoded token set byte for byte, never
                // parses a date or splits a bank label heuristically. Optional
                // directly observed array must agree too if present.
                Need(DirectV3BadgeCaptureMatches(raw,v3.BadgeEncoding,v3.SourceHrefMode,v3.ObservedBadgeTokens,p.CapturedUtc),
                    "DIRECT_PDF_V3_BADGE_CAPTURE");
            }
            Need(Get("sourceUuid")==review.ObservedSourceId&&Get("sourceUrl")==review.SourceRef&&(v3 is not null||rawBadge==review.RawLabel)&&
                ValidText(Get("rawBankBadgeStatus"),256)&&Get("thematicUrl")==p.OriginalPageUrl&&
                Get("expectedPdfSha256")==p.OriginalPdfSha256&&Get("reexportPdfSha256")==p.OriginalPdfSha256&&
                (!string.IsNullOrWhiteSpace(Get("sourceConditionLatex"))||!string.IsNullOrWhiteSpace(Get("sourceConditionText")))&&
                (!raw.TryGetProperty("capturedUtc",out _)||Get("capturedUtc")==p.CapturedUtc),"DIRECT_PDF_CAPTURE");
            Need(Get("exam")==p.SourceExam&&observedSubject&&Number("number")==c.Number&&(v3 is not null||Get("topic")==c.Topic)&&Get("subtopic")==c.Subtopic,
                "DIRECT_PDF_SOURCE_SCOPE");
            try{PracticeBankAudit.CheckReferences(raw);}catch(PracticeBankAuditRejected){Need(false,"DIRECT_PDF_CAPTURE");}
        }
        }
        await VerifyProofPdfAsync(root,p.OriginalPdfFile,p.OriginalPdfSha256,verifiedPdfs,"DIRECT_PDF_DIGEST",ct);
        ValidateStoredContentShape(c,"DIRECT_PDF_CONTENT_SHAPE");
    }
}
