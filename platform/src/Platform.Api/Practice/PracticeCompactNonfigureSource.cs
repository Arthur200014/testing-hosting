using System.Globalization;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // Deliberately separate subset mode: original observed map has 76 nonfigure
    // cards only. Full original PDF witness has 108 rows; 32 unobserved figure
    // cards remain held. No full-source-corpus or original-receipt claim.
    private const string AttributionCompactNonfigure="exact-original-compact-nonfigure-subset-v1";
    private const string CompactNonfigureSchema="tas-original-pdf-compact-nonfigure-subset-witness-v1";
    private const string CompactNonfigurePdf="005793cbb6ed2ada8dc58be94c464550b1d2fa4041b0cbd02a63a467997a2e68";
    private const string CompactNonfigureRaw="b73a43b5af325195717b35149f728d9bc990491c860902125b2834551db7ca96";
    private const string CompactNonfigureMap="d914e7ec4adcf12ac2dd6f13dd996653070f1ad404c9f7ccc393cda59c2417da";
    private const string CompactNonfigureDecoded="81defda32a22b492eb316f737fddc9cae2c848b4082b6f2232423dc27930914d";
    private const string CompactNonfigureWitness="14b02ffc0f70fa7c103c8ca82a29021a9ba697da317e94a78acdb3e5d5ac33a3";
    private const string CompactNonfigureSelection="6d01888c576eed90391535d51abc4a7f1099b04ff9de220600753a7fff7abf6f";
    private const string CompactNonfigureRoute="https://bank-zadach.ru/tasks/49ac5573-4a1a-4752-bb66-63793fdd8df4";
    private const string CompactNonfigureStart="2026-12-29T17:34:20.998Z",CompactNonfigureEnd="2026-12-29T17:35:11.335Z",CompactNonfigureExport="2026-12-29T17:35:30.606Z";
    private const string CompactNonfigureTopic="Задачи на смекалку",CompactNonfigureSubtopic="Геометрические задачи и разбиения";
    private const string CompactNonfigureSourceProof="user-visible hydrated card; full exact normalized condition; PDF exported with solutions, main method, explanations off; TAS join still pending";
    internal sealed record CompactNonfigureSelectionProof(string SelectionFile,string SelectionSha256,string CompactMapFile,string CompactMapSha256,string DecodedMapSha256,string ReadingCandidateDigest,bool? OriginalSeparateReceiptRetained=null,bool? FullSourceCorpusObservedByThisMap=null);
    internal sealed record CompactNonfigureSelected(int Ordinal,Guid TaskId,string SourceId,int ExpectedRevision,string ExpectedDigest,string SourceUuid,string SourceUrl,int SourceObservedOrdinal,string SourceRawLineSha256,string SourceConditionSha256,string RawBankBadge,string StatementExactDigest,string ReadingCandidateDigest);
    private sealed record CompactNonfigureWitnessRow(int Ordinal,string Statement,string Status,int? SourceObservedOrdinal=null);
    private sealed record CompactNonfigureWitnessDoc(string Schema,string SourcePdfSha256,int SourceCount,int ObservedNonfigureCount,CompactNonfigureWitnessRow[] Rows);
    internal sealed record CompactNonfigureMapRow(int ObservedOrdinal,string Bank,string Uuid,string ConditionSha256);
    private sealed record CompactNonfigureRawCard(string Uuid,string Url,int Ordinal,string Bank,string Condition,string RawLineSha256);
    private sealed record CompactNonfigureVerifiedCorpus(Dictionary<Guid,CompactNonfigureSelected> Selected);
    private static bool IsCompactNonfigureSource(Evidence e)=>IsAttribution(e)&&e.Attribution!.CorpusMode==AttributionCompactNonfigure;
    internal static bool CompactNonfigureScopeIsReviewed(PdfAttributionProof p,Evidence e)=>p.CorpusMode==AttributionCompactNonfigure&&p.CompactNonfigureSelection is {} m&&
        p.SourcePdfSha256==CompactNonfigurePdf&&p.HistoricalPdfSha256==CompactNonfigurePdf&&p.SourcePdfOrdinal==p.HistoricalOrdinal&&p.HistoricalOrdinal is >=33 and <=108&&p.SourceCount==108&&
        p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&p.Number==21&&p.Topic==CompactNonfigureTopic&&p.Subtopic==CompactNonfigureSubtopic&&p.ThematicUrl==CompactNonfigureRoute&&p.CapturedUtc==CompactNonfigureStart&&
        p.WitnessSha256==CompactNonfigureWitness&&e.CaptureSha256==CompactNonfigureRaw&&m.SelectionSha256==CompactNonfigureSelection&&m.SelectionFile=="captures/"+CompactNonfigureSelection+".json"&&m.CompactMapSha256==CompactNonfigureMap&&m.CompactMapFile=="captures/"+CompactNonfigureMap+".b64"&&m.DecodedMapSha256==CompactNonfigureDecoded&&ValidHash(m.ReadingCandidateDigest)&&
        m.OriginalSeparateReceiptRetained is false&&m.FullSourceCorpusObservedByThisMap is false&&p.ObservationFile is null&&p.ObservationSha256 is null&&p.CompatibleCorpusMode is null&&p.StatementStructureDigest is null&&p.NativeSelection is null&&p.PreservedSolutionAssets is null&&p.MixedInlineSelection is null&&p.NumberedTextSelection is null&&p.FormulaProseSelection is null&&p.ProfileNativeSelection is null&&
        (e.RawLabel=="ФИПИ"&&e.BankId=="bank-zadach-fipi"||e.RawLabel=="Профиматика"&&e.BankId=="bank-zadach-profimatika");
    internal static void RequireCompactNonfigureBatch(Evidence[] all,int entries)
    {
        var selected=all.Where(IsCompactNonfigureSource).ToArray();if(selected.Length==0)return;
        Need(all.Length==entries&&selected.Length==entries&&entries==76&&selected.All(x=>CompactNonfigureScopeIsReviewed(x.Attribution!,x))&&selected.Select(x=>x.Attribution!.HistoricalOrdinal).Order().SequenceEqual(Enumerable.Range(33,76)),"ATTRIBUTION_COMPACT_NONFIGURE_FULL_SELECTION");
    }
    internal static CompactNonfigureMapRow[] DecodeCompactNonfigureMap(byte[] encoded)
    {
        Need(encoded.Length==5070&&Hash(encoded)==CompactNonfigureMap,"ATTRIBUTION_COMPACT_NONFIGURE_MAP");
        var text=Encoding.ASCII.GetString(encoded);Need(text.All(c=>c is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or >= '0' and <= '9' or '+' or '/' or '=' or ' ' or '\n'),"ATTRIBUTION_COMPACT_NONFIGURE_MAP");
        var compact=text.Replace(" ","",StringComparison.Ordinal).Replace("\n","",StringComparison.Ordinal);byte[] decoded;
        try{decoded=Convert.FromBase64String(compact);}catch(FormatException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ATTRIBUTION_COMPACT_NONFIGURE_MAP");}
        Need(decoded.Length==3800&&Hash(decoded)==CompactNonfigureDecoded&&Convert.ToBase64String(decoded)==compact,"ATTRIBUTION_COMPACT_NONFIGURE_MAP");
        var result=new List<CompactNonfigureMapRow>(76);var ids=new HashSet<string>(StringComparer.Ordinal);var conditions=new HashSet<string>(StringComparer.Ordinal);
        for(int i=0;i<76;i++)
        {
            var row=decoded.AsSpan(i*50,50);int ordinal=row[0];var bank=row[1];var id=new Guid(row.Slice(2,16),bigEndian:true);var u=id.ToString("D");var ch=Convert.ToHexStringLower(row[18..]);
            Need(ordinal==i+1&&bank is 0 or 1&&id!=Guid.Empty&&ids.Add(u)&&conditions.Add(ch),"ATTRIBUTION_COMPACT_NONFIGURE_MAP_DUPLICATE");result.Add(new(ordinal,bank==0?"Профиматика":"ФИПИ",u,ch));
        }
        Need(result.Count(x=>x.Bank=="ФИПИ")==8&&result.Count(x=>x.Bank=="Профиматика")==68,"ATTRIBUTION_COMPACT_NONFIGURE_MAP");return result.ToArray();
    }
    private static bool ValidCompactNonfigureText(string? text)=>text is not null&&ValidText(text,8192)&&!text.Contains('$')&&!text.Contains('\\')&&text.IsNormalized(NormalizationForm.FormC)&&AttributionText(text,false)==text;
    internal static bool ValidCompactNonfigureBlocks(JsonElement blocks)=>blocks.ValueKind==JsonValueKind.Array&&blocks.GetArrayLength()==1&&UniqueKeys(blocks)&&ExactHomogeneousFields(blocks[0],["type","text"])&&blocks[0].GetProperty("type").ValueKind==JsonValueKind.String&&blocks[0].GetProperty("type").GetString()=="text"&&blocks[0].GetProperty("text").ValueKind==JsonValueKind.String&&ValidCompactNonfigureText(blocks[0].GetProperty("text").GetString());
    internal static (int Chars,string Fnv) CompactNonfigureFingerprint(IEnumerable<string?[]> rows)
    {
        // Compare the actual browser JSON compact observation packet, not a
        // reconstructed 'original receipt'. Label and source UUID are included.
        var json=JsonSerializer.Serialize(rows,new JsonSerializerOptions{Encoder=JavaScriptEncoder.UnsafeRelaxedJsonEscaping});uint fnv=2166136261;
        foreach(var c in json)fnv=unchecked((fnv^c)*16777619u);
        return(json.Length,fnv.ToString("x8",CultureInfo.InvariantCulture));
    }
    private static VerifiedAttributionCorpus ValidateCompactNonfigureCorpus(PdfAttributionProof p,Evidence e,byte[] raw,byte[] encodedMap,byte[] witnessBytes,byte[] selectionBytes,CancellationToken ct)
    {
        Need(CompactNonfigureScopeIsReviewed(p,e)&&raw.Length==101845&&Hash(raw)==CompactNonfigureRaw&&witnessBytes.Length==55288&&Hash(witnessBytes)==CompactNonfigureWitness&&selectionBytes.Length==61686&&Hash(selectionBytes)==CompactNonfigureSelection,"ATTRIBUTION_COMPACT_NONFIGURE_REVIEWED");var map=DecodeCompactNonfigureMap(encodedMap);
        using(var wd=JsonDocument.Parse(witnessBytes))
        {
            var r=wd.RootElement;Need(UniqueKeys(r)&&ExactHomogeneousFields(r,["schema","sourcePdfSha256","sourceCount","observedNonfigureCount","rows"])&&r.GetProperty("rows").ValueKind==JsonValueKind.Array&&r.GetProperty("rows").GetArrayLength()==108,"ATTRIBUTION_COMPACT_NONFIGURE_WITNESS");int n=0;
            foreach(var row in r.GetProperty("rows").EnumerateArray())
            {
                n++;bool chosen=n>=33;Need(ExactHomogeneousFields(row,chosen?["ordinal","statement","status","sourceObservedOrdinal"]:["ordinal","statement","status"])&&row.GetProperty("ordinal").GetInt32()==n&&row.GetProperty("statement").ValueKind==JsonValueKind.String&&ValidCompactNonfigureText(row.GetProperty("statement").GetString())&&row.GetProperty("status").GetString()==(chosen?"exact-native":"held-unobserved-nonfigure-map")&&(!chosen||row.GetProperty("sourceObservedOrdinal").GetInt32() is >=1 and <=76),"ATTRIBUTION_COMPACT_NONFIGURE_WITNESS");
            }
        }
        var w=JsonSerializer.Deserialize<CompactNonfigureWitnessDoc>(witnessBytes,Json);Need(w is not null&&w.Schema==CompactNonfigureSchema&&w.SourcePdfSha256==CompactNonfigurePdf&&w.SourceCount==108&&w.ObservedNonfigureCount==76&&w.Rows.Length==108&&w.Rows.Skip(32).Select(x=>x.SourceObservedOrdinal!.Value).Order().SequenceEqual(Enumerable.Range(1,76)),"ATTRIBUTION_COMPACT_NONFIGURE_WITNESS");
        // Full PDF text scope: each selected hash must be unique even against
        // all 32 held rows. We do not infer source UUIDs or labels for those rows.
        var pdfCounts=w.Rows.GroupBy(x=>Hash(Encoding.UTF8.GetBytes(x.Statement)),StringComparer.Ordinal).ToDictionary(x=>x.Key,x=>x.Count(),StringComparer.Ordinal);
        string rawText;try{rawText=new UTF8Encoding(false,true).GetString(raw);}catch(DecoderFallbackException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ATTRIBUTION_COMPACT_NONFIGURE_CAPTURE");}
        var lines=rawText.Split('\n');if(lines.Length>0&&lines[^1]=="")lines=lines[..^1];Need(lines.Length==76&&lines.All(x=>x.Length is >0 and <=65536)&&!rawText.Contains('\r')&&!rawText.StartsWith('\ufeff'),"ATTRIBUTION_COMPACT_NONFIGURE_CAPTURE");
        var cards=new Dictionary<string,CompactNonfigureRawCard>(StringComparer.Ordinal);var compactRows=new List<string?[]>();int ordinal=0;
        string[] fields=["observedOrdinal","sourceUuid","sourceUrl","topic","subtopic","number","exam","subject","thematicUrl","selectedFilter","rawBankBadge","sourceCondition","sourceFigureCount","observedAt","exportedAt","reexportPdfSha256","sourceProof"];
        foreach(var line in lines)
        {
            ct.ThrowIfCancellationRequested();ordinal++;using var cd=JsonDocument.Parse(line);var r=cd.RootElement;Need(ExactHomogeneousFields(r,fields),"ATTRIBUTION_COMPACT_NONFIGURE_CAPTURE");
            string Text(string name){var v=r.GetProperty(name);Need(v.ValueKind==JsonValueKind.String,"ATTRIBUTION_COMPACT_NONFIGURE_CAPTURE");return v.GetString()!;}
            var u=Text("sourceUuid");var url=Text("sourceUrl");var bank=Text("rawBankBadge");var condition=Text("sourceCondition");var ch=Hash(Encoding.UTF8.GetBytes(condition));var row=map[ordinal-1];
            Need(row.Uuid==u&&row.Bank==bank&&row.ConditionSha256==ch&&url=="https://bank-zadach.ru/task/"+u&&r.GetProperty("observedOrdinal").GetInt32()==ordinal&&r.GetProperty("number").GetInt32()==21&&r.GetProperty("sourceFigureCount").GetInt32()==0&&Text("exam")==p.Exam&&Text("subject")==p.Subject&&Text("topic")==CompactNonfigureTopic&&Text("subtopic")==CompactNonfigureSubtopic&&Text("thematicUrl")==CompactNonfigureRoute&&Text("selectedFilter")=="Все банки"&&Text("observedAt")==CompactNonfigureEnd&&Text("exportedAt")==CompactNonfigureExport&&Text("reexportPdfSha256")==CompactNonfigurePdf&&Text("sourceProof")==CompactNonfigureSourceProof&&ValidCompactNonfigureText(condition)&&pdfCounts.GetValueOrDefault(ch)==1&&cards.TryAdd(u,new(u,url,ordinal,bank,condition,Hash(Encoding.UTF8.GetBytes(line)))),"ATTRIBUTION_COMPACT_NONFIGURE_CAPTURE");
            compactRows.Add([ordinal.ToString(CultureInfo.InvariantCulture),u,bank,condition,null]);
        }
        var observed=CompactNonfigureFingerprint(compactRows);Need(observed.Chars==23898&&observed.Fnv=="654bd39a","ATTRIBUTION_COMPACT_NONFIGURE_OBSERVATION");
        using(var sd=JsonDocument.Parse(selectionBytes))
        {
            var a=sd.RootElement;Need(UniqueKeys(a)&&a.ValueKind==JsonValueKind.Array&&a.GetArrayLength()==76&&a.EnumerateArray().All(x=>ExactHomogeneousFields(x,["ordinal","taskId","sourceId","expectedRevision","expectedDigest","sourceUuid","sourceUrl","sourceObservedOrdinal","sourceRawLineSha256","sourceConditionSha256","rawBankBadge","statementExactDigest","readingCandidateDigest"])),"ATTRIBUTION_COMPACT_NONFIGURE_SELECTED");
        }
        var entries=JsonSerializer.Deserialize<CompactNonfigureSelected[]>(selectionBytes,Json);Need(entries is not null&&entries.Length==76&&entries.Select(x=>x.Ordinal).SequenceEqual(Enumerable.Range(33,76)),"ATTRIBUTION_COMPACT_NONFIGURE_SELECTED");
        var selected=new Dictionary<Guid,CompactNonfigureSelected>();var usedSources=new HashSet<string>(StringComparer.Ordinal);var exacts=new HashSet<string>(StringComparer.Ordinal);var readings=new HashSet<string>(StringComparer.Ordinal);
        foreach(var x in entries)
        {
            Need(x.TaskId!=Guid.Empty&&x.ExpectedRevision>0&&ValidHash(x.ExpectedDigest)&&x.SourceId=="pdf:"+CompactNonfigurePdf+":"+x.Ordinal.ToString(CultureInfo.InvariantCulture)&&selected.TryAdd(x.TaskId,x)&&usedSources.Add(x.SourceUuid),"ATTRIBUTION_COMPACT_NONFIGURE_SELECTED");
            Need(cards.TryGetValue(x.SourceUuid,out var card)&&card.Url==x.SourceUrl&&card.Ordinal==x.SourceObservedOrdinal&&card.Bank==x.RawBankBadge&&card.RawLineSha256==x.SourceRawLineSha256&&Hash(Encoding.UTF8.GetBytes(card.Condition))==x.SourceConditionSha256,"ATTRIBUTION_COMPACT_NONFIGURE_SELECTED");
            var row=w.Rows[x.Ordinal-1];Need(row.SourceObservedOrdinal==x.SourceObservedOrdinal&&row.Statement==card.Condition,"ATTRIBUTION_COMPACT_NONFIGURE_STATEMENT");
            using var statement=JsonDocument.Parse(AttributionStatementJson(row.Statement));var fp=PracticeAliasFingerprintV1.Statement(statement.RootElement);
            Need(fp.StatementExactDigest==x.StatementExactDigest&&fp.ReadingCandidateDigest==x.ReadingCandidateDigest&&exacts.Add(fp.StatementExactDigest)&&readings.Add(fp.ReadingCandidateDigest),"ATTRIBUTION_COMPACT_NONFIGURE_STATEMENT");
        }
        return new(new AttributionWitness(CompactNonfigureSchema,CompactNonfigurePdf,108,[]),pdfCounts,new(StringComparer.Ordinal),CompactNonfigure:new(selected));
    }
    internal static bool CompactNonfigureSelectionMatches(Entry row,Evidence e,CompactNonfigureSelected x)=>e.Attribution is {} p&&p.CompactNonfigureSelection is {} m&&x.TaskId==row.TaskId&&x.SourceId==row.SourceId&&x.ExpectedRevision==row.ExpectedRevision&&x.ExpectedDigest==row.ExpectedDigest&&x.Ordinal==p.HistoricalOrdinal&&x.SourceUuid==e.ObservedSourceId&&x.SourceUrl==e.SourceRef&&x.RawBankBadge==e.RawLabel&&x.StatementExactDigest==p.StatementExactDigest&&x.ReadingCandidateDigest==m.ReadingCandidateDigest;
    private static void ValidateCompactNonfigureSelected(Entry row,Evidence e,CompactNonfigureVerifiedCorpus corpus)=>Need(corpus.Selected.TryGetValue(row.TaskId,out var x)&&CompactNonfigureSelectionMatches(row,e,x),"ATTRIBUTION_COMPACT_NONFIGURE_SELECTED_STALE");
}
