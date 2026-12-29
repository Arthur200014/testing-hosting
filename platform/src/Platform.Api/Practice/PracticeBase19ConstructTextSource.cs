using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // One compiled, independently reviewed original PDF + actual legacy source
    // capture corpus. 40 complete observed source cards, 22 exact native
    // selections, 18 held. No fabricated detached observation receipt.
    private const string AttributionConstructText="exact-reviewed-legacy-construct-text-v1";
    private const string ConstructSchema="tas-base19-construct-public-corpus-v1";
    private const string ConstructPdf="906c350dd2c32b97268aecfa430ffe83635d7b5d561266ef0b49bff39e7c4f38";
    private const string ConstructRaw="182f835d261f846dc302dd3740a9de28735f4c0909e6cf38566d2fdd704d8100";
    private const string ConstructWitness="b27da90daeba270e5bf8b6bf787a337282dbe9ccda9c68423cb4b64a826ac867";
    private const string ConstructSelection="6373694fa88f7a39b3ce9627c6f640fa49066c4fce8e6af78526e5a161d41485";
    private const string ConstructRoute="https://bank-zadach.ru/tasks/c6477e29-f5ee-4327-8f0a-7dd6c41badd6";
    private const string ConstructStart="2026-12-29T02:23:59.839Z",ConstructEnd="2026-12-29T02:24:01.667Z";
    private const string ConstructTopic="Числа и их свойства",ConstructSubtopic="Конструирование числа из заданных цифр";
    private static readonly int[] ConstructOrdinals=[..Enumerable.Range(11,11),..Enumerable.Range(30,11)];
    internal sealed record ConstructTextSelectionProof(string SelectionFile,string SelectionSha256,string ReadingCandidateDigest,bool? OriginalSeparateReceiptRetained=null);
    private sealed record ConstructWitnessRow(int Ordinal,int Page,string[] ConditionLines,string Status,JsonElement? Blocks=null);
    private sealed record ConstructWitnessDoc(string Schema,string SourcePdfSha256,string SourceRawSha256,int SourceCount,int SelectedCount,bool ApplyReady,bool PrivateContentReviewed,ConstructWitnessRow[] Rows);
    internal sealed record ConstructTextSelected(Guid TaskId,int Ordinal,string SourceUuid,string RawBankBadge,string StatementExactDigest,string ReadingCandidateDigest,
        string SourceRawLineSha256,int SourceObservedOrdinal,string ArchivedSourceId,int ExpectedRevision,string ExpectedContentDigest);
    private sealed record ConstructCard(string Uuid,string Href,int Ordinal,string RawLineSha256,string? Rendered);
    private sealed record ConstructTextVerifiedCorpus(Dictionary<Guid,ConstructTextSelected> Selected);
    private static bool IsConstructTextSource(Evidence e)=>IsAttribution(e)&&e.Attribution!.CorpusMode==AttributionConstructText;
    internal static bool ConstructTextScopeIsReviewed(PdfAttributionProof p,Evidence e)=>p.CorpusMode==AttributionConstructText&&p.ConstructTextSelection is {} m&&
        p.SourcePdfSha256==ConstructPdf&&p.HistoricalPdfSha256==ConstructPdf&&p.HistoricalOrdinal==p.SourcePdfOrdinal&&ConstructOrdinals.Contains(p.HistoricalOrdinal)&&p.SourceCount==40&&
        p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&p.Number==19&&p.Topic==ConstructTopic&&p.Subtopic==ConstructSubtopic&&p.ThematicUrl==ConstructRoute&&p.CapturedUtc==ConstructStart&&
        p.WitnessSha256==ConstructWitness&&e.CaptureSha256==ConstructRaw&&m.SelectionSha256==ConstructSelection&&m.SelectionFile=="captures/"+ConstructSelection+".json"&&ValidHash(m.ReadingCandidateDigest)&&m.OriginalSeparateReceiptRetained is false&&
        p.ObservationFile is null&&p.ObservationSha256 is null&&p.CompatibleCorpusMode is null&&p.StatementStructureDigest is null&&p.NativeSelection is null&&p.PreservedSolutionAssets is null&&p.MixedInlineSelection is null&&p.NumberedTextSelection is null&&p.ProfileNativeSelection is null&&p.FormulaProseSelection is null&&p.CompactNonfigureSelection is null&&
        e.RawLabel=="ФИПИ"&&e.BankId=="bank-zadach-fipi";
    internal static void RequireConstructTextBatch(Evidence[] all,int entries)
    {
        var chosen=all.Where(IsConstructTextSource).ToArray();if(chosen.Length==0)return;
        Need(all.Length==entries&&chosen.Length==entries&&entries==22&&chosen.All(x=>ConstructTextScopeIsReviewed(x.Attribution!,x))&&chosen.Select(x=>x.Attribution!.HistoricalOrdinal).Order().SequenceEqual(ConstructOrdinals),"ATTRIBUTION_CONSTRUCT_TEXT_FULL_SELECTION");
    }
    private static bool ValidConstructProse(string? text)=>text is not null&&ValidText(text,8192)&&!text.Contains('$')&&!text.Contains('\\')&&text.IsNormalized(NormalizationForm.FormC)&&AttributionText(text,false)==text;
    internal static string? RenderConstructText(string? raw)
    {
        if(raw is null||!ValidText(raw,8192)||raw.Contains("$$",StringComparison.Ordinal))return null;
        var rendered=Regex.Replace(raw,@"(?<![\p{L}\p{N}\p{M}_])\$([0-9]+)\$(?![\p{L}\p{N}\p{M}_])","$1");
        return ValidConstructProse(rendered)?rendered:null;
    }
    internal static bool ValidConstructTextBlocks(JsonElement blocks)=>blocks.ValueKind==JsonValueKind.Array&&blocks.GetArrayLength()==1&&UniqueKeys(blocks)&&
        ExactHomogeneousFields(blocks[0],["type","text"])&&blocks[0].GetProperty("type").ValueKind==JsonValueKind.String&&blocks[0].GetProperty("type").GetString()=="text"&&
        blocks[0].GetProperty("text").ValueKind==JsonValueKind.String&&ValidConstructProse(blocks[0].GetProperty("text").GetString());
    private static string ConstructStatus(int ordinal)=>ordinal<=10?"held-current-statement-mismatch":ordinal is >=22 and <=29?"held-source-formatting":"exact-native";
    private static VerifiedAttributionCorpus ValidateConstructTextCorpus(PdfAttributionProof p,Evidence e,byte[] raw,byte[] witnessBytes,byte[] selectionBytes,CancellationToken ct)
    {
        Need(ConstructTextScopeIsReviewed(p,e)&&raw.Length==59095&&Hash(raw)==ConstructRaw&&witnessBytes.Length==23793&&Hash(witnessBytes)==ConstructWitness&&selectionBytes.Length==14160&&Hash(selectionBytes)==ConstructSelection,"ATTRIBUTION_CONSTRUCT_TEXT_REVIEWED");
        using(var wd=JsonDocument.Parse(witnessBytes))
        {
            var w=wd.RootElement;Need(UniqueKeys(w)&&ExactHomogeneousFields(w,["schema","sourcePdfSha256","sourceRawSha256","sourceCount","selectedCount","applyReady","privateContentReviewed","rows"])&&
                w.GetProperty("rows").ValueKind==JsonValueKind.Array&&w.GetProperty("rows").GetArrayLength()==40&&w.GetProperty("applyReady").ValueKind==JsonValueKind.False&&w.GetProperty("privateContentReviewed").ValueKind==JsonValueKind.False,"ATTRIBUTION_CONSTRUCT_TEXT_WITNESS");
            int n=0;
            foreach(var r in w.GetProperty("rows").EnumerateArray())
            {
                ct.ThrowIfCancellationRequested();n++;bool chosen=ConstructOrdinals.Contains(n);
                Need(ExactHomogeneousFields(r,chosen?["ordinal","page","conditionLines","status","blocks"]:["ordinal","page","conditionLines","status"])&&r.GetProperty("ordinal").GetInt32()==n&&r.GetProperty("page").GetInt32() is >=1 and <=22&&
                    r.GetProperty("conditionLines").ValueKind==JsonValueKind.Array&&r.GetProperty("conditionLines").GetArrayLength()>0&&r.GetProperty("conditionLines").EnumerateArray().All(x=>x.ValueKind==JsonValueKind.String&&ValidText(x.GetString(),8192))&&
                    r.GetProperty("status").GetString()==ConstructStatus(n)&&(!chosen||ValidConstructTextBlocks(r.GetProperty("blocks"))),"ATTRIBUTION_CONSTRUCT_TEXT_WITNESS");
            }
        }
        var witness=JsonSerializer.Deserialize<ConstructWitnessDoc>(witnessBytes,Json);Need(witness is not null&&witness.Schema==ConstructSchema&&witness.SourcePdfSha256==ConstructPdf&&witness.SourceRawSha256==ConstructRaw&&
            witness.SourceCount==40&&witness.SelectedCount==22&&!witness.ApplyReady&&!witness.PrivateContentReviewed&&witness.Rows.Length==40&&witness.Rows.Select(x=>x.Page).SequenceEqual(witness.Rows.Select(x=>x.Page).Order()),"ATTRIBUTION_CONSTRUCT_TEXT_WITNESS");
        var pdfTexts=witness.Rows.ToDictionary(x=>x.Ordinal,x=>string.Join(" ",x.ConditionLines));Need(pdfTexts.Count==40&&pdfTexts.Values.All(x=>ValidText(x,8192)),"ATTRIBUTION_CONSTRUCT_TEXT_WITNESS");
        var pdfCounts=pdfTexts.Values.GroupBy(x=>x,StringComparer.Ordinal).ToDictionary(x=>x.Key,x=>x.Count(),StringComparer.Ordinal);Need(pdfCounts.Count==40,"ATTRIBUTION_CONSTRUCT_TEXT_DUPLICATE");
        string rawText;try{rawText=new UTF8Encoding(false,true).GetString(raw);}catch(DecoderFallbackException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ATTRIBUTION_CONSTRUCT_TEXT_CAPTURE");}
        var lines=rawText.Split('\n');if(lines.Length>0&&lines[^1]=="")lines=lines[..^1];
        Need(lines.Length==40&&lines.All(x=>x.Length is >0 and <=65536)&&!rawText.Contains('\r')&&!rawText.StartsWith('\ufeff'),"ATTRIBUTION_CONSTRUCT_TEXT_CAPTURE");
        var cards=new Dictionary<string,ConstructCard>(StringComparer.Ordinal);var rawConditions=new HashSet<string>(StringComparer.Ordinal);var sourceCounts=new Dictionary<string,int>(StringComparer.Ordinal);int ordinal=0;
        foreach(var line in lines)
        {
            ct.ThrowIfCancellationRequested();ordinal++;using var cd=JsonDocument.Parse(line);var r=cd.RootElement;Need(UniqueKeys(r)&&ExactHomogeneousFields(r,AttributionLegacyCardFields),"ATTRIBUTION_CONSTRUCT_TEXT_CAPTURE");
            string Text(string name){var v=r.GetProperty(name);Need(v.ValueKind==JsonValueKind.String,"ATTRIBUTION_CONSTRUCT_TEXT_CAPTURE");return v.GetString()!;}
            var uuid=Text("sourceUuid");var href=Text("sourceUrl");var condition=Text("sourceConditionLatex");var tokens=r.GetProperty("rawBankBadgeTokens");
            Need(Guid.TryParseExact(uuid,"D",out var id)&&id!=Guid.Empty&&uuid==id.ToString("D")&&href=="https://bank-zadach.ru/task/"+uuid&&
                Text("track")=="ege_math_base"&&Text("exam")==p.Exam&&Text("subject")==p.Subject&&r.GetProperty("number").GetInt32()==19&&Text("topic")==ConstructTopic&&Text("subtopic")==ConstructSubtopic&&
                Text("thematicUrl")==ConstructRoute&&r.GetProperty("observedOrdinal").GetInt32()==ordinal&&Text("rawBankBadge")=="ФИПИ"&&tokens.ValueKind==JsonValueKind.Array&&tokens.GetArrayLength()==1&&tokens[0].ValueKind==JsonValueKind.String&&tokens[0].GetString()=="ФИПИ"&&
                Text("rawBankBadgeStatus")=="observed from fully hydrated same card"&&r.GetProperty("sourceFigureAlt").ValueKind==JsonValueKind.Null&&r.GetProperty("figureBytesVerified").ValueKind==JsonValueKind.False&&r.GetProperty("selectedBank").ValueKind==JsonValueKind.Null&&
                Text("expectedPdfSha256")==ConstructPdf&&Text("reexportPdfSha256")==ConstructPdf&&Text("observedUtc")==ConstructEnd&&Text("observationStartUtc")==ConstructStart&&
                Text("evidenceStatus")=="exact verified PDF hash and rendered card condition; requires content match, never ordinal"&&ValidText(condition,8192)&&rawConditions.Add(condition),"ATTRIBUTION_CONSTRUCT_TEXT_CAPTURE");
            var rendered=RenderConstructText(condition);if(rendered is not null)sourceCounts[rendered]=sourceCounts.GetValueOrDefault(rendered)+1;
            Need(cards.TryAdd(uuid,new(uuid,href,ordinal,Hash(Encoding.UTF8.GetBytes(line)),rendered)),"ATTRIBUTION_CONSTRUCT_TEXT_DUPLICATE");
        }
        Need(cards.Count==40&&rawConditions.Count==40,"ATTRIBUTION_CONSTRUCT_TEXT_CAPTURE");
        using(var sd=JsonDocument.Parse(selectionBytes))
        {
            var a=sd.RootElement;Need(UniqueKeys(a)&&a.ValueKind==JsonValueKind.Array&&a.GetArrayLength()==22&&a.EnumerateArray().All(x=>ExactHomogeneousFields(x,["taskId","ordinal","sourceUuid","rawBankBadge","statementExactDigest","readingCandidateDigest","sourceRawLineSha256","sourceObservedOrdinal","archivedSourceId","expectedRevision","expectedContentDigest"])),"ATTRIBUTION_CONSTRUCT_TEXT_SELECTED");
        }
        var selected=JsonSerializer.Deserialize<ConstructTextSelected[]>(selectionBytes,Json);
        Need(selected is not null&&selected.Length==22&&selected.Select(x=>x.Ordinal).SequenceEqual(ConstructOrdinals),"ATTRIBUTION_CONSTRUCT_TEXT_SELECTED");
        var byTask=new Dictionary<Guid,ConstructTextSelected>();var usedSources=new HashSet<string>(StringComparer.Ordinal);var exacts=new HashSet<string>(StringComparer.Ordinal);var readings=new HashSet<string>(StringComparer.Ordinal);
        foreach(var x in selected)
        {
            Need(x.TaskId!=Guid.Empty&&x.ExpectedRevision>0&&ValidHash(x.ExpectedContentDigest)&&x.ArchivedSourceId=="pdf:"+ConstructPdf+":"+x.Ordinal.ToString(CultureInfo.InvariantCulture)&&
                x.RawBankBadge=="ФИПИ"&&byTask.TryAdd(x.TaskId,x)&&usedSources.Add(x.SourceUuid),"ATTRIBUTION_CONSTRUCT_TEXT_SELECTED");
            Need(cards.TryGetValue(x.SourceUuid,out var card)&&card.Ordinal==x.SourceObservedOrdinal&&card.RawLineSha256==x.SourceRawLineSha256&&card.Rendered is not null&&sourceCounts.GetValueOrDefault(card.Rendered)==1&&
                pdfCounts.GetValueOrDefault(card.Rendered)==1&&pdfTexts[x.Ordinal]==card.Rendered,"ATTRIBUTION_CONSTRUCT_TEXT_SELECTED");
            var row=witness.Rows[x.Ordinal-1];Need(row.Blocks is {} b&&ValidConstructTextBlocks(b)&&b[0].GetProperty("text").GetString()==card.Rendered,"ATTRIBUTION_CONSTRUCT_TEXT_STATEMENT");
            var fp=PracticeAliasFingerprintV1.Statement(row.Blocks!.Value);Need(fp.StatementExactDigest==x.StatementExactDigest&&fp.ReadingCandidateDigest==x.ReadingCandidateDigest&&exacts.Add(fp.StatementExactDigest)&&readings.Add(fp.ReadingCandidateDigest),"ATTRIBUTION_CONSTRUCT_TEXT_STATEMENT");
        }
        return new(new AttributionWitness(ConstructSchema,ConstructPdf,40,[]),pdfCounts,new(StringComparer.Ordinal),ConstructText:new(byTask));
    }
    internal static bool ConstructTextSelectionMatches(Entry row,Evidence e,ConstructTextSelected x)=>e.Attribution is {} p&&p.ConstructTextSelection is {} m&&x.TaskId==row.TaskId&&x.ArchivedSourceId==row.SourceId&&x.ExpectedRevision==row.ExpectedRevision&&x.ExpectedContentDigest==row.ExpectedDigest&&x.Ordinal==p.HistoricalOrdinal&&
        x.SourceUuid==e.ObservedSourceId&&e.SourceRef=="https://bank-zadach.ru/task/"+x.SourceUuid&&x.RawBankBadge==e.RawLabel&&x.StatementExactDigest==p.StatementExactDigest&&x.ReadingCandidateDigest==m.ReadingCandidateDigest;
    private static void ValidateConstructTextSelected(Entry row,Evidence e,ConstructTextVerifiedCorpus corpus)=>Need(corpus.Selected.TryGetValue(row.TaskId,out var x)&&ConstructTextSelectionMatches(row,e,x),"ATTRIBUTION_CONSTRUCT_TEXT_SELECTED");
}
