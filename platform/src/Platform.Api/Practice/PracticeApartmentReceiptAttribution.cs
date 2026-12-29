using System.Globalization;
using System.Text;
using System.Text.Json;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // Historical original bytes, reviewed full corpus. This is a dedicated
    // source-only adapter; never synthesize a modern receipt from this one.
    private const string AttributionApartmentReceipt="exact-legacy-numeric-receipt-v1";
    private const string ApartmentPdfSha="5a3335c60c4f7b9fe4f254ebcff39d1e9793069305f99222dd9b231a5b2610fa";
    private const string ApartmentRawSha="1d4e95d772481d2126c17d6100449ab4d2a1226ae700ef2c121949620a4c36d7";
    private const string ApartmentReceiptSha="7a0f25eec7c3e60fd5df79972607090b33c08ec9bd83bf3c49d9790a714126a6";
    private const string ApartmentWitnessSha="ef585f4fdd3022fc8eda1dce7239a01163fbcc9c25c53d68fe7e51d2dc5e1340";
    private const string ApartmentCompactSha="6e75b30f316756dc6110adebee20f65eabef7c0cacf5e2bd80b0095c51fecf65";
    private const string ApartmentPage="https://bank-zadach.ru/tasks/e712a921-e118-4417-b28d-8bd47c2cd9c1";
    private const string ApartmentStart="2026-12-29T02:26:19.299Z",ApartmentEnd="2026-12-29T02:26:28.642Z";
    private const string ApartmentTopic="Простейшие текстовые задачи",ApartmentSubtopic="Нумерация квартир";
    private const string ApartmentCardProof="user-visible hydrated card; full exact normalized condition with raw rendered math TeX; PDF exported with solutions, main method, explanations off; TAS join still pending";
    private const string ApartmentCaveat="Source evidence only, not matched TAS IDs, private source answer/solution keys not read from cards, independent PDF content and solution verification pending.";
    private static readonly string[] ApartmentReceiptFields=["source","sourceCardsObserved","distinctSourceUuids","selectedFilter","rawBadges","conditionFigures","observedAt","downloadedAt","pdfSha256","pdfPages","pdfHashMatchesHistorical","pdfOptions","uiConditionWithRawRenderedTexFNV1a32","uiConditionPacketCharacters","manifestSha256","caveat"];
    private static readonly string[] ApartmentCardFields=["observedOrdinal","sourceUuid","sourceUrl","topic","subtopic","number","exam","subject","thematicUrl","selectedFilter","rawBankBadge","sourceConditionLatex","sourceFigureCount","observedAt","exportedAt","reexportPdfSha256","sourceProof"];
    private static string? ApartmentString(JsonElement r,string name)=>r.ValueKind==JsonValueKind.Object&&r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.String?x.GetString():null;
    private static int ApartmentInt(JsonElement r,string name)=>r.ValueKind==JsonValueKind.Object&&r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.Number&&x.TryGetInt32(out var n)?n:-1;
    private static void RequireReviewedApartmentCorpus(PdfAttributionProof p,Evidence review)
        =>Need(p.CorpusMode==AttributionApartmentReceipt&&p.HistoricalPdfSha256==ApartmentPdfSha&&p.SourcePdfSha256==ApartmentPdfSha&&p.SourceCount==27&&
            p.HistoricalOrdinal==p.SourcePdfOrdinal&&p.HistoricalOrdinal is >=1 and <=27&&p.WitnessSha256==ApartmentWitnessSha&&
            p.ObservationSha256==ApartmentReceiptSha&&review.CaptureSha256==ApartmentRawSha&&p.ThematicUrl==ApartmentPage&&p.CapturedUtc==ApartmentStart&&
            p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&p.Number==1&&p.Topic==ApartmentTopic&&p.Subtopic==ApartmentSubtopic&&
            review.RawLabel=="ФИПИ"&&review.BankId=="bank-zadach-fipi"&&p.CompatibleCorpusMode is null&&p.StatementStructureDigest is null&&p.NativeSelection is null,
            "ATTRIBUTION_APARTMENT_REVIEWED_CORPUS");
    internal static bool ApartmentReceiptFieldsMatch(JsonElement r)
        =>ExactHomogeneousFields(r,ApartmentReceiptFields)&&ApartmentString(r,"source")==ApartmentPage&&ApartmentInt(r,"sourceCardsObserved")==27&&
            ApartmentInt(r,"distinctSourceUuids")==27&&ApartmentString(r,"selectedFilter")=="Все банки"&&ApartmentInt(r,"conditionFigures")==0&&
            r.TryGetProperty("rawBadges",out var badges)&&ExactHomogeneousFields(badges,["ФИПИ"])&&ApartmentInt(badges,"ФИПИ")==27&&
            ApartmentString(r,"observedAt")==ApartmentStart&&ApartmentString(r,"downloadedAt")==ApartmentEnd&&ApartmentString(r,"pdfSha256")==ApartmentPdfSha&&
            ApartmentInt(r,"pdfPages")==7&&r.TryGetProperty("pdfHashMatchesHistorical",out var original)&&original.ValueKind==JsonValueKind.True&&
            ApartmentString(r,"pdfOptions")=="С решениями; Основной способ; Включить пояснения OFF"&&
            ApartmentString(r,"uiConditionWithRawRenderedTexFNV1a32")=="593811b8"&&ApartmentInt(r,"uiConditionPacketCharacters")==5511&&
            ApartmentString(r,"manifestSha256")==ApartmentRawSha&&ApartmentString(r,"caveat")==ApartmentCaveat;
    internal static bool ApartmentReceiptBytesMatch(byte[] receipt)
    {
        if(receipt.Length!=869||Hash(receipt)!=ApartmentReceiptSha)return false;
        using var doc=JsonDocument.Parse(receipt);
        return ApartmentReceiptFieldsMatch(doc.RootElement);
    }
    internal static (int Chars,string Fnv,string Sha) ApartmentCompactFingerprint(IReadOnlyList<string> rows)
    {
        var compact=string.Join("\n",rows);uint fnv=2166136261;
        foreach(var ch in compact)fnv=unchecked((fnv^ch)*16777619u);
        return(compact.Length,fnv.ToString("x8",CultureInfo.InvariantCulture),Hash(Encoding.UTF8.GetBytes(compact)));
    }
    internal static string ApartmentSourceStatementKey(string source)=>AttributionStatementDigest(AttributionText(source,true));
    private static VerifiedAttributionCorpus ValidateApartmentReceiptCorpus(PdfAttributionProof p,Evidence review,byte[] raw,byte[] witnessBytes,byte[] receipt,CancellationToken ct)
    {
        RequireReviewedApartmentCorpus(p,review);
        Need(raw.Length==32989&&Hash(raw)==ApartmentRawSha&&witnessBytes.Length==9603&&Hash(witnessBytes)==ApartmentWitnessSha&&
            ApartmentReceiptBytesMatch(receipt),"ATTRIBUTION_APARTMENT_OBSERVATION");
        using(var wd=JsonDocument.Parse(witnessBytes))
        {
            var r=wd.RootElement;
            Need(ExactHomogeneousFields(r,["schema","sourcePdfSha256","count","rows"])&&r.GetProperty("rows").ValueKind==JsonValueKind.Array&&
                r.GetProperty("rows").EnumerateArray().All(x=>ExactHomogeneousFields(x,["ordinal","statement","blocks"])&&
                    x.GetProperty("statement").ValueKind==JsonValueKind.Null),"ATTRIBUTION_APARTMENT_WITNESS");
        }
        var witness=JsonSerializer.Deserialize<AttributionWitness>(witnessBytes,Json);
        Need(witness is not null&&witness.Schema=="tas-attribution-pdf-statement-corpus-v1"&&witness.SourcePdfSha256==ApartmentPdfSha&&witness.Count==27&&
            witness.Rows is {Length:27}&&witness.Rows.All(x=>x is not null)&&witness.Rows.Select(x=>x.Ordinal).SequenceEqual(Enumerable.Range(1,27)),"ATTRIBUTION_APARTMENT_WITNESS");
        var pdfCounts=new Dictionary<string,int>(StringComparer.Ordinal);
        foreach(var row in witness.Rows)
        {
            ct.ThrowIfCancellationRequested();
            Need(row.Statement is null&&row.Blocks is {} b&&ValidAttributionBlocks(b,AttributionApartmentReceipt),"ATTRIBUTION_APARTMENT_WITNESS");
            var text=row.Blocks!.Value[0].GetProperty("text").GetString()!;
            Need(text==AttributionText(text,false),"ATTRIBUTION_APARTMENT_WITNESS");
            var digest=PracticeAliasFingerprintV1.Statement(row.Blocks!.Value).StatementExactDigest;
            Need(pdfCounts.TryAdd(digest,1),"ATTRIBUTION_APARTMENT_DUPLICATE");
        }
        string rawText;try{rawText=new UTF8Encoding(false,true).GetString(raw);}catch(DecoderFallbackException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ATTRIBUTION_APARTMENT_CAPTURE");}
        var lines=rawText.Split('\n');if(lines.Length>0&&lines[^1]=="")lines=lines[..^1];
        Need(lines.Length==27&&lines.All(x=>x.Length is >0 and <=65536),"ATTRIBUTION_APARTMENT_CAPTURE");
        var sourceRows=new Dictionary<string,(string Text,string Badge,string Url)>(StringComparer.Ordinal);
        var sourceDigests=new HashSet<string>(StringComparer.Ordinal);var compact=new List<string>(27);int ordinal=0;
        foreach(var line in lines)
        {
            ct.ThrowIfCancellationRequested();ordinal++;
            using var card=JsonDocument.Parse(line);var r=card.RootElement;
            Need(ExactHomogeneousFields(r,ApartmentCardFields),"ATTRIBUTION_APARTMENT_CAPTURE");
            string? Get(string name)=>ApartmentString(r,name);
            string? uuid=Get("sourceUuid");var rawCondition=Get("sourceConditionLatex");var href=Get("sourceUrl");
            Need(Guid.TryParseExact(uuid,"D",out var id)&&id!=Guid.Empty&&uuid==id.ToString("D")&&href=="https://bank-zadach.ru/task/"+uuid&&
                Get("thematicUrl")==ApartmentPage&&ApartmentInt(r,"observedOrdinal")==ordinal&&Get("reexportPdfSha256")==ApartmentPdfSha&&
                Get("exam")==p.Exam&&Get("subject")==p.Subject&&ApartmentInt(r,"number")==1&&Get("topic")==ApartmentTopic&&Get("subtopic")==ApartmentSubtopic&&
                Get("selectedFilter")=="Все банки"&&Get("rawBankBadge")=="ФИПИ"&&ApartmentInt(r,"sourceFigureCount")==0&&
                Get("observedAt")==ApartmentStart&&Get("exportedAt")==ApartmentEnd&&Get("sourceProof")==ApartmentCardProof&&rawCondition is not null,
                "ATTRIBUTION_APARTMENT_CAPTURE");
            try{PracticeBankAudit.CheckReferences(r);}catch(PracticeBankAuditRejected){Need(false,"ATTRIBUTION_APARTMENT_CAPTURE");}
            var digest=ApartmentSourceStatementKey(rawCondition!);
            Need(sourceDigests.Add(digest)&&sourceRows.TryAdd(uuid!,(digest,"ФИПИ",href!)),"ATTRIBUTION_APARTMENT_DUPLICATE");
            compact.Add(ordinal.ToString(CultureInfo.InvariantCulture)+"\t"+uuid+"\t"+rawCondition);
        }
        var fp=ApartmentCompactFingerprint(compact);
        Need(fp.Chars==5511&&fp.Fnv=="593811b8"&&fp.Sha==ApartmentCompactSha&&sourceDigests.SetEquals(pdfCounts.Keys),"ATTRIBUTION_APARTMENT_CORPUS");
        return new(witness,pdfCounts,sourceRows);
    }
}
