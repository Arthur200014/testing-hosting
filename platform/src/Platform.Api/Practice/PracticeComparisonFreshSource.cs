using System.Globalization;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // Original PDF/complete normalized source capture 31, freshly corroborated
    // against a second actual normal UI observation. Fresh raw TeX bytes and
    // the original separate receipt were not retained, and no new PDF export.
    // Exactly 30 existing native rows are eligible; missing ordinal20 held.
    private const string AttributionComparisonFresh="exact-original-comparison-fresh-corroboration-v1";
    private const string ComparisonSchema="tas-original-pdf-comparison-fresh-corroboration-v1";
    private const string ComparisonPdf="5d285e5020767c76b84d92a95f8ed0c460e370e568c0e4d68d99869d7bd4e7ec";
    private const string ComparisonRaw="fb8c8edca3d3759980521027b895ac72b5be15181f7e87663506197e05ecaef1";
    private const string ComparisonMap="0bb3966aba748ebd07f7c86ea96d90d1cb7881d5027241adcf2ecea5b886e7cc";
    private const string ComparisonWitness="3d727772bc492891c682861e34c0cfdd18d62b992a3d62fc207085f9fd388f5d";
    private const string ComparisonSelection="ed2635c529a8839baa8ae52a2d0a71e121cbc45e81deacd2baa8cc0b84697801";
    private const string ComparisonFreshRows="c107509c9267ef3dd13a8c8cc39a4bdd0b71c3214b8a403fce7cbc8dab67c4c7";
    private const string ComparisonFreshCompact="8ca0289b75e2201ed3ec651a1c92f67801ef8fd7c4acd84b8da86778f4e89cc9";
    private const string ComparisonFreshBadge="0619cd6cf937f0ad30cd600d2d10949c424d96a4afb92499a3c74a669104ff8a";
    private const string ComparisonRoute="https://bank-zadach.ru/tasks/3e32511d-2e90-454b-969a-a7c96181e5df";
    private const string ComparisonStart="2026-12-29T17:28:56.166Z",ComparisonEnd="2026-12-29T17:29:06.865Z",ComparisonExport="2026-12-29T17:29:16.298Z",ComparisonFreshStart="2026-12-29T22:25:09.080Z",ComparisonFreshEnd="2026-12-29T22:25:26.218Z";
    private const string ComparisonTopic="Анализ утверждений",ComparisonSubtopic="Сравнение и упорядочивание величин";
    private const string ComparisonFinal="В ответе запишите номера выбранных утверждений без пробелов, запятых и других дополнительных символов.";
    private const string ComparisonSourceProof="user-visible hydrated card; full exact normalized condition; PDF exported with solutions, main method, explanations off; TAS join still pending";
    internal sealed record ComparisonFreshSelectionProof(string SelectionFile,string SelectionSha256,string OriginalMapFile,string OriginalMapSha256,string FreshRowsFile,string FreshRowsSha256,string FreshCompactFile,string FreshCompactSha256,string FreshBadgeFile,string FreshBadgeSha256,string ReadingCandidateDigest,string FreshObservedStartUtc,string FreshObservedEndUtc,bool? OriginalSeparateReceiptRetained=null,bool? FreshObservationReexportedPdf=null,bool? FreshRawTexBytesRetained=null,bool? FreshObservationVerified=null,bool? FullSourceCorpusObservedByFreshCapture=null);
    internal sealed record ComparisonFreshSelected(int Ordinal,Guid TaskId,string SourceId,int ExpectedRevision,string ExpectedDigest,string SourceUuid,string SourceUrl,int SourceObservedOrdinal,string SourceRawLineSha256,string SourceConditionSha256,string RawBankBadge,string StatementExactDigest,string ReadingCandidateDigest);
    private sealed record ComparisonFreshWitnessRow(int Ordinal,string OriginalPdfCondition,string SourceCondition,int SourceObservedOrdinal,string Status,JsonElement? Blocks=null);
    private sealed record ComparisonFreshWitnessDoc(string Schema,string SourcePdfSha256,int SourceCount,ComparisonFreshWitnessRow[] Rows);
    private sealed record ComparisonFreshCard(string Uuid,string Url,int Ordinal,string Condition,string RawLineSha256);
    private sealed record ComparisonFreshVerifiedCorpus(Dictionary<Guid,ComparisonFreshSelected> Selected);
    private static bool IsComparisonFreshSource(Evidence e)=>IsAttribution(e)&&e.Attribution!.CorpusMode==AttributionComparisonFresh;
    internal static bool ComparisonFreshScopeIsReviewed(PdfAttributionProof p,Evidence e)=>p.CorpusMode==AttributionComparisonFresh&&p.ComparisonFreshSelection is {} m&&p.SourcePdfSha256==ComparisonPdf&&p.HistoricalPdfSha256==ComparisonPdf&&p.SourcePdfOrdinal==p.HistoricalOrdinal&&p.HistoricalOrdinal is >=1 and <=31 and not 20&&p.SourceCount==31&&
        p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&p.Number==8&&p.Topic==ComparisonTopic&&p.Subtopic==ComparisonSubtopic&&p.ThematicUrl==ComparisonRoute&&p.CapturedUtc==ComparisonStart&&p.WitnessSha256==ComparisonWitness&&e.CaptureSha256==ComparisonRaw&&
        m.SelectionSha256==ComparisonSelection&&m.SelectionFile=="captures/"+ComparisonSelection+".json"&&m.OriginalMapSha256==ComparisonMap&&m.OriginalMapFile=="captures/"+ComparisonMap+".tsv"&&m.FreshRowsSha256==ComparisonFreshRows&&m.FreshRowsFile=="captures/"+ComparisonFreshRows+".json"&&m.FreshCompactSha256==ComparisonFreshCompact&&m.FreshCompactFile=="captures/"+ComparisonFreshCompact+".json"&&m.FreshBadgeSha256==ComparisonFreshBadge&&m.FreshBadgeFile=="captures/"+ComparisonFreshBadge+".json"&&ValidHash(m.ReadingCandidateDigest)&&m.FreshObservedStartUtc==ComparisonFreshStart&&m.FreshObservedEndUtc==ComparisonFreshEnd&&m.OriginalSeparateReceiptRetained is false&&m.FreshObservationReexportedPdf is false&&m.FreshRawTexBytesRetained is false&&m.FreshObservationVerified is true&&m.FullSourceCorpusObservedByFreshCapture is true&&
        p.ObservationFile is null&&p.ObservationSha256 is null&&p.StatementStructureDigest is null&&p.CompatibleCorpusMode is null&&p.NativeSelection is null&&p.PreservedSolutionAssets is null&&p.MixedInlineSelection is null&&p.NumberedTextSelection is null&&p.FormulaProseSelection is null&&p.ProfileNativeSelection is null&&p.CompactNonfigureSelection is null&&p.ConstructTextSelection is null&&e.RawLabel=="ФИПИ"&&e.BankId=="bank-zadach-fipi";
    internal static void RequireComparisonFreshBatch(Evidence[] all,int entries)
    {
        var selected=all.Where(IsComparisonFreshSource).ToArray();if(selected.Length==0)return;
        Need(all.Length==entries&&selected.Length==entries&&entries==30&&selected.All(x=>ComparisonFreshScopeIsReviewed(x.Attribution!,x))&&selected.Select(x=>x.Attribution!.HistoricalOrdinal).Order().SequenceEqual(Enumerable.Range(1,31).Where(x=>x!=20)),"ATTRIBUTION_COMPARISON_FRESH_FULL_SELECTION");
    }
    private static bool ValidComparisonText(string? t)=>t is not null&&ValidText(t,8192)&&!t.Contains('$')&&!t.Contains('\\')&&t.IsNormalized(NormalizationForm.FormC)&&AttributionText(t,false)==t;
    private static string[]? SplitComparison(string text)
    {
        if(!ValidComparisonText(text))return null;
        var parts=Regex.Split(text,@"(?=\b[1-4]\) |В ответе запишите номера)").Select(x=>x.Trim()).ToArray();
        return parts.Length==6&&parts.All(ValidComparisonText)&&parts[5]==ComparisonFinal&&Enumerable.Range(1,4).All(i=>parts[i].StartsWith(i.ToString(CultureInfo.InvariantCulture)+") ",StringComparison.Ordinal))?parts:null;
    }
    internal static string[]? RenderComparisonFresh(int ordinal,string pdf,string source)
    {
        if(ordinal is <1 or >31 or 20||!ValidComparisonText(pdf)||!ValidComparisonText(source))return null;
        if(ordinal==30)
        {
            // Exactly this reviewed original typography: PDF uses open degree
            // plus space; visible source uses U+00B0, current native U+25E6.
            if(Regex.Matches(pdf,"◦ С").Count!=3||pdf.Replace("◦ С","°С",StringComparison.Ordinal)!=source)return null;
            return SplitComparison(pdf.Replace("◦ С","◦С",StringComparison.Ordinal));
        }
        return pdf==source?SplitComparison(pdf):null;
    }
    internal static bool ValidComparisonFreshBlocks(JsonElement blocks)
    {
        if(blocks.ValueKind!=JsonValueKind.Array||blocks.GetArrayLength()!=6||!UniqueKeys(blocks))return false;
        var texts=new List<string>();foreach(var b in blocks.EnumerateArray())
        {
            if(!ExactHomogeneousFields(b,["type","text"])||b.GetProperty("type").ValueKind!=JsonValueKind.String||b.GetProperty("type").GetString()!="text"||b.GetProperty("text").ValueKind!=JsonValueKind.String||!ValidComparisonText(b.GetProperty("text").GetString()))return false;
            texts.Add(b.GetProperty("text").GetString()!);
        }
        return SplitComparison(string.Join(" ",texts)) is {} parts&&parts.SequenceEqual(texts,StringComparer.Ordinal);
    }
    private static readonly JsonSerializerOptions ComparisonFreshJson=new(){Encoder=JavaScriptEncoder.UnsafeRelaxedJsonEscaping};
    internal static byte[] ComparisonFreshCompactBytes(object?[][] rows)=>JsonSerializer.SerializeToUtf8Bytes(rows,ComparisonFreshJson);
    internal static (int Chars,string Fnv) ComparisonFreshFingerprint(byte[] compact)
    {
        var text=new UTF8Encoding(false,true).GetString(compact);uint fnv=2166136261;foreach(var c in text)fnv=unchecked((fnv^c)*16777619u);return(text.Length,fnv.ToString("x8",CultureInfo.InvariantCulture));
    }
    private static VerifiedAttributionCorpus ValidateComparisonFreshCorpus(PdfAttributionProof p,Evidence e,byte[] raw,byte[] originalMap,byte[] freshRows,byte[] freshCompact,byte[] freshBadge,byte[] witnessBytes,byte[] selectionBytes,CancellationToken ct)
    {
        Need(ComparisonFreshScopeIsReviewed(p,e)&&raw.Length==56244&&Hash(raw)==ComparisonRaw&&originalMap.Length==3162&&Hash(originalMap)==ComparisonMap&&freshRows.Length==30701&&Hash(freshRows)==ComparisonFreshRows&&freshCompact.Length==30794&&Hash(freshCompact)==ComparisonFreshCompact&&freshBadge.Length==4084&&Hash(freshBadge)==ComparisonFreshBadge&&witnessBytes.Length==93768&&Hash(witnessBytes)==ComparisonWitness&&selectionBytes.Length==23944&&Hash(selectionBytes)==ComparisonSelection,"ATTRIBUTION_COMPARISON_FRESH_REVIEWED");
        string mapText;string rawText;try{var utf8=new UTF8Encoding(false,true);mapText=utf8.GetString(originalMap);rawText=utf8.GetString(raw);}catch(DecoderFallbackException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ATTRIBUTION_COMPARISON_FRESH_CAPTURE");}
        var mapLines=mapText.Split('\n');if(mapLines.Length>0&&mapLines[^1]=="")mapLines=mapLines[..^1];Need(mapLines.Length==31&&!mapText.Contains('\r')&&!mapText.StartsWith('\ufeff'),"ATTRIBUTION_COMPARISON_FRESH_MAP");
        var byUuid=new Dictionary<string,string>(StringComparer.Ordinal);var mapConditions=new HashSet<string>(StringComparer.Ordinal);var mapOrder=new List<string>();foreach(var line in mapLines)
        {
            var parts=line.Split(' ');Need(parts.Length==2&&Guid.TryParseExact(parts[0],"D",out var id)&&id!=Guid.Empty&&id.ToString("D")==parts[0]&&ValidHash(parts[1])&&byUuid.TryAdd(parts[0],parts[1])&&mapConditions.Add(parts[1]),"ATTRIBUTION_COMPARISON_FRESH_MAP");mapOrder.Add(parts[0]);
        }
        var lines=rawText.Split('\n');if(lines.Length>0&&lines[^1]=="")lines=lines[..^1];Need(lines.Length==31&&lines.All(x=>x.Length is >0 and <=65536)&&!rawText.Contains('\r')&&!rawText.StartsWith('\ufeff'),"ATTRIBUTION_COMPARISON_FRESH_CAPTURE");
        var cards=new Dictionary<string,ComparisonFreshCard>(StringComparer.Ordinal);var freshR=new List<object?[]>();var freshC=new List<object?[]>();var freshB=new List<object?[]>();int ordinal=0;
        string[] fields=["observedOrdinal","sourceUuid","sourceUrl","topic","subtopic","number","exam","subject","thematicUrl","selectedFilter","rawBankBadge","sourceCondition","sourceFigureCount","observedAt","exportedAt","reexportPdfSha256","sourceProof"];
        foreach(var line in lines)
        {
            ct.ThrowIfCancellationRequested();ordinal++;using var cd=JsonDocument.Parse(line);var r=cd.RootElement;Need(ExactHomogeneousFields(r,fields),"ATTRIBUTION_COMPARISON_FRESH_CAPTURE");
            string Text(string name){var v=r.GetProperty(name);Need(v.ValueKind==JsonValueKind.String,"ATTRIBUTION_COMPARISON_FRESH_CAPTURE");return v.GetString()!;}
            var u=Text("sourceUuid");var url=Text("sourceUrl");var t=Text("sourceCondition");var ch=Hash(Encoding.UTF8.GetBytes(t));
            Need(mapOrder[ordinal-1]==u&&byUuid.GetValueOrDefault(u)==ch&&url=="https://bank-zadach.ru/task/"+u&&Text("rawBankBadge")=="ФИПИ"&&r.GetProperty("observedOrdinal").GetInt32()==ordinal&&r.GetProperty("number").GetInt32()==8&&r.GetProperty("sourceFigureCount").GetInt32()==0&&Text("exam")==p.Exam&&Text("subject")==p.Subject&&Text("topic")==ComparisonTopic&&Text("subtopic")==ComparisonSubtopic&&Text("thematicUrl")==ComparisonRoute&&Text("selectedFilter")=="Все банки"&&Text("observedAt")==ComparisonEnd&&Text("exportedAt")==ComparisonExport&&Text("reexportPdfSha256")==ComparisonPdf&&Text("sourceProof")==ComparisonSourceProof&&ValidComparisonText(t)&&cards.TryAdd(u,new(u,url,ordinal,t,Hash(Encoding.UTF8.GetBytes(line)))),"ATTRIBUTION_COMPARISON_FRESH_CAPTURE");
            freshR.Add([ordinal,u,new[]{"ФИПИ"},t,0]);freshC.Add([ordinal.ToString(CultureInfo.InvariantCulture),u,"ФИПИ",t,null]);freshB.Add([ordinal,"/task/"+u,new[]{"ФИПИ"},ch,0]);
        }
        Need(ComparisonFreshCompactBytes(freshR.ToArray()).AsSpan().SequenceEqual(freshRows)&&ComparisonFreshCompactBytes(freshC.ToArray()).AsSpan().SequenceEqual(freshCompact)&&ComparisonFreshCompactBytes(freshB.ToArray()).AsSpan().SequenceEqual(freshBadge),"ATTRIBUTION_COMPARISON_FRESH_CORROBORATION");var fnv=ComparisonFreshFingerprint(freshCompact);Need(fnv.Chars==17845&&fnv.Fnv=="46bc7ef2","ATTRIBUTION_COMPARISON_FRESH_CORROBORATION");
        using(var wd=JsonDocument.Parse(witnessBytes))
        {
            var r=wd.RootElement;Need(UniqueKeys(r)&&ExactHomogeneousFields(r,["schema","sourcePdfSha256","sourceCount","rows"])&&r.GetProperty("rows").ValueKind==JsonValueKind.Array&&r.GetProperty("rows").GetArrayLength()==31,"ATTRIBUTION_COMPARISON_FRESH_WITNESS");int n=0;
            foreach(var row in r.GetProperty("rows").EnumerateArray())
            {
                n++;bool selected=n!=20;Need(ExactHomogeneousFields(row,selected?["ordinal","originalPdfCondition","sourceCondition","sourceObservedOrdinal","status","blocks"]:["ordinal","originalPdfCondition","sourceCondition","sourceObservedOrdinal","status"])&&row.GetProperty("ordinal").GetInt32()==n&&row.GetProperty("sourceObservedOrdinal").GetInt32() is >=1 and <=31&&row.GetProperty("originalPdfCondition").ValueKind==JsonValueKind.String&&ValidComparisonText(row.GetProperty("originalPdfCondition").GetString())&&row.GetProperty("sourceCondition").ValueKind==JsonValueKind.String&&ValidComparisonText(row.GetProperty("sourceCondition").GetString())&&row.GetProperty("status").GetString()==(n==20?"held-absent-current":n==30?"exact-native-open-degree":"exact-native")&&(!selected||ValidComparisonFreshBlocks(row.GetProperty("blocks"))),"ATTRIBUTION_COMPARISON_FRESH_WITNESS");
            }
        }
        var w=JsonSerializer.Deserialize<ComparisonFreshWitnessDoc>(witnessBytes,Json);Need(w is not null&&w.Schema==ComparisonSchema&&w.SourcePdfSha256==ComparisonPdf&&w.SourceCount==31&&w.Rows.Length==31&&w.Rows.Select(x=>x.SourceObservedOrdinal).Order().SequenceEqual(Enumerable.Range(1,31)),"ATTRIBUTION_COMPARISON_FRESH_WITNESS");
        var sourceSeen=new HashSet<string>(StringComparer.Ordinal);foreach(var row in w.Rows)
        {
            var normalized=row.Ordinal==30?row.OriginalPdfCondition.Replace("◦ С","°С",StringComparison.Ordinal):row.OriginalPdfCondition;
            var card=cards[mapOrder[row.SourceObservedOrdinal-1]];Need(normalized==row.SourceCondition&&row.SourceCondition==card.Condition&&sourceSeen.Add(row.SourceCondition),"ATTRIBUTION_COMPARISON_FRESH_WITNESS");
        }
        using(var sd=JsonDocument.Parse(selectionBytes))
        {
            var a=sd.RootElement;Need(UniqueKeys(a)&&a.ValueKind==JsonValueKind.Array&&a.GetArrayLength()==30&&a.EnumerateArray().All(x=>ExactHomogeneousFields(x,["ordinal","taskId","sourceId","expectedRevision","expectedDigest","sourceUuid","sourceUrl","sourceObservedOrdinal","sourceRawLineSha256","sourceConditionSha256","rawBankBadge","statementExactDigest","readingCandidateDigest"])),"ATTRIBUTION_COMPARISON_FRESH_SELECTED");
        }
        var entries=JsonSerializer.Deserialize<ComparisonFreshSelected[]>(selectionBytes,Json);Need(entries is not null&&entries.Length==30&&entries.Select(x=>x.Ordinal).SequenceEqual(Enumerable.Range(1,31).Where(x=>x!=20)),"ATTRIBUTION_COMPARISON_FRESH_SELECTED");
        var selectedRows=new Dictionary<Guid,ComparisonFreshSelected>();var usedSources=new HashSet<string>(StringComparer.Ordinal);var exacts=new HashSet<string>(StringComparer.Ordinal);var readings=new HashSet<string>(StringComparer.Ordinal);
        foreach(var x in entries)
        {
            Need(x.TaskId!=Guid.Empty&&x.ExpectedRevision>0&&ValidHash(x.ExpectedDigest)&&x.SourceId=="pdf:"+ComparisonPdf+":"+x.Ordinal.ToString(CultureInfo.InvariantCulture)&&selectedRows.TryAdd(x.TaskId,x)&&usedSources.Add(x.SourceUuid)&&x.RawBankBadge=="ФИПИ","ATTRIBUTION_COMPARISON_FRESH_SELECTED");
            Need(cards.TryGetValue(x.SourceUuid,out var card)&&card.Url==x.SourceUrl&&card.Ordinal==x.SourceObservedOrdinal&&card.RawLineSha256==x.SourceRawLineSha256&&Hash(Encoding.UTF8.GetBytes(card.Condition))==x.SourceConditionSha256,"ATTRIBUTION_COMPARISON_FRESH_SELECTED");
            var row=w.Rows[x.Ordinal-1];var parts=RenderComparisonFresh(x.Ordinal,row.OriginalPdfCondition,row.SourceCondition);Need(parts is not null&&row.SourceObservedOrdinal==x.SourceObservedOrdinal&&row.SourceCondition==card.Condition&&row.Blocks is {} b&&ValidComparisonFreshBlocks(b),"ATTRIBUTION_COMPARISON_FRESH_STATEMENT");
            var bs=row.Blocks!.Value;Need(bs.EnumerateArray().Select(z=>z.GetProperty("text").GetString()!).SequenceEqual(parts,StringComparer.Ordinal),"ATTRIBUTION_COMPARISON_FRESH_STATEMENT");
            var fp=PracticeAliasFingerprintV1.Statement(bs);Need(fp.StatementExactDigest==x.StatementExactDigest&&fp.ReadingCandidateDigest==x.ReadingCandidateDigest&&exacts.Add(fp.StatementExactDigest)&&readings.Add(fp.ReadingCandidateDigest),"ATTRIBUTION_COMPARISON_FRESH_STATEMENT");
        }
        return new(new AttributionWitness(ComparisonSchema,ComparisonPdf,31,[]),new(StringComparer.Ordinal),new(StringComparer.Ordinal),ComparisonFresh:new(selectedRows));
    }
    internal static bool ComparisonFreshSelectionMatches(Entry row,Evidence e,ComparisonFreshSelected x)=>e.Attribution is {} p&&p.ComparisonFreshSelection is {} m&&x.TaskId==row.TaskId&&x.SourceId==row.SourceId&&x.ExpectedRevision==row.ExpectedRevision&&x.ExpectedDigest==row.ExpectedDigest&&x.Ordinal==p.HistoricalOrdinal&&x.SourceUuid==e.ObservedSourceId&&x.SourceUrl==e.SourceRef&&x.RawBankBadge==e.RawLabel&&x.StatementExactDigest==p.StatementExactDigest&&x.ReadingCandidateDigest==m.ReadingCandidateDigest;
    private static void ValidateComparisonFreshSelected(Entry row,Evidence e,ComparisonFreshVerifiedCorpus corpus)=>Need(corpus.Selected.TryGetValue(row.TaskId,out var x)&&ComparisonFreshSelectionMatches(row,e,x),"ATTRIBUTION_COMPARISON_FRESH_SELECTED_STALE");
}
