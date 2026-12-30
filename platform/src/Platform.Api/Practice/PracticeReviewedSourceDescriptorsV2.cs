using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // Additive compiled registry; v1 descriptor registry and its receipt bytes
    // remain unchanged. No caller-supplied renderer or corpus descriptor.
    private const string AttributionReviewedDescriptorV2="exact-reviewed-source-descriptor-v2";
    private const string DescriptorV2ReceiptProvider="tas-bank-reviewed-source-descriptor-v2";
    private enum DescriptorV2Family { BaseQuadratic,OgeQuadratic,Natural,Conservation,Echo,Taxi,ProfileMotion }
    private sealed record DescriptorV2Scope(string Name,DescriptorV2Family Family,string Pdf,string Raw,string? Receipt,string Witness,string Selection,string Route,string Exam,int Number,string Topic,string Subtopic,string Start,string End,int PdfCount,int RawCount,int Pages,int RawBytes,int ReceiptBytes,int WitnessBytes,int SelectionBytes,int CompactChars,string Fnv,int[] Ordinals,string? PriorMode=null,string? PriorWitness=null,string? PriorSelection=null);
    private static readonly DescriptorV2Scope[] DescriptorV2Scopes=[
        new("base17-quadratic",DescriptorV2Family.BaseQuadratic,"b9da6206866af9c44db47eaf9e81a3816f0b5e7cdc4701ffa0b5e8ef31a7f131","9693325e8e783b2f0781dff98d91ca242f68ba142af2e54d5ff7aa7c735d26b9","cdcdb484509546e79568da5c67e9c19bc798e0e43ffedad72b2e2b6345b0a7e7","099aa5a2f589adabea0e315882f1a6c340f3a9ee8ebad784cbc7dbde514e89a1","1ae488964bfecd1aa9289b21d089331a61b1dd7f794f56758e8de8abaca4ce5b","https://bank-zadach.ru/tasks/bd6ae7bc-658c-49ec-8c42-2aa8d8a70a67","ЕГЭ (базовый уровень)",17,"Уравнения","Квадратные уравнения","2026-12-29T01:26:26.548Z","2026-12-29T01:26:46.312Z",66,66,33,71820,837,79514,44306,9569,"81a9a7be",[2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66],null,null,null),
        new("oge9-quadratics",DescriptorV2Family.OgeQuadratic,"c7a230e67c489996b7ce4038a148a478df627a51ad3a8811fb82286c28fdfa50","6865b3832701864e5b282d69a68cb8698cd19e1be23a1389064c51aa06141873",null,"9b00df676393b23cc43ec04d86a310eeacff9422ce31d5c4025ed2ccd1173d5b","b9888223193183938052482af1a10fea50a57929c8acabdd8371ccb0c9244dff","https://bank-zadach.ru/tasks/50553e54-2016-4433-80ac-cea75df81f82","ОГЭ",9,"Уравнения","Квадратные уравнения","2026-12-29T01:46:39.379Z","2026-12-29T01:46:39.389Z",7,7,4,8872,0,8265,3553,0,"",[1,2,3,4,5],null,null,null),
        new("base21-natural",DescriptorV2Family.Natural,"eb5f4d450c66491da46838653518b768c5587c02b3bb04430faaed9818574b15","fceecdf7f3cb71019ba4e925c95c97f76e726cdc9d19fb1f7acb8254696f0193","f3cf6f0849708dc84a90fe6b1d300897d8b56d83ef3d3f78eb320f1c2e0680f1","a70d5bbd94ac436794bcb6cf92a2ee9ce7dff32d6341fde0f1e7a0715f818adc","db79f7fa25d0cf65cdfca6c6f10519eed6c0ed5103c2e9c71d3971384857d472","https://bank-zadach.ru/tasks/d2d29eca-7b65-491b-81ed-b00f91e9df51","ЕГЭ (базовый уровень)",21,"Задачи на смекалку","Натуральные числа и нумерация","2026-12-29T02:08:16.732Z","2026-12-29T02:08:26.557Z",69,69,39,109694,898,45702,10133,27906,"34da88e8",[13,14,15,16,17,18,19,20,21,22,66,67,68,69],"exact-reviewed-mixed-inline-original-v1","a70d5bbd94ac436794bcb6cf92a2ee9ce7dff32d6341fde0f1e7a0715f818adc","aee377186122a4984d6b032b731c318c5743e37c2f6dfed0e9599b72f91e8892"),
        new("base21-conservation",DescriptorV2Family.Conservation,"c89a635477c96fbf6335ab74a2413eae7a6c2f0cdeaeffbd7923a54ddc575cad","58bb52281294f6b737df6182468f6bd9f668607e25f18a3e9c9b052fc56fde9b","8c3dac8ba6f020b2010c44badcd3701292f994ea95218a918616974278a00cfb","16ccfa2033a763d0b1112449e73d751e17de5ac0ecaeaf0c4f6928023584f421","d0a1751e39ad730f8986d4ed885a532390ed48dd7ca659b412c504b0d737767a","https://bank-zadach.ru/tasks/662e6f35-2b1e-45a6-b12a-c9d6cd732d02","ЕГЭ (базовый уровень)",21,"Задачи на смекалку","Подсчёт и сохранение количества","2026-12-29T02:11:20.020Z","2026-12-29T02:11:33.229Z",68,68,44,94697,898,32095,5062,19387,"ac56dcaf",[62,63,64,65,66,67,68],"exact-reviewed-mixed-inline-original-v1","16ccfa2033a763d0b1112449e73d751e17de5ac0ecaeaf0c4f6928023584f421","69fa86b0d1120c718fdc338075dc7e7da38065365d57d31c6ed39b63560904c7"),
        new("distance-echo",DescriptorV2Family.Echo,"2fa85ecc7c4e3edd5efede81e0f6fbd450dea25c6da3850d09ae7ce917cb1c28","c69531354922ecc9c8d2af123db25d9d6cb47075f5b96add9a0b06e8c33fadf0","39d204ece8472587248af0d0caa931a4581f4887b19415555ca1e2c32961154a","f06105c15ae10870f22d98c9146b43fa9ccb4cd9320899214276a10c97f0a170","a346e7af849ea6e756bf22829269a3ec81f37cb56b0026d7c018b630b293bf9a","https://bank-zadach.ru/tasks/32b53b74-4843-418a-8a8e-b3ff5091c556","ЕГЭ (базовый уровень)",4,"Расчеты по формулам","Расстояние, шаги и эхолокация","2026-12-29T02:29:23.181Z","2026-12-29T02:29:32.306Z",22,22,11,30713,870,13456,1363,6832,"e653bef5",[21,22],"exact-reviewed-source-descriptor-v1","eb785851b9019b8635e8b6fecb73d1473768748d66cfa7dd6b228bf91699421b","fff15f100296738256439d1293940503decf143d50d28c5dc098c7e3f557038d"),
        new("cost-taxi",DescriptorV2Family.Taxi,"4b9d55688e465e4fbe6f3a5bddaae34380317cdc586230d231b508a38a0572dd","4a8ee608ea9742e3e256b0502b8631b040fbb0ebae06b3c4660ebdadfcd2731b","6f330099cdd75fe37ad6050780b66a5b914c8d9d320308c2214d2b49d5955a2e","b0b22bc496047585771b22f2ee413e16ac9ed67e23424a0ac948f83ffc99f646","28771d6ac04382d81e040a48e06b42874b92594a7049b2c5834e77a13e93e0d5","https://bank-zadach.ru/tasks/6c125505-0adb-4e17-824d-64c01a349e76","ЕГЭ (базовый уровень)",4,"Расчеты по формулам","Формулы стоимости и процентов","2026-12-29T02:30:45.682Z","2026-12-29T02:30:53.809Z",19,19,9,29439,869,18723,5447,7527,"b5f2adee",[7,8,9,10,11,12,13,14],"exact-reviewed-source-descriptor-v1","450927553728065a04a437f9a8b9213984536b4a77b15cf79186ed724f536dca","6d2d36feebcaba7e054163b31f2675b63d4c506c5f72adebf9a093700317fe54"),
        new("profile10-motion",DescriptorV2Family.ProfileMotion,"eac387d05e9dd425ac0f19cbc4ced9aa6d520d65f44c54fb7aa6c60ed5bf1140","2f656c08d3d3514743502514f026eab47db6a85e17822e9abbb1a33b64978ac8",null,"86b624dee03a94d235ba6e7251a6db5551572c70d59a142145dd76fc83161179","8170c8271ab213fddfe75723d066369c62d71d1274211f5dc4534bd390a710b7","https://bank-zadach.ru/tasks/c77fad85-bc01-4366-85c3-ebc7aac389c9","ЕГЭ (профильный уровень)",10,"Текстовые задачи","Движение по прямой","2026-12-29T01:55:21.347Z","2026-12-29T01:55:29.540Z",42,43,36,77013,0,27934,3498,0,"",[1,12,13,14],"exact-reviewed-profile-mathege-native-v1","ee7de2eaca6f2098b059781d365c82a6021e1647774a83e3fc6c6d81a3226345",null),
    ];
    private sealed record DescriptorV2Card(string Uuid,string Url,string Label,string[] Tokens,string Condition,int Ordinal,string RawLineSha,bool Excluded);
    private sealed record DescriptorV2Selected(FormulaProseSelected Source,string Label);
    private sealed record DescriptorV2Corpus(Dictionary<Guid,DescriptorV2Selected> Selected);
    private static bool IsReviewedDescriptorV2(Evidence e)=>IsAttribution(e)&&e.Attribution!.CorpusMode==AttributionReviewedDescriptorV2;
    private static DescriptorV2Scope? FindDescriptorV2(PdfAttributionProof p)=>DescriptorV2Scopes.SingleOrDefault(x=>x.Pdf==p.SourcePdfSha256&&x.Selection==p.ReviewedDescriptorSelection?.SelectionSha256);
    private static bool DescriptorV2Slug(Evidence e)=>IsReviewedDescriptorV2(e)&&FindDescriptorV2(e.Attribution!)?.Family is DescriptorV2Family.OgeQuadratic or DescriptorV2Family.ProfileMotion;
    internal static bool DescriptorV2Identity(Evidence e,Entry row)=>DescriptorV2Slug(e)?DirectV3SlugIdentity(e,row):DirectPdfIdentity(e,row);
    private static bool DescriptorV2Continuation(Evidence e)=>IsReviewedDescriptorV2(e)&&FindDescriptorV2(e.Attribution!)?.PriorMode is not null;
    private static string? DescriptorV2Canonical(string label)=>label switch{"ФИПИ"=>"bank-zadach-fipi","Профиматика"=>"bank-zadach-profimatika","Банк ОГЭ"=>"bank-zadach-bank-oge",_=>null};
    private static bool DescriptorV2Label(DescriptorV2Family f,string label)=>f==DescriptorV2Family.OgeQuadratic?label=="Банк ОГЭ":f is DescriptorV2Family.Natural or DescriptorV2Family.Conservation or DescriptorV2Family.ProfileMotion?label is "ФИПИ" or "Профиматика":label=="ФИПИ";
    internal static bool DescriptorV2ScopeIsReviewed(PdfAttributionProof p,Evidence e)
    {
        var s=FindDescriptorV2(p);return s is not null&&p.CorpusMode==AttributionReviewedDescriptorV2&&p.ReviewedDescriptorSelection is {} m&&p.HistoricalPdfSha256==s.Pdf&&p.SourcePdfOrdinal==p.HistoricalOrdinal&&p.SourceCount==s.PdfCount&&s.Ordinals.Contains(p.HistoricalOrdinal)&&p.Exam==s.Exam&&p.Subject==PracticeMathBlueprint.Subject&&p.Number==s.Number&&p.Topic==s.Topic&&p.Subtopic==s.Subtopic&&p.ThematicUrl==s.Route&&p.CapturedUtc==s.Start&&
            (s.Receipt is null?p.ObservationSha256 is null&&p.ObservationFile is null:p.ObservationSha256==s.Receipt&&p.ObservationFile=="captures/"+s.Receipt+".json")&&p.WitnessSha256==s.Witness&&e.CaptureSha256==s.Raw&&m.SelectionSha256==s.Selection&&m.SelectionFile=="captures/"+s.Selection+".json"&&ValidHash(m.ReadingCandidateDigest)&&p.CompatibleCorpusMode is null&&p.StatementStructureDigest is null&&DescriptorV2Label(s.Family,e.RawLabel)&&DescriptorV2Canonical(e.RawLabel)==e.BankId;
    }
    internal static void RequireDescriptorV2Batch(Evidence[] all,int entries)
    {
        var selected=all.Where(IsReviewedDescriptorV2).ToArray();if(selected.Length==0)return;var s=FindDescriptorV2(selected[0].Attribution!);
        Need(s is not null&&all.Length==entries&&selected.Length==entries&&entries==s.Ordinals.Length&&selected.All(x=>DescriptorV2ScopeIsReviewed(x.Attribution!,x)&&FindDescriptorV2(x.Attribution!)==s)&&selected.Select(x=>x.Attribution!.HistoricalOrdinal).Order().SequenceEqual(s.Ordinals),"ATTRIBUTION_DESCRIPTOR_V2_FULL_SELECTION");
    }
    private static string DescriptorV2CorpusDigest(Evidence e,string digest)
    {
        var p=e.Attribution!;var s=FindDescriptorV2(p);Need(s is not null&&DescriptorV2ScopeIsReviewed(p,e),"ATTRIBUTION_DESCRIPTOR_V2_REVIEWED");
        return Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=AttributionReviewedDescriptorV2,digest,selection=s.Selection,s.PriorMode,s.PriorWitness,s.PriorSelection},Json));
    }
    // Previous corpus is reconstructed from compiled reviewed old artifacts, not
    // caller-selected compatibility. Prior profile mode has no separate selection SHA.
    internal static string DescriptorV2PriorDigest(Evidence e)
    {
        var p=e.Attribution!;var s=FindDescriptorV2(p);Need(s is not null&&s.PriorMode is not null&&s.PriorWitness is not null&&DescriptorV2ScopeIsReviewed(p,e),"ATTRIBUTION_DESCRIPTOR_V2_PRIOR_CORPUS");
        var old=p with{CorpusMode=s.PriorMode,WitnessSha256=s.PriorWitness,WitnessFile="captures/"+s.PriorWitness+".json",ReviewedDescriptorSelection=null};var reading=p.ReviewedDescriptorSelection!.ReadingCandidateDigest;
        old=s.PriorMode switch
        {
            AttributionMixedInline=>old with{MixedInlineSelection=new("captures/"+s.PriorSelection+".json",s.PriorSelection!,reading)},
            AttributionReviewedDescriptor=>old with{ReviewedDescriptorSelection=new("captures/"+s.PriorSelection+".json",s.PriorSelection!,reading)},
            AttributionProfileMathEge=>old with{ProfileNativeSelection=new(reading)},
            _=>throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ATTRIBUTION_DESCRIPTOR_V2_PRIOR_CORPUS")
        };
        return AttributionCorpusDigest(e with{Attribution=old});
    }
    internal static async Task RequireDescriptorV2ContinuationAsync(PlatformDbContext db,Guid w,Evidence e,string? prior,CancellationToken ct)
    {
        Need(prior is not null&&prior==DescriptorV2PriorDigest(e),"ATTRIBUTION_DESCRIPTOR_V2_PRIOR_CORPUS");
        var next=await db.Database.SqlQuery<string>($"""
            SELECT manifest_digest AS "Value" FROM platform."PracticeImportReceipts" WHERE workspace_id={w} AND provider={DescriptorV2ReceiptProvider} AND snapshot_id={e.Attribution!.SourcePdfSha256}
            """).SingleOrDefaultAsync(ct);
        Need(next is null||next==AttributionCorpusDigest(e),"ATTRIBUTION_DESCRIPTOR_V2_CORPUS_CONFLICT");
    }
    private static string? V2RenderProse(DescriptorV2Family family,string raw)
    {
        if(!ValidText(raw,8192)||raw.Contains("$$",StringComparison.Ordinal))return null;
        var pat=family==DescriptorV2Family.ProfileMotion?@"(?<![\p{L}\p{N}_])\$([0-9]+|[ABC])\$(?![\p{L}\p{N}_])":family==DescriptorV2Family.Natural?@"(?<![\p{L}\p{N}_])\$([0-9]+(?:\{,\}[0-9]+)?|[0-9]+\\%|[ABC])\$(?![\p{L}\p{N}_])":@"(?<![\p{L}\p{N}_])\$([0-9]+(?:\{,\}[0-9]+)?|[0-9]+\\%)\$(?![\p{L}\p{N}_])";
        var v=Regex.Replace(raw,pat,m=>m.Groups[1].Value.Replace("{,}",",",StringComparison.Ordinal).Replace(@"\%","%",StringComparison.Ordinal));
        if(family==DescriptorV2Family.Natural)v=Regex.Replace(v,@"(?<=в квартире №) (?=[0-9])","");
        if(family==DescriptorV2Family.Conservation)v=v.Replace("операций:— за ","операций: — за ",StringComparison.Ordinal).Replace("одну медную;— за ","одну медную; — за ",StringComparison.Ordinal).Replace("одну медную.У Николая","одну медную. У Николая",StringComparison.Ordinal);
        return !v.Contains('$')&&!v.Contains('\\')&&v.IsNormalized(NormalizationForm.FormC)&&ValidText(v,8192)&&AttributionText(v,false)==v?v:null;
    }
    internal static string? V2RenderProseForTest(string family,string raw)=>Enum.TryParse<DescriptorV2Family>(family,out var f)&&f is DescriptorV2Family.Natural or DescriptorV2Family.Conservation or DescriptorV2Family.ProfileMotion?V2RenderProse(f,raw):null;
    private static string? V2InlineFormula(DescriptorV2Family family,string raw)
    {
        bool ok=true;var v=Regex.Replace(raw,@"\$([^$]+)\$",m=>
        {
            var t=m.Groups[1].Value;var pat=family==DescriptorV2Family.Echo?@"\A(?:[hvt]|[0-9]+\\ \\text\{(?:с|м/с)\})\z":@"\A(?:t|[0-9]+|t \\ge 5)\z";
            if(!Regex.IsMatch(t,pat))ok=false;
            return t.Replace(@"\ \text{с}"," с",StringComparison.Ordinal).Replace(@"\ \text{м/с}"," м/с",StringComparison.Ordinal).Replace(@"t \ge 5","t ≥5",StringComparison.Ordinal);
        }).Trim();return ok&&!v.Contains('$')&&!v.Contains('\\')&&v.IsNormalized(NormalizationForm.FormC)&&ValidText(v,8192)&&AttributionText(v,false)==v?v:null;
    }
    private static string[]? V2Formula(DescriptorV2Family family,string raw,string[] lines)
    {
        if(!ValidText(raw,8192)||raw.Contains("$$",StringComparison.Ordinal)||lines.Length<3)return null;
        var source=family==DescriptorV2Family.Echo?@"h = \frac{vt}{2}":"C = 150 + 11(t - 5)";var native=family==DescriptorV2Family.Echo?@"h=\frac{vt}{2}":"C=150+11(t-5)";var n=family==DescriptorV2Family.Echo?2:1;
        var display=Regex.Matches(raw,@"\$([^$]+)\$").Cast<Match>().Where(m=>m.Groups[1].Value==source).ToArray();if(display.Length!=1)return null;var d=display[0];
        var positions=Enumerable.Range(1,lines.Length-1).Where(i=>lines[i].StartsWith("где ",StringComparison.Ordinal)).ToArray();if(positions.Length!=1||positions[0]<=n)return null;int k=positions[0];
        var compact=string.Join("",lines[(k-n)..k]).Replace(" ","",StringComparison.Ordinal).Replace('−','-');if(compact!=(family==DescriptorV2Family.Echo?"h=vt2":"C=150+11(t-5)"))return null;
        var pre=V2InlineFormula(family,raw[..d.Index]);var tail=V2InlineFormula(family,raw[(d.Index+d.Length)..]);return pre is not null&&tail is not null&&pre==string.Join(" ",lines[..(k-n)])&&tail==string.Join(" ",lines[k..])?[pre,native,tail]:null;
    }
    private static bool V2QuadraticLatex(string s)=>Regex.IsMatch(s,@"\A(?:[1-9][0-9]*)?x\^\{2\}(?: ?[+-] ?(?:[0-9]+x?|x)){0,3} ?= ?-?(?:[0-9]+x?|x)(?: ?[+-] ?(?:[0-9]+x?|x)){0,2}\z");
    private static string[]? V2Quadratic(string raw,string[] lines)
    {
        var source=Regex.Match(raw,@"\AРешите уравнение \$([^$]+)\$\.\s*(Если уравнение имеет .+)\z");var pdf=Regex.Match(string.Join(" ",lines),@"\AРешите уравнение (.+?)\.\s*(Если уравнение имеет .+)\z");if(!source.Success||!pdf.Success)return null;
        var native=pdf.Groups[1].Value.Replace('−','-');string Key(string s)=>s.Replace("^{2}","^2",StringComparison.Ordinal).Replace(" ","",StringComparison.Ordinal).Replace('−','-');
        if(!V2QuadraticLatex(native)||Key(source.Groups[1].Value)!=Key(native)||source.Groups[2].Value!=pdf.Groups[2].Value)return null;
        return ["Решите уравнение.",native,pdf.Groups[2].Value];
    }
    internal static string[]? V2RenderFormulaForTest(string family,string raw,string[] lines)=>Enum.TryParse<DescriptorV2Family>(family,out var f)?f is DescriptorV2Family.BaseQuadratic or DescriptorV2Family.OgeQuadratic?V2Quadratic(raw,lines):f is DescriptorV2Family.Echo or DescriptorV2Family.Taxi?V2Formula(f,raw,lines):null:null;
    internal static bool ValidDescriptorV2Blocks(JsonElement blocks)
    {
        if(blocks.ValueKind!=JsonValueKind.Array||!UniqueKeys(blocks))return false;var b=blocks.EnumerateArray().ToArray();if(b.Length==1)return DescriptorTextBlock(b[0]);
        return b.Length==3&&DescriptorTextBlock(b[0])&&DescriptorTextBlock(b[2])&&ExactHomogeneousFields(b[1],["type","latex","display"])&&b[1].GetProperty("type").ValueKind==JsonValueKind.String&&b[1].GetProperty("type").GetString()=="math"&&b[1].GetProperty("latex").ValueKind==JsonValueKind.String&&b[1].GetProperty("latex").GetString() is {} tex&&(tex is @"h=\frac{vt}{2}" or "C=150+11(t-5)"||V2QuadraticLatex(tex))&&b[1].GetProperty("display").ValueKind==JsonValueKind.True;
    }
    private static bool V2BlocksMatch(JsonElement blocks,string[] expected)
    {
        if(!ValidDescriptorV2Blocks(blocks))return false;var a=blocks.EnumerateArray().ToArray();return a.Length==expected.Length&&(a.Length==1?a[0].GetProperty("text").GetString()==expected[0]:a[0].GetProperty("text").GetString()==expected[0]&&a[1].GetProperty("latex").GetString()==expected[1]&&a[2].GetProperty("text").GetString()==expected[2]);
    }
    private static Dictionary<string,DescriptorV2Card> ReadDescriptorV2Cards(DescriptorV2Scope scope,byte[] raw,byte[]? receipt,CancellationToken ct)
    {
        bool slug=scope.Family is DescriptorV2Family.OgeQuadratic or DescriptorV2Family.ProfileMotion;bool motion=scope.Family==DescriptorV2Family.ProfileMotion;
        string[] fields=slug?(motion?[..AttributionOlderCardFields,"rawBankBadgeTokens","holdDueToExcludedScope"]:AttributionOlderCardFields):["observedOrdinal","sourceUuid","sourceUrl","topic","subtopic","number","exam","subject","thematicUrl","selectedFilter","rawBankBadge","sourceConditionLatex","sourceFigureCount","observedAt","exportedAt","reexportPdfSha256","sourceProof"];
        string text;try{text=new UTF8Encoding(false,true).GetString(raw);}catch(DecoderFallbackException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ATTRIBUTION_DESCRIPTOR_V2_CAPTURE");}
        var lines=text.Split('\n');if(lines.Length>0&&lines[^1]=="")lines=lines[..^1];Need(lines.Length==scope.RawCount&&lines.All(x=>x.Length is >0 and <=65536)&&!text.Contains('\r')&&!text.StartsWith('\ufeff'),"ATTRIBUTION_DESCRIPTOR_V2_CAPTURE");
        var cards=new Dictionary<string,DescriptorV2Card>(StringComparer.Ordinal);var hrefs=new HashSet<string>(StringComparer.Ordinal);var compact=new List<string>();int ordinal=0;
        foreach(var line in lines)
        {
            ct.ThrowIfCancellationRequested();ordinal++;using var cd=JsonDocument.Parse(line);var r=cd.RootElement;Need(ExactHomogeneousFields(r,fields),"ATTRIBUTION_DESCRIPTOR_V2_CAPTURE");
            string Text(string name){var v=r.GetProperty(name);Need(v.ValueKind==JsonValueKind.String,"ATTRIBUTION_DESCRIPTOR_V2_CAPTURE");return v.GetString()!;}
            var uid=Text("sourceUuid");var href=Text("sourceUrl");var label=Text("rawBankBadge");var condition=Text("sourceConditionLatex");string[] tokens=[label];bool excluded=false;
            Need(Guid.TryParseExact(uid,"D",out var id)&&id!=Guid.Empty&&uid==id.ToString("D")&&hrefs.Add(href)&&r.GetProperty("observedOrdinal").GetInt32()==ordinal&&r.GetProperty("number").GetInt32()==scope.Number&&Text("exam")==scope.Exam&&Text("subject")==PracticeMathBlueprint.Subject&&Text("topic")==scope.Topic&&Text("subtopic")==scope.Subtopic&&Text("thematicUrl")==scope.Route&&Text("reexportPdfSha256")==scope.Pdf&&ValidText(condition,8192),"ATTRIBUTION_DESCRIPTOR_V2_CAPTURE");
            if(slug)
            {
                Need(OgeNativeSlug(href)&&Text("track")== (motion?"ege_math_profile":"oge_math")&&Text("expectedPdfSha256")==scope.Pdf&&Text("observationStartUtc")==scope.Start&&Text("observedUtc")==scope.End&&r.GetProperty("sourceFigureAlt").ValueKind==JsonValueKind.Null&&r.GetProperty("figureBytesVerified").ValueKind==JsonValueKind.Null&&r.GetProperty("selectedBank").ValueKind==JsonValueKind.Null&&Text("evidenceStatus")=="exact verified PDF hash; source identity and condition observed, owner task relation requires content proof; actual href preserved; never ordinal","ATTRIBUTION_DESCRIPTOR_V2_CAPTURE");
                if(motion)
                {
                    var a=r.GetProperty("rawBankBadgeTokens");Need(a.ValueKind==JsonValueKind.Array&&a.GetArrayLength() is >0 and <=16&&a.EnumerateArray().All(x=>x.ValueKind==JsonValueKind.String&&ValidText(x.GetString(),256)),"ATTRIBUTION_DESCRIPTOR_V2_BADGE");tokens=a.EnumerateArray().Select(x=>x.GetString()!).ToArray();Need(tokens.Distinct(StringComparer.Ordinal).Count()==tokens.Length&&label==string.Join("|",tokens)&&Text("rawBankBadgeStatus")=="observed from distinct sibling spans in same fully hydrated card; pipe is capture delimiter"&&r.GetProperty("holdDueToExcludedScope").ValueKind is JsonValueKind.True or JsonValueKind.False,"ATTRIBUTION_DESCRIPTOR_V2_BADGE");excluded=r.GetProperty("holdDueToExcludedScope").GetBoolean();
                }
                else Need(label=="Банк ОГЭ"&&Text("rawBankBadgeStatus")=="observed from fully hydrated card","ATTRIBUTION_DESCRIPTOR_V2_BADGE");
            }
            else Need(href=="https://bank-zadach.ru/task/"+uid&&DescriptorV2Label(scope.Family,label)&&Text("selectedFilter")=="Все банки"&&r.GetProperty("sourceFigureCount").GetInt32()==0&&Text("observedAt")==scope.Start&&Text("exportedAt")==scope.End&&Text("sourceProof")==FormulaProseSourceProof,"ATTRIBUTION_DESCRIPTOR_V2_CAPTURE");
            Need(cards.TryAdd(uid,new(uid,href,label,tokens,condition,ordinal,Hash(Encoding.UTF8.GetBytes(line)),excluded)),"ATTRIBUTION_DESCRIPTOR_V2_CAPTURE");compact.Add(ordinal.ToString(CultureInfo.InvariantCulture)+"\t"+uid+"\t"+condition);
        }
        if(scope.Receipt is not null)
        {
            Need(receipt is not null&&Hash(receipt)==scope.Receipt&&receipt.Length==scope.ReceiptBytes,"ATTRIBUTION_DESCRIPTOR_V2_RECEIPT");using var rd=JsonDocument.Parse(receipt);var r=rd.RootElement;var fp=ApartmentCompactFingerprint(compact);
            Need(fp.Chars==scope.CompactChars&&FormulaProseCompactFnvMatches(fp.Fnv,scope.Fnv)&&r.GetProperty("selectedFilter").GetString()=="Все банки"&&r.GetProperty("pdfSha256").GetString()==scope.Pdf&&r.GetProperty("pdfPages").GetInt32()==scope.Pages,"ATTRIBUTION_DESCRIPTOR_V2_RECEIPT");
            if(scope.Family==DescriptorV2Family.BaseQuadratic)
                Need(ExactHomogeneousFields(r,["observedCount","bankBadge","figureCount","time","pdfExportTime","thematicUrl","selectedFilter","exportOptions","pdfSha256","pdfPages","compactRowsFnv1a32","compactRowsChars","warning"])&&r.GetProperty("observedCount").GetInt32()==scope.RawCount&&r.GetProperty("figureCount").GetInt32()==0&&r.GetProperty("bankBadge").GetString()=="ФИПИ (all "+scope.RawCount.ToString(CultureInfo.InvariantCulture)+" observed independently, not inferred from selected filter)"&&r.GetProperty("time").GetString()==scope.Start&&r.GetProperty("pdfExportTime").GetString()==scope.End&&r.GetProperty("thematicUrl").GetString()==scope.Route&&r.GetProperty("compactRowsFnv1a32").GetString()==scope.Fnv&&r.GetProperty("compactRowsChars").GetInt32()==scope.CompactChars&&r.GetProperty("exportOptions").GetString()=="solutions ON, main method, explanations OFF","ATTRIBUTION_DESCRIPTOR_V2_RECEIPT");
            else
            {
                var hist=cards.Values.GroupBy(x=>x.Label,StringComparer.Ordinal).ToDictionary(x=>x.Key,x=>x.Count(),StringComparer.Ordinal);var badges=r.GetProperty("rawBadges");
                Need(ExactHomogeneousFields(r,["source","sourceCardsObserved","distinctSourceUuids","selectedFilter","rawBadges","conditionFigures","observedAt","downloadedAt","pdfSha256","pdfPages","pdfHashMatchesHistorical","pdfOptions","uiConditionWithRawRenderedTexFNV1a32","uiConditionPacketCharacters","manifestSha256","caveat"])&&r.GetProperty("sourceCardsObserved").GetInt32()==scope.RawCount&&r.GetProperty("distinctSourceUuids").GetInt32()==scope.RawCount&&r.GetProperty("conditionFigures").GetInt32()==0&&ExactHomogeneousFields(badges,hist.Keys.ToArray())&&hist.All(x=>badges.GetProperty(x.Key).GetInt32()==x.Value)&&r.GetProperty("source").GetString()==scope.Route&&r.GetProperty("observedAt").GetString()==scope.Start&&r.GetProperty("downloadedAt").GetString()==scope.End&&r.GetProperty("pdfHashMatchesHistorical").ValueKind==JsonValueKind.True&&r.GetProperty("manifestSha256").GetString()==scope.Raw&&r.GetProperty("uiConditionWithRawRenderedTexFNV1a32").GetString()==scope.Fnv&&r.GetProperty("uiConditionPacketCharacters").GetInt32()==scope.CompactChars&&r.GetProperty("pdfOptions").GetString()=="С решениями; Основной способ; Включить пояснения OFF","ATTRIBUTION_DESCRIPTOR_V2_RECEIPT");
            }
        }
        else Need(receipt is null,"ATTRIBUTION_DESCRIPTOR_V2_RECEIPT");return cards;
    }
    private sealed record V2WitnessRow(int Ordinal,string[] Lines,string Status,JsonElement? Blocks,string? Text,JsonElement Raw);
    private static V2WitnessRow[] ReadDescriptorV2Witness(DescriptorV2Scope scope,byte[] bytes,Dictionary<string,DescriptorV2Card> cards)
    {
        using var wd=JsonDocument.Parse(bytes);var top=wd.RootElement;Need(UniqueKeys(top),"ATTRIBUTION_DESCRIPTOR_V2_WITNESS");bool mixed=scope.Family is DescriptorV2Family.Natural or DescriptorV2Family.Conservation;bool quadratic=scope.Family is DescriptorV2Family.BaseQuadratic or DescriptorV2Family.OgeQuadratic;bool motion=scope.Family==DescriptorV2Family.ProfileMotion;
        if(mixed){Need(ExactHomogeneousFields(top,["schema","sourcePdfSha256","sourceCount","rows"])&&top.GetProperty("schema").GetString()=="tas-base21-mixed-inline-source-witness-v1"&&top.GetProperty("sourcePdfSha256").GetString()==scope.Pdf&&top.GetProperty("sourceCount").GetInt32()==scope.PdfCount,"ATTRIBUTION_DESCRIPTOR_V2_WITNESS");top=top.GetProperty("rows");}
        Need(top.ValueKind==JsonValueKind.Array&&top.GetArrayLength()==scope.PdfCount,"ATTRIBUTION_DESCRIPTOR_V2_WITNESS");var rows=new List<V2WitnessRow>();var usedSources=new HashSet<string>(StringComparer.Ordinal);var quadraticKeys=new HashSet<string>(StringComparer.Ordinal);int ordinal=0;
        foreach(var r in top.EnumerateArray())
        {
            ordinal++;bool chosen=scope.Ordinals.Contains(ordinal);Need(r.GetProperty("ordinal").GetInt32()==ordinal&&r.GetProperty("page").GetInt32() is >0&&r.GetProperty("page").GetInt32()<=scope.Pages,"ATTRIBUTION_DESCRIPTOR_V2_WITNESS");
            if(mixed){Need(ExactHomogeneousFields(r,["ordinal","page","statement"])&&r.GetProperty("statement").GetString() is {} t&&ValidText(t,8192),"ATTRIBUTION_DESCRIPTOR_V2_WITNESS");rows.Add(new(ordinal,[],chosen?"exact-native":"held-other-scope",null,r.GetProperty("statement").GetString(),r.Clone()));continue;}
            string[] fields=["ordinal","page","conditionLines","status"];if(quadratic)fields=[..fields,"conditionExponentGlyphs","sourceUuid","sourceUrl","sourceObservedOrdinal","sourceRawLineSha256","sourceConditionLatex","sourceSelector"];if(motion&&(chosen||ordinal==3))fields=[..fields,"sourceUuid","sourceObservedOrdinal","rawBankBadge","rawBankBadgeTokens"];if(chosen)fields=[..fields,"blocks"];
            Need(ExactHomogeneousFields(r,fields)&&r.GetProperty("conditionLines").ValueKind==JsonValueKind.Array&&r.GetProperty("conditionLines").GetArrayLength()>0&&r.GetProperty("conditionLines").EnumerateArray().All(x=>x.ValueKind==JsonValueKind.String&&(chosen?ValidText(x.GetString(),8192):x.GetString() is {Length:>0 and <=8192})),"ATTRIBUTION_DESCRIPTOR_V2_WITNESS");var lines=r.GetProperty("conditionLines").EnumerateArray().Select(x=>x.GetString()!).ToArray();var status=r.GetProperty("status").GetString();Need(chosen?status=="exact-native":status is "held-editorial" or "held-current-native-mismatch" or "held-other-scope" or "held-not-selected" or "held-current-or-render-mismatch" or "held-noncanonical-event-label" or "held-mixed-event-badge","ATTRIBUTION_DESCRIPTOR_V2_WITNESS");
            JsonElement? blocks=chosen?r.GetProperty("blocks").Clone():null;if(chosen)Need(ValidDescriptorV2Blocks(blocks!.Value),"ATTRIBUTION_DESCRIPTOR_V2_WITNESS");
            if(quadratic)
            {
                var glyph=r.GetProperty("conditionExponentGlyphs");Need(glyph.ValueKind==JsonValueKind.Array&&glyph.GetArrayLength()==1,"ATTRIBUTION_DESCRIPTOR_V2_GEOMETRY");var z=glyph[0];Need(ExactHomogeneousFields(z,["page","glyph","base","glyphSize","baseSize","baselineDelta","bbox"])&&z.GetProperty("glyph").GetString()=="2"&&z.GetProperty("base").GetString()=="x"&&z.GetProperty("page").GetInt32()==r.GetProperty("page").GetInt32()&&z.GetProperty("glyphSize").TryGetDouble(out var gs)&&double.IsFinite(gs)&&gs is >0 and <9&&z.GetProperty("baseSize").TryGetDouble(out var bas)&&double.IsFinite(bas)&&bas>10&&z.GetProperty("baselineDelta").TryGetDouble(out var delta)&&double.IsFinite(delta)&&delta< -3&&z.GetProperty("bbox").ValueKind==JsonValueKind.Array&&z.GetProperty("bbox").GetArrayLength()==4&&z.GetProperty("bbox").EnumerateArray().All(x=>x.TryGetDouble(out var n)&&double.IsFinite(n)),"ATTRIBUTION_DESCRIPTOR_V2_GEOMETRY");
                var uid=r.GetProperty("sourceUuid").GetString()!;Need(cards.TryGetValue(uid,out var card)&&usedSources.Add(uid)&&r.GetProperty("sourceUrl").GetString()==card.Url&&r.GetProperty("sourceObservedOrdinal").GetInt32()==card.Ordinal&&r.GetProperty("sourceRawLineSha256").GetString()==card.RawLineSha,"ATTRIBUTION_DESCRIPTOR_V2_WITNESS");var derived=V2Quadratic(card.Condition,lines);Need(derived is not null&&quadraticKeys.Add(derived[1]+"\0"+derived[2])&&r.GetProperty("sourceSelector").GetString()==derived[2]&&r.GetProperty("sourceConditionLatex").GetString()==Regex.Match(card.Condition,@"\$([^$]+)\$").Groups[1].Value&&(!chosen||V2BlocksMatch(blocks!.Value,derived)),"ATTRIBUTION_DESCRIPTOR_V2_STATEMENT");
            }
            if(motion&&(chosen||ordinal==3))
            {
                var uid=r.GetProperty("sourceUuid").GetString()!;Need(cards.TryGetValue(uid,out var card)&&r.GetProperty("sourceObservedOrdinal").GetInt32()==card.Ordinal&&r.GetProperty("rawBankBadge").GetString()==card.Label&&r.GetProperty("rawBankBadgeTokens").ValueKind==JsonValueKind.Array&&r.GetProperty("rawBankBadgeTokens").EnumerateArray().Select(x=>x.GetString()).SequenceEqual(card.Tokens),"ATTRIBUTION_DESCRIPTOR_V2_BADGE");if(ordinal==3)Need(!chosen&&status=="held-mixed-event-badge"&&card.Tokens.Length>1,"ATTRIBUTION_DESCRIPTOR_V2_BADGE");
            }
            rows.Add(new(ordinal,lines,status!,blocks,null,r.Clone()));
        }
        Need(!quadratic||usedSources.Count==scope.RawCount,"ATTRIBUTION_DESCRIPTOR_V2_MULTIPLICITY");return rows.ToArray();
    }
    private static VerifiedAttributionCorpus ValidateDescriptorV2Corpus(PdfAttributionProof p,Evidence e,byte[] raw,byte[]? receipt,byte[] witness,byte[] selection,CancellationToken ct)
    {
        Need(DescriptorV2ScopeIsReviewed(p,e),"ATTRIBUTION_DESCRIPTOR_V2_REVIEWED");var scope=FindDescriptorV2(p)!;Need(raw.Length==scope.RawBytes&&Hash(raw)==scope.Raw&&witness.Length==scope.WitnessBytes&&Hash(witness)==scope.Witness&&selection.Length==scope.SelectionBytes&&Hash(selection)==scope.Selection,"ATTRIBUTION_DESCRIPTOR_V2_REVIEWED");
        var cards=ReadDescriptorV2Cards(scope,raw,receipt,ct);var rows=ReadDescriptorV2Witness(scope,witness,cards);bool mixed=scope.Family is DescriptorV2Family.Natural or DescriptorV2Family.Conservation;bool motion=scope.Family==DescriptorV2Family.ProfileMotion;bool quadratic=scope.Family is DescriptorV2Family.BaseQuadratic or DescriptorV2Family.OgeQuadratic;
        Dictionary<string,int>? sourceCounts=null,pdfCounts=null;
        if(mixed||motion)
        {
            sourceCounts=cards.Values.Select(x=>V2RenderProse(scope.Family,x.Condition)).Where(x=>x is not null).Select(x=>x!).GroupBy(x=>x,StringComparer.Ordinal).ToDictionary(x=>x.Key,x=>x.Count(),StringComparer.Ordinal);pdfCounts=rows.Select(x=>x.Text??string.Join(" ",x.Lines)).GroupBy(x=>x,StringComparer.Ordinal).ToDictionary(x=>x.Key,x=>x.Count(),StringComparer.Ordinal);
            if(mixed)Need(sourceCounts.Values.Sum()==scope.RawCount&&sourceCounts.Count==pdfCounts.Count&&sourceCounts.All(x=>pdfCounts!.GetValueOrDefault(x.Key)==x.Value),"ATTRIBUTION_DESCRIPTOR_V2_MULTIPLICITY");
        }
        using var sd=JsonDocument.Parse(selection);var a=sd.RootElement;Need(UniqueKeys(a)&&a.ValueKind==JsonValueKind.Array&&a.GetArrayLength()==scope.Ordinals.Length,"ATTRIBUTION_DESCRIPTOR_V2_SELECTED");var selected=new Dictionary<Guid,DescriptorV2Selected>();var usedSources=new HashSet<string>(StringComparer.Ordinal);var exacts=new HashSet<string>(StringComparer.Ordinal);var readings=new HashSet<string>(StringComparer.Ordinal);int i=0;
        foreach(var x in a.EnumerateArray())
        {
            ct.ThrowIfCancellationRequested();string[] fields=["ordinal","taskId","sourceId","expectedRevision","expectedDigest","sourceUuid","sourceUrl","sourceObservedOrdinal","sourceRawLineSha256","statementExactDigest","readingCandidateDigest"];if(mixed)fields=[..fields,"literalBankBadge"];if(motion)fields=[..fields,"rawBankBadge","rawBankBadgeTokens","canonicalLiteralBadge","sourceIdentityHrefObserved"];
            Need(ExactHomogeneousFields(x,fields)&&x.GetProperty("ordinal").GetInt32()==scope.Ordinals[i++],"ATTRIBUTION_DESCRIPTOR_V2_SELECTED");int n=x.GetProperty("ordinal").GetInt32();var uid=x.GetProperty("sourceUuid").GetString()!;Need(cards.TryGetValue(uid,out var card)&&usedSources.Add(uid)&&!card.Excluded&&card.Tokens.Length==1&&DescriptorV2Label(scope.Family,card.Label)&&x.GetProperty("sourceUrl").GetString()==card.Url&&x.GetProperty("sourceObservedOrdinal").GetInt32()==card.Ordinal&&x.GetProperty("sourceRawLineSha256").GetString()==card.RawLineSha,"ATTRIBUTION_DESCRIPTOR_V2_SELECTED");
            if(mixed)Need(x.GetProperty("literalBankBadge").GetString()==card.Label,"ATTRIBUTION_DESCRIPTOR_V2_BADGE");if(motion)Need(x.GetProperty("rawBankBadge").GetString()==card.Label&&x.GetProperty("canonicalLiteralBadge").GetString()==card.Label&&x.GetProperty("rawBankBadgeTokens").ValueKind==JsonValueKind.Array&&x.GetProperty("rawBankBadgeTokens").EnumerateArray().Select(z=>z.GetString()).SequenceEqual(card.Tokens)&&x.GetProperty("sourceIdentityHrefObserved").ValueKind==JsonValueKind.True,"ATTRIBUTION_DESCRIPTOR_V2_BADGE");
            var row=rows[n-1];JsonElement bs;
            if(mixed||motion)
            {
                var t=row.Text??string.Join(" ",row.Lines);Need(V2RenderProse(scope.Family,card.Condition)==t&&sourceCounts!.GetValueOrDefault(t)==1&&pdfCounts!.GetValueOrDefault(t)==1,"ATTRIBUTION_DESCRIPTOR_V2_STATEMENT");bs=mixed?JsonSerializer.SerializeToElement(new[]{new{type="text",text=t}},Json):row.Blocks!.Value;Need(V2BlocksMatch(bs,[t]),"ATTRIBUTION_DESCRIPTOR_V2_STATEMENT");if(motion)Need(row.Raw.GetProperty("sourceUuid").GetString()==uid,"ATTRIBUTION_DESCRIPTOR_V2_SELECTED");
            }
            else
            {
                var derived=quadratic?V2Quadratic(card.Condition,row.Lines):V2Formula(scope.Family,card.Condition,row.Lines);Need(derived is not null&&row.Blocks is {} b&&V2BlocksMatch(b,derived),"ATTRIBUTION_DESCRIPTOR_V2_STATEMENT");bs=row.Blocks!.Value;if(quadratic)Need(row.Raw.GetProperty("sourceUuid").GetString()==uid,"ATTRIBUTION_DESCRIPTOR_V2_SELECTED");else Need(cards.Values.Count(z=>z.Condition==card.Condition)==1,"ATTRIBUTION_DESCRIPTOR_V2_MULTIPLICITY");
            }
            var fp=PracticeAliasFingerprintV1.Statement(bs);var task=x.GetProperty("taskId").GetGuid();var rev=x.GetProperty("expectedRevision").GetInt32();var dig=x.GetProperty("expectedDigest").GetString()!;var sourceId=x.GetProperty("sourceId").GetString()!;
            Need(task!=Guid.Empty&&rev>0&&ValidHash(dig)&&sourceId=="pdf:"+scope.Pdf+":"+n.ToString(CultureInfo.InvariantCulture)&&fp.StatementExactDigest==x.GetProperty("statementExactDigest").GetString()&&fp.ReadingCandidateDigest==x.GetProperty("readingCandidateDigest").GetString()&&exacts.Add(fp.StatementExactDigest)&&readings.Add(fp.ReadingCandidateDigest)&&selected.TryAdd(task,new(new(n,task,sourceId,rev,dig,uid,card.Url,card.Ordinal,card.RawLineSha,fp.StatementExactDigest,fp.ReadingCandidateDigest),card.Label)),"ATTRIBUTION_DESCRIPTOR_V2_SELECTED");
        }
        return new(new AttributionWitness("tas-reviewed-source-descriptor-v2",scope.Pdf,scope.PdfCount,[]),new(StringComparer.Ordinal),new(StringComparer.Ordinal),ReviewedDescriptorV2:new(selected));
    }
    private static void ValidateDescriptorV2Selected(Entry row,Evidence e,DescriptorV2Corpus corpus)=>Need(corpus.Selected.TryGetValue(row.TaskId,out var x)&&DescriptorSelectionMatches(row,e,x.Source)&&e.RawLabel==x.Label&&e.BankId==DescriptorV2Canonical(x.Label),"ATTRIBUTION_DESCRIPTOR_V2_SELECTED_STALE");

}
