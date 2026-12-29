using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // One compiled registry for additional independently reviewed source corpora.
    // No owner-supplied descriptor or arbitrary renderer. Existing modes are unchanged.
    private const string AttributionReviewedDescriptor="exact-reviewed-source-descriptor-v1";
    internal sealed record ReviewedDescriptorSelectionProof(string SelectionFile,string SelectionSha256,string ReadingCandidateDigest);
    private enum ReviewedDescriptorFamily { FormulaStereo,FormulaCost,FormulaDistance,GroupedText }
    private sealed record ReviewedDescriptorScope(string Name,ReviewedDescriptorFamily Family,string Pdf,string Raw,string Receipt,string Witness,string Selection,string Route,int Number,string Topic,string Subtopic,string Start,string End,int Count,int Pages,int RawBytes,int ReceiptBytes,int WitnessBytes,int SelectionBytes,int CompactChars,string Fnv,int[] Ordinals,string? PriorHomogeneousWitness=null);
    private static readonly ReviewedDescriptorScope[] ReviewedDescriptorScopes=[
        new("stereometry",ReviewedDescriptorFamily.FormulaStereo,"655f3e6640bcebc9ca5fe1f7dd23581f98383c739ddb921fd7767ac32498c324","5f950216509e51cdf24cc7402e06d632203f995ced41e823a7c97807919f96db","fa9f2c2c5848d23b70c421f110c98ee618edc956ec882cd14e42fb54da3fe6ca","297699a2f881030987dcb21190628cb55b7956747228c9d023754f41eef2b8bb","fdef4990104acd33d37780fac25587a72a485a6e36fa13e0e7e3bbe7b836cf58","https://bank-zadach.ru/tasks/568d9202-495d-4f92-85cc-ff6ef44bea85",4,"Расчеты по формулам","Формулы стереометрии","2026-12-29T02:27:55.365Z","2026-12-29T02:28:05.740Z",24,9,30454,869,20064,16342,5907,"310cca6c",[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24]),
        new("cost",ReviewedDescriptorFamily.FormulaCost,"4b9d55688e465e4fbe6f3a5bddaae34380317cdc586230d231b508a38a0572dd","4a8ee608ea9742e3e256b0502b8631b040fbb0ebae06b3c4660ebdadfcd2731b","6f330099cdd75fe37ad6050780b66a5b914c8d9d320308c2214d2b49d5955a2e","450927553728065a04a437f9a8b9213984536b4a77b15cf79186ed724f536dca","6d2d36feebcaba7e054163b31f2675b63d4c506c5f72adebf9a093700317fe54","https://bank-zadach.ru/tasks/6c125505-0adb-4e17-824d-64c01a349e76",4,"Расчеты по формулам","Формулы стоимости и процентов","2026-12-29T02:30:45.682Z","2026-12-29T02:30:53.809Z",19,9,29439,869,16293,4081,7527,"b5f2adee",[1,2,3,4,5,6]),
        new("base04-distance",ReviewedDescriptorFamily.FormulaDistance,"2fa85ecc7c4e3edd5efede81e0f6fbd450dea25c6da3850d09ae7ce917cb1c28","c69531354922ecc9c8d2af123db25d9d6cb47075f5b96add9a0b06e8c33fadf0","39d204ece8472587248af0d0caa931a4581f4887b19415555ca1e2c32961154a","eb785851b9019b8635e8b6fecb73d1473768748d66cfa7dd6b228bf91699421b","fff15f100296738256439d1293940503decf143d50d28c5dc098c7e3f557038d","https://bank-zadach.ru/tasks/32b53b74-4843-418a-8a8e-b3ff5091c556",4,"Расчеты по формулам","Расстояние, шаги и эхолокация","2026-12-29T02:29:23.181Z","2026-12-29T02:29:32.306Z",22,11,30713,870,20978,13616,6832,"e653bef5",[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20]),
        new("base01-units",ReviewedDescriptorFamily.GroupedText,"be27c72333ddd6cc3ebc1a2fb0bb54b5d10369a86c3cca967138bafa4636f15d","a86ead57ceca48f8801b48d0d8e6e7a82b0d60c654ce854381d9d51e84141e0d","19b0df0ce1def3a82c3bb4f2cfef5cb17f09b44f3d34f046712d4b87641d3930","d450d7f242ffd55a5f274cf8315d5a8b775b4bd6e1fd79440389bd95d64da9c7","5414a37c573b6c753fcc6c69c47cbce743e7dc5e04313b971ae7b2342f3af007","https://bank-zadach.ru/tasks/f6f26a42-c499-4e00-8d08-3580dc314dd0",1,"Простейшие текстовые задачи","Перевод единиц измерения","2026-12-29T01:23:34.390Z","2026-12-29T01:23:55.407Z",67,22,85459,881,37410,17033,16281,"b8a38d2c",[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25],"14fcc7cb1af00ef55a1ce537bd8ec1bdd20a30a57b2bbaf51943189f7b100535"),
        new("base01-purchases",ReviewedDescriptorFamily.GroupedText,"19c607d2241e96e272eb9c0f0f20cbe735c244dfdcf5e30ff6c7e3a85158cfcf","388f2b69001afa969e4715b8853e2dc0396ba9e50dc0431349604baf4795284d","ccb2bb56468370f9c87fa3bd2276190e2c87150252e169926a7cb531aa28e474","5edbb1691a1831b14a15eaa122209e0f99d0c0e45ecdbe722f6b49d1ff2ea5d1","90ebc9d1124f6b928d52bf84465a43f535bdf8131af89621c800d5e016ded001","https://bank-zadach.ru/tasks/ba9696ee-6093-468e-aef1-ba8e2e0cf222",1,"Простейшие текстовые задачи","Стоимость покупки и услуги","2026-12-29T01:00:20.597Z","2026-12-29T01:00:47.417Z",148,51,193752,883,71701,4775,38595,"a8e308d5",[89,90,91,92,93,94,95],"ba6780a36aae4b7283336ab468e0e0c3e9c918b325fba57cf1eb432147423045"),
        new("base15-percent",ReviewedDescriptorFamily.GroupedText,"1046c532efbddfe597d3ea31616a9d80839b6fee183f6008a4db4bce20222a41","fb08652fabf307b9b7ae675a15f01e44b0ffa5cad60aa52ab91f3cdfd768f577","a93acebbda1d001bc47b658dc32a94b42e0ac756a0cc070c8a94a9edc77dce30","ffadc673ed058fd5b49bc5e5cbf5b57f8ad507b77321aa93252dd925e8cf6bc7","63f66bb3121ebd1c9a7d3aa45fc6033be3b13f79c3c1a46a5562ee141c2e8ac7","https://bank-zadach.ru/tasks/3b8adf40-1aa1-4f60-beb5-7e9484598dea",15,"Текстовые задачи на проценты","Процент от числа, скидки и наценки","2026-12-29T00:56:09.020Z","2026-12-29T00:56:31.360Z",165,63,205713,883,74503,21879,35414,"34b2d82d",[15,16,17,18,19,20,21,22,23,24,106,108,109,114,118,122,123,124,125,126,127,128,129,130,131,132,133,134,135,136,137,138],"ab45a08f1a464837753e5b86603a0a8ad855346363d48d90fbfebdbdb7110a82"),
        new("base15-whole",ReviewedDescriptorFamily.GroupedText,"229e29b9b38dded01ccfed41fd410d37d9478f98279c5b124d6a8b4e96553af2","9dc294a4f02f11d96f90e80217fd2af9047a29bd08b193314fd0b123908212bf","625eb257a4ed8555a67ddc777b776132a9dee6fdfc0f91230a201289342a81cc","e3b6192d7c86bfe2f2856f76c6c2cdbf884ce9834ad00aa56a8b7bf4231309db","a180019c2f55608e2922645845a3f5d82fa87c660f3315fb98b0c68d6d8952c5","https://bank-zadach.ru/tasks/64f3b5df-5bc4-42db-a2ef-e843f4cbd2bd",15,"Текстовые задачи на проценты","Нахождение целого по его проценту","2026-12-29T01:04:57.947Z","2026-12-29T01:05:18.839Z",111,51,131252,883,41332,9564,19863,"663b04b6",[93,99,100,101,102,103,104,105,106,107,108,109,110,111],"5e5a75f3a3b7b5d4b7a0cc8ea16bdf93305e8e44dd71fec30f08b698a24e528c"),
        new("base15-sequential",ReviewedDescriptorFamily.GroupedText,"a529896ec0050e7704e8dbb00d922cd2c9ec4f5edf3fe198b6bd3cc9cfe265cd","1cd0a537e7b68bd4e545e5bd8d2146651c69e5622d38825890374050f4a9987b","0d27d9c6d4fd1528391f2333e7a40033b4dbe15c237463a50ea70b731fa2d0b4","3e8ee2334725d14cbe71c684acaf630064344b32dfa15a99df322fe76e55fbdc","46df4036c2908c956b2811d66df693570e8fb03c7fb8561c9e7538e5bc143043","https://bank-zadach.ru/tasks/48612c59-cb7d-46ed-944f-f1c46aecd248",15,"Текстовые задачи на проценты","Последовательное увеличение и уменьшение на проценты","2026-12-29T01:14:30.740Z","2026-12-29T01:14:49.519Z",73,32,91508,881,26991,1365,14584,"1d8a6bba",[39,41],"9276a40a03f8064aa3c7bddb0f3537602813c32f971184e4dc611703de2bfde1"),
    ];
    private sealed record ReviewedDescriptorCorpus(Dictionary<Guid,FormulaProseSelected> Selected);
    private const string DescriptorContinuationReceiptProvider="tas-bank-reviewed-descriptor-corpus-v1";
    private static bool IsDescriptorContinuation(Evidence e)=>IsReviewedDescriptor(e)&&FindReviewedDescriptor(e.Attribution!.SourcePdfSha256)?.PriorHomogeneousWitness is not null;
    // Reconstruct ONLY the compiled, previously accepted homogeneous scope, not
    // a caller-supplied compatible digest. New direct proof is a separate receipt.
    internal static string DescriptorPriorCorpusDigest(Evidence e)
    {
        var p=e.Attribution!;var s=FindReviewedDescriptor(p.SourcePdfSha256);
        Need(s is not null&&s.PriorHomogeneousWitness is not null&&ReviewedDescriptorScopeIsReviewed(p,e),"ATTRIBUTION_DESCRIPTOR_PRIOR_CORPUS");
        return Hash(JsonSerializer.SerializeToUtf8Bytes(new{p.SourcePdfSha256,WitnessSha256=s.PriorHomogeneousWitness,p.SourceCount,p.ThematicUrl,p.CapturedUtc,
            p.HistoricalPdfSha256,p.Exam,p.Subject,p.Number,p.Topic,p.Subtopic,CorpusMode=AttributionHomogeneous,p.ObservationSha256,e.CaptureSha256,
            canonicalHomogeneousBank=e.BankId},Json));
    }
    internal static async Task RequireDescriptorContinuationReceiptAsync(PlatformDbContext db,Guid w,Evidence e,string? prior,CancellationToken ct)
    {
        Need(prior is not null&&prior==DescriptorPriorCorpusDigest(e),"ATTRIBUTION_DESCRIPTOR_PRIOR_CORPUS");
        var next=await db.Database.SqlQuery<string>($"""
            SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={DescriptorContinuationReceiptProvider} AND snapshot_id={e.Attribution!.SourcePdfSha256}
            """).SingleOrDefaultAsync(ct);
        Need(next is null||next==AttributionCorpusDigest(e),"ATTRIBUTION_DESCRIPTOR_CORPUS_CONFLICT");
    }
    private static bool IsReviewedDescriptor(Evidence e)=>IsAttribution(e)&&e.Attribution!.CorpusMode==AttributionReviewedDescriptor;
    private static ReviewedDescriptorScope? FindReviewedDescriptor(string pdf)=>ReviewedDescriptorScopes.SingleOrDefault(x=>x.Pdf==pdf);
    internal static bool ReviewedDescriptorScopeIsReviewed(PdfAttributionProof p,Evidence e)
    {
        var s=FindReviewedDescriptor(p.SourcePdfSha256);
        return s is not null&&p.CorpusMode==AttributionReviewedDescriptor&&p.ReviewedDescriptorSelection is {} m&&p.HistoricalPdfSha256==s.Pdf&&p.SourcePdfOrdinal==p.HistoricalOrdinal&&p.SourceCount==s.Count&&s.Ordinals.Contains(p.HistoricalOrdinal)&&
            p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&p.Number==s.Number&&p.Topic==s.Topic&&p.Subtopic==s.Subtopic&&p.ThematicUrl==s.Route&&p.CapturedUtc==s.Start&&
            p.ObservationSha256==s.Receipt&&p.ObservationFile=="captures/"+s.Receipt+".json"&&p.WitnessSha256==s.Witness&&e.CaptureSha256==s.Raw&&m.SelectionSha256==s.Selection&&m.SelectionFile=="captures/"+s.Selection+".json"&&ValidHash(m.ReadingCandidateDigest)&&
            p.CompatibleCorpusMode is null&&p.StatementStructureDigest is null&&e.RawLabel=="ФИПИ"&&e.BankId=="bank-zadach-fipi";
    }
    internal static void RequireReviewedDescriptorBatch(Evidence[] all,int entries)
    {
        var selected=all.Where(IsReviewedDescriptor).ToArray();if(selected.Length==0)return;
        var s=FindReviewedDescriptor(selected[0].Attribution!.SourcePdfSha256);
        Need(s is not null&&all.Length==entries&&selected.Length==entries&&entries==s.Ordinals.Length&&selected.All(x=>x.Attribution!.SourcePdfSha256==s.Pdf&&ReviewedDescriptorScopeIsReviewed(x.Attribution!,x))&&selected.Select(x=>x.Attribution!.HistoricalOrdinal).Order().SequenceEqual(s.Ordinals),"ATTRIBUTION_DESCRIPTOR_FULL_SELECTION");
    }
    private static string? DescriptorInline(ReviewedDescriptorFamily family,string raw)
    {
        if(raw.Contains("$$",StringComparison.Ordinal))return null;
        bool ok=true;
        string x=Regex.Replace(raw,@"\$([^$]+)\$",m=>
        {
            var v=m.Groups[1].Value;
            var pattern=family switch
            {
                ReviewedDescriptorFamily.FormulaStereo=>@"\A(?:[abcV]|(?:[bcV] = )?[0-9]+(?:\{,\}[0-9]+)?)\z",
                ReviewedDescriptorFamily.FormulaCost=>@"\A(?:n|[0-9]+)\z",
                ReviewedDescriptorFamily.FormulaDistance=>@"\A(?:[snl]|n = [0-9]+|l = [0-9]+\\ \\text\{см\})\z",
                _=>"(?!)"
            };
            if(!Regex.IsMatch(v,pattern))ok=false;
            return v.Replace("{,}",",",StringComparison.Ordinal).Replace(@"\ \text{см}"," см",StringComparison.Ordinal);
        }).Trim();
        return ok&&!x.Contains('$')&&!x.Contains('\\')&&x.IsNormalized(NormalizationForm.FormC)&&ValidText(x,8192)&&AttributionText(x,false)==x?x:null;
    }
    private static readonly (ReviewedDescriptorFamily Family,string Source,string Native)[] DescriptorDisplayForms=[
        (ReviewedDescriptorFamily.FormulaStereo,"V = abc","V=abc"),(ReviewedDescriptorFamily.FormulaStereo,"S = 2(ab + ac + bc)","S=2(ab+ac+bc)"),
        (ReviewedDescriptorFamily.FormulaCost,"C = 6000 + 4100n","C=6000+4100n"),(ReviewedDescriptorFamily.FormulaDistance,"s = nl","s=nl")];
    private static string[]? DescriptorFormula(ReviewedDescriptorFamily family,string raw,string[] lines)
    {
        if(!ValidText(raw,8192)||raw.Contains("$$",StringComparison.Ordinal)||lines.Length<3)return null;
        var d=Regex.Matches(raw,@"\$([^$]+)\$").Cast<Match>().Where(m=>m.Index>0&&m.Index+m.Length<raw.Length&&!char.IsWhiteSpace(raw[m.Index-1])&&!char.IsWhiteSpace(raw[m.Index+m.Length])).ToArray();
        if(d.Length!=1)return null;
        var forms=DescriptorDisplayForms.Where(z=>z.Family==family&&z.Source==d[0].Groups[1].Value).ToArray();if(forms.Length!=1)return null;
        var f=forms[0];var positions=Enumerable.Range(0,lines.Length).Where(i=>lines[i].Replace(" ","",StringComparison.Ordinal)==f.Native).ToArray();if(positions.Length!=1||positions[0]==0||positions[0]==lines.Length-1)return null;
        var k=positions[0];var pre=DescriptorInline(family,raw[..d[0].Index]);var tail=DescriptorInline(family,raw[(d[0].Index+d[0].Length)..]);
        return pre is not null&&tail is not null&&pre==string.Join(" ",lines[..k])&&tail==string.Join(" ",lines[(k+1)..])?[pre,f.Native,tail]:null;
    }
    internal static string[]? RenderDescriptorFormulaForTest(string family,string raw,string[] lines)=>Enum.TryParse<ReviewedDescriptorFamily>(family,out var f)?DescriptorFormula(f,raw,lines):null;
    internal static string DescriptorGroupingKey(string x)
    {
        Need(x.IsNormalized(NormalizationForm.FormC)&&ValidText(x,8192)&&!x.Contains('$')&&!x.Contains('\\')&&AttributionText(x,false)==x,"ATTRIBUTION_DESCRIPTOR_GROUPED_TEXT");
        // Only ASCII spaces between literal three-digit integer groups; no decimal,
        // punctuation, sign, variable, exponent, or general whitespace rewriting.
        return Regex.Replace(x,@"(?<![\d.,])(?<![0-9] )([1-9][0-9]{0,2})(?: [0-9]{3})+(?![\d.,]| [0-9])",m=>m.Value.Replace(" ","",StringComparison.Ordinal));
    }
    private static bool DescriptorTextBlock(JsonElement b)=>ExactHomogeneousFields(b,["type","text"])&&b.GetProperty("type").ValueKind==JsonValueKind.String&&b.GetProperty("type").GetString()=="text"&&b.GetProperty("text").ValueKind==JsonValueKind.String&&b.GetProperty("text").GetString() is {} t&&ValidText(t,8192)&&AttributionText(t,false)==t;
    internal static bool ValidReviewedDescriptorBlocks(JsonElement blocks)
    {
        if(blocks.ValueKind!=JsonValueKind.Array||!UniqueKeys(blocks))return false;
        var b=blocks.EnumerateArray().ToArray();if(b.Length==1)return DescriptorTextBlock(b[0]);
        return b.Length==3&&DescriptorTextBlock(b[0])&&DescriptorTextBlock(b[2])&&ExactHomogeneousFields(b[1],["type","latex","display"])&&b[1].GetProperty("type").ValueKind==JsonValueKind.String&&b[1].GetProperty("type").GetString()=="math"&&b[1].GetProperty("latex").ValueKind==JsonValueKind.String&&DescriptorDisplayForms.Any(x=>x.Native==b[1].GetProperty("latex").GetString())&&b[1].GetProperty("display").ValueKind==JsonValueKind.True;
    }
    internal static bool DescriptorSelectionMatches(Entry row,Evidence e,FormulaProseSelected x)=>e.Attribution is {} p&&p.ReviewedDescriptorSelection is {} m&&x.TaskId==row.TaskId&&x.SourceId==row.SourceId&&x.ExpectedRevision==row.ExpectedRevision&&x.ExpectedDigest==row.ExpectedDigest&&x.Ordinal==p.HistoricalOrdinal&&x.SourceUuid==e.ObservedSourceId&&x.SourceUrl==e.SourceRef&&x.StatementExactDigest==p.StatementExactDigest&&x.ReadingCandidateDigest==m.ReadingCandidateDigest;
    private static void ValidateReviewedDescriptorSelected(Entry row,Evidence e,ReviewedDescriptorCorpus c)=>Need(c.Selected.TryGetValue(row.TaskId,out var x)&&DescriptorSelectionMatches(row,e,x),"ATTRIBUTION_DESCRIPTOR_SELECTED_STALE");
    private static VerifiedAttributionCorpus ValidateReviewedDescriptorCorpus(PdfAttributionProof p,Evidence e,byte[] raw,byte[] receipt,byte[] witnessBytes,byte[] selectionBytes,CancellationToken ct)
    {
        Need(ReviewedDescriptorScopeIsReviewed(p,e),"ATTRIBUTION_DESCRIPTOR_REVIEWED");var scope=FindReviewedDescriptor(p.SourcePdfSha256)!;
        Need(raw.Length==scope.RawBytes&&Hash(raw)==scope.Raw&&receipt.Length==scope.ReceiptBytes&&Hash(receipt)==scope.Receipt&&witnessBytes.Length==scope.WitnessBytes&&Hash(witnessBytes)==scope.Witness&&selectionBytes.Length==scope.SelectionBytes&&Hash(selectionBytes)==scope.Selection,"ATTRIBUTION_DESCRIPTOR_REVIEWED");
        using(var rd=JsonDocument.Parse(receipt))
        {
            var r=rd.RootElement;
            if(scope.Family==ReviewedDescriptorFamily.GroupedText)
                Need(ExactHomogeneousFields(r,["observedCount","bankBadge","figureCount","time","pdfExportTime","thematicUrl","selectedFilter","exportOptions","pdfSha256","pdfPages","compactRowsFnv1a32","compactRowsChars","warning"])&&r.GetProperty("observedCount").GetInt32()==scope.Count&&r.GetProperty("figureCount").GetInt32()==0&&r.GetProperty("bankBadge").GetString()=="ФИПИ (all "+scope.Count.ToString(CultureInfo.InvariantCulture)+" observed independently, not inferred from selected filter)"&&r.GetProperty("time").GetString()==scope.Start&&r.GetProperty("pdfExportTime").GetString()==scope.End&&r.GetProperty("thematicUrl").GetString()==scope.Route&&r.GetProperty("compactRowsFnv1a32").GetString()==scope.Fnv&&r.GetProperty("compactRowsChars").GetInt32()==scope.CompactChars&&r.GetProperty("selectedFilter").GetString()=="Все банки"&&r.GetProperty("pdfSha256").GetString()==scope.Pdf&&r.GetProperty("pdfPages").GetInt32()==scope.Pages&&r.GetProperty("exportOptions").GetString()=="solutions ON, main method, explanations OFF","ATTRIBUTION_DESCRIPTOR_RECEIPT");
            else Need(ExactHomogeneousFields(r,["source","sourceCardsObserved","distinctSourceUuids","selectedFilter","rawBadges","conditionFigures","observedAt","downloadedAt","pdfSha256","pdfPages","pdfHashMatchesHistorical","pdfOptions","uiConditionWithRawRenderedTexFNV1a32","uiConditionPacketCharacters","manifestSha256","caveat"])&&r.GetProperty("sourceCardsObserved").GetInt32()==scope.Count&&r.GetProperty("distinctSourceUuids").GetInt32()==scope.Count&&r.GetProperty("conditionFigures").GetInt32()==0&&ExactHomogeneousFields(r.GetProperty("rawBadges"),["ФИПИ"])&&r.GetProperty("rawBadges").GetProperty("ФИПИ").GetInt32()==scope.Count&&r.GetProperty("source").GetString()==scope.Route&&r.GetProperty("observedAt").GetString()==scope.Start&&r.GetProperty("downloadedAt").GetString()==scope.End&&r.GetProperty("pdfHashMatchesHistorical").ValueKind==JsonValueKind.True&&r.GetProperty("manifestSha256").GetString()==scope.Raw&&r.GetProperty("uiConditionWithRawRenderedTexFNV1a32").GetString()==scope.Fnv&&r.GetProperty("uiConditionPacketCharacters").GetInt32()==scope.CompactChars&&r.GetProperty("selectedFilter").GetString()=="Все банки"&&r.GetProperty("pdfSha256").GetString()==scope.Pdf&&r.GetProperty("pdfPages").GetInt32()==scope.Pages&&r.GetProperty("pdfOptions").GetString()=="С решениями; Основной способ; Включить пояснения OFF","ATTRIBUTION_DESCRIPTOR_RECEIPT");
        }
        using(var wd=JsonDocument.Parse(witnessBytes))
        {
            var a=wd.RootElement;Need(a.ValueKind==JsonValueKind.Array&&a.GetArrayLength()==scope.Count&&UniqueKeys(a),"ATTRIBUTION_DESCRIPTOR_WITNESS");int n=0;
            foreach(var r in a.EnumerateArray())
            {
                n++;bool chosen=scope.Ordinals.Contains(n);Need(ExactHomogeneousFields(r,chosen?["ordinal","page","conditionLines","status","blocks"]:["ordinal","page","conditionLines","status"])&&r.GetProperty("ordinal").GetInt32()==n&&r.GetProperty("page").GetInt32() is >0&&r.GetProperty("page").GetInt32()<=scope.Pages&&r.GetProperty("conditionLines").ValueKind==JsonValueKind.Array&&r.GetProperty("conditionLines").GetArrayLength()>0&&r.GetProperty("conditionLines").EnumerateArray().All(x=>x.ValueKind==JsonValueKind.String&&(chosen?ValidText(x.GetString(),8192):x.GetString() is {Length:>0 and <=8192}))&&r.GetProperty("status").ValueKind==JsonValueKind.String&&(chosen?r.GetProperty("status").GetString()=="exact-native":r.GetProperty("status").GetString() is "held-multi-main" or "held-unsupported-formula" or "held-source-variant" or "held-unselected")&&(!chosen||ValidReviewedDescriptorBlocks(r.GetProperty("blocks"))),"ATTRIBUTION_DESCRIPTOR_WITNESS");
            }
        }
        var witness=JsonSerializer.Deserialize<FormulaProseRow[]>(witnessBytes,Json);Need(witness is not null&&witness.Length==scope.Count,"ATTRIBUTION_DESCRIPTOR_WITNESS");
        string rawText;try{rawText=new UTF8Encoding(false,true).GetString(raw);}catch(DecoderFallbackException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ATTRIBUTION_DESCRIPTOR_CAPTURE");}
        var lines=rawText.Split('\n');if(lines.Length>0&&lines[^1]=="")lines=lines[..^1];Need(lines.Length==scope.Count&&lines.All(x=>x.Length is >0 and <=65536)&&!rawText.Contains('\r')&&!rawText.StartsWith('\ufeff'),"ATTRIBUTION_DESCRIPTOR_CAPTURE");
        bool grouped=scope.Family==ReviewedDescriptorFamily.GroupedText;
        var cards=new Dictionary<string,FormulaProseCard>(StringComparer.Ordinal);var uniqueConditions=new HashSet<string>(StringComparer.Ordinal);var compactRows=new List<string>();int ordinal=0;
        string[] fields=["observedOrdinal","sourceUuid","sourceUrl","topic","subtopic","number","exam","subject","thematicUrl","selectedFilter","rawBankBadge",grouped?"sourceCondition":"sourceConditionLatex","sourceFigureCount","observedAt","exportedAt","reexportPdfSha256","sourceProof"];
        foreach(var line in lines)
        {
            ct.ThrowIfCancellationRequested();ordinal++;using var cd=JsonDocument.Parse(line);var r=cd.RootElement;Need(ExactHomogeneousFields(r,fields),"ATTRIBUTION_DESCRIPTOR_CAPTURE");
            string Text(string name){var v=r.GetProperty(name);Need(v.ValueKind==JsonValueKind.String,"ATTRIBUTION_DESCRIPTOR_CAPTURE");return v.GetString()!;}
            var uuid=Text("sourceUuid");var href=Text("sourceUrl");var condition=Text(grouped?"sourceCondition":"sourceConditionLatex");
            Need(Guid.TryParseExact(uuid,"D",out var id)&&id!=Guid.Empty&&uuid==id.ToString("D")&&href=="https://bank-zadach.ru/task/"+uuid&&Text("rawBankBadge")=="ФИПИ"&&r.GetProperty("observedOrdinal").GetInt32()==ordinal&&r.GetProperty("number").GetInt32()==scope.Number&&r.GetProperty("sourceFigureCount").GetInt32()==0&&Text("exam")==p.Exam&&Text("subject")==p.Subject&&Text("topic")==scope.Topic&&Text("subtopic")==scope.Subtopic&&Text("thematicUrl")==scope.Route&&Text("selectedFilter")=="Все банки"&&Text("observedAt")==scope.Start&&Text("exportedAt")==scope.End&&Text("reexportPdfSha256")==scope.Pdf&&Text("sourceProof")== (grouped?"user-visible hydrated card; full exact normalized condition; PDF exported with solutions, main method, explanations off; TAS join still pending":FormulaProseSourceProof)&&ValidText(condition,8192),"ATTRIBUTION_DESCRIPTOR_CAPTURE");
            Need((grouped||uniqueConditions.Add(condition))&&cards.TryAdd(uuid,new(uuid,href,ordinal,Hash(Encoding.UTF8.GetBytes(line)),condition)),"ATTRIBUTION_DESCRIPTOR_DUPLICATE");compactRows.Add(ordinal.ToString(CultureInfo.InvariantCulture)+"\t"+uuid+"\t"+condition);
        }
        var compact=ApartmentCompactFingerprint(compactRows);Need(cards.Count==scope.Count&&compact.Chars==scope.CompactChars&&FormulaProseCompactFnvMatches(compact.Fnv,scope.Fnv),"ATTRIBUTION_DESCRIPTOR_RECEIPT");
        Dictionary<string,int>? sourceKeys=null,pdfKeys=null;
        if(grouped)
        {
            sourceKeys=cards.Values.Select(x=>DescriptorGroupingKey(x.Condition)).GroupBy(x=>x,StringComparer.Ordinal).ToDictionary(x=>x.Key,x=>x.Count(),StringComparer.Ordinal);
            pdfKeys=witness.Select(x=>DescriptorGroupingKey(string.Join(" ",x.ConditionLines))).GroupBy(x=>x,StringComparer.Ordinal).ToDictionary(x=>x.Key,x=>x.Count(),StringComparer.Ordinal);
            Need(sourceKeys.Count==pdfKeys.Count&&sourceKeys.All(x=>pdfKeys.GetValueOrDefault(x.Key)==x.Value),"ATTRIBUTION_DESCRIPTOR_MULTIPLICITY");
        }
        using(var sd=JsonDocument.Parse(selectionBytes))
        {
            var a=sd.RootElement;Need(UniqueKeys(a)&&a.ValueKind==JsonValueKind.Array&&a.GetArrayLength()==scope.Ordinals.Length&&a.EnumerateArray().All(x=>ExactHomogeneousFields(x,["ordinal","taskId","sourceId","expectedRevision","expectedDigest","sourceUuid","sourceUrl","sourceObservedOrdinal","sourceRawLineSha256","statementExactDigest","readingCandidateDigest"])),"ATTRIBUTION_DESCRIPTOR_SELECTED");
        }
        var entries=JsonSerializer.Deserialize<FormulaProseSelected[]>(selectionBytes,Json);Need(entries is not null&&entries.Length==scope.Ordinals.Length&&entries.Select(x=>x.Ordinal).SequenceEqual(scope.Ordinals),"ATTRIBUTION_DESCRIPTOR_SELECTED");
        var selected=new Dictionary<Guid,FormulaProseSelected>();var usedSources=new HashSet<string>(StringComparer.Ordinal);var exacts=new HashSet<string>(StringComparer.Ordinal);var readings=new HashSet<string>(StringComparer.Ordinal);
        foreach(var x in entries)
        {
            Need(x.TaskId!=Guid.Empty&&x.ExpectedRevision>0&&ValidHash(x.ExpectedDigest)&&x.SourceId=="pdf:"+scope.Pdf+":"+x.Ordinal.ToString(CultureInfo.InvariantCulture)&&selected.TryAdd(x.TaskId,x)&&usedSources.Add(x.SourceUuid),"ATTRIBUTION_DESCRIPTOR_SELECTED");
            Need(cards.TryGetValue(x.SourceUuid,out var card)&&card.Url==x.SourceUrl&&card.Ordinal==x.SourceObservedOrdinal&&card.RawLineSha256==x.SourceRawLineSha256,"ATTRIBUTION_DESCRIPTOR_SELECTED");
            var row=witness[x.Ordinal-1];Need(row.Blocks is {} b&&ValidReviewedDescriptorBlocks(b),"ATTRIBUTION_DESCRIPTOR_STATEMENT");
            var bs=row.Blocks!.Value;var blocks=bs.EnumerateArray().ToArray();
            if(grouped)
            {
                var pdfText=string.Join(" ",row.ConditionLines);var key=DescriptorGroupingKey(pdfText);
                Need(blocks.Length==1&&blocks[0].GetProperty("text").GetString()==pdfText&&DescriptorGroupingKey(card.Condition)==key&&sourceKeys!.GetValueOrDefault(key)==1&&pdfKeys!.GetValueOrDefault(key)==1,"ATTRIBUTION_DESCRIPTOR_STATEMENT");
            }
            else
            {
                var rendered=DescriptorFormula(scope.Family,card.Condition,row.ConditionLines);
                Need(rendered is not null&&blocks.Length==3&&blocks[0].GetProperty("text").GetString()==rendered[0]&&blocks[1].GetProperty("latex").GetString()==rendered[1]&&blocks[2].GetProperty("text").GetString()==rendered[2],"ATTRIBUTION_DESCRIPTOR_STATEMENT");
            }
            var fp=PracticeAliasFingerprintV1.Statement(bs);Need(fp.StatementExactDigest==x.StatementExactDigest&&fp.ReadingCandidateDigest==x.ReadingCandidateDigest&&exacts.Add(fp.StatementExactDigest)&&readings.Add(fp.ReadingCandidateDigest),"ATTRIBUTION_DESCRIPTOR_STATEMENT");
        }
        return new(new AttributionWitness("tas-reviewed-source-descriptor-v1",scope.Pdf,scope.Count,[]),new(StringComparer.Ordinal),new(StringComparer.Ordinal),ReviewedDescriptor:new(selected));
    }

}
