using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // Reviewed original Base08 sets corpus: complete exact 36 source cards,
    // ordered native six-block statements, no source figures. This does not
    // attest the correctness of stored private answers or solutions.
    private const string AttributionNumberedText="exact-legacy-numbered-text-v1";
    private const string NumberedPdfSha="1cb339bfb6986d391ef8e2540e2da892ff7a923fe56108a4e2fea94bbba2c225";
    private const string NumberedRawSha="21da01a82087e46bcbb339b3b71fb7889db149cd4fa9dd476d279c47dae2148a";
    private const string NumberedWitnessSha="0e097b9c1d62608278f43b326e723ddc5b423c5f022662186238ebec264b727c";
    private const string NumberedSelectionSha="c2cb542676c3c9e9c6a2ee96855ab3de62c0b75b8d5c93967730c5da5ac8554b";
    private const string NumberedRoute="https://bank-zadach.ru/tasks/677cb401-7912-47ac-8be0-2aa4dc271b39";
    private const string NumberedTopic="Анализ утверждений",NumberedSubtopic="Логические утверждения о множествах",NumberedStart="2026-12-29T02:25:27.164Z";
    private const string NumberedFinal="В ответе запишите номера выбранных утверждений без пробелов, запятых и других дополнительных символов.";
    private const string NumberedNumericPattern=@"(?<![\p{L}\p{N}\p{M}_])\$([0-9]+)\$(?![\p{L}\p{N}\p{M}_])";
    internal sealed record NumberedTextSelectionProof(string SelectionFile,string SelectionSha256,string ReadingCandidateDigest);
    internal sealed record NumberedTextSelected(Guid TaskId,int ExpectedRevision,string ExpectedContentDigest,string ArchivedSourceId,int Ordinal,string SourceUuid,string SourceUrl,int ObservedOrdinal,string SourceRawLineSha256,string StatementExactDigest,string ReadingCandidateDigest);
    private sealed record NumberedTextRawCard(string Uuid,string Href,int Ordinal,string RawLineSha256,string Text);
    private sealed record NumberedTextVerifiedCorpus(Dictionary<Guid,NumberedTextSelected> Selected);
    private static bool IsNumberedTextSource(Evidence e)=>IsAttribution(e)&&e.Attribution!.CorpusMode==AttributionNumberedText;
    internal static bool NumberedTextScopeIsReviewed(PdfAttributionProof p,Evidence e)=>p.CorpusMode==AttributionNumberedText&&p.NumberedTextSelection is {} m&&p.SourceCount==36&&
        p.SourcePdfSha256==NumberedPdfSha&&p.HistoricalPdfSha256==NumberedPdfSha&&p.SourcePdfOrdinal==p.HistoricalOrdinal&&p.WitnessSha256==NumberedWitnessSha&&e.CaptureSha256==NumberedRawSha&&
        p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&p.Number==8&&p.Topic==NumberedTopic&&p.Subtopic==NumberedSubtopic&&p.ThematicUrl==NumberedRoute&&p.CapturedUtc==NumberedStart&&
        p.ObservationFile is null&&p.ObservationSha256 is null&&p.StatementStructureDigest is null&&p.CompatibleCorpusMode is null&&p.NativeSelection is null&&p.PreservedSolutionAssets is null&&e.RawLabel=="ФИПИ"&&e.BankId=="bank-zadach-fipi"&&
        m.SelectionSha256==NumberedSelectionSha&&m.SelectionFile=="captures/"+NumberedSelectionSha+".json"&&ValidHash(m.ReadingCandidateDigest);
    internal static void RequireNumberedTextBatch(Evidence[] all,int entries)
    {
        var numbered=all.Where(IsNumberedTextSource).ToArray();if(numbered.Length==0)return;
        Need(entries==36&&all.Length==36&&numbered.Length==36&&numbered.All(x=>NumberedTextScopeIsReviewed(x.Attribution!,x))&&numbered.Select(x=>x.Attribution!.HistoricalOrdinal).Order().SequenceEqual(Enumerable.Range(1,36)),"ATTRIBUTION_NUMBERED_TEXT_FULL_BATCH");
    }
    private static string[]? SplitNumberedText(string condition)
    {
        if(!ValidText(condition,8192))return null;
        var parts=Regex.Split(condition,@" (?=[1-4]\)|В ответе запишите номера)");
        return parts.Length==6&&parts.All(x=>ValidText(x,8192))&&parts[5]==NumberedFinal&&Enumerable.Range(1,4).All(i=>parts[i].StartsWith(i.ToString(CultureInfo.InvariantCulture)+") ",StringComparison.Ordinal))?parts:null;
    }
    internal static string[]? RenderNumberedTextSource(string? raw)
    {
        if(!ValidText(raw,8192)||raw!.Contains("$$",StringComparison.Ordinal))return null;
        var condition=Regex.Replace(raw!,NumberedNumericPattern,"$1");if(condition.Contains('$')||condition.Contains('\\'))return null;
        // Only observed source punctuation boundary: one space after a period
        // before a literal numbered assertion or the fixed final instruction.
        condition=Regex.Replace(condition,@"(?<=\.)\s*(?=[1-4]\)|В ответе запишите номера)"," ");
        return SplitNumberedText(AttributionText(condition,false));
    }
    internal static bool ValidNumberedTextBlocks(JsonElement blocks)
    {
        if(blocks.ValueKind!=JsonValueKind.Array||blocks.GetArrayLength()!=6||!UniqueKeys(blocks))return false;
        var texts=new List<string>(6);
        foreach(var b in blocks.EnumerateArray())
        {
            if(!ExactHomogeneousFields(b,["type","text"])||b.GetProperty("type").ValueKind!=JsonValueKind.String||b.GetProperty("type").GetString()!="text"||b.GetProperty("text").ValueKind!=JsonValueKind.String)return false;
            texts.Add(b.GetProperty("text").GetString()!);
        }
        var parts=SplitNumberedText(string.Join(" ",texts));return parts is not null&&parts.SequenceEqual(texts,StringComparer.Ordinal);
    }
    private static VerifiedAttributionCorpus ValidateNumberedTextCorpus(PdfAttributionProof p,Evidence e,byte[] raw,byte[] witnessBytes,byte[] selectedBytes,CancellationToken ct)
    {
        Need(NumberedTextScopeIsReviewed(p,e)&&raw.Length==85644&&Hash(raw)==NumberedRawSha&&witnessBytes.Length==51639&&Hash(witnessBytes)==NumberedWitnessSha&&selectedBytes.Length==24850&&Hash(selectedBytes)==NumberedSelectionSha,"ATTRIBUTION_NUMBERED_TEXT_REVIEWED");
        using(var wd=JsonDocument.Parse(witnessBytes))
        {
            var r=wd.RootElement;Need(ExactHomogeneousFields(r,["schema","sourcePdfSha256","count","rows"])&&r.GetProperty("rows").ValueKind==JsonValueKind.Array&&
                r.GetProperty("rows").EnumerateArray().All(x=>ExactHomogeneousFields(x,["ordinal","blocks"])),"ATTRIBUTION_NUMBERED_TEXT_WITNESS");
        }
        var witness=JsonSerializer.Deserialize<AttributionWitness>(witnessBytes,Json);
        Need(witness is not null&&witness.Schema=="tas-attribution-pdf-statement-corpus-v1"&&witness.SourcePdfSha256==NumberedPdfSha&&witness.Count==36&&witness.Rows is {Length:36}&&
            witness.Rows.All(x=>x is not null&&x.Statement is null&&x.Blocks is {} b&&ValidNumberedTextBlocks(b))&&witness.Rows.Select(x=>x.Ordinal).SequenceEqual(Enumerable.Range(1,36)),"ATTRIBUTION_NUMBERED_TEXT_WITNESS");
        string PdfText(AttributionWitnessRow x)=>string.Join(" ",x.Blocks!.Value.EnumerateArray().Select(b=>b.GetProperty("text").GetString()!));
        var pdfCounts=new Dictionary<string,int>(StringComparer.Ordinal);foreach(var row in witness.Rows)Need(pdfCounts.TryAdd(PdfText(row),1),"ATTRIBUTION_NUMBERED_TEXT_DUPLICATE");
        string rawText;try{rawText=new UTF8Encoding(false,true).GetString(raw);}catch(DecoderFallbackException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ATTRIBUTION_NUMBERED_TEXT_CAPTURE");}
        var lines=rawText.Split('\n');if(lines.Length>0&&lines[^1]=="")lines=lines[..^1];
        Need(lines.Length==36&&lines.All(x=>x.Length is >0 and <=65536)&&!rawText.Contains('\r')&&!rawText.StartsWith('\ufeff'),"ATTRIBUTION_NUMBERED_TEXT_CAPTURE");
        var cards=new Dictionary<string,NumberedTextRawCard>(StringComparer.Ordinal);var sourceTexts=new HashSet<string>(StringComparer.Ordinal);int ordinal=0,wrappers=0;
        foreach(var line in lines)
        {
            ct.ThrowIfCancellationRequested();ordinal++;using var cd=JsonDocument.Parse(line);var r=cd.RootElement;Need(ExactHomogeneousFields(r,AttributionLegacyCardFields),"ATTRIBUTION_NUMBERED_TEXT_CAPTURE");
            string Text(string name){var v=r.GetProperty(name);Need(v.ValueKind==JsonValueKind.String,"ATTRIBUTION_NUMBERED_TEXT_CAPTURE");return v.GetString()!;}
            var uuid=Text("sourceUuid");var href=Text("sourceUrl");var rawCondition=Text("sourceConditionLatex");var badges=r.GetProperty("rawBankBadgeTokens");
            Need(Guid.TryParseExact(uuid,"D",out var id)&&id!=Guid.Empty&&uuid==id.ToString("D")&&href=="https://bank-zadach.ru/task/"+uuid&&Text("rawBankBadge")=="ФИПИ"&&badges.ValueKind==JsonValueKind.Array&&badges.GetArrayLength()==1&&badges[0].GetString()=="ФИПИ"&&
                r.GetProperty("observedOrdinal").GetInt32()==ordinal&&r.GetProperty("number").GetInt32()==8&&Text("track")=="ege_math_base"&&Text("exam")==p.Exam&&Text("subject")==p.Subject&&Text("topic")==NumberedTopic&&Text("subtopic")==NumberedSubtopic&&Text("thematicUrl")==NumberedRoute&&
                Text("rawBankBadgeStatus")=="observed from fully hydrated same card"&&r.GetProperty("sourceFigureAlt").ValueKind==JsonValueKind.Null&&r.GetProperty("figureBytesVerified").ValueKind==JsonValueKind.False&&r.GetProperty("selectedBank").ValueKind==JsonValueKind.Null&&
                Text("expectedPdfSha256")==NumberedPdfSha&&Text("reexportPdfSha256")==NumberedPdfSha&&Text("observationStartUtc")==NumberedStart&&ExactUtc(Text("observedUtc"))&&DateTimeOffset.Parse(Text("observedUtc"),CultureInfo.InvariantCulture)>=DateTimeOffset.Parse(NumberedStart,CultureInfo.InvariantCulture)&&
                Text("evidenceStatus")=="exact verified PDF hash and rendered card condition; requires content match, never ordinal","ATTRIBUTION_NUMBERED_TEXT_CAPTURE");
            wrappers+=Regex.Matches(rawCondition,NumberedNumericPattern).Count;var parts=RenderNumberedTextSource(rawCondition);Need(parts is not null,"ATTRIBUTION_NUMBERED_TEXT_CAPTURE");var text=string.Join(" ",parts);
            Need(sourceTexts.Add(text)&&cards.TryAdd(uuid,new(uuid,href,ordinal,Hash(Encoding.UTF8.GetBytes(line)),text)),"ATTRIBUTION_NUMBERED_TEXT_DUPLICATE");
        }
        Need(wrappers==287&&cards.Count==36&&sourceTexts.SetEquals(pdfCounts.Keys),"ATTRIBUTION_NUMBERED_TEXT_CORPUS");
        using(var sd=JsonDocument.Parse(selectedBytes))
        {
            var a=sd.RootElement;Need(UniqueKeys(a)&&a.ValueKind==JsonValueKind.Array&&a.GetArrayLength()==36&&a.EnumerateArray().All(x=>ExactHomogeneousFields(x,["taskId","expectedRevision","expectedContentDigest","archivedSourceId","ordinal","sourceUuid","sourceUrl","observedOrdinal","sourceRawLineSha256","statementExactDigest","readingCandidateDigest"])),"ATTRIBUTION_NUMBERED_TEXT_SELECTED");
        }
        var entries=JsonSerializer.Deserialize<NumberedTextSelected[]>(selectedBytes,Json);
        Need(entries is not null&&entries.Length==36&&entries.All(x=>x is not null)&&entries.Select(x=>x.Ordinal).SequenceEqual(Enumerable.Range(1,36)),"ATTRIBUTION_NUMBERED_TEXT_SELECTED");
        var selected=new Dictionary<Guid,NumberedTextSelected>();var usedSources=new HashSet<string>(StringComparer.Ordinal);
        foreach(var x in entries)
        {
            Need(x.TaskId!=Guid.Empty&&x.ExpectedRevision>0&&ValidHash(x.ExpectedContentDigest)&&x.ArchivedSourceId=="pdf:"+NumberedPdfSha+":"+x.Ordinal.ToString(CultureInfo.InvariantCulture)&&selected.TryAdd(x.TaskId,x)&&usedSources.Add(x.SourceUuid),"ATTRIBUTION_NUMBERED_TEXT_SELECTED");
            Need(cards.TryGetValue(x.SourceUuid,out var card)&&card.Href==x.SourceUrl&&card.Ordinal==x.ObservedOrdinal&&card.RawLineSha256==x.SourceRawLineSha256&&card.Text==PdfText(witness.Rows[x.Ordinal-1]),"ATTRIBUTION_NUMBERED_TEXT_SELECTED");
            var fp=PracticeAliasFingerprintV1.Statement(witness.Rows[x.Ordinal-1].Blocks!.Value);Need(fp.StatementExactDigest==x.StatementExactDigest&&fp.ReadingCandidateDigest==x.ReadingCandidateDigest,"ATTRIBUTION_NUMBERED_TEXT_STATEMENT");
        }
        return new(witness,pdfCounts,new(StringComparer.Ordinal),NumberedText:new(selected));
    }
    internal static bool NumberedTextSelectionMatches(Entry row,Evidence e,NumberedTextSelected x)=>e.Attribution is {} p&&p.NumberedTextSelection is {} m&&x.TaskId==row.TaskId&&x.ArchivedSourceId==row.SourceId&&x.ExpectedRevision==row.ExpectedRevision&&x.ExpectedContentDigest==row.ExpectedDigest&&
        x.Ordinal==p.HistoricalOrdinal&&x.SourceUuid==e.ObservedSourceId&&x.SourceUrl==e.SourceRef&&x.StatementExactDigest==p.StatementExactDigest&&x.ReadingCandidateDigest==m.ReadingCandidateDigest;
    private static void ValidateNumberedTextSelected(Entry row,Evidence e,NumberedTextVerifiedCorpus corpus)=>Need(corpus.Selected.TryGetValue(row.TaskId,out var x)&&NumberedTextSelectionMatches(row,e,x),"ATTRIBUTION_NUMBERED_TEXT_SELECTED_STALE");
}
