using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    private const string MixedDirectSchema="controls-hydrated-card-latex-jsonl-v2";
    private const string MixedDirectBadgeEncoding="observed-single-bank-label-v1";
    private const string MixedDirectSourceProof="user-visible hydrated card; full exact normalized condition with raw rendered math TeX; PDF exported with solutions, main method, explanations off; TAS join still pending";
    private static bool MixedKnownBadge(string? s)=>s is "ФИПИ" or "Профиматика";
    internal sealed record DirectCaptureManifest(string Schema,string ReceiptFile,string ReceiptSha256,string ObservedRowSha256,int ObservedCardOrdinal);
    private static bool IsMixedDirect(Evidence e)=>e.DirectPdfV3?.CaptureManifest is not null;
    private static readonly string[] MixedCardFields=["exam","exportedAt","number","observedAt","observedOrdinal","rawBankBadge",
        "reexportPdfSha256","selectedFilter","sourceConditionLatex","sourceFigureCount","sourceProof","sourceUrl","sourceUuid","subject","subtopic","thematicUrl","topic"];
    private static readonly string[] MixedReceiptFields=["source","sourceCardsObserved","distinctSourceUuids","selectedFilter","rawBadges","conditionFigures",
        "observedAt","downloadedAt","pdfSha256","pdfPages","pdfHashMatchesHistorical","pdfOptions","uiConditionWithRawRenderedTexFNV1a32",
        "uiConditionPacketCharacters","manifestSha256","caveat"];
    private sealed record MixedCard(string Exam,string ExportedAt,int Number,string ObservedAt,int ObservedOrdinal,string RawBankBadge,
        string ReexportPdfSha256,string SelectedFilter,string SourceConditionLatex,int SourceFigureCount,string SourceProof,string SourceUrl,
        string SourceUuid,string Subject,string Subtopic,string ThematicUrl,string Topic);
    private sealed record MixedReceipt(string Source,int SourceCardsObserved,int DistinctSourceUuids,string SelectedFilter,Dictionary<string,int> RawBadges,
        int ConditionFigures,string ObservedAt,string DownloadedAt,string PdfSha256,int PdfPages,bool PdfHashMatchesHistorical,string PdfOptions,
        string UiConditionWithRawRenderedTexFNV1a32,int UiConditionPacketCharacters,string ManifestSha256,string Caveat);
    private static T ReadExactMixed<T>(byte[] bytes,string[] fields,string error) where T:class
    {
        using var doc=JsonDocument.Parse(bytes);
        var root=doc.RootElement;
        Need(root.ValueKind==JsonValueKind.Object&&UniqueKeys(root)&&root.EnumerateObject().Select(x=>x.Name).ToHashSet(StringComparer.Ordinal).SetEquals(fields),error);
        var result=JsonSerializer.Deserialize<T>(bytes,Json);
        Need(result is not null,error);return result!;
    }
    private static bool MixedTimestamp(string? value,out DateTimeOffset when)
    {
        when=default;
        return value is not null&&Regex.IsMatch(value,@"\A[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,7})?Z\z")&&
            DateTimeOffset.TryParse(value,CultureInfo.InvariantCulture,DateTimeStyles.None,out when)&&when.Offset==TimeSpan.Zero;
    }
    private static async Task ValidateMixedDirectCaptureAsync(string root,Evidence review,byte[] capture,DirectPdfAliasV3Proof v3,CancellationToken ct)
    {
        var p=v3.Original;var c=p.CurrentStoredContent;var m=v3.CaptureManifest!;
        Need(m.Schema==MixedDirectSchema&&v3.BadgeEncoding==MixedDirectBadgeEncoding&&v3.ObservedBadgeTokens.Length==1&&
            v3.ObservedSourceHeading is null&&v3.HeadingMode=="exact-topic"&&v3.RawTopic==c.Topic&&v3.SourceHrefMode is null&&
            ValidHash(m.ReceiptSha256)&&m.ReceiptFile=="captures/"+m.ReceiptSha256+".json"&&m.ReceiptSha256!=review.CaptureSha256&&
            ValidHash(m.ObservedRowSha256)&&m.ObservedCardOrdinal>0&&review.CaptureFile=="captures/"+review.CaptureSha256+".jsonl"&&
            p.OriginalVisibleCount==p.OriginalExportCount,"DIRECT_MIXED_DESCRIPTOR");
        var receiptBytes=await Bytes(SafeFile(root,m.ReceiptFile),64*1024,ct);
        Need(Hash(receiptBytes)==m.ReceiptSha256,"DIRECT_MIXED_RECEIPT_DIGEST");
        // Decode bytes with throwing UTF-8 before JSON parse. Reject BOM, CR,
        // interior blank lines and multiple trailing newlines; allow one LF.
        try{_ = new UTF8Encoding(false,true).GetString(capture);_ = new UTF8Encoding(false,true).GetString(receiptBytes);}
        catch(DecoderFallbackException){Need(false,"DIRECT_MIXED_UTF8");}
        Need(!capture.AsSpan().StartsWith(new byte[]{0xef,0xbb,0xbf})&&!receiptBytes.AsSpan().StartsWith(new byte[]{0xef,0xbb,0xbf})&&
            !capture.Contains((byte)'\r'),"DIRECT_MIXED_UTF8");
        var r=ReadExactMixed<MixedReceipt>(receiptBytes,MixedReceiptFields,"DIRECT_MIXED_RECEIPT");
        Need(r.Source==p.OriginalPageUrl&&r.SourceCardsObserved==p.OriginalVisibleCount&&r.DistinctSourceUuids==r.SourceCardsObserved&&
            r.SelectedFilter=="Все банки"&&r.ConditionFigures==0&&r.ObservedAt==p.CapturedUtc&&MixedTimestamp(r.ObservedAt,out var observed)&&
            MixedTimestamp(r.DownloadedAt,out var exported)&&exported>=observed&&r.PdfSha256==p.OriginalPdfSha256&&r.PdfPages is >=1 and <=10000&&
            r.PdfHashMatchesHistorical&&r.PdfOptions=="С решениями; Основной способ; Включить пояснения OFF"&&r.ManifestSha256==review.CaptureSha256&&
            r.RawBadges is {Count:2}&&r.RawBadges.All(x=>MixedKnownBadge(x.Key)&&x.Value>0&&x.Value<=r.SourceCardsObserved)&&
            r.RawBadges.Values.Sum(x=>(long)x)==r.SourceCardsObserved&&ValidText(r.Caveat,4096),"DIRECT_MIXED_RECEIPT");
        var cards=new List<(MixedCard Row,string Sha)>();var uuids=new HashSet<string>(StringComparer.Ordinal);var ordinals=new HashSet<int>();
        for(int start=0;start<capture.Length;)
        {
            ct.ThrowIfCancellationRequested();
            int end=Array.IndexOf(capture,(byte)'\n',start);if(end<0)end=capture.Length;
            Need(end>start&&end-start<=64*1024&&cards.Count<r.SourceCardsObserved,"DIRECT_MIXED_ROW");
            var bytes=capture[start..end];var row=ReadExactMixed<MixedCard>(bytes,MixedCardFields,"DIRECT_MIXED_ROW");
            Need(row.Exam==p.SourceExam&&row.Subject==p.SourceSubject&&row.Number==c.Number&&row.Topic==c.Topic&&row.Subtopic==c.Subtopic&&
                row.ThematicUrl==p.OriginalPageUrl&&row.SelectedFilter==r.SelectedFilter&&row.SourceFigureCount==0&&row.ObservedAt==r.ObservedAt&&
                row.ExportedAt==r.DownloadedAt&&row.ReexportPdfSha256==r.PdfSha256&&ValidText(row.SourceConditionLatex,8192)&&
                row.SourceProof==MixedDirectSourceProof&&MixedKnownBadge(row.RawBankBadge)&&r.RawBadges.ContainsKey(row.RawBankBadge)&&
                Guid.TryParseExact(row.SourceUuid,"D",out var uuid)&&uuid!=Guid.Empty&&row.SourceUuid==uuid.ToString("D")&&
                row.SourceUrl=="https://bank-zadach.ru/task/"+row.SourceUuid&&uuids.Add(row.SourceUuid)&&
                row.ObservedOrdinal>0&&row.ObservedOrdinal<=r.SourceCardsObserved&&ordinals.Add(row.ObservedOrdinal),"DIRECT_MIXED_ROW");
            cards.Add((row,Hash(bytes)));start=end+1;
        }
        Need(cards.Count==r.SourceCardsObserved&&ordinals.Count==r.SourceCardsObserved&&
            cards.GroupBy(x=>x.Row.RawBankBadge,StringComparer.Ordinal).ToDictionary(x=>x.Key,x=>x.Count(),StringComparer.Ordinal)
                .OrderBy(x=>x.Key,StringComparer.Ordinal).SequenceEqual(r.RawBadges.OrderBy(x=>x.Key,StringComparer.Ordinal)),"DIRECT_MIXED_HISTOGRAM");
        var packet=string.Join('\n',cards.OrderBy(x=>x.Row.ObservedOrdinal).Select(x=>x.Row.ObservedOrdinal.ToString(CultureInfo.InvariantCulture)+"\t"+x.Row.SourceUuid+"\t"+x.Row.SourceConditionLatex));
        uint fnv=2166136261;foreach(char unit in packet)fnv=unchecked((fnv^unit)*16777619u);
        Need(r.UiConditionWithRawRenderedTexFNV1a32==fnv.ToString("x",CultureInfo.InvariantCulture)&&r.UiConditionPacketCharacters==packet.Length,"DIRECT_MIXED_PACKET");
        var selected=cards.Where(x=>x.Sha==m.ObservedRowSha256&&x.Row.SourceUuid==review.ObservedSourceId&&x.Row.ObservedOrdinal==m.ObservedCardOrdinal).ToArray();
        Need(selected.Length==1&&selected[0].Row.SourceUrl==review.SourceRef&&selected[0].Row.RawBankBadge==review.RawLabel&&
            selected[0].Row.RawBankBadge==v3.ObservedBadgeTokens[0]&&cards.Count(x=>x.Row.SourceConditionLatex==selected[0].Row.SourceConditionLatex)==1,"DIRECT_MIXED_TARGET");
    }
}
