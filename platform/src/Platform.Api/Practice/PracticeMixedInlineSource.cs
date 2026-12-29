using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // Three complete independently reviewed original PDF/source corpora.
    // Selected exact native prose rows only; held rows remain in the full
    // original raw/receipt/PDF and ordered witness. No private content claim.
    private const string AttributionMixedInline="exact-reviewed-mixed-inline-original-v1";
    private const string MixedInlineSchema="tas-base21-mixed-inline-source-witness-v1";
    private const string MixedInlineTopic="Задачи на смекалку";
    private const string MixedInlineSourceProof="user-visible hydrated card; full exact normalized condition with raw rendered math TeX; PDF exported with solutions, main method, explanations off; TAS join still pending";
    private const string MixedInlineCaveat="Source evidence only, not matched TAS IDs, private source answer/solution keys not read from cards, independent PDF content and solution verification pending.";
    internal sealed record MixedInlineSelectionProof(string SelectionFile,string SelectionSha256,string ReadingCandidateDigest);
    private sealed record MixedInlineScope(string Pdf,string Raw,string Receipt,string Witness,string Selection,string Route,string Subtopic,string Start,string End,
        int Count,int Pages,int Profi,int Fipi,int Selected,int RawBytes,int WitnessBytes,int SelectionBytes,int CompactChars,string Fnv);
    private static readonly MixedInlineScope[] MixedInlineScopes=[
        new("eb5f4d450c66491da46838653518b768c5587c02b3bb04430faaed9818574b15","fceecdf7f3cb71019ba4e925c95c97f76e726cdc9d19fb1f7acb8254696f0193","f3cf6f0849708dc84a90fe6b1d300897d8b56d83ef3d3f78eb320f1c2e0680f1","a70d5bbd94ac436794bcb6cf92a2ee9ce7dff32d6341fde0f1e7a0715f818adc","aee377186122a4984d6b032b731c318c5743e37c2f6dfed0e9599b72f91e8892","https://bank-zadach.ru/tasks/d2d29eca-7b65-491b-81ed-b00f91e9df51","Натуральные числа и нумерация","2026-12-29T02:08:16.732Z","2026-12-29T02:08:26.557Z",69,39,63,6,52,109694,45702,34138,27906,"34da88e8"),
        new("c89a635477c96fbf6335ab74a2413eae7a6c2f0cdeaeffbd7923a54ddc575cad","58bb52281294f6b737df6182468f6bd9f668607e25f18a3e9c9b052fc56fde9b","8c3dac8ba6f020b2010c44badcd3701292f994ea95218a918616974278a00cfb","16ccfa2033a763d0b1112449e73d751e17de5ac0ecaeaf0c4f6928023584f421","69fa86b0d1120c718fdc338075dc7e7da38065365d57d31c6ed39b63560904c7","https://bank-zadach.ru/tasks/662e6f35-2b1e-45a6-b12a-c9d6cd732d02","Подсчёт и сохранение количества","2026-12-29T02:11:20.020Z","2026-12-29T02:11:33.229Z",68,44,59,9,58,94697,32095,38033,19387,"ac56dcaf"),
        new("f4fa1ac2d04dcc7cf2d9bdc778ea79ef16d6132c7c22d36c5921b16026f57483","e56acb7ceeee1aeb029ba1a9d774036c7d5cff848ef8ff98572c50151946ba5d","7678e36db9c0a390f98ccab4d1655b0b1c2c35f8381030f5c0b872eacff2b032","c3385f979f0a56c2073a297d88280ea7a38cc28d0abca7aa215abfa618352951","95ef5c7fb0bd2f907860c23941073e50def7682e754d740b3f87c52f1812469e","https://bank-zadach.ru/tasks/5cd41580-e902-426b-8956-47d7b2a5dde4","Уравнения, суммы и средние значения","2026-12-29T02:14:07.300Z","2026-12-29T02:14:15.857Z",63,30,56,7,60,87824,29364,39370,17985,"7167367a")];
    private sealed record MixedInlineWitness(string Schema,string SourcePdfSha256,int SourceCount,MixedInlineRow[] Rows);
    private sealed record MixedInlineRow(int Ordinal,int Page,string Statement);
    private sealed record MixedInlineCard(string Uuid,int ObservedOrdinal,string RawLineSha256,string Bank,string Url,string? Rendered);
    internal sealed record MixedInlineSelected(Guid TaskId,int Ordinal,string SourceUuid,string RawBankBadge,string StatementExactDigest,string ReadingCandidateDigest,
        string SourceRawLineSha256,int SourceObservedOrdinal,string ArchivedSourceId,int ExpectedRevision,string ExpectedContentDigest);
    private sealed record MixedInlineVerifiedCorpus(Dictionary<Guid,MixedInlineSelected> Selected,Dictionary<string,MixedInlineCard> Cards);
    private static bool IsMixedInlineSource(Evidence e)=>IsAttribution(e)&&e.Attribution!.CorpusMode==AttributionMixedInline;
    private static MixedInlineScope? FindMixedInlineScope(string pdf)=>MixedInlineScopes.SingleOrDefault(x=>x.Pdf==pdf);
    internal static bool MixedInlineScopeIsReviewed(PdfAttributionProof p,Evidence e)
    {
        var scope=FindMixedInlineScope(p.SourcePdfSha256);
        return scope is not null&&p.CorpusMode==AttributionMixedInline&&p.MixedInlineSelection is {} m&&p.HistoricalPdfSha256==scope.Pdf&&p.SourcePdfOrdinal==p.HistoricalOrdinal&&p.SourceCount==scope.Count&&
            p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&p.Number==21&&p.Topic==MixedInlineTopic&&p.Subtopic==scope.Subtopic&&p.ThematicUrl==scope.Route&&p.CapturedUtc==scope.Start&&
            p.ObservationSha256==scope.Receipt&&p.WitnessSha256==scope.Witness&&e.CaptureSha256==scope.Raw&&m.SelectionSha256==scope.Selection&&m.SelectionFile=="captures/"+scope.Selection+".json"&&ValidHash(m.ReadingCandidateDigest)&&
            p.CompatibleCorpusMode is null&&p.StatementStructureDigest is null&&p.NativeSelection is null&&p.PreservedSolutionAssets is null&&(e.RawLabel=="ФИПИ"&&e.BankId=="bank-zadach-fipi"||e.RawLabel=="Профиматика"&&e.BankId=="bank-zadach-profimatika");
    }
    internal static void RequireMixedInlineBatch(Evidence[] all,int entries)
    {
        var selected=all.Where(IsMixedInlineSource).ToArray();if(selected.Length==0)return;
        var scope=FindMixedInlineScope(selected[0].Attribution!.SourcePdfSha256);
        Need(scope is not null&&all.Length==entries&&selected.Length==entries&&entries==scope.Selected&&
            selected.All(x=>x.Attribution!.SourcePdfSha256==scope.Pdf&&MixedInlineScopeIsReviewed(x.Attribution!,x))&&selected.Select(x=>x.Attribution!.HistoricalOrdinal).Distinct().Count()==entries,"ATTRIBUTION_MIXED_INLINE_FULL_SELECTION");
    }
    // Only the exact three observed source TeX wrappers. No mathematical
    // evaluation, arbitrary whitespace/punctuation transform, or residual TeX.
    internal static string? RenderMixedInline(string? raw)
    {
        if(!ValidText(raw,8192)||raw!.Contains("$$",StringComparison.Ordinal))return null;
        var rendered=Regex.Replace(raw!,@"(?<![\p{L}\p{N}\p{M}_])\$([0-9]+(?:\{,\}[0-9]+)?|[0-9]+\\%)\$(?![\p{L}\p{N}\p{M}_])",m=>m.Groups[1].Value.Replace("{,}",",",StringComparison.Ordinal).Replace("\\%","%",StringComparison.Ordinal));
        return rendered.Contains('$')||rendered.Contains('\\')||!rendered.IsNormalized(NormalizationForm.FormC)||AttributionText(rendered,false)!=rendered?null:rendered;
    }
    private static VerifiedAttributionCorpus ValidateMixedInlineCorpus(PdfAttributionProof p,Evidence e,byte[] raw,byte[] receipt,byte[] witnessBytes,byte[] selectedBytes,CancellationToken ct)
    {
        Need(MixedInlineScopeIsReviewed(p,e),"ATTRIBUTION_MIXED_INLINE_REVIEWED");var scope=FindMixedInlineScope(p.SourcePdfSha256)!;
        Need(raw.Length==scope.RawBytes&&Hash(raw)==scope.Raw&&receipt.Length==898&&Hash(receipt)==scope.Receipt&&witnessBytes.Length==scope.WitnessBytes&&Hash(witnessBytes)==scope.Witness&&
            selectedBytes.Length==scope.SelectionBytes&&Hash(selectedBytes)==scope.Selection,"ATTRIBUTION_MIXED_INLINE_REVIEWED");
        using(var rd=JsonDocument.Parse(receipt))
        {
            var r=rd.RootElement;
            Need(ExactHomogeneousFields(r,["source","sourceCardsObserved","distinctSourceUuids","selectedFilter","rawBadges","conditionFigures","observedAt","downloadedAt","pdfSha256","pdfPages","pdfHashMatchesHistorical","pdfOptions","uiConditionWithRawRenderedTexFNV1a32","uiConditionPacketCharacters","manifestSha256","caveat"]),"ATTRIBUTION_MIXED_INLINE_RECEIPT");
            var badges=r.GetProperty("rawBadges");
            Need(ExactHomogeneousFields(badges,["ФИПИ","Профиматика"])&&badges.GetProperty("ФИПИ").GetInt32()==scope.Fipi&&badges.GetProperty("Профиматика").GetInt32()==scope.Profi&&
                r.GetProperty("source").GetString()==scope.Route&&r.GetProperty("sourceCardsObserved").GetInt32()==scope.Count&&r.GetProperty("distinctSourceUuids").GetInt32()==scope.Count&&r.GetProperty("selectedFilter").GetString()=="Все банки"&&r.GetProperty("conditionFigures").GetInt32()==0&&
                r.GetProperty("observedAt").GetString()==scope.Start&&r.GetProperty("downloadedAt").GetString()==scope.End&&r.GetProperty("pdfSha256").GetString()==scope.Pdf&&r.GetProperty("pdfPages").GetInt32()==scope.Pages&&r.GetProperty("pdfHashMatchesHistorical").ValueKind==JsonValueKind.True&&
                r.GetProperty("pdfOptions").GetString()=="С решениями; Основной способ; Включить пояснения OFF"&&r.GetProperty("uiConditionWithRawRenderedTexFNV1a32").GetString()==scope.Fnv&&r.GetProperty("uiConditionPacketCharacters").GetInt32()==scope.CompactChars&&
                r.GetProperty("manifestSha256").GetString()==scope.Raw&&r.GetProperty("caveat").GetString()==MixedInlineCaveat,"ATTRIBUTION_MIXED_INLINE_RECEIPT");
        }
        using(var wd=JsonDocument.Parse(witnessBytes))
        {
            var r=wd.RootElement;Need(ExactHomogeneousFields(r,["schema","sourcePdfSha256","sourceCount","rows"])&&r.GetProperty("rows").ValueKind==JsonValueKind.Array&&
                r.GetProperty("rows").EnumerateArray().All(x=>ExactHomogeneousFields(x,["ordinal","page","statement"])),"ATTRIBUTION_MIXED_INLINE_WITNESS");
        }
        var witness=JsonSerializer.Deserialize<MixedInlineWitness>(witnessBytes,Json);
        Need(witness is not null&&witness.Schema==MixedInlineSchema&&witness.SourcePdfSha256==scope.Pdf&&witness.SourceCount==scope.Count&&witness.Rows is not null&&witness.Rows.Length==scope.Count&&
            witness.Rows.All(x=>x is not null&&x.Page>=1&&x.Page<=scope.Pages&&ValidText(x.Statement,8192))&&witness.Rows.Select(x=>x.Ordinal).SequenceEqual(Enumerable.Range(1,scope.Count))&&witness.Rows.Select(x=>x.Page).SequenceEqual(witness.Rows.Select(x=>x.Page).Order()),"ATTRIBUTION_MIXED_INLINE_WITNESS");
        var pdfCounts=witness.Rows.GroupBy(x=>x.Statement,StringComparer.Ordinal).ToDictionary(x=>x.Key,x=>x.Count(),StringComparer.Ordinal);
        string rawText;try{rawText=new UTF8Encoding(false,true).GetString(raw);}catch(DecoderFallbackException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ATTRIBUTION_MIXED_INLINE_CAPTURE");}
        var lines=rawText.Split('\n');if(lines.Length>0&&lines[^1]=="")lines=lines[..^1];
        Need(lines.Length==scope.Count&&lines.All(x=>x.Length is >0 and <=65536)&&!rawText.Contains('\r')&&!rawText.StartsWith('\ufeff'),"ATTRIBUTION_MIXED_INLINE_CAPTURE");
        var cards=new Dictionary<string,MixedInlineCard>(StringComparer.Ordinal);var sourceCounts=new Dictionary<string,int>(StringComparer.Ordinal);var compact=new List<string>(scope.Count);int ordinal=0,profi=0,fipi=0;
        string[] fields=["observedOrdinal","sourceUuid","sourceUrl","topic","subtopic","number","exam","subject","thematicUrl","selectedFilter","rawBankBadge","sourceConditionLatex","sourceFigureCount","observedAt","exportedAt","reexportPdfSha256","sourceProof"];
        foreach(var line in lines)
        {
            ct.ThrowIfCancellationRequested();ordinal++;using var cd=JsonDocument.Parse(line);var r=cd.RootElement;Need(ExactHomogeneousFields(r,fields),"ATTRIBUTION_MIXED_INLINE_CAPTURE");
            string Text(string name){var v=r.GetProperty(name);Need(v.ValueKind==JsonValueKind.String,"ATTRIBUTION_MIXED_INLINE_CAPTURE");return v.GetString()!;}
            var uuid=Text("sourceUuid");var href=Text("sourceUrl");var condition=Text("sourceConditionLatex");var badge=Text("rawBankBadge");
            Need(Guid.TryParseExact(uuid,"D",out var id)&&id!=Guid.Empty&&uuid==id.ToString("D")&&href=="https://bank-zadach.ru/task/"+uuid&&(badge is "ФИПИ" or "Профиматика")&&
                r.GetProperty("observedOrdinal").GetInt32()==ordinal&&r.GetProperty("number").GetInt32()==21&&r.GetProperty("sourceFigureCount").GetInt32()==0&&Text("exam")==p.Exam&&Text("subject")==p.Subject&&
                Text("topic")==MixedInlineTopic&&Text("subtopic")==scope.Subtopic&&Text("thematicUrl")==scope.Route&&Text("selectedFilter")=="Все банки"&&Text("observedAt")==scope.Start&&Text("exportedAt")==scope.End&&
                Text("reexportPdfSha256")==scope.Pdf&&Text("sourceProof")==MixedInlineSourceProof&&ValidText(condition,8192),"ATTRIBUTION_MIXED_INLINE_CAPTURE");
            if(badge=="ФИПИ")fipi++;else profi++;
            var rendered=RenderMixedInline(condition);if(rendered is not null)sourceCounts[rendered]=sourceCounts.GetValueOrDefault(rendered)+1;
            Need(cards.TryAdd(uuid,new(uuid,ordinal,Hash(Encoding.UTF8.GetBytes(line)),badge,href,rendered)),"ATTRIBUTION_MIXED_INLINE_DUPLICATE");
            compact.Add(ordinal.ToString(CultureInfo.InvariantCulture)+"\t"+uuid+"\t"+condition);
        }
        var fingerprint=ApartmentCompactFingerprint(compact);
        Need(cards.Count==scope.Count&&fipi==scope.Fipi&&profi==scope.Profi&&fingerprint.Chars==scope.CompactChars&&fingerprint.Fnv==scope.Fnv,"ATTRIBUTION_MIXED_INLINE_RECEIPT");
        using(var sd=JsonDocument.Parse(selectedBytes))
        {
            var a=sd.RootElement;Need(UniqueKeys(a)&&a.ValueKind==JsonValueKind.Array&&a.GetArrayLength()==scope.Selected&&a.EnumerateArray().All(x=>ExactHomogeneousFields(x,["taskId","ordinal","sourceUuid","rawBankBadge","statementExactDigest","readingCandidateDigest","sourceRawLineSha256","sourceObservedOrdinal","archivedSourceId","expectedRevision","expectedContentDigest"])),"ATTRIBUTION_MIXED_INLINE_SELECTED");
        }
        var entries=JsonSerializer.Deserialize<MixedInlineSelected[]>(selectedBytes,Json);
        Need(entries is not null&&entries.Length==scope.Selected&&entries.All(x=>x is not null)&&entries.Select(x=>x.Ordinal).SequenceEqual(entries.Select(x=>x.Ordinal).Distinct().Order()),"ATTRIBUTION_MIXED_INLINE_SELECTED");
        var selected=new Dictionary<Guid,MixedInlineSelected>();var usedSources=new HashSet<string>(StringComparer.Ordinal);
        foreach(var x in entries)
        {
            Need(x.TaskId!=Guid.Empty&&x.Ordinal>=1&&x.Ordinal<=scope.Count&&x.ExpectedRevision>0&&ValidHash(x.ExpectedContentDigest)&&x.ArchivedSourceId=="pdf:"+scope.Pdf+":"+x.Ordinal.ToString(CultureInfo.InvariantCulture)&&
                selected.TryAdd(x.TaskId,x)&&usedSources.Add(x.SourceUuid),"ATTRIBUTION_MIXED_INLINE_SELECTED");
            Need(cards.TryGetValue(x.SourceUuid,out var card)&&card.Bank==x.RawBankBadge&&card.ObservedOrdinal==x.SourceObservedOrdinal&&card.RawLineSha256==x.SourceRawLineSha256&&card.Rendered is not null,"ATTRIBUTION_MIXED_INLINE_SELECTED");
            var text=witness.Rows[x.Ordinal-1].Statement;Need(card.Rendered==text&&pdfCounts.GetValueOrDefault(text)==1&&sourceCounts.GetValueOrDefault(text)==1,"ATTRIBUTION_MIXED_INLINE_STATEMENT");
            using var statement=JsonDocument.Parse(AttributionStatementJson(text));var fp=PracticeAliasFingerprintV1.Statement(statement.RootElement);
            Need(fp.StatementExactDigest==x.StatementExactDigest&&fp.ReadingCandidateDigest==x.ReadingCandidateDigest,"ATTRIBUTION_MIXED_INLINE_STATEMENT");
        }
        return new(new AttributionWitness(MixedInlineSchema,scope.Pdf,scope.Count,witness.Rows.Select(x=>new AttributionWitnessRow(x.Ordinal,x.Statement)).ToArray()),pdfCounts,new(StringComparer.Ordinal),MixedInline:new(selected,cards));
    }
    internal static bool MixedInlineSelectionMatches(Entry row,Evidence e,MixedInlineSelected x)
        =>e.Attribution is {} p&&p.MixedInlineSelection is {} m&&x.TaskId==row.TaskId&&x.Ordinal==p.HistoricalOrdinal&&x.ArchivedSourceId==row.SourceId&&x.ExpectedRevision==row.ExpectedRevision&&x.ExpectedContentDigest==row.ExpectedDigest&&
          x.SourceUuid==e.ObservedSourceId&&x.RawBankBadge==e.RawLabel&&e.SourceRef=="https://bank-zadach.ru/task/"+x.SourceUuid&&x.StatementExactDigest==p.StatementExactDigest&&x.ReadingCandidateDigest==m.ReadingCandidateDigest;
    private static void ValidateMixedInlineSelected(Entry row,Evidence e,MixedInlineVerifiedCorpus corpus)
        =>Need(corpus.Selected.TryGetValue(row.TaskId,out var x)&&MixedInlineSelectionMatches(row,e,x),"ATTRIBUTION_MIXED_INLINE_SELECTED_STALE");
}
