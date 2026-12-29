using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // Closed, independently replayed original source corpora. Only selected native
    // prose/formula/prose rows are admitted; all 202 other rows stay in evidence.
    // This mode does not verify private answers, solutions, or asset bytes.
    private const string AttributionFormulaProse="exact-reviewed-base04-formula-prose-v1";
    private const string FormulaProseSchema="tas-base04-formula-prose-original-v1";
    private const string FormulaProseTopic="Расчеты по формулам";
    private const string FormulaProseSourceProof="user-visible hydrated card; full exact normalized condition with raw rendered math TeX; PDF exported with solutions, main method, explanations off; TAS join still pending";
    internal sealed record FormulaProseSelectionProof(string SelectionFile,string SelectionSha256,string ReadingCandidateDigest);
    private sealed record FormulaProseScope(string Name,string Pdf,string Raw,string Receipt,string Witness,string Selection,string Route,string Subtopic,string Start,string End,int Count,int Selected,int Pages,int RawBytes,int ReceiptBytes,int WitnessBytes,int SelectionBytes,int CompactChars,string Fnv,int[] Ordinals);
    private static readonly FormulaProseScope[] FormulaProseScopes=[
        new("electricity","5bad7c169fdf3aa2717f2384431b7c5d2f20e6f9a3c7b67b9102f1c1918c4297","62811b621ff2aad6f585d3555f503bb81aaf7632b9a6a3ca9a22d2ae0918f529","41c1bb518b1591a4b6076cd0183e303922bcc6aa3496f029da1734e00bc20b9f","bf590489e66087682cde042f8cc789b910f69fa9aae2db246e6ae8d96e29465a","9bcb319da435197fcc47fa0ef44e8996fc7bf82b8539c395e0e278b74d1a8931","https://bank-zadach.ru/tasks/897aa94b-e6cb-4a29-9cb9-e2486bb4f85f","Формулы электричества","2026-12-29T01:35:09.159Z","2026-12-29T01:35:29.564Z",55,34,25,71920,801,39302,23171,15355,"6b326af",[..Enumerable.Range(1,25),..Enumerable.Range(37,9)]),
        new("triangles","7cb8d4317d7482909f0ef3930bed229e685118fb37b55a54a501d92c06af5083","f291f852977171568575715f0b8940a7dc695aebf9ee9b4d13b62cef8d0c7131","0b566aa9855fc01f1478d23d6dfb663833d28e15e309e94b4ca02b5fd314b19f","12d2ce95a63c73feea34f79f3a3f29697b0ec8fc8d9faa84528507e30c1bf3cd","2e742ebe3c461628375a0d860f09d684447355d379e2eb15f2d172154a5ef09c","https://bank-zadach.ru/tasks/b2b3ca90-5a49-4992-92c9-78740bc48ac7","Формулы треугольников и многоугольников","2026-12-29T01:38:47.894Z","2026-12-29T01:41:10.515Z",163,15,70,216374,874,76315,10233,45427,"b468d1bd",[..Enumerable.Range(1,10),..Enumerable.Range(147,5)]),
        new("mechanics","ee804ea7695a4aee57afc8fe2a4417535eccce19be2c3ee0b9191e7883e7dbfc","62199e7ab8f3823577359ede5bf941ddff0c7a1233d1f0faa1faea1edc2f7460","ff73d7e185c68126eb00754ada713edfaeed5a75f836fa2beaa35ddfe085bdf9","f1281632ad704ae32c9684e23cac3352ce19ed322e2cf352112470ed69b31bc7","2c9da47773af314d5a9fad04f76790df74259254cabb7181bded1c3db860df87","https://bank-zadach.ru/tasks/7dffa4c7-1077-4a8e-8310-5852fe7177ad","Формулы механики и тепловых явлений","2026-12-29T01:50:22.193Z","2026-12-29T01:50:31.011Z",45,12,18,65668,871,30735,8171,16033,"c2f2da1a",[..Enumerable.Range(1,7),..Enumerable.Range(31,5)])];
    private sealed record FormulaProseRow(int Ordinal,int Page,string[] ConditionLines,string Status,JsonElement? Blocks=null);
    internal sealed record FormulaProseSelected(int Ordinal,Guid TaskId,string SourceId,int ExpectedRevision,string ExpectedDigest,string SourceUuid,string SourceUrl,int SourceObservedOrdinal,string SourceRawLineSha256,string StatementExactDigest,string ReadingCandidateDigest);
    private sealed record FormulaProseCard(string Uuid,string Url,int Ordinal,string RawLineSha256,string Condition);
    private sealed record FormulaProseVerifiedCorpus(Dictionary<Guid,FormulaProseSelected> Selected);
    private sealed record FormulaProseRender(string Prefix,string Latex,string Tail);
    private sealed record FormulaProseFamily(string Name,string SourceLatex,string NativeLatex,string PdfCompact,int Lines);
    private static readonly FormulaProseFamily[] FormulaProseFamilies=[
        new("electricity","P = I^2R","P=I^2R","P=I2R",1),new("electricity","A = I^2Rt","A=I^2Rt","A=I2Rt",1),
        new("electricity",@"W = \frac{CU^2}{2}",@"W=\frac{CU^2}{2}","W=CU22",2),new("electricity",@"P = \frac{U^2}{R}",@"P=\frac{U^2}{R}","P=U2R",2),
        new("electricity",@"A = \frac{U^2t}{R}",@"A=\frac{U^2t}{R}","A=U2tR",2),new("electricity",@"W = \frac{q^2}{2C}",@"W=\frac{q^2}{2C}","W=q22C",2),
        new("triangles",@"\Sigma = (n - 2)\pi",@"\Sigma=(n-2)\pi","Σ=(n-2)π",1),new("triangles",@"S = \frac{a+b}{2}\cdot h",@"S=\frac{a+b}{2}\cdot h","S=a+b2·h",3),
        new("triangles",@"\cos\gamma = \frac{a^2+b^2-c^2}{2ab}",@"\cos\gamma=\frac{a^2+b^2-c^2}{2ab}","cosγ=a2+b2-c22ab",2),
        new("mechanics","F = kx","F=kx","F=kx",1),new("mechanics",@"E = \frac{mv^2}{2}",@"E=\frac{mv^2}{2}","E=mv22",2)];
    private static bool IsFormulaProseSource(Evidence e)=>IsAttribution(e)&&e.Attribution!.CorpusMode==AttributionFormulaProse;
    private static FormulaProseScope? FindFormulaProseScope(string pdf)=>FormulaProseScopes.SingleOrDefault(x=>x.Pdf==pdf);
    internal static bool FormulaProseScopeIsReviewed(PdfAttributionProof p,Evidence e)
    {
        var scope=FindFormulaProseScope(p.SourcePdfSha256);
        return scope is not null&&p.CorpusMode==AttributionFormulaProse&&p.FormulaProseSelection is {} m&&p.HistoricalPdfSha256==scope.Pdf&&p.SourcePdfOrdinal==p.HistoricalOrdinal&&p.SourceCount==scope.Count&&scope.Ordinals.Contains(p.HistoricalOrdinal)&&
            p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&p.Number==4&&p.Topic==FormulaProseTopic&&p.Subtopic==scope.Subtopic&&p.ThematicUrl==scope.Route&&p.CapturedUtc==scope.Start&&
            p.ObservationSha256==scope.Receipt&&p.ObservationFile=="captures/"+scope.Receipt+".json"&&p.WitnessSha256==scope.Witness&&e.CaptureSha256==scope.Raw&&m.SelectionSha256==scope.Selection&&m.SelectionFile=="captures/"+scope.Selection+".json"&&ValidHash(m.ReadingCandidateDigest)&&
            p.CompatibleCorpusMode is null&&p.StatementStructureDigest is null&&p.NativeSelection is null&&p.PreservedSolutionAssets is null&&p.MixedInlineSelection is null&&p.NumberedTextSelection is null&&e.RawLabel=="ФИПИ"&&e.BankId=="bank-zadach-fipi";
    }
    internal static void RequireFormulaProseBatch(Evidence[] all,int entries)
    {
        var selected=all.Where(IsFormulaProseSource).ToArray();if(selected.Length==0)return;
        var scope=FindFormulaProseScope(selected[0].Attribution!.SourcePdfSha256);
        Need(scope is not null&&all.Length==entries&&selected.Length==entries&&entries==scope.Selected&&selected.All(x=>x.Attribution!.SourcePdfSha256==scope.Pdf&&FormulaProseScopeIsReviewed(x.Attribution!,x))&&selected.Select(x=>x.Attribution!.HistoricalOrdinal).Order().SequenceEqual(scope.Ordinals),"ATTRIBUTION_FORMULA_PROSE_FULL_SELECTION");
    }
    private static string? RenderFormulaProseInline(string name,string raw)
    {
        var ok=true;
        var rendered=Regex.Replace(raw,@"\$(.*?)\$",m=>
        {
            var v=m.Groups[1].Value;
            if(name=="triangles")
            {
                foreach(var (a,b) in new (string,string)[]{(@"\Sigma","Σ"),(@"\alpha","α"),(@"\beta","β"),(@"\gamma","γ"),(@"\pi","π"),(@"\sin","sin "),(@"\cos","cos ")})v=v.Replace(a,b,StringComparison.Ordinal);
                v=v.Replace("{,}",",",StringComparison.Ordinal);
                if(!Regex.IsMatch(v,@"\A(?:(?:[a-zA-ZΣαβγ]|(?:sin|cos) [αβγ])(?: = [0-9]+(?:,[0-9]+)?π?)?|[0-9]+(?:,[0-9]+)?)\z"))ok=false;
                return v;
            }
            var pattern=name=="electricity"?@"\A(?:[RItPUCqWA]|[RItPUCqWA] = [0-9]+(?:\{,\}[0-9]+)?(?:\\ \\text\{(?:Ом|Вт|с)\})?)\z":@"\A(?:[FkmxEv]|(?:[FkmxEv] = )?[0-9]+(?:\{,\}[0-9]+)?(?:\\ \\text\{(?:Н|м|м/с|кг)\})?)\z";
            if(!Regex.IsMatch(v,pattern))ok=false;
            return Regex.Replace(v.Replace("{,}",",",StringComparison.Ordinal),@"\\ \\text\{(Ом|Вт|с|Н|м|м/с|кг)\}"," $1");
        }).Trim();
        return ok&&!rendered.Contains('$')&&!rendered.Contains('\\')&&rendered.IsNormalized(NormalizationForm.FormC)&&ValidText(rendered,8192)&&AttributionText(rendered,false)==rendered?rendered:null;
    }
    private static FormulaProseRender? RenderFormulaProse(string name,string raw,string[] lines)
    {
        if(!ValidText(raw,8192)||raw.Contains("$$",StringComparison.Ordinal)||lines.Length<3)return null;
        var adjacent=Regex.Matches(raw,@"\$(.*?)\$").Cast<Match>().Where(m=>m.Index>0&&m.Index+m.Length<raw.Length&&!char.IsWhiteSpace(raw[m.Index-1])&&!char.IsWhiteSpace(raw[m.Index+m.Length])).ToArray();
        if(adjacent.Length!=1)return null;var d=adjacent[0];var family=FormulaProseFamilies.SingleOrDefault(x=>x.Name==name&&x.SourceLatex==d.Groups[1].Value);if(family is null)return null;
        var ks=Enumerable.Range(0,lines.Length).Where(i=>lines[i].StartsWith("где ",StringComparison.Ordinal)).ToArray();if(ks.Length!=1||ks[0]<=family.Lines)return null;int k=ks[0];
        var compact=Regex.Replace(string.Join(" ",lines[(k-family.Lines)..k]),@"\s+","").Replace('−','-');if(compact!=family.PdfCompact)return null;
        var pre=RenderFormulaProseInline(name,raw[..d.Index]);var tail=RenderFormulaProseInline(name,raw[(d.Index+d.Length)..]);
        return pre is not null&&tail is not null&&pre==string.Join(" ",lines[..(k-family.Lines)])&&tail==string.Join(" ",lines[k..])?new(pre,family.NativeLatex,tail):null;
    }
    internal static string[]? RenderFormulaProseForTest(string name,string raw,string[] lines)
        =>RenderFormulaProse(name,raw,lines) is {} r?[r.Prefix,r.Latex,r.Tail]:null;
    internal static bool ValidFormulaProseBlocks(JsonElement blocks)
    {
        if(blocks.ValueKind!=JsonValueKind.Array||blocks.GetArrayLength()!=3||!UniqueKeys(blocks))return false;
        var b=blocks.EnumerateArray().ToArray();
        bool Text(JsonElement t)=>ExactHomogeneousFields(t,["type","text"])&&t.GetProperty("type").ValueKind==JsonValueKind.String&&t.GetProperty("type").GetString()=="text"&&t.GetProperty("text").ValueKind==JsonValueKind.String&&ValidText(t.GetProperty("text").GetString(),8192);
        return Text(b[0])&&Text(b[2])&&ExactHomogeneousFields(b[1],["type","latex","display"])&&b[1].GetProperty("type").ValueKind==JsonValueKind.String&&b[1].GetProperty("type").GetString()=="math"&&b[1].GetProperty("latex").ValueKind==JsonValueKind.String&&FormulaProseFamilies.Any(x=>x.NativeLatex==b[1].GetProperty("latex").GetString())&&b[1].GetProperty("display").ValueKind==JsonValueKind.True;
    }
    // The historical electricity observer serialized an unsigned value without its leading zero.
    // Receipt bytes remain pinned verbatim; only the computed comparison is padded.
    internal static bool FormulaProseCompactFnvMatches(string computed,string observed)=>
        computed.Length==8&&observed.Length is 7 or 8&&observed.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f')&&computed==observed.PadLeft(8,'0');
    private static VerifiedAttributionCorpus ValidateFormulaProseCorpus(PdfAttributionProof p,Evidence e,byte[] raw,byte[] receipt,byte[] witnessBytes,byte[] selectionBytes,CancellationToken ct)
    {
        Need(FormulaProseScopeIsReviewed(p,e),"ATTRIBUTION_FORMULA_PROSE_REVIEWED");var scope=FindFormulaProseScope(p.SourcePdfSha256)!;
        Need(raw.Length==scope.RawBytes&&Hash(raw)==scope.Raw&&receipt.Length==scope.ReceiptBytes&&Hash(receipt)==scope.Receipt&&witnessBytes.Length==scope.WitnessBytes&&Hash(witnessBytes)==scope.Witness&&selectionBytes.Length==scope.SelectionBytes&&Hash(selectionBytes)==scope.Selection,"ATTRIBUTION_FORMULA_PROSE_REVIEWED");
        // Receipt original bytes pinned. Separate older electricity and newer source observer shapes retained verbatim.
        using(var rd=JsonDocument.Parse(receipt))
        {
            var r=rd.RootElement;
            if(scope.Name=="electricity")Need(ExactHomogeneousFields(r,["observedCount","bankBadge","figureCount","time","pdfExportTime","thematicUrl","selectedFilter","exportOptions","pdfSha256","pdfPages","compactRowsFnv1a32","compactRowsChars","warning"])&&r.GetProperty("observedCount").GetInt32()==scope.Count&&r.GetProperty("figureCount").GetInt32()==0&&r.GetProperty("bankBadge").GetString()=="ФИПИ (all 55 observed independently, not inferred from selected filter)"&&r.GetProperty("time").GetString()==scope.Start&&r.GetProperty("pdfExportTime").GetString()==scope.End&&r.GetProperty("thematicUrl").GetString()==scope.Route&&r.GetProperty("compactRowsFnv1a32").GetString()==scope.Fnv&&r.GetProperty("compactRowsChars").GetInt32()==scope.CompactChars,"ATTRIBUTION_FORMULA_PROSE_RECEIPT");
            else Need(ExactHomogeneousFields(r,["source","sourceCardsObserved","distinctSourceUuids","selectedFilter","rawBadges","conditionFigures","observedAt","downloadedAt","pdfSha256","pdfPages","pdfHashMatchesHistorical","pdfOptions","uiConditionWithRawRenderedTexFNV1a32","uiConditionPacketCharacters","manifestSha256","caveat"])&&r.GetProperty("sourceCardsObserved").GetInt32()==scope.Count&&r.GetProperty("distinctSourceUuids").GetInt32()==scope.Count&&r.GetProperty("conditionFigures").GetInt32()==0&&ExactHomogeneousFields(r.GetProperty("rawBadges"),["ФИПИ"])&&r.GetProperty("rawBadges").GetProperty("ФИПИ").GetInt32()==scope.Count&&r.GetProperty("source").GetString()==scope.Route&&r.GetProperty("observedAt").GetString()==scope.Start&&r.GetProperty("downloadedAt").GetString()==scope.End&&r.GetProperty("pdfHashMatchesHistorical").ValueKind==JsonValueKind.True&&r.GetProperty("manifestSha256").GetString()==scope.Raw&&r.GetProperty("uiConditionWithRawRenderedTexFNV1a32").GetString()==scope.Fnv&&r.GetProperty("uiConditionPacketCharacters").GetInt32()==scope.CompactChars,"ATTRIBUTION_FORMULA_PROSE_RECEIPT");
            Need(r.GetProperty("selectedFilter").GetString()=="Все банки"&&r.GetProperty("pdfSha256").GetString()==scope.Pdf&&r.GetProperty("pdfPages").GetInt32()==scope.Pages,"ATTRIBUTION_FORMULA_PROSE_RECEIPT");
        }
        using(var wd=JsonDocument.Parse(witnessBytes))
        {
            var a=wd.RootElement;Need(a.ValueKind==JsonValueKind.Array&&a.GetArrayLength()==scope.Count&&UniqueKeys(a),"ATTRIBUTION_FORMULA_PROSE_WITNESS");int n=0;
            foreach(var r in a.EnumerateArray())
            {
                n++;bool selected=scope.Ordinals.Contains(n);Need(ExactHomogeneousFields(r,selected?["ordinal","page","conditionLines","status","blocks"]:["ordinal","page","conditionLines","status"])&&r.GetProperty("ordinal").GetInt32()==n&&r.GetProperty("page").GetInt32() is >0&&r.GetProperty("page").GetInt32()<=scope.Pages&&r.GetProperty("conditionLines").ValueKind==JsonValueKind.Array&&r.GetProperty("conditionLines").GetArrayLength()>0&&r.GetProperty("conditionLines").EnumerateArray().All(x=>x.ValueKind==JsonValueKind.String&&(selected?ValidText(x.GetString(),8192):x.GetString() is {Length:>0 and <=8192}))&&r.GetProperty("status").GetString()==(selected?"exact-native":scope.Name=="electricity"?"held-scientific-inline":"held-unreviewed-formula-family")&&(!selected||ValidFormulaProseBlocks(r.GetProperty("blocks"))),"ATTRIBUTION_FORMULA_PROSE_WITNESS");
            }
        }
        var witness=JsonSerializer.Deserialize<FormulaProseRow[]>(witnessBytes,Json);Need(witness is not null&&witness.Length==scope.Count,"ATTRIBUTION_FORMULA_PROSE_WITNESS");
        string rawText;try{rawText=new UTF8Encoding(false,true).GetString(raw);}catch(DecoderFallbackException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ATTRIBUTION_FORMULA_PROSE_CAPTURE");}
        var lines=rawText.Split('\n');if(lines.Length>0&&lines[^1]=="")lines=lines[..^1];Need(lines.Length==scope.Count&&lines.All(x=>x.Length is >0 and <=65536)&&!rawText.Contains('\r')&&!rawText.StartsWith('\ufeff'),"ATTRIBUTION_FORMULA_PROSE_CAPTURE");
        var cards=new Dictionary<string,FormulaProseCard>(StringComparer.Ordinal);var uniqueConditions=new HashSet<string>(StringComparer.Ordinal);var compactRows=new List<string>();int ordinal=0;
        string[] fields=["observedOrdinal","sourceUuid","sourceUrl","topic","subtopic","number","exam","subject","thematicUrl","selectedFilter","rawBankBadge","sourceConditionLatex","sourceFigureCount","observedAt","exportedAt","reexportPdfSha256","sourceProof"];
        foreach(var line in lines)
        {
            ct.ThrowIfCancellationRequested();ordinal++;using var cd=JsonDocument.Parse(line);var r=cd.RootElement;Need(ExactHomogeneousFields(r,fields),"ATTRIBUTION_FORMULA_PROSE_CAPTURE");
            string Text(string name){var v=r.GetProperty(name);Need(v.ValueKind==JsonValueKind.String,"ATTRIBUTION_FORMULA_PROSE_CAPTURE");return v.GetString()!;}
            var uuid=Text("sourceUuid");var href=Text("sourceUrl");var condition=Text("sourceConditionLatex");
            Need(Guid.TryParseExact(uuid,"D",out var id)&&id!=Guid.Empty&&uuid==id.ToString("D")&&href=="https://bank-zadach.ru/task/"+uuid&&Text("rawBankBadge")=="ФИПИ"&&r.GetProperty("observedOrdinal").GetInt32()==ordinal&&r.GetProperty("number").GetInt32()==4&&r.GetProperty("sourceFigureCount").GetInt32()==0&&Text("exam")==p.Exam&&Text("subject")==p.Subject&&Text("topic")==FormulaProseTopic&&Text("subtopic")==scope.Subtopic&&Text("thematicUrl")==scope.Route&&Text("selectedFilter")=="Все банки"&&Text("observedAt")==scope.Start&&Text("exportedAt")==scope.End&&Text("reexportPdfSha256")==scope.Pdf&&Text("sourceProof")==FormulaProseSourceProof&&ValidText(condition,8192),"ATTRIBUTION_FORMULA_PROSE_CAPTURE");
            Need(uniqueConditions.Add(condition)&&cards.TryAdd(uuid,new(uuid,href,ordinal,Hash(Encoding.UTF8.GetBytes(line)),condition)),"ATTRIBUTION_FORMULA_PROSE_DUPLICATE");compactRows.Add(ordinal.ToString(CultureInfo.InvariantCulture)+"\t"+uuid+"\t"+condition);
        }
        var compact=ApartmentCompactFingerprint(compactRows);Need(cards.Count==scope.Count&&compact.Chars==scope.CompactChars&&FormulaProseCompactFnvMatches(compact.Fnv,scope.Fnv),"ATTRIBUTION_FORMULA_PROSE_RECEIPT");
        using(var sd=JsonDocument.Parse(selectionBytes))
        {
            var a=sd.RootElement;Need(UniqueKeys(a)&&a.ValueKind==JsonValueKind.Array&&a.GetArrayLength()==scope.Selected&&a.EnumerateArray().All(x=>ExactHomogeneousFields(x,["ordinal","taskId","sourceId","expectedRevision","expectedDigest","sourceUuid","sourceUrl","sourceObservedOrdinal","sourceRawLineSha256","statementExactDigest","readingCandidateDigest"])),"ATTRIBUTION_FORMULA_PROSE_SELECTED");
        }
        var entries=JsonSerializer.Deserialize<FormulaProseSelected[]>(selectionBytes,Json);Need(entries is not null&&entries.Length==scope.Selected&&entries.Select(x=>x.Ordinal).SequenceEqual(scope.Ordinals),"ATTRIBUTION_FORMULA_PROSE_SELECTED");
        var selected=new Dictionary<Guid,FormulaProseSelected>();var usedSources=new HashSet<string>(StringComparer.Ordinal);var exacts=new HashSet<string>(StringComparer.Ordinal);var readings=new HashSet<string>(StringComparer.Ordinal);
        foreach(var x in entries)
        {
            Need(x.TaskId!=Guid.Empty&&x.ExpectedRevision>0&&ValidHash(x.ExpectedDigest)&&x.SourceId=="pdf:"+scope.Pdf+":"+x.Ordinal.ToString(CultureInfo.InvariantCulture)&&selected.TryAdd(x.TaskId,x)&&usedSources.Add(x.SourceUuid),"ATTRIBUTION_FORMULA_PROSE_SELECTED");
            Need(cards.TryGetValue(x.SourceUuid,out var card)&&card.Url==x.SourceUrl&&card.Ordinal==x.SourceObservedOrdinal&&card.RawLineSha256==x.SourceRawLineSha256,"ATTRIBUTION_FORMULA_PROSE_SELECTED");
            var row=witness[x.Ordinal-1];var rendered=RenderFormulaProse(scope.Name,card.Condition,row.ConditionLines);Need(rendered is not null&&row.Blocks is {} b&&ValidFormulaProseBlocks(b),"ATTRIBUTION_FORMULA_PROSE_STATEMENT");
            var bs=row.Blocks!.Value;var blocks=bs.EnumerateArray().ToArray();Need(blocks[0].GetProperty("text").GetString()==rendered.Prefix&&blocks[1].GetProperty("latex").GetString()==rendered.Latex&&blocks[2].GetProperty("text").GetString()==rendered.Tail,"ATTRIBUTION_FORMULA_PROSE_STATEMENT");
            var fp=PracticeAliasFingerprintV1.Statement(bs);Need(fp.StatementExactDigest==x.StatementExactDigest&&fp.ReadingCandidateDigest==x.ReadingCandidateDigest&&exacts.Add(fp.StatementExactDigest)&&readings.Add(fp.ReadingCandidateDigest),"ATTRIBUTION_FORMULA_PROSE_STATEMENT");
        }
        return new(new AttributionWitness(FormulaProseSchema,scope.Pdf,scope.Count,[]),new(StringComparer.Ordinal),new(StringComparer.Ordinal),FormulaProse:new(selected));
    }
    internal static bool FormulaProseSelectionMatches(Entry row,Evidence e,FormulaProseSelected x)=>e.Attribution is {} p&&p.FormulaProseSelection is {} m&&x.TaskId==row.TaskId&&x.SourceId==row.SourceId&&x.ExpectedRevision==row.ExpectedRevision&&x.ExpectedDigest==row.ExpectedDigest&&x.Ordinal==p.HistoricalOrdinal&&x.SourceUuid==e.ObservedSourceId&&x.SourceUrl==e.SourceRef&&x.StatementExactDigest==p.StatementExactDigest&&x.ReadingCandidateDigest==m.ReadingCandidateDigest;
    private static void ValidateFormulaProseSelected(Entry row,Evidence e,FormulaProseVerifiedCorpus corpus)=>Need(corpus.Selected.TryGetValue(row.TaskId,out var x)&&FormulaProseSelectionMatches(row,e,x),"ATTRIBUTION_FORMULA_PROSE_SELECTED_STALE");
}
