using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // Distinct current-condition source membership, not a reconstruction of
    // historical PDF provenance. Never use the legacy OGE structural mode for these.
    private const string CurrentTextReceiptProvider="tas-bank-reviewed-current-text-corpus-v1";
    private const string CurrentMovementMode="exact-reviewed-current-prose-reexport-v1",CurrentConditionsMode="exact-reviewed-current-numbered-prose-v1";
    internal sealed record CurrentTextDescriptorProof(string Mode,string ArchivedPdfIdentifierSha256,string? SourcePdfFile,string? SourcePdfSha256,[property:JsonRequired] bool OriginalSeparateReceiptRetained,[property:JsonRequired] bool FreshSourcePdfReexportRetained);
    private sealed record CurrentTextScope(string Mode,string ArchivedSha,string? Pdf,string Raw,string Witness,string Observation,string Route,int Number,string Topic,string Subtopic,string Start,string End,int SourceCount,int SelectedCount,int RawBytes,int WitnessBytes,int ObservationBytes);
    private static readonly CurrentTextScope[] CurrentTextScopes=[
        new(CurrentMovementMode,"29dc1fb847cdddd3f0a9be4716bb035c3074dd8a097c8dc8b11815cccb3abd50","80af1f9a89de14552a531f3862e36100cfce8d5714ee7c6a9231d87024d7f9f4","7538527ce5b2d68d6ccd6c99dae7c76e626793742b5d468dbe191f64adf98218","14692bb4bb2c293b797b5d69765a91099450ce0812a8351fc745dd5cc7ece2e3","5a8b9ac8fa6623f6d2a2f9c234761a12f1afc3be138bacb875d9df30a7e9a0f9","https://bank-zadach.ru/tasks/6b5498c5-7b62-42d3-8b8f-ca06df12ce30",21,"Задачи на смекалку","Движение и периодические процессы","2026-12-29T02:16:52.461Z","2026-12-29T02:17:02.305Z",46,44,71190,94786,1069),
        new(CurrentConditionsMode,"725011205751a49eb174ed4d16cd49e81d76041cfb6de0f2209c479385a9c374",null,"3baed9a551527cb3531751471ade8abcf818aadea86928b72e2fa0bdb89ded6f","75f1382151629e8a1619d726d7ba05d68819a33b14eb03791a7a48d0ee85691c","dc64cc7ac3c861a727d28b4500a4548c32e5a75baa3a496a55ab059e4563d782","https://bank-zadach.ru/tasks/85fdf488-c271-48d1-b903-da51ef95018d",8,"Анализ утверждений","Условия и следствия","2026-12-29T21:26:28.224Z","2026-12-29T21:26:35.315Z",25,22,28152,76705,1078)];
    private sealed record CurrentTextCard(string Uuid,string Href,string Label,int Ordinal,string Raw,string? LineSha,string[] Blocks);
    private sealed record CurrentTextSelected(Guid TaskId,string SourceId,int Revision,string Digest,string Uuid,string Href,string Label,string Exact,string Reading);
    private sealed record CurrentTextVerifiedCorpus(Dictionary<Guid,CurrentTextSelected> Selected);
    private static bool IsCurrentTextSource(Evidence e)=>IsCurrentSource(e)&&e.CurrentSource?.TextDescriptor is not null&&e.CurrentSource.SlugDescriptor is null;
    private static CurrentTextScope? FindCurrentText(Evidence e)=>CurrentTextScopes.SingleOrDefault(x=>x.Mode==e.CurrentSource?.TextDescriptor?.Mode);
    private static string? CurrentTextCanonical(string label)=>label switch{"ФИПИ"=>"bank-zadach-fipi","Профиматика"=>"bank-zadach-profimatika",_=>null};
    internal static bool CurrentTextIdentity(Evidence e,Entry row)
    {
        var s=FindCurrentText(e);var p=e.CurrentSource;var m=p?.TextDescriptor;
        return IsCurrentTextSource(e)&&s is not null&&p is not null&&m is not null&&p.BulkDescriptor is null&&e.TaskId==row.TaskId&&e.Provider==row.Provider&&e.SourceId==row.SourceId&&e.ExpectedRevision==row.ExpectedRevision&&e.ExpectedDigest==row.ExpectedDigest&&e.Attribution is null&&e.DirectPdfV3 is null&&e.DirectPdf is null&&e.Filtered is null&&e.Homogeneous is null&&DirectPdfIdentity(e,row)&&Guid.TryParseExact(e.ObservedSourceId,"D",out var id)&&e.ObservedSourceId==id.ToString("D")&&
            CurrentTextCanonical(e.RawLabel)==e.BankId&&(s.Mode==CurrentMovementMode||e.RawLabel=="ФИПИ")&&e.MatchKind=="exact-reviewed-current-statement"&&e.ReviewStatus=="current-source-membership-only-reviewed"&&e.Reviewer=="TAS source observation agent"&&e.IndependentReviewer=="TAS independent public text reviewer"&&e.EvidencePageUrl==s.Route&&
            row.SourceId.StartsWith("pdf:"+s.ArchivedSha+":",StringComparison.Ordinal)&&int.TryParse(row.SourceId[(s.ArchivedSha.Length+5)..],out var n)&&n is >=1 and <=10000&&row.SourceId=="pdf:"+s.ArchivedSha+":"+n.ToString(CultureInfo.InvariantCulture)&&m.ArchivedPdfIdentifierSha256==s.ArchivedSha&&e.Year is null&&e.SourceDate is null&&p.WitnessSha256==s.Witness&&p.ObservationSha256==s.Observation&&e.CaptureSha256==s.Raw&&e.CaptureFile=="captures/"+s.Raw+(s.Mode==CurrentMovementMode?".jsonl":".json")&&p.WitnessFile=="captures/"+s.Witness+".json"&&p.ObservationFile=="captures/"+s.Observation+".json"&&
            (s.Pdf is null?m.SourcePdfFile is null&&m.SourcePdfSha256 is null&&!m.OriginalSeparateReceiptRetained&&!m.FreshSourcePdfReexportRetained:m.SourcePdfSha256==s.Pdf&&s.Pdf!=s.ArchivedSha&&m.SourcePdfFile=="pdfs/"+s.Pdf+".pdf"&&m.OriginalSeparateReceiptRetained&&m.FreshSourcePdfReexportRetained)&&ValidHash(p.StatementExactDigest)&&ValidHash(p.ReadingDigest)&&!p.HistoricalImportOriginVerified&&!p.PrivateContentReviewed&&e.Checks is {Count:6}&&new[]{"identity","statement","figures","bankBadge","sourceCorpus","currentScope"}.All(k=>e.Checks.TryGetValue(k,out var v)&&v);
    }
    internal static void RequireCurrentTextBatch(Evidence[] all,int entries)
    {
        var selected=all.Where(IsCurrentTextSource).ToArray();if(selected.Length==0)return;var s=FindCurrentText(selected[0]);Need(s is not null&&all.Length==entries&&selected.Length==entries&&entries==s.SelectedCount&&selected.All(x=>FindCurrentText(x)==s),"CURRENT_TEXT_FULL_SELECTION");
    }
    private static string CurrentTextCorpusDigest(Evidence e)
    {
        var s=FindCurrentText(e);Need(s is not null,"CURRENT_TEXT_REVIEWED_CORPUS");return Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=CurrentTextReceiptProvider,s.Mode,s.ArchivedSha,s.Pdf,s.Raw,s.Witness,s.Observation,s.Route,s.SourceCount,s.SelectedCount,historicalImportOriginVerified=false,privateContentReviewed=false,originalSeparateReceiptRetained=s.Pdf is not null,freshSourcePdfReexportRetained=s.Pdf is not null},Json));
    }
    internal static string? RenderCurrentMovement(string raw)
    {
        if(!ValidText(raw,8192)||raw.Contains("$$",StringComparison.Ordinal))return null;
        var s=Regex.Replace(raw,@"(?<![\p{L}\p{N}_])\$([0-9]+(?:\{,\}[0-9]+)?)\$(?![\p{L}\p{N}_])",m=>m.Groups[1].Value.Replace("{,}",",",StringComparison.Ordinal));
        return !s.Contains('$')&&!s.Contains('\\')&&s.IsNormalized(NormalizationForm.FormC)&&ValidText(s,8192)&&AttributionText(s,false)==s?s:null;
    }
    internal static string[]? RenderCurrentConditions(string raw)
    {
        if(!ValidText(raw,8192)||raw.Contains("$$",StringComparison.Ordinal))return null;
        if(!Regex.Matches(raw,@"\$([1-9][0-9]*)\$\) ").Cast<Match>().Select(z=>z.Groups[1].Value).SequenceEqual(new[]{"1","2","3","4"})||Regex.Matches(raw,"В ответе запишите").Count!=1)return null;
        var m=Regex.Match(raw,@"\A(.*?)\$1\$\) (.*?)\$2\$\) (.*?)\$3\$\) (.*?)\$4\$\) (.*?)(В ответе запишите.*)\z");if(!m.Success)return null;
        var a=new[]{m.Groups[1].Value,"1) "+m.Groups[2].Value,"2) "+m.Groups[3].Value,"3) "+m.Groups[4].Value,"4) "+m.Groups[5].Value,m.Groups[6].Value};
        for(int i=0;i<a.Length;i++)
        {
            var s=Regex.Replace(a[i],@"(?<![\p{L}\p{N}_])\$([1-9][0-9]*)\$(?![\p{L}\p{N}_])","$1");if(s.Contains('$')||s.Contains('\\')||!s.IsNormalized(NormalizationForm.FormC)||s.Any(char.IsControl))return null;s=Regex.Replace(s,@"[ \u00a0\u202f]+"," ").Trim(' ');if(!ValidText(s,8192))return null;a[i]=s;
        }
        return a;
    }
    private static JsonElement CurrentTextBlocks(string[] blocks)=>JsonSerializer.SerializeToElement(blocks.Select(x=>new{type="text",text=x}).ToArray(),Json);
    internal static bool ValidCurrentTextBlocks(JsonElement blocks,string mode)
    {
        if(blocks.ValueKind!=JsonValueKind.Array||!UniqueKeys(blocks))return false;var a=blocks.EnumerateArray().ToArray();return (mode==CurrentMovementMode?a.Length==1:mode==CurrentConditionsMode&&a.Length==6)&&a.All(DescriptorTextBlock);
    }
    private static bool ExactCurrentTextBlocks(JsonElement blocks,string[] expected,string mode)=>ValidCurrentTextBlocks(blocks,mode)&&blocks.EnumerateArray().Select(x=>x.GetProperty("text").GetString()).SequenceEqual(expected);
    private static string CurrentTextKey(string[] blocks)=>PracticeAliasFingerprintV1.Statement(CurrentTextBlocks(blocks)).ReadingCandidateDigest;
    private static CurrentTextVerifiedCorpus ValidateMovementCurrentCorpus(CurrentTextScope s,byte[] raw,byte[] observation,byte[] witness,CancellationToken ct)
    {
        using var od=JsonDocument.Parse(observation);var r=od.RootElement;Need(ExactHomogeneousFields(r,["source","sourceCardsObserved","distinctSourceUuids","selectedFilter","rawBadges","conditionFigures","observedAt","downloadedAt","currentPdfSha256","historicalPdfSha256","pdfPages","pdfHashMatchesHistorical","pdfOptions","uiConditionWithRawRenderedTexFNV1a32","uiConditionPacketCharacters","manifestSha256","duplicateConditionOrdinals","caveat"])&&r.GetProperty("source").GetString()==s.Route&&r.GetProperty("sourceCardsObserved").GetInt32()==46&&r.GetProperty("distinctSourceUuids").GetInt32()==46&&r.GetProperty("selectedFilter").GetString()=="Все банки"&&r.GetProperty("conditionFigures").GetInt32()==0&&r.GetProperty("observedAt").GetString()==s.Start&&r.GetProperty("downloadedAt").GetString()==s.End&&r.GetProperty("currentPdfSha256").GetString()==s.Pdf&&r.GetProperty("historicalPdfSha256").GetString()==s.ArchivedSha&&s.Pdf!=s.ArchivedSha&&r.GetProperty("pdfPages").GetInt32()==29&&r.GetProperty("pdfHashMatchesHistorical").ValueKind==JsonValueKind.False&&r.GetProperty("pdfOptions").GetString()=="С решениями; Основной способ; Включить пояснения OFF"&&r.GetProperty("uiConditionWithRawRenderedTexFNV1a32").GetString()=="f3319f89"&&r.GetProperty("uiConditionPacketCharacters").GetInt32()==13901&&r.GetProperty("manifestSha256").GetString()==s.Raw&&r.GetProperty("duplicateConditionOrdinals").EnumerateArray().Select(x=>x.GetInt32()).SequenceEqual(new[]{8,10}),"CURRENT_TEXT_OBSERVATION");
        var badges=r.GetProperty("rawBadges");Need(ExactHomogeneousFields(badges,["ФИПИ","Профиматика"])&&badges.GetProperty("ФИПИ").GetInt32()==6&&badges.GetProperty("Профиматика").GetInt32()==40,"CURRENT_TEXT_OBSERVATION");
        string text;try{text=new UTF8Encoding(false,true).GetString(raw);}catch(DecoderFallbackException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_CURRENT_TEXT_CAPTURE");}var lines=text.Split('\n');if(lines.Length>0&&lines[^1]=="")lines=lines[..^1];Need(lines.Length==46&&!text.Contains('\r')&&!text.StartsWith('\ufeff')&&lines.All(x=>x.Length is >0 and <=65536),"CURRENT_TEXT_CAPTURE");
        var cards=new Dictionary<string,CurrentTextCard>(StringComparer.Ordinal);var compact=new List<string>();var counts=new Dictionary<string,int>(StringComparer.Ordinal);int ordinal=0;
        foreach(var line in lines)
        {
            ct.ThrowIfCancellationRequested();ordinal++;using var cd=JsonDocument.Parse(line);var c=cd.RootElement;Need(ExactHomogeneousFields(c,["observedOrdinal","sourceUuid","sourceUrl","topic","subtopic","number","exam","subject","thematicUrl","selectedFilter","rawBankBadge","sourceConditionLatex","sourceFigureCount","observedAt","exportedAt","reexportPdfSha256","historicalPdfSha256","sourceProof"]),"CURRENT_TEXT_CAPTURE");
            string Text(string name){var v=c.GetProperty(name);Need(v.ValueKind==JsonValueKind.String,"CURRENT_TEXT_CAPTURE");return v.GetString()!;}
            var uid=Text("sourceUuid");var href=Text("sourceUrl");var label=Text("rawBankBadge");var condition=Text("sourceConditionLatex");var stem=RenderCurrentMovement(condition);Need(Guid.TryParseExact(uid,"D",out var id)&&id!=Guid.Empty&&uid==id.ToString("D")&&href=="https://bank-zadach.ru/task/"+uid&&CurrentTextCanonical(label)is not null&&c.GetProperty("observedOrdinal").GetInt32()==ordinal&&c.GetProperty("number").GetInt32()==s.Number&&c.GetProperty("sourceFigureCount").GetInt32()==0&&Text("exam")=="ЕГЭ (базовый уровень)"&&Text("subject")==PracticeMathBlueprint.Subject&&Text("topic")==s.Topic&&Text("subtopic")==s.Subtopic&&Text("thematicUrl")==s.Route&&Text("selectedFilter")=="Все банки"&&Text("observedAt")==s.Start&&Text("exportedAt")==s.End&&Text("historicalPdfSha256")==s.ArchivedSha&&Text("reexportPdfSha256")==s.Pdf&&Text("sourceProof")=="HELD: current user-visible hydrated card full exact condition, but current re-export PDF differs from historical archive. No TAS join until independent exact original condition/answer/solution validation"&&stem is not null&&cards.TryAdd(uid,new(uid,href,label,ordinal,condition,Hash(Encoding.UTF8.GetBytes(line)),[stem])),"CURRENT_TEXT_CAPTURE");counts[stem]=counts.GetValueOrDefault(stem)+1;compact.Add(ordinal.ToString(CultureInfo.InvariantCulture)+"\t"+uid+"\t"+condition);
        }
        var fnv=ApartmentCompactFingerprint(compact);Need(fnv.Chars==13901&&fnv.Fnv=="f3319f89"&&cards.Values.Count(x=>x.Label=="ФИПИ")==6&&cards.Values.Count(x=>x.Label=="Профиматика")==40&&counts.Count==45&&counts.Values.Count(x=>x==2)==1,"CURRENT_TEXT_CAPTURE");
        using var wd=JsonDocument.Parse(witness);var w=wd.RootElement;Need(UniqueKeys(w)&&ExactHomogeneousFields(w,["schema","sourcePdfSha256","historicalPdfSha256","sourceRawSha256","sourceObservationSha256","sourceCount","selectedCount","selected","held","pdfRows","originalSeparateReceiptRetained","freshSourcePdfReexportRetained","historicalImportOriginVerified","privateContentReviewed","applyReady"])&&w.GetProperty("schema").GetString()=="tas-reviewed-current-text-pdf-witness-v1"&&w.GetProperty("sourcePdfSha256").GetString()==s.Pdf&&w.GetProperty("historicalPdfSha256").GetString()==s.ArchivedSha&&w.GetProperty("sourceRawSha256").GetString()==s.Raw&&w.GetProperty("sourceObservationSha256").GetString()==s.Observation&&w.GetProperty("sourceCount").GetInt32()==46&&w.GetProperty("selectedCount").GetInt32()==44&&w.GetProperty("originalSeparateReceiptRetained").ValueKind==JsonValueKind.True&&w.GetProperty("freshSourcePdfReexportRetained").ValueKind==JsonValueKind.True&&w.GetProperty("historicalImportOriginVerified").ValueKind==JsonValueKind.False&&w.GetProperty("privateContentReviewed").ValueKind==JsonValueKind.False&&w.GetProperty("applyReady").ValueKind==JsonValueKind.False,"CURRENT_TEXT_WITNESS");
        var pdfRows=w.GetProperty("pdfRows");Need(pdfRows.ValueKind==JsonValueKind.Array&&pdfRows.GetArrayLength()==46,"CURRENT_TEXT_WITNESS");var stems=new string[46];var pages=new int[46];int i=0;
        foreach(var x in pdfRows.EnumerateArray()){Need(ExactHomogeneousFields(x,["ordinal","page","conditionLines"])&&x.GetProperty("ordinal").GetInt32()==i+1&&x.GetProperty("page").GetInt32() is >0 and <=29&&x.GetProperty("conditionLines").ValueKind==JsonValueKind.Array&&x.GetProperty("conditionLines").EnumerateArray().All(z=>z.ValueKind==JsonValueKind.String&&ValidText(z.GetString(),8192)),"CURRENT_TEXT_WITNESS");stems[i]=string.Join(" ",x.GetProperty("conditionLines").EnumerateArray().Select(z=>z.GetString()));pages[i++]=x.GetProperty("page").GetInt32();}
        var pc=stems.GroupBy(x=>x,StringComparer.Ordinal).ToDictionary(x=>x.Key,x=>x.Count(),StringComparer.Ordinal);Need(pc.Count==counts.Count&&counts.All(x=>pc.GetValueOrDefault(x.Key)==x.Value),"CURRENT_TEXT_MULTIPLICITY");
        var held=w.GetProperty("held");Need(held.ValueKind==JsonValueKind.Array&&held.GetArrayLength()==2&&held.EnumerateArray().Select(x=>x.GetProperty("currentPdfOrdinal").GetInt32()).SequenceEqual(new[]{37,39})&&stems[36]==stems[38]&&pc[stems[36]]==2,"CURRENT_TEXT_HELD");
        var heldCards=cards.Values.Where(x=>x.Blocks[0]==stems[36]).ToDictionary(x=>x.Uuid,StringComparer.Ordinal);Need(heldCards.Count==2&&heldCards.Values.Select(x=>x.Ordinal).Order().SequenceEqual(new[]{8,10}),"CURRENT_TEXT_HELD");string? heldOld=null;Guid? heldTask=null;
        foreach(var h in held.EnumerateArray())
        {
            Need(ExactHomogeneousFields(h,["taskId","historicalSourceId","currentPdfOrdinal","candidateSourceRows","reason","applyReady"])&&h.GetProperty("reason").GetString()=="NON_UNIQUE_CONDITION_AND_SOURCE_ID_HELD"&&h.GetProperty("applyReady").ValueKind==JsonValueKind.False,"CURRENT_TEXT_HELD");var old=h.GetProperty("historicalSourceId").GetString();var task=h.GetProperty("taskId").GetGuid();Need(old is not null&&old.StartsWith("pdf:"+s.ArchivedSha+":",StringComparison.Ordinal)&&task!=Guid.Empty&&(heldOld is null||heldOld==old&&heldTask==task),"CURRENT_TEXT_HELD");heldOld=old;heldTask=task;
            var ca=h.GetProperty("candidateSourceRows");Need(ca.ValueKind==JsonValueKind.Array&&ca.GetArrayLength()==2,"CURRENT_TEXT_HELD");var seen=new HashSet<string>(StringComparer.Ordinal);foreach(var row in ca.EnumerateArray()){Need(ExactHomogeneousFields(row,["sourceUuid","sourceUrl","literalBankBadge","rawLineSha256"]),"CURRENT_TEXT_HELD");var uid=row.GetProperty("sourceUuid").GetString()!;Need(seen.Add(uid)&&heldCards.TryGetValue(uid,out var card)&&row.GetProperty("sourceUrl").GetString()==card.Href&&row.GetProperty("literalBankBadge").GetString()==card.Label&&row.GetProperty("rawLineSha256").GetString()==card.LineSha,"CURRENT_TEXT_HELD");}
        }
        var a=w.GetProperty("selected");Need(a.ValueKind==JsonValueKind.Array&&a.GetArrayLength()==44,"CURRENT_TEXT_SELECTED");var selected=new Dictionary<Guid,CurrentTextSelected>();var usedSources=new HashSet<string>(StringComparer.Ordinal);var oldIds=new HashSet<string>(StringComparer.Ordinal);var usedOrdinals=new HashSet<int>();
        foreach(var x in a.EnumerateArray())
        {
            Need(ExactHomogeneousFields(x,["taskId","expectedRevision","expectedDigest","historicalSourceId","sourceGroupUrl","exam","subject","number","topic","subtopic","sourceUuid","sourceUrl","literalBankBadge","currentPdfOrdinal","currentPdfPage","sourceRawLineSha256","sourceObservedOrdinal","statementExactDigest","readingCandidateDigest","currentExactStatementBlock"]),"CURRENT_TEXT_SELECTED");var n=x.GetProperty("currentPdfOrdinal").GetInt32();var uid=x.GetProperty("sourceUuid").GetString()!;var id=x.GetProperty("taskId").GetGuid();var old=x.GetProperty("historicalSourceId").GetString()!;var rev=x.GetProperty("expectedRevision").GetInt32();var digest=x.GetProperty("expectedDigest").GetString()!;
            Need(cards.TryGetValue(uid,out var card),"CURRENT_TEXT_SELECTED");Need(n is >=1 and <=46&&n is not (37 or 39)&&usedOrdinals.Add(n)&&x.GetProperty("currentPdfPage").GetInt32()==pages[n-1]&&usedSources.Add(uid)&&card.Blocks[0]==stems[n-1]&&counts[card.Blocks[0]]==1&&pc[card.Blocks[0]]==1&&x.GetProperty("sourceUrl").GetString()==card.Href&&x.GetProperty("literalBankBadge").GetString()==card.Label&&x.GetProperty("sourceObservedOrdinal").GetInt32()==card.Ordinal&&x.GetProperty("sourceRawLineSha256").GetString()==card.LineSha&&x.GetProperty("sourceGroupUrl").GetString()==s.Route&&x.GetProperty("exam").GetString()=="ЕГЭ (базовый уровень)"&&x.GetProperty("subject").GetString()==PracticeMathBlueprint.Subject&&x.GetProperty("number").GetInt32()==s.Number&&x.GetProperty("topic").GetString()==s.Topic&&x.GetProperty("subtopic").GetString()==s.Subtopic&&old.StartsWith("pdf:"+s.ArchivedSha+":",StringComparison.Ordinal)&&oldIds.Add(old)&&old!=heldOld&&id!=heldTask&&id!=Guid.Empty&&rev>0&&ValidHash(digest),"CURRENT_TEXT_SELECTED");
            var b=CurrentTextBlocks(card.Blocks);Need(DescriptorTextBlock(x.GetProperty("currentExactStatementBlock"))&&x.GetProperty("currentExactStatementBlock").GetProperty("text").GetString()==card.Blocks[0],"CURRENT_TEXT_SELECTED");var fp=PracticeAliasFingerprintV1.Statement(b);
            Need(fp.StatementExactDigest==x.GetProperty("statementExactDigest").GetString()&&fp.ReadingCandidateDigest==x.GetProperty("readingCandidateDigest").GetString()&&selected.TryAdd(id,new(id,old,rev,digest,uid,card.Href,card.Label,fp.StatementExactDigest,fp.ReadingCandidateDigest)),"CURRENT_TEXT_SELECTED");
        }
        Need(usedOrdinals.Count==44&&selected.Values.Count(x=>x.Label=="ФИПИ")==6&&selected.Values.Count(x=>x.Label=="Профиматика")==38,"CURRENT_TEXT_SELECTED");return new(selected);
    }
    private static CurrentTextVerifiedCorpus ValidateConditionsCurrentCorpus(CurrentTextScope s,byte[] raw,byte[] observation,byte[] witness,CancellationToken ct)
    {
        using var od=JsonDocument.Parse(observation);var o=od.RootElement;Need(ExactHomogeneousFields(o,["actualFullSourcePacketBytes","actualFullSourcePacketSha256","actualSourceCards","actualSourceFigures","bankCounts","compressedPacketSha256","currentFingerprintSha256","freshSourcePdfReexportRetained","historicalImportOriginVerified","historicalPdfBytesVerified","historicalSourcePdfSha256","newSourceKnown","originalSeparateReceiptRetained","privateContentReviewed","schema","selectedFilter","sourceCategory","sourceObservationProofSha256","sourceObservedEndUtc","sourceObservedStartUtc"])&&o.GetProperty("schema").GetString()=="tas-reviewed-current-text-observation-wrapper-v1"&&o.GetProperty("sourceObservationProofSha256").GetString()==s.Witness&&o.GetProperty("actualFullSourcePacketSha256").GetString()==s.Raw&&o.GetProperty("actualFullSourcePacketBytes").GetInt32()==s.RawBytes&&o.GetProperty("actualSourceCards").GetInt32()==25&&o.GetProperty("actualSourceFigures").GetInt32()==0&&o.GetProperty("newSourceKnown").GetInt32()==22&&o.GetProperty("historicalSourcePdfSha256").GetString()==s.ArchivedSha&&o.GetProperty("sourceCategory").GetString()==s.Route&&o.GetProperty("sourceObservedStartUtc").GetString()==s.Start&&o.GetProperty("sourceObservedEndUtc").GetString()==s.End&&o.GetProperty("selectedFilter").GetString()=="Все банки"&&o.GetProperty("historicalPdfBytesVerified").ValueKind==JsonValueKind.False&&o.GetProperty("historicalImportOriginVerified").ValueKind==JsonValueKind.False&&o.GetProperty("privateContentReviewed").ValueKind==JsonValueKind.False&&o.GetProperty("originalSeparateReceiptRetained").ValueKind==JsonValueKind.False&&o.GetProperty("freshSourcePdfReexportRetained").ValueKind==JsonValueKind.False,"CURRENT_TEXT_OBSERVATION");
        using var rd=JsonDocument.Parse(raw);var a=rd.RootElement;Need(UniqueKeys(a)&&a.ValueKind==JsonValueKind.Array&&a.GetArrayLength()==25,"CURRENT_TEXT_CAPTURE");var cards=new Dictionary<string,CurrentTextCard>(StringComparer.Ordinal);var readings=new HashSet<string>(StringComparer.Ordinal);int ordinal=0;
        foreach(var c in a.EnumerateArray())
        {
            ct.ThrowIfCancellationRequested();ordinal++;Need(c.ValueKind==JsonValueKind.Array&&c.GetArrayLength()==5&&c[0].GetInt32()==ordinal&&c[1].ValueKind==JsonValueKind.String&&c[2].ValueKind==JsonValueKind.Array&&c[2].GetArrayLength()==1&&c[2][0].GetString()=="ФИПИ"&&c[3].ValueKind==JsonValueKind.String&&c[4].ValueKind==JsonValueKind.Array&&c[4].GetArrayLength()==0,"CURRENT_TEXT_CAPTURE");var path=c[1].GetString()!;var condition=c[3].GetString()!;Need(path.StartsWith("/task/",StringComparison.Ordinal),"CURRENT_TEXT_CAPTURE");Need(Guid.TryParseExact(path[6..],"D",out var id)&&id!=Guid.Empty&&path=="/task/"+id.ToString("D"),"CURRENT_TEXT_CAPTURE");var uid=id.ToString("D");var blocks=RenderCurrentConditions(condition);Need(blocks is not null&&readings.Add(CurrentTextKey(blocks))&&cards.TryAdd(uid,new(uid,"https://bank-zadach.ru"+path,"ФИПИ",ordinal,condition,null,blocks)),"CURRENT_TEXT_DUPLICATE");
        }
        using var wd=JsonDocument.Parse(witness);var w=wd.RootElement;Need(UniqueKeys(w)&&ExactHomogeneousFields(w,["actualFullSourcePacketBytes","actualFullSourcePacketSha256","actualSourceCards","actualSourceFigures","bankCounts","compressedPacketSha256","currentFingerprintSha256","held","historicalPdfBytesVerified","historicalSourcePdfSha256","newSourceKnown","rows","schema","selectedFilter","sourceCategory","sourceObservedEndUtc","sourceObservedStartUtc","status"])&&w.GetProperty("schema").GetString()=="tas-base8-conditions-source-discovery-v1"&&w.GetProperty("status").GetString()=="SOURCE_LABELS_EXACT_CURRENT_PUBLIC_ONLY"&&w.GetProperty("actualFullSourcePacketSha256").GetString()==s.Raw&&w.GetProperty("actualFullSourcePacketBytes").GetInt32()==s.RawBytes&&w.GetProperty("actualSourceCards").GetInt32()==25&&w.GetProperty("actualSourceFigures").GetInt32()==0&&w.GetProperty("newSourceKnown").GetInt32()==22&&w.GetProperty("historicalPdfBytesVerified").ValueKind==JsonValueKind.False&&w.GetProperty("historicalSourcePdfSha256").GetString()==s.ArchivedSha&&w.GetProperty("sourceCategory").GetString()==s.Route&&w.GetProperty("sourceObservedStartUtc").GetString()==s.Start&&w.GetProperty("sourceObservedEndUtc").GetString()==s.End&&w.GetProperty("selectedFilter").GetString()=="Все банки","CURRENT_TEXT_WITNESS");
        var held=w.GetProperty("held");var rows=w.GetProperty("rows");Need(held.ValueKind==JsonValueKind.Array&&held.GetArrayLength()==3&&held.EnumerateArray().Select(x=>x.GetProperty("sourceObservedOrdinal").GetInt32()).SequenceEqual(new[]{1,2,7})&&rows.ValueKind==JsonValueKind.Array&&rows.GetArrayLength()==22,"CURRENT_TEXT_WITNESS");var used=new HashSet<string>(StringComparer.Ordinal);var selected=new Dictionary<Guid,CurrentTextSelected>();var oldIds=new HashSet<string>(StringComparer.Ordinal);
        foreach(var x in held.EnumerateArray())
        {
            Need(ExactHomogeneousFields(x,["rawBankBadge","reason","sourceConditionLatex","sourceHref","sourceNativeBlocks","sourceObservedOrdinal","sourceReadingDigest","sourceStatementExactDigest","sourceUuid"]),"CURRENT_TEXT_HELD");var uid=x.GetProperty("sourceUuid").GetString()!;Need(cards.TryGetValue(uid,out var card)&&used.Add(uid)&&x.GetProperty("sourceObservedOrdinal").GetInt32()==card.Ordinal&&x.GetProperty("sourceHref").GetString()==card.Href&&x.GetProperty("sourceConditionLatex").GetString()==card.Raw&&x.GetProperty("rawBankBadge").GetString()==card.Label&&x.GetProperty("reason").GetString()=="NO_EXACT_CURRENT_BINDING"&&ExactCurrentTextBlocks(x.GetProperty("sourceNativeBlocks"),card.Blocks,s.Mode),"CURRENT_TEXT_HELD");var fp=PracticeAliasFingerprintV1.Statement(CurrentTextBlocks(card.Blocks));Need(fp.StatementExactDigest==x.GetProperty("sourceStatementExactDigest").GetString()&&fp.ReadingCandidateDigest==x.GetProperty("sourceReadingDigest").GetString(),"CURRENT_TEXT_HELD");
        }
        foreach(var x in rows.EnumerateArray())
        {
            Need(ExactHomogeneousFields(x,["applyReady","expectedDigest","expectedRevision","globalCurrentStatementMatches","globalReadingMatches","rawBankBadge","readingCandidateDigest","sourceConditionLatex","sourceFigureCount","sourceHref","sourceId","sourceNativeBlocks","sourceObservedOrdinal","sourceUuid","statementExactDigest","status","taskId"]),"CURRENT_TEXT_SELECTED");var uid=x.GetProperty("sourceUuid").GetString()!;var id=x.GetProperty("taskId").GetGuid();var old=x.GetProperty("sourceId").GetString()!;var rev=x.GetProperty("expectedRevision").GetInt32();var digest=x.GetProperty("expectedDigest").GetString()!;
            Need(cards.TryGetValue(uid,out var card)&&used.Add(uid)&&card.Ordinal is not (1 or 2 or 7)&&x.GetProperty("sourceObservedOrdinal").GetInt32()==card.Ordinal&&x.GetProperty("sourceHref").GetString()==card.Href&&x.GetProperty("sourceConditionLatex").GetString()==card.Raw&&x.GetProperty("rawBankBadge").GetString()==card.Label&&x.GetProperty("sourceFigureCount").GetInt32()==0&&x.GetProperty("globalCurrentStatementMatches").GetInt32()==1&&x.GetProperty("globalReadingMatches").GetInt32()==1&&x.GetProperty("applyReady").ValueKind==JsonValueKind.False&&x.GetProperty("status").GetString()=="SOURCE_ONLY_CURRENT_EXACT_ORIGIN_PDF_NOT_VERIFIED"&&old.StartsWith("pdf:"+s.ArchivedSha+":",StringComparison.Ordinal)&&oldIds.Add(old)&&id!=Guid.Empty&&rev>0&&ValidHash(digest)&&ExactCurrentTextBlocks(x.GetProperty("sourceNativeBlocks"),card.Blocks,s.Mode),"CURRENT_TEXT_SELECTED");
            var fp=PracticeAliasFingerprintV1.Statement(CurrentTextBlocks(card.Blocks));Need(fp.StatementExactDigest==x.GetProperty("statementExactDigest").GetString()&&fp.ReadingCandidateDigest==x.GetProperty("readingCandidateDigest").GetString()&&selected.TryAdd(id,new(id,old,rev,digest,uid,card.Href,card.Label,fp.StatementExactDigest,fp.ReadingCandidateDigest)),"CURRENT_TEXT_SELECTED");
        }
        Need(used.Count==25&&selected.Count==22,"CURRENT_TEXT_MULTIPLICITY");return new(selected);
    }
    private static async Task ValidateCurrentTextAsync(string root,Entry row,Evidence e,byte[] raw,Dictionary<string,(string Sha,int Length)> verifiedPdfs,Dictionary<string,CurrentTextVerifiedCorpus> corpora,CancellationToken ct)
    {
        Need(CurrentTextIdentity(e,row),"CURRENT_TEXT_IDENTITY");var s=FindCurrentText(e)!;var p=e.CurrentSource!;var key=CurrentTextCorpusDigest(e);
        if(!corpora.TryGetValue(key,out var corpus))
        {
            var witness=await Bytes(SafeFile(root,p.WitnessFile),256*1024,ct);var observation=await Bytes(SafeFile(root,p.ObservationFile),64*1024,ct);
            Need(raw.Length==s.RawBytes&&Hash(raw)==s.Raw&&witness.Length==s.WitnessBytes&&Hash(witness)==s.Witness&&observation.Length==s.ObservationBytes&&Hash(observation)==s.Observation,"CURRENT_TEXT_REVIEWED_CORPUS");
            if(s.Pdf is not null)await VerifyProofPdfAsync(root,p.TextDescriptor!.SourcePdfFile!,s.Pdf,verifiedPdfs,"CURRENT_TEXT_REEXPORT_PDF_DIGEST",ct);
            corpus=s.Mode==CurrentMovementMode?ValidateMovementCurrentCorpus(s,raw,observation,witness,ct):ValidateConditionsCurrentCorpus(s,raw,observation,witness,ct);Need(corpora.Count<2,"CURRENT_TEXT_REVIEWED_CORPUS");corpora.Add(key,corpus);
        }
        Need(corpus.Selected.TryGetValue(row.TaskId,out var x)&&x.SourceId==row.SourceId&&x.Revision==row.ExpectedRevision&&x.Digest==row.ExpectedDigest&&x.Uuid==e.ObservedSourceId&&x.Href==e.SourceRef&&x.Label==e.RawLabel&&x.Exact==p.StatementExactDigest&&x.Reading==p.ReadingDigest,"CURRENT_TEXT_ASSOCIATION");
    }
    private static async Task RequireCurrentTextReceiptAsync(PlatformDbContext db,Guid w,Evidence e,CancellationToken ct)
    {
        var s=FindCurrentText(e);Need(s is not null,"CURRENT_TEXT_REVIEWED_CORPUS");var previous=await db.Database.SqlQuery<string>($"""
            SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={CurrentTextReceiptProvider} AND snapshot_id={s.Raw}
            """).SingleOrDefaultAsync(ct);Need(previous is null||previous==CurrentTextCorpusDigest(e),"CURRENT_TEXT_CORPUS_CONFLICT");
    }
    private static async Task InsertCurrentTextReceiptAsync(PlatformDbContext db,Guid w,Evidence e,CancellationToken ct)
    {
        var s=FindCurrentText(e);Need(s is not null,"CURRENT_TEXT_REVIEWED_CORPUS");await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id,manifest_digest,committed_at)
            VALUES({w},{CurrentTextReceiptProvider},{s.Raw},{CurrentTextCorpusDigest(e)},{DateTimeOffset.UtcNow}) ON CONFLICT DO NOTHING
            """,ct);
    }

    private static async Task RequireCurrentTextMembershipAsync(PlatformDbContext db,Guid w,Guid id,int rev,Evidence evidence,CancellationToken ct)
    {
        var scope=FindCurrentText(evidence);Need(scope is not null,"CURRENT_TEXT_REVIEWED_CORPUS");
        var p=evidence.CurrentSource!;var href=evidence.SourceRef;var observed=evidence.ObservedSourceId;
        // Exact current statement fingerprint, never expose private fields.
        var content=await db.Database.SqlQuery<string>($"""
            SELECT r.statement::text AS "Value" FROM platform."PracticeTaskRevisions" r
             JOIN platform."PracticeTaskAnswers" a USING(workspace_id,task_id,revision)
             WHERE r.workspace_id={w} AND r.task_id={id} AND r.revision={rev}
              AND r.source_url={scope.Route} AND r.exam={"ЕГЭ (базовый уровень)"} AND r.subject={PracticeMathBlueprint.Subject} AND r.number={scope.Number} AND r.topic={scope.Topic} AND r.subtopic={scope.Subtopic}
              AND r.stimulus_id IS NULL AND r.stimulus_position IS NULL AND r.family_id IS NULL
              AND r.answer_kind='exact' AND r.choices IS NULL AND r.answer_spec IS NULL AND a.answer->>'kind'='exact'
              AND jsonb_typeof(a.answer->'accepted')='array' AND jsonb_array_length(CASE WHEN jsonb_typeof(a.answer->'accepted')='array' THEN a.answer->'accepted' ELSE '[]'::jsonb END)>0
              AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(a.answer->'accepted')='array' THEN a.answer->'accepted' ELSE '[]'::jsonb END) v WHERE jsonb_typeof(v)<>'string')
              AND NOT EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(a.answer)='object' THEN a.answer ELSE jsonb_build_object() END) k WHERE k NOT IN ('kind','accepted','choices','spec','acceptedTables'))
              AND NULLIF(a.answer->'choices','null'::jsonb) IS NULL AND NULLIF(a.answer->'spec','null'::jsonb) IS NULL
              AND NULLIF(a.answer->'acceptedTables','null'::jsonb) IS NULL
              AND jsonb_typeof(a.solutions)='array' AND jsonb_array_length(CASE WHEN jsonb_typeof(a.solutions)='array' THEN a.solutions ELSE '[]'::jsonb END)>0
              AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(a.solutions)='array' THEN a.solutions ELSE '[]'::jsonb END) s WHERE jsonb_typeof(s)<>'object'
                OR jsonb_typeof(s->'blocks') IS DISTINCT FROM 'array' OR jsonb_array_length(CASE WHEN jsonb_typeof(s->'blocks')='array' THEN s->'blocks' ELSE '[]'::jsonb END)=0
                OR NULLIF(s->'title','null'::jsonb) IS NOT NULL AND jsonb_typeof(s->'title')<>'string'
                OR EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(s)='object' THEN s ELSE jsonb_build_object() END) k WHERE k NOT IN ('title','blocks'))
                OR EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s->'blocks')='array' THEN s->'blocks' ELSE '[]'::jsonb END) b WHERE
                   jsonb_typeof(b)<>'object' OR coalesce(b->>'type','') NOT IN ('text','math')
                   OR NULLIF(b->'assetId','null'::jsonb) IS NOT NULL OR NULLIF(b->'alt','null'::jsonb) IS NOT NULL
                   OR (b->>'type'='text' AND jsonb_typeof(b->'text') IS DISTINCT FROM 'string')
                   OR (b->>'type'='math' AND jsonb_typeof(b->'latex') IS DISTINCT FROM 'string')
                   OR EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(b)='object' THEN b ELSE jsonb_build_object() END) k WHERE k NOT IN ('type','text','latex','assetId','display','alt'))))
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskAssets" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision))
              AND (SELECT count(*) FROM platform."PracticeTaskClassifications" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision))=1
              AND EXISTS(SELECT FROM platform."PracticeTaskClassifications" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision)
                 AND (x.exam,x.subject,x.number,x.topic,x.subtopic)=(r.exam,r.subject,r.number,r.topic,r.subtopic))
              AND (NOT EXISTS(SELECT FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" s
                 ON (t.workspace_id,t.id,t.latest_revision)=(s.workspace_id,s.task_id,s.revision)
                 WHERE t.workspace_id={w} AND t.id<>{id} AND s.statement=r.statement))
              AND NOT EXISTS(SELECT FROM platform."PracticeTasks" t WHERE t.workspace_id={w} AND t.id<>{id} AND (t.source_id={href} OR t.source_id={observed}))
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskRevisions" s WHERE s.workspace_id={w} AND s.task_id<>{id} AND s.source_url={href})
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskBanks" b WHERE b.workspace_id={w} AND b.task_id<>{id} AND b.source_ref={href})
            """).SingleOrDefaultAsync(ct);
        Need(content is not null,"CURRENT_TEXT_CURRENT_SCOPE");
        using var doc=JsonDocument.Parse(content);var statement=doc.RootElement;
        var fp=PracticeAliasFingerprintV1.Statement(statement);
        Need(ValidCurrentTextBlocks(statement,scope.Mode)&&fp.StatementExactDigest==p.StatementExactDigest&&fp.ReadingCandidateDigest==p.ReadingDigest,"CURRENT_TEXT_CURRENT_STATEMENT");
    }

    private sealed record CurrentTextPublicRow(Guid TaskId,string Statement);
    internal static async Task RequireCurrentTextUniqueAsync(PlatformDbContext db,Guid w,IEnumerable<Evidence> evidence,CancellationToken ct)
    {
        var selected=evidence.Where(IsCurrentTextSource).ToArray();if(selected.Length==0)return;var sc=FindCurrentText(selected[0]);Need(sc is not null&&selected.All(x=>FindCurrentText(x)==sc),"CURRENT_TEXT_FULL_SELECTION");
        var exact=new Dictionary<string,Guid>(StringComparer.Ordinal);var reading=new Dictionary<string,Guid>(StringComparer.Ordinal);foreach(var x in selected)Need(exact.TryAdd(x.CurrentSource!.StatementExactDigest,x.TaskId)&&reading.TryAdd(x.CurrentSource!.ReadingDigest,x.TaskId),"CURRENT_TEXT_AMBIGUOUS_CURRENT");
        var rows=db.Database.SqlQuery<CurrentTextPublicRow>($"""
            SELECT t.id AS "TaskId", CASE WHEN octet_length(r.statement::text)<=16384 THEN r.statement::text ELSE 'null' END AS "Statement"
            FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r
             ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
            WHERE t.workspace_id={w} AND jsonb_typeof(r.statement)='array'
             AND jsonb_array_length(CASE WHEN jsonb_typeof(r.statement)='array' THEN r.statement ELSE '[]'::jsonb END)>0
             AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.statement)='array' THEN r.statement ELSE '[]'::jsonb END) b WHERE b->>'type' IS DISTINCT FROM 'text')
            LIMIT 25001
            """).AsAsyncEnumerable();
        var valid=new HashSet<Guid>();int n=0;long bytes=0;
        await foreach(var row in rows.WithCancellation(ct))
        {
            bytes+=Encoding.UTF8.GetByteCount(row.Statement);Need(++n<=25000&&bytes<=64L*1024*1024&&row.Statement!="null","CURRENT_TEXT_UNIQUE_SCOPE");PracticeAliasFingerprintV1.StatementResult fp;try{using var doc=JsonDocument.Parse(row.Statement);fp=PracticeAliasFingerprintV1.Statement(doc.RootElement);}catch(FormatException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_CURRENT_TEXT_UNIQUE_SCOPE");}
            var x=exact.TryGetValue(fp.StatementExactDigest,out var exactId);var y=reading.TryGetValue(fp.ReadingCandidateDigest,out var readingId);Need((!x||exactId==row.TaskId)&&(!y||readingId==row.TaskId),"CURRENT_TEXT_AMBIGUOUS_CURRENT");if(x&&y)valid.Add(row.TaskId);
        }
        Need(valid.Count==selected.Length,"CURRENT_TEXT_CURRENT_STATEMENT");
    }
}
