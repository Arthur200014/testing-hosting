using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // Deliberately independent attribution-only mode. No private answer or solution
    // assertions are accepted. Existing stored content is copied without modification.
    private const string AttributionCorpusReceiptProvider="tas-bank-attribution-corpus-v1";
    private const string AttributionType="exact-pdf-source-attribution-v1";
    internal sealed record PdfAttributionProof(string HistoricalPdfSha256,int HistoricalOrdinal,string SourcePdfFile,string SourcePdfSha256,
        int SourcePdfOrdinal,int SourceCount,string WitnessFile,string WitnessSha256,string ThematicUrl,string CapturedUtc,
        string Exam,string Subject,int Number,string Topic,string Subtopic,string StatementExactDigest,
        string CorpusMode="plain-numeric-inline-v1",string? ObservationFile=null,string? ObservationSha256=null,string? StatementStructureDigest=null,string? CompatibleCorpusMode=null,
        [property:System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] NativeSelectionProof? NativeSelection=null,
        [property:System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] OgePreservedSolutionProof? PreservedSolutionAssets=null,
        [property:System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] MixedInlineSelectionProof? MixedInlineSelection=null,
        [property:System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] NumberedTextSelectionProof? NumberedTextSelection=null,
        [property:System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] ProfileNativeSelectionProof? ProfileNativeSelection=null,
        [property:System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] FormulaProseSelectionProof? FormulaProseSelection=null,
        [property:System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] CompactNonfigureSelectionProof? CompactNonfigureSelection=null,
        [property:System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] ConstructTextSelectionProof? ConstructTextSelection=null,
        [property:System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] ComparisonFreshSelectionProof? ComparisonFreshSelection=null,
        [property:System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] OfferFreshSelectionProof? OfferFreshSelection=null,
        [property:System.Text.Json.Serialization.JsonIgnore(Condition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] ReviewedDescriptorSelectionProof? ReviewedDescriptorSelection=null);
    internal sealed record AttributionWitness(string Schema,string SourcePdfSha256,int Count,AttributionWitnessRow[] Rows);
    internal sealed record AttributionWitnessRow(int Ordinal,string? Statement,JsonElement? Blocks=null);
    // Exact supplemental field present in the original hydrated digits corpus;
    // this is a source-side instruction count, not a check of any answer.
    private sealed record AttributionHomogeneousReceipt(int ObservedCount,string BankBadge,int FigureCount,string Time,string PdfExportTime,
        string ThematicUrl,string SelectedFilter,string ExportOptions,string PdfSha256,int PdfPages,string CompactRowsFnv1a32,int CompactRowsChars,
        string Warning,int? ExplicitAnyValidAnswer=null);
    // Exact independently observed compact per-card source map (not a guessed
    // PDF ordinal join). Each row binds source UUID, literal badge and full
    // source-public statement hash; the original map bytes are retained.
    private sealed record HydratedCompactReceipt(string Schema,int ObservedCount,string ThematicUrl,string Exam,string Subject,int Number,string Topic,string Subtopic,
        string SelectedFilter,int FigureCount,string ObservedCompletedUtc,string ExportedUtc,string SourcePdfSha256,string RawMapBase64,string RawMapSha256,string DecodedMapSha256);
    private sealed record VerifiedAttributionCorpus(AttributionWitness Witness,Dictionary<string,int> PdfCounts,Dictionary<string,(string Text,string Badge,string Url)> SourceRows,NativeVerifiedCorpus? Native=null,MeasurementVerifiedCorpus? Measurement=null,MixedInlineVerifiedCorpus? MixedInline=null,NumberedTextVerifiedCorpus? NumberedText=null,ProfileNativeVerifiedCorpus? ProfileNative=null,FormulaProseVerifiedCorpus? FormulaProse=null,CompactNonfigureVerifiedCorpus? CompactNonfigure=null,ConstructTextVerifiedCorpus? ConstructText=null,ComparisonFreshVerifiedCorpus? ComparisonFresh=null,OfferVerifiedCorpus? OfferFresh=null,ReviewedDescriptorCorpus? ReviewedDescriptor=null,DescriptorV2Corpus? ReviewedDescriptorV2=null);
    internal static string AttributionCorpusDigest(Evidence e)
    {
        var p=e.Attribution!;
        var digest=Hash(JsonSerializer.SerializeToUtf8Bytes(new{p.SourcePdfSha256,p.WitnessSha256,p.SourceCount,p.ThematicUrl,p.CapturedUtc,
            p.HistoricalPdfSha256,p.Exam,p.Subject,p.Number,p.Topic,p.Subtopic,CorpusMode=p.CompatibleCorpusMode??p.CorpusMode,p.ObservationSha256,e.CaptureSha256,
            canonicalHomogeneousBank=HomogeneousAttribution(e)?e.BankId:null},Json));
        if(IsMixedInlineSource(e))return Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=AttributionMixedInline,digest,selection=p.MixedInlineSelection!.SelectionSha256},Json));
        if(IsNumberedTextSource(e))return Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=AttributionNumberedText,digest,selection=p.NumberedTextSelection!.SelectionSha256},Json));
        if(IsReviewedDescriptorV2(e))return DescriptorV2CorpusDigest(e,digest);
        if(IsReviewedDescriptor(e))return Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=AttributionReviewedDescriptor,digest,selection=p.ReviewedDescriptorSelection!.SelectionSha256,prior=FindReviewedDescriptor(p.SourcePdfSha256)?.PriorHomogeneousWitness},Json));
        if(IsFormulaProseSource(e))return Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=AttributionFormulaProse,digest,selection=p.FormulaProseSelection!.SelectionSha256},Json));
        if(IsOfferFreshSource(e))
        {
            var m=p.OfferFreshSelection!;
            return Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=AttributionOfferFresh,digest,m.OriginalMapSha256,m.OriginalMapDecodedSha256,m.SvgPathMapSha256,m.SvgPathMapDecodedSha256,
                m.FreshSourceReviewSha256,m.OriginalSeparateReceiptRetained,m.OriginalRawBrowserCaptureRetained,m.FreshAllBanksObserved,m.FreshSourceFigureBytesFetched,m.FreshPdfReexported},Json));
        }
        if(IsComparisonFreshSource(e))
        {
            var m=p.ComparisonFreshSelection!;
            return Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=AttributionComparisonFresh,digest,m.SelectionSha256,m.OriginalMapSha256,m.FreshRowsSha256,m.FreshCompactSha256,m.FreshBadgeSha256,
                m.FreshObservedStartUtc,m.FreshObservedEndUtc,m.OriginalSeparateReceiptRetained,m.FreshObservationReexportedPdf,m.FreshRawTexBytesRetained,m.FreshObservationVerified,m.FullSourceCorpusObservedByFreshCapture},Json));
        }
        if(IsConstructTextSource(e))
        {
            var m=p.ConstructTextSelection!;
            return Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=AttributionConstructText,digest,m.SelectionSha256,m.OriginalSeparateReceiptRetained},Json));
        }
        if(IsCompactNonfigureSource(e))
        {
            var m=p.CompactNonfigureSelection!;
            return Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=AttributionCompactNonfigure,digest,m.SelectionSha256,m.CompactMapSha256,m.DecodedMapSha256,m.OriginalSeparateReceiptRetained,m.FullSourceCorpusObservedByThisMap},Json));
        }
        return IsOgePreservedSolution(e)?Hash(JsonSerializer.SerializeToUtf8Bytes(new{kind=AttributionOgePreservedSolution,digest,shape=p.PreservedSolutionAssets!.ShapeSha256},Json)):digest;
    }
    private static bool IsAttribution(Evidence e)=>e.Type==AttributionType;
    private static bool HomogeneousAttribution(Evidence e)=>e.Attribution?.CorpusMode is AttributionHomogeneous or AttributionHomogeneousMath or AttributionStructuralHomogeneous;
    private static bool AttributionIdentity(Evidence e,Entry row)=>e.Attribution is not null&&
        (HomogeneousAttribution(e)?row.Provider=="bank-zadach-pdf"&&e.ObservedSourceId is null&&e.RawLabel=="ФИПИ"&&
         e.SourceRef==e.Attribution.ThematicUrl+"#tas-pdf-origin="+e.Attribution.HistoricalPdfSha256+":"+e.Attribution.HistoricalOrdinal.ToString(CultureInfo.InvariantCulture):IsReviewedDescriptorV2(e)?DescriptorV2Identity(e,row):IsOgeSlugNative(e)?OgeSlugNativeIdentity(e,row):IsProfileNative(e)?ProfileNativeIdentity(e,row):DirectPdfIdentity(e,row))&&
        e.MatchKind=="reviewed-source-attribution-only-v1"&&e.Year is null&&e.SourceDate is null&&DirectV3Badge(e.RawLabel)&&
        e.Checks is {Count:6} checks&&new[]{"identity","statement","classification","bankBadge","uniqueMatch","sourceCorpus"}.All(k=>checks.TryGetValue(k,out bool ok)&&ok);
    private static string AttributionText(string raw,bool source,bool legacyDecimals=false)
    {
        Need(raw is {Length:>0 and <=20000}&&!raw.Any(c=>char.IsControl(c)&&c is not ('\t' or '\n' or '\r'))&&!raw.Contains('\\'),"ATTRIBUTION_STATEMENT");
        if(source)raw=legacyDecimals?
            Regex.Replace(raw,@"(?<![\p{L}\p{N}])\$([0-9]+(?:\{,\}[0-9]+)?)\$(?![\p{L}\p{N}])",m=>m.Groups[1].Value.Replace("{,}",",",StringComparison.Ordinal)):
            Regex.Replace(raw,@"(?<![\p{L}\p{N}])\$([0-9]+)\$(?![\p{L}\p{N}])","$1");
        Need(!raw.Contains('$'),"ATTRIBUTION_STATEMENT");
        return Regex.Replace(raw.Normalize(NormalizationForm.FormC),@"[ \t\n\v\f\r\u00a0\u202f]+"," ").Trim(' ');
    }
    private const string AttributionPlain="plain-numeric-inline-v1";
    private const string AttributionLegacyNumeric="legacy-direct-numeric-v1";
    private static readonly string[] AttributionLegacyCardFields=["track","exam","subject","number","topic","subtopic","sourceUrl","sourceUuid","thematicUrl","observedOrdinal",
        "rawBankBadge","rawBankBadgeTokens","rawBankBadgeStatus","sourceConditionLatex","sourceFigureAlt","figureBytesVerified",
        "selectedBank","expectedPdfSha256","reexportPdfSha256","observedUtc","observationStartUtc","evidenceStatus"];
    private const string AttributionInlineText="exact-legacy-inline-text-v1";
    private const string AttributionLiteralMath="exact-literal-typed-math-v1";
    private const string AttributionHomogeneousMath="homogeneous-literal-arithmetic-v1";
    private static readonly string[] AttributionOlderCardFields=AttributionLegacyCardFields.Where(x=>x!="rawBankBadgeTokens").ToArray();
    private const string AttributionHydratedText="exact-hydrated-plain-text-v1";
    private static readonly string[] HydratedCompactCardFields=["observedOrdinal","sourceUuid","sourceUrl","topic","subtopic","number","exam","subject","thematicUrl","selectedFilter","rawBankBadge","sourceCondition","sourceFigureCount","observedAt","exportedAt","reexportPdfSha256","sourceProof"];
    private const string HydratedSourceProof="user-visible hydrated card; full exact normalized condition; PDF exported with solutions, main method, explanations off; TAS join still pending";
    private const string AttributionStructural="exact-structural-math-v1";
    private const string AttributionStructuralObserved="exact-structural-observed-math-v1";
    private const string AttributionStructuralLinear="exact-structural-linear-math-v1";
    private const string AttributionStructuralHomogeneous="homogeneous-structural-arithmetic-v1";
    private static bool StructuralAttribution(string mode)=>mode is AttributionStructural or AttributionStructuralObserved or AttributionStructuralLinear or AttributionStructuralHomogeneous;
    private static bool StructuralDirect(string mode)=>mode is AttributionStructural or AttributionStructuralObserved or AttributionStructuralLinear;
    private static bool ValidStructuralCompatibility(PdfAttributionProof p)=>p.CompatibleCorpusMode is null||(
        p.CorpusMode==AttributionStructural&&p.CompatibleCorpusMode==AttributionLiteralMath||
        p.CorpusMode==AttributionStructuralObserved&&p.Number==16&&p.CompatibleCorpusMode==AttributionPower||
        p.CorpusMode==AttributionStructuralHomogeneous&&p.CompatibleCorpusMode==AttributionHomogeneousMath);
    private static bool HomogeneousMathAttribution(string mode)=>mode is AttributionHomogeneousMath or AttributionStructuralHomogeneous;
    private static readonly string[] AttributionObservedMathFields=AttributionOlderCardFields.Where(x=>x is not ("subject" or "observedUtc" or "observationStartUtc")).ToArray();
    private static readonly string[] AttributionLinearCardFields=["observedOrdinal","sourceUuid","sourceUrl","topic","subtopic","number","exam","subject","thematicUrl","selectedFilter","rawBankBadge","sourceConditionLatex","sourceFigureCount","observedAt","exportedAt","reexportPdfSha256","sourceProof"];
    private const string AttributionPower="exact-power-display-v1";
    private const string AttributionHomogeneous="homogeneous-text-v1";
    private static bool ValidPowerLatex(string? s)=>s is {Length:>0 and <=1024}&&
        Regex.IsMatch(s,@"\A(?:[0-9 ,:+\-()^{}]|\\cdot|\\frac)+\z")&&
        s.Count(c=>c=='{')==s.Count(c=>c=='}')&&s.Count(c=>c=='(')==s.Count(c=>c==')');
    private static bool ExactSingleAttributionBadge(JsonElement r,string badge)
    {
        foreach(var name in new[]{"rawBankBadgeTokens","rawBankBadges"})
            if(r.TryGetProperty(name,out var values)&&
                (values.ValueKind!=JsonValueKind.Array||values.GetArrayLength()!=1||values[0].ValueKind!=JsonValueKind.String||values[0].GetString()!=badge))return false;
        return true;
    }
    private static bool AttributionTypedMath(string mode)=>mode is AttributionLiteralMath or AttributionHomogeneousMath;
    private static string AttributionInlineTextRender(string raw)
    {
        Need(raw is {Length:>0 and <=20000},"ATTRIBUTION_STATEMENT");
        var rendered=Regex.Replace(raw,@"(?<![\p{L}\p{N}])\$([0-9]+(?:\{,\}[0-9]+)?|[0-9]+\\%|[AB]|A \+ [0-9]+)\$(?![\p{L}\p{N}])",
            m=>m.Groups[1].Value.Replace("{,}",",",StringComparison.Ordinal).Replace("\\%","%",StringComparison.Ordinal));
        Need(rendered==AttributionText(rendered,false),"ATTRIBUTION_STATEMENT");
        return rendered;
    }
    private static bool ValidLiteralMath(string? s,string prompt,bool homogeneous=false)
    {
        if(s is not {Length:>0 and <=1024})return false;
        string pattern=homogeneous?@"\A(?:[0-9 ,:+\-()^{}]|\\cdot|\\frac|\\div)+\z":
            prompt=="Найдите корень уравнения."?@"\A(?:[0-9 x:=+\-()^{}]|\\cdot|\\frac)+\z":
            prompt=="Найдите значение выражения."?@"\A(?:[0-9 ,+\-()^_{}\[\]]|\\cdot|\\frac|\\sqrt|\\log)+\z":@"(?!)";
        if(!Regex.IsMatch(s,pattern))return false;
        var stack=new Stack<char>();
        foreach(var c in s)
        {
            if(c is '(' or '[' or '{')stack.Push(c);
            if(c is ')' or ']' or '}')
                if(stack.Count==0||stack.Pop()!=(c==')'?'(':c==']'?'[':'{'))return false;
        }
        return stack.Count==0;
    }
    private static object[] AttributionMathBlocks(string prompt,string latex,bool homogeneous=false)
    {
        Need(ValidLiteralMath(latex,prompt,homogeneous),"ATTRIBUTION_MATH");
        return [new{type="text",text=prompt},new{type="math",latex,display=true}];
    }
    private static string AttributionBlocksDigest(object[] blocks)
        =>PracticeAliasFingerprintV1.Statement(JsonSerializer.SerializeToElement(blocks,Json)).StatementExactDigest;
    private static object[] AttributionHomogeneousMathBlocks(string prompt,string? latex)
    {
        Need(prompt=="Найдите значение выражения"&&latex is {Length:>0 and <=1024}&&
            Regex.IsMatch(latex,@"\A(?:[0-9 ,:+\-(){}\[\]*/]|\\dfrac)+\z"),"ATTRIBUTION_MATH");
        var native=Regex.Replace(latex!,@"\[([0-9]+)/([0-9]+)\]",m=>"\\frac{"+m.Groups[1].Value+"}{"+m.Groups[2].Value+"}")
            .Replace("\\dfrac","\\frac",StringComparison.Ordinal).Replace("*","\\cdot ",StringComparison.Ordinal).Replace(":","\\div ",StringComparison.Ordinal);
        return AttributionMathBlocks(prompt+".",native,true);
    }
    private static bool ExactNewLegacyCard(JsonElement r,PdfAttributionProof p)
    {
        bool old=ExactHomogeneousFields(r,AttributionOlderCardFields);
        if(!old&&!ExactHomogeneousFields(r,AttributionLegacyCardFields)||p.CorpusMode==AttributionLiteralMath&&!old)return false;
        string? Get(string name)=>r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.String?x.GetString():null;
        return Get("track")=="ege_math_base"&&p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&Get("subject")==p.Subject&&
            Get("expectedPdfSha256")==p.HistoricalPdfSha256&&Get("rawBankBadge")=="ФИПИ"&&
            Get("rawBankBadgeStatus")== (old?"observed from fully hydrated card":"observed from fully hydrated same card")&&
            Get("observationStartUtc")==p.CapturedUtc&&ExactUtc(Get("observedUtc"))&&
            DateTimeOffset.Parse(Get("observedUtc")!,CultureInfo.InvariantCulture)>=DateTimeOffset.Parse(p.CapturedUtc,CultureInfo.InvariantCulture)&&
            r.GetProperty("selectedBank").ValueKind==JsonValueKind.Null&&r.GetProperty("sourceFigureAlt").ValueKind==JsonValueKind.Null&&
            r.GetProperty("figureBytesVerified").ValueKind==(old?JsonValueKind.Null:JsonValueKind.False)&&
            Get("evidenceStatus")== (old?"exact verified PDF hash; source identity and condition observed, owner task relation requires content proof; never ordinal":"exact verified PDF hash and rendered card condition; requires content match, never ordinal");
    }
    private static string StructuralSourceKey(string source,int number)
    {
        var segments=source.Split('$');
        Need(segments.Length==3&&segments[2]==".","ATTRIBUTION_MATH_STRUCTURE");
        var prompt=segments[0] switch{
            "Найдите значение выражения "=>"Найдите значение выражения.",
            "Найдите значение выражения" when number==14=>"Найдите значение выражения.",
            "Найдите корень уравнения "=>"Найдите корень уравнения.",
            "Решите уравнение "=>"Решите уравнение.",_=>null};
        var digest=PracticeMathStructureV1.Digest(prompt,segments[1],number);
        Need(digest is not null,"ATTRIBUTION_MATH_STRUCTURE");return digest!;
    }
    private static bool ExactObservedMathCard(JsonElement r,PdfAttributionProof p)
    {
        if(!ExactHomogeneousFields(r,AttributionObservedMathFields))return false;
        string? Get(string name)=>r.GetProperty(name).ValueKind==JsonValueKind.String?r.GetProperty(name).GetString():null;
        return Get("track")=="ege_math_base"&&p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&
            p.Number is 14 or 16&&Get("expectedPdfSha256")==p.HistoricalPdfSha256&&Get("rawBankBadge")=="ФИПИ"&&
            Get("rawBankBadgeStatus")=="observed from fully hydrated card"&&
            r.GetProperty("selectedBank").ValueKind==JsonValueKind.Null&&r.GetProperty("sourceFigureAlt").ValueKind==JsonValueKind.Null&&
            r.GetProperty("figureBytesVerified").ValueKind==JsonValueKind.Null&&
            Get("evidenceStatus")=="exact verified PDF hash; source identity and condition observed, owner task relation requires content proof; never ordinal";
    }
    private static byte[] ValidateHydratedMap(HydratedCompactReceipt r,PdfAttributionProof p)
    {
        Need(r.Schema=="tas-hydrated-compact-map-v1"&&r.ObservedCount==p.SourceCount&&r.ObservedCount is >=1 and <=255&&
            r.ThematicUrl==p.ThematicUrl&&r.Exam==p.Exam&&r.Subject==p.Subject&&r.Number==p.Number&&r.Topic==p.Topic&&r.Subtopic==p.Subtopic&&
            r.SelectedFilter=="Все банки"&&r.FigureCount==0&&r.ObservedCompletedUtc==p.CapturedUtc&&ExactUtc(r.ExportedUtc)&&
            DateTimeOffset.Parse(r.ExportedUtc,CultureInfo.InvariantCulture)>=DateTimeOffset.Parse(p.CapturedUtc,CultureInfo.InvariantCulture)&&
            r.SourcePdfSha256==p.SourcePdfSha256&&ValidHash(r.RawMapSha256)&&ValidHash(r.DecodedMapSha256)&&
            r.RawMapBase64 is {Length:>1 and <=17001}&&r.RawMapBase64.EndsWith('\n')&&Hash(Encoding.UTF8.GetBytes(r.RawMapBase64))==r.RawMapSha256,
            "ATTRIBUTION_HYDRATED_MAP");
        var text=r.RawMapBase64[..^1];var decoded=new byte[r.ObservedCount*50];
        Need(Convert.TryFromBase64String(text,decoded,out var written)&&written==decoded.Length&&
            Convert.ToBase64String(decoded)==text&&Hash(decoded)==r.DecodedMapSha256,"ATTRIBUTION_HYDRATED_MAP");
        return decoded;
    }
    private static bool HydratedMapRowMatches(byte[] map,int ordinal,string uuid,string badge,string condition)
    {
        int offset=(ordinal-1)*50;
        if(ordinal<=0||offset+50>map.Length||map[offset]!=ordinal)return false;
        int expectedBadge=badge switch{"Профиматика"=>0,"ФИПИ"=>1,_=>-1};
        return expectedBadge>=0&&map[offset+1]==expectedBadge&&
            Convert.ToHexString(map.AsSpan(offset+2,16)).Equals(uuid.Replace("-","",StringComparison.Ordinal),StringComparison.OrdinalIgnoreCase)&&
            Convert.ToHexString(map.AsSpan(offset+18,32)).Equals(Hash(Encoding.UTF8.GetBytes(condition)),StringComparison.OrdinalIgnoreCase);
    }
    private static string SourceStatementKey(string source,string mode,int number)
    {
        if(mode==AttributionHydratedText){Need(source==AttributionText(source,false),"ATTRIBUTION_STATEMENT");return AttributionStatementDigest(source);}
        if(StructuralDirect(mode))return StructuralSourceKey(source,number);
        if(mode is AttributionPlain or AttributionLegacyNumeric)return AttributionText(source,true,mode==AttributionLegacyNumeric);
        if(mode==AttributionInlineText)return AttributionStatementDigest(AttributionInlineTextRender(source));
        if(mode==AttributionLiteralMath)
        {
            var prompt=source.StartsWith("Найдите значение выражения $",StringComparison.Ordinal)?"Найдите значение выражения":
                source.StartsWith("Найдите корень уравнения $",StringComparison.Ordinal)?"Найдите корень уравнения":null;
            Need(prompt is not null&&source.EndsWith("$.",StringComparison.Ordinal),"ATTRIBUTION_MATH");
            return AttributionBlocksDigest(AttributionMathBlocks(prompt+".",source[(prompt!.Length+2)..^2]));
        }
        const string prefix="Найдите значение выражения $";
        Need(mode==AttributionPower&&source.StartsWith(prefix,StringComparison.Ordinal)&&source.EndsWith("$.",StringComparison.Ordinal),"ATTRIBUTION_MATH");
        var latex=source[prefix.Length..^2];
        Need(ValidPowerLatex(latex),"ATTRIBUTION_MATH");
        using var doc=JsonDocument.Parse(JsonSerializer.Serialize(new object[]{new{type="text",text="Найдите значение выражения."},new{type="math",latex,display=true}},Json));
        return PracticeAliasFingerprintV1.Statement(doc.RootElement).StatementExactDigest;
    }
    private static string WitnessStatementKey(AttributionWitnessRow row,string mode,int number)
    {
        if(StructuralAttribution(mode))
        {
            Need(row.Statement is null&&row.Blocks is not null,"ATTRIBUTION_WITNESS");
            var digest=PracticeMathStructureV1.Digest(row.Blocks!.Value,number);Need(digest is not null,"ATTRIBUTION_MATH_STRUCTURE");return digest!;
        }
        if(mode is AttributionPlain or AttributionLegacyNumeric){Need(row.Blocks is null&&row.Statement is not null&&row.Statement==AttributionText(row.Statement,false),"ATTRIBUTION_WITNESS");return row.Statement;}
        Need(row.Statement is null&&row.Blocks is {} b&&ValidAttributionBlocks(b,mode),"ATTRIBUTION_MATH");
        return PracticeAliasFingerprintV1.Statement(row.Blocks!.Value).StatementExactDigest;
    }
    private static bool ValidAttributionBlocks(JsonElement b,string mode)
    {
        if(b.ValueKind!=JsonValueKind.Array||!UniqueKeys(b))return false;
        bool Text(JsonElement x,string? expected=null)=>x.ValueKind==JsonValueKind.Object&&x.EnumerateObject().Count()==2&&
            x.TryGetProperty("type",out var t)&&t.ValueKind==JsonValueKind.String&&t.GetString()=="text"&&
            x.TryGetProperty("text",out var v)&&v.ValueKind==JsonValueKind.String&&(expected is null||v.GetString()==expected);
        if(mode is AttributionPlain or AttributionHomogeneous or AttributionLegacyNumeric)return b.GetArrayLength()==1&&Text(b[0]);
        if(mode is AttributionInlineText or AttributionHydratedText or AttributionMeasurement or AttributionApartmentReceipt or AttributionOgeSlugNative or AttributionOgePreservedSolution or AttributionMixedInline)return b.GetArrayLength()==1&&Text(b[0]);
        if(mode==AttributionNativeSelection)return b.GetArrayLength()==8&&b.EnumerateArray().All(x=>Text(x));
        if(mode==AttributionNumberedText)return ValidNumberedTextBlocks(b);
        if(mode==AttributionProfileMathEge)return ValidProfileNativeBlocks(b);
        if(mode==AttributionReviewedDescriptorV2)return ValidDescriptorV2Blocks(b);
        if(mode==AttributionReviewedDescriptor)return ValidReviewedDescriptorBlocks(b);
        if(mode==AttributionFormulaProse)return ValidFormulaProseBlocks(b);
        if(mode==AttributionCompactNonfigure)return ValidCompactNonfigureBlocks(b);
        if(mode==AttributionConstructText)return ValidConstructTextBlocks(b);
        if(mode==AttributionComparisonFresh)return ValidComparisonFreshBlocks(b);
        if(mode==AttributionOfferFresh)return ValidOfferFreshBlocks(b);
        bool literal=AttributionTypedMath(mode);
        return (mode==AttributionPower||literal)&&b.GetArrayLength()==2&&
            (Text(b[0],"Найдите значение выражения.")||mode==AttributionLiteralMath&&Text(b[0],"Найдите корень уравнения."))&&
            b[1].ValueKind==JsonValueKind.Object&&b[1].EnumerateObject().Count()==3&&
            b[1].TryGetProperty("type",out var t)&&t.ValueKind==JsonValueKind.String&&t.GetString()=="math"&&
            b[1].TryGetProperty("latex",out var l)&&l.ValueKind==JsonValueKind.String&&(literal?ValidLiteralMath(l.GetString(),b[0].GetProperty("text").GetString()!,mode==AttributionHomogeneousMath):ValidPowerLatex(l.GetString()))&&
            b[1].TryGetProperty("display",out var d)&&d.ValueKind==JsonValueKind.True;
    }
    private static string AttributionStatementJson(string text)=>JsonSerializer.Serialize(new[]{new{type="text",text}},Json);
    private static string AttributionStatementDigest(string text)
    {
        using var doc=JsonDocument.Parse(AttributionStatementJson(text));
        return PracticeAliasFingerprintV1.Statement(doc.RootElement).StatementExactDigest;
    }
    private static async Task ValidateAttributionAsync(string root,Entry row,Evidence review,byte[] raw,
        Dictionary<string,(string Sha,int Length)> verifiedPdfs,Dictionary<string,VerifiedAttributionCorpus> corpora,CancellationToken ct)
    {
        var p=review.Attribution!;
        Need(ValidHash(p.HistoricalPdfSha256)&&row.SourceId=="pdf:"+p.HistoricalPdfSha256+":"+p.HistoricalOrdinal.ToString(CultureInfo.InvariantCulture)&&
            p.HistoricalOrdinal>0&&p.HistoricalOrdinal<=10000&&ValidHash(p.SourcePdfSha256)&&
            p.SourcePdfSha256==p.HistoricalPdfSha256&&p.SourcePdfOrdinal==p.HistoricalOrdinal&&
            p.SourcePdfFile=="pdfs/"+p.SourcePdfSha256+".pdf"&&p.SourceCount is >=1 and <=1000&&
            ((p.CorpusMode is AttributionPlain or AttributionLegacyNumeric or AttributionInlineText or AttributionLiteralMath or AttributionStructural or AttributionOgeSlugNative or AttributionOgePreservedSolution or AttributionNumberedText or AttributionProfileMathEge or AttributionCompactNonfigure or AttributionConstructText or AttributionComparisonFresh or AttributionOfferFresh)&&p.ObservationFile is null&&p.ObservationSha256 is null||(p.CorpusMode is AttributionPower or AttributionHomogeneous or AttributionHomogeneousMath or AttributionStructuralObserved or AttributionStructuralLinear or AttributionStructuralHomogeneous or AttributionHydratedText or AttributionNativeSelection or AttributionMeasurement or AttributionApartmentReceipt or AttributionMixedInline or AttributionFormulaProse or AttributionReviewedDescriptor)&&ValidHash(p.ObservationSha256)&&p.ObservationFile=="captures/"+p.ObservationSha256+".json"||p.CorpusMode==AttributionReviewedDescriptorV2&&DescriptorV2ScopeIsReviewed(p,review))&&
            p.SourcePdfOrdinal>=1&&p.SourcePdfOrdinal<=p.SourceCount&&ValidHash(p.StatementExactDigest)&&
            (StructuralAttribution(p.CorpusMode)?ValidHash(p.StatementStructureDigest)&&p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&p.Number is 14 or 16 or 17:p.StatementStructureDigest is null)&&ValidStructuralCompatibility(p)&&
            (p.CorpusMode==AttributionNativeSelection?p.NativeSelection is not null:p.NativeSelection is null)&&ValidOgePreservedSolution(row,p)&&(p.CorpusMode==AttributionMixedInline?MixedInlineScopeIsReviewed(p,review):p.MixedInlineSelection is null)&&(p.CorpusMode==AttributionNumberedText?NumberedTextScopeIsReviewed(p,review):p.NumberedTextSelection is null)&&
            (p.CorpusMode==AttributionProfileMathEge?ProfileNativeScopeIsReviewed(p,review):p.ProfileNativeSelection is null)&&
            (p.CorpusMode==AttributionFormulaProse?FormulaProseScopeIsReviewed(p,review):p.FormulaProseSelection is null)&&
            (p.CorpusMode==AttributionCompactNonfigure?CompactNonfigureScopeIsReviewed(p,review):p.CompactNonfigureSelection is null)&&
            (p.CorpusMode==AttributionConstructText?ConstructTextScopeIsReviewed(p,review):p.ConstructTextSelection is null)&&
            (p.CorpusMode==AttributionComparisonFresh?ComparisonFreshScopeIsReviewed(p,review):p.ComparisonFreshSelection is null)&&
            (p.CorpusMode==AttributionOfferFresh?OfferFreshScopeIsReviewed(p,review):p.OfferFreshSelection is null)&&
            (p.CorpusMode==AttributionReviewedDescriptor?ReviewedDescriptorScopeIsReviewed(p,review):p.CorpusMode==AttributionReviewedDescriptorV2?DescriptorV2ScopeIsReviewed(p,review):p.ReviewedDescriptorSelection is null)&&
            ValidHash(p.WitnessSha256)&&p.WitnessFile=="captures/"+p.WitnessSha256+".json"&&
            review.CaptureFile=="captures/"+review.CaptureSha256+(p.CorpusMode==AttributionOfferFresh?".json":".jsonl")&&review.CaptureSha256!=p.WitnessSha256&&
            ValidEvidencePage(p.ThematicUrl)&&Uri.TryCreate(p.ThematicUrl,UriKind.Absolute,out var page)&&page.Query.Length==0&&
            review.EvidencePageUrl==p.ThematicUrl&&AllowedTaxonomy(p.Exam,p.Subject)&&p.Number is >=1 and <=1000&&
            ValidText(p.Topic,300)&&p.Subtopic is {Length:<=300}&&ValidText(p.CapturedUtc,64)&&
            DateTimeOffset.TryParse(p.CapturedUtc,CultureInfo.InvariantCulture,DateTimeStyles.None,out var when)&&when.Offset==TimeSpan.Zero,
            "ATTRIBUTION_PROOF");
        if(p.CorpusMode==AttributionApartmentReceipt)RequireReviewedApartmentCorpus(p,review);
        if(IsOgePreservedSolution(review))await ValidateOgePreservedShapeAsync(root,row,p,ct);
        var key=AttributionCorpusDigest(review)+"|"+p.CorpusMode;
        if(IsOfferFreshSource(review))
        {
            if(!corpora.TryGetValue(key,out var offerCorpus))
            {
                await VerifyProofPdfAsync(root,p.SourcePdfFile,p.SourcePdfSha256,verifiedPdfs,"ATTRIBUTION_PDF_DIGEST",ct);
                var m=p.OfferFreshSelection!;
                var originalMap=await Bytes(SafeFile(root,m.OriginalMapFile),16*1024,ct);
                var svgPathMap=await Bytes(SafeFile(root,m.SvgPathMapFile),16*1024,ct);
                var witness=await Bytes(SafeFile(root,p.WitnessFile),256*1024,ct);
                offerCorpus=ValidateOfferFreshCorpus(p,review,raw,originalMap,svgPathMap,witness,ct);
                Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,offerCorpus);
            }
            Need(offerCorpus.OfferFresh is not null,"ATTRIBUTION_OFFER_SELECTED_STALE");
            await ValidateOfferFreshSelectedSvgAsync(root,row,review,offerCorpus.OfferFresh!,ct);
            return;
        }
        if(IsComparisonFreshSource(review))
        {
            if(!corpora.TryGetValue(key,out var comparisonCorpus))
            {
                await VerifyProofPdfAsync(root,p.SourcePdfFile,p.SourcePdfSha256,verifiedPdfs,"ATTRIBUTION_PDF_DIGEST",ct);
                var m=p.ComparisonFreshSelection!;
                var originalMap=await Bytes(SafeFile(root,m.OriginalMapFile),16*1024,ct);
                var freshRows=await Bytes(SafeFile(root,m.FreshRowsFile),128*1024,ct);
                var freshCompact=await Bytes(SafeFile(root,m.FreshCompactFile),128*1024,ct);
                var freshBadge=await Bytes(SafeFile(root,m.FreshBadgeFile),16*1024,ct);
                var witness=await Bytes(SafeFile(root,p.WitnessFile),128*1024,ct);
                var selection=await Bytes(SafeFile(root,m.SelectionFile),128*1024,ct);
                comparisonCorpus=ValidateComparisonFreshCorpus(p,review,raw,originalMap,freshRows,freshCompact,freshBadge,witness,selection,ct);
                Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,comparisonCorpus);
            }
            Need(comparisonCorpus.ComparisonFresh is not null,"ATTRIBUTION_COMPARISON_FRESH_SELECTED");ValidateComparisonFreshSelected(row,review,comparisonCorpus.ComparisonFresh!);
            return;
        }
        if(IsConstructTextSource(review))
        {
            if(!corpora.TryGetValue(key,out var constructCorpus))
            {
                await VerifyProofPdfAsync(root,p.SourcePdfFile,p.SourcePdfSha256,verifiedPdfs,"ATTRIBUTION_PDF_DIGEST",ct);
                var witness=await Bytes(SafeFile(root,p.WitnessFile),128*1024,ct);
                var selection=await Bytes(SafeFile(root,p.ConstructTextSelection!.SelectionFile),128*1024,ct);
                constructCorpus=ValidateConstructTextCorpus(p,review,raw,witness,selection,ct);
                Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,constructCorpus);
            }
            Need(constructCorpus.ConstructText is not null,"ATTRIBUTION_CONSTRUCT_TEXT_SELECTED");ValidateConstructTextSelected(row,review,constructCorpus.ConstructText!);
            return;
        }
        if(IsCompactNonfigureSource(review))
        {
            if(!corpora.TryGetValue(key,out var compactCorpus))
            {
                await VerifyProofPdfAsync(root,p.SourcePdfFile,p.SourcePdfSha256,verifiedPdfs,"ATTRIBUTION_PDF_DIGEST",ct);
                var map=await Bytes(SafeFile(root,p.CompactNonfigureSelection!.CompactMapFile),16*1024,ct);
                var witness=await Bytes(SafeFile(root,p.WitnessFile),128*1024,ct);
                var selection=await Bytes(SafeFile(root,p.CompactNonfigureSelection!.SelectionFile),128*1024,ct);
                compactCorpus=ValidateCompactNonfigureCorpus(p,review,raw,map,witness,selection,ct);
                Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,compactCorpus);
            }
            Need(compactCorpus.CompactNonfigure is not null,"ATTRIBUTION_COMPACT_NONFIGURE_SELECTED");ValidateCompactNonfigureSelected(row,review,compactCorpus.CompactNonfigure!);
            return;
        }
        if(IsReviewedDescriptorV2(review))
        {
            if(!corpora.TryGetValue(key,out var reviewedV2))
            {
                await VerifyProofPdfAsync(root,p.SourcePdfFile,p.SourcePdfSha256,verifiedPdfs,"ATTRIBUTION_PDF_DIGEST",ct);
                var receipt=p.ObservationFile is {} file?await Bytes(SafeFile(root,file),64*1024,ct):null;
                var witness=await Bytes(SafeFile(root,p.WitnessFile),512*1024,ct);
                var selection=await Bytes(SafeFile(root,p.ReviewedDescriptorSelection!.SelectionFile),128*1024,ct);
                reviewedV2=ValidateDescriptorV2Corpus(p,review,raw,receipt,witness,selection,ct);
                Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,reviewedV2);
            }
            Need(reviewedV2.ReviewedDescriptorV2 is not null,"ATTRIBUTION_DESCRIPTOR_V2_SELECTED");ValidateDescriptorV2Selected(row,review,reviewedV2.ReviewedDescriptorV2!);
            return;
        }
        if(IsReviewedDescriptor(review))
        {
            if(!corpora.TryGetValue(key,out var reviewedCorpus))
            {
                await VerifyProofPdfAsync(root,p.SourcePdfFile,p.SourcePdfSha256,verifiedPdfs,"ATTRIBUTION_PDF_DIGEST",ct);
                var receipt=await Bytes(SafeFile(root,p.ObservationFile!),64*1024,ct);
                var witness=await Bytes(SafeFile(root,p.WitnessFile),512*1024,ct);
                var selection=await Bytes(SafeFile(root,p.ReviewedDescriptorSelection!.SelectionFile),128*1024,ct);
                reviewedCorpus=ValidateReviewedDescriptorCorpus(p,review,raw,receipt,witness,selection,ct);
                Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,reviewedCorpus);
            }
            Need(reviewedCorpus.ReviewedDescriptor is not null,"ATTRIBUTION_DESCRIPTOR_SELECTED");ValidateReviewedDescriptorSelected(row,review,reviewedCorpus.ReviewedDescriptor!);
            return;
        }
        if(IsFormulaProseSource(review))
        {
            if(!corpora.TryGetValue(key,out var formulaCorpus))
            {
                await VerifyProofPdfAsync(root,p.SourcePdfFile,p.SourcePdfSha256,verifiedPdfs,"ATTRIBUTION_PDF_DIGEST",ct);
                var receipt=await Bytes(SafeFile(root,p.ObservationFile!),64*1024,ct);
                var witness=await Bytes(SafeFile(root,p.WitnessFile),128*1024,ct);
                var selection=await Bytes(SafeFile(root,p.FormulaProseSelection!.SelectionFile),128*1024,ct);
                formulaCorpus=ValidateFormulaProseCorpus(p,review,raw,receipt,witness,selection,ct);
                Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,formulaCorpus);
            }
            Need(formulaCorpus.FormulaProse is not null,"ATTRIBUTION_FORMULA_PROSE_SELECTED");ValidateFormulaProseSelected(row,review,formulaCorpus.FormulaProse!);
            return;
        }
        if(IsProfileNative(review))
        {
            if(!corpora.TryGetValue(key,out var nativeCorpus))
            {
                await VerifyProofPdfAsync(root,p.SourcePdfFile,p.SourcePdfSha256,verifiedPdfs,"ATTRIBUTION_PDF_DIGEST",ct);
                var witness=await Bytes(SafeFile(root,p.WitnessFile),256*1024,ct);
                nativeCorpus=ValidateProfileNativeCorpus(p,review,raw,witness,ct);
                Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,nativeCorpus);
            }
            Need(nativeCorpus.ProfileNative is not null,"ATTRIBUTION_PROFILE_NATIVE_SELECTED");ValidateProfileNativeSelected(row,review,nativeCorpus.ProfileNative!);
            return;
        }
        if(IsNumberedTextSource(review))
        {
            if(!corpora.TryGetValue(key,out var numberedCorpus))
            {
                await VerifyProofPdfAsync(root,p.SourcePdfFile,p.SourcePdfSha256,verifiedPdfs,"ATTRIBUTION_PDF_DIGEST",ct);
                var witness=await Bytes(SafeFile(root,p.WitnessFile),128*1024,ct);
                var selection=await Bytes(SafeFile(root,p.NumberedTextSelection!.SelectionFile),128*1024,ct);
                numberedCorpus=ValidateNumberedTextCorpus(p,review,raw,witness,selection,ct);
                Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,numberedCorpus);
            }
            Need(numberedCorpus.NumberedText is not null,"ATTRIBUTION_NUMBERED_TEXT_SELECTED");ValidateNumberedTextSelected(row,review,numberedCorpus.NumberedText!);
            return;
        }
        if(IsMixedInlineSource(review))
        {
            if(!corpora.TryGetValue(key,out var mixedCorpus))
            {
                await VerifyProofPdfAsync(root,p.SourcePdfFile,p.SourcePdfSha256,verifiedPdfs,"ATTRIBUTION_PDF_DIGEST",ct);
                var receipt=await Bytes(SafeFile(root,p.ObservationFile!),64*1024,ct);
                var witness=await Bytes(SafeFile(root,p.WitnessFile),128*1024,ct);
                var selection=await Bytes(SafeFile(root,p.MixedInlineSelection!.SelectionFile),128*1024,ct);
                mixedCorpus=ValidateMixedInlineCorpus(p,review,raw,receipt,witness,selection,ct);
                Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,mixedCorpus);
            }
            Need(mixedCorpus.MixedInline is not null,"ATTRIBUTION_MIXED_INLINE_SELECTED");ValidateMixedInlineSelected(row,review,mixedCorpus.MixedInline!);
            return;
        }
        if(p.CorpusMode is AttributionOgeSlugNative or AttributionOgePreservedSolution)
        {
            if(!corpora.TryGetValue(key,out var ogeCorpus))
            {
                await VerifyProofPdfAsync(root,p.SourcePdfFile,p.SourcePdfSha256,verifiedPdfs,"ATTRIBUTION_PDF_DIGEST",ct);
                var wb=await Bytes(SafeFile(root,p.WitnessFile),4*1024*1024,ct);
                ogeCorpus=ValidateOgeNativeCorpus(p,review,raw,wb,ct);
                Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,ogeCorpus);
            }
            var stem=ogeCorpus.Witness.Rows[p.SourcePdfOrdinal-1].Statement!;
            Need(AttributionStatementDigest(stem)==p.StatementExactDigest&&ogeCorpus.PdfCounts.GetValueOrDefault(stem)==1&&
                ogeCorpus.SourceRows.TryGetValue(review.ObservedSourceId!,out var observed)&&observed.Text==stem&&observed.Badge==review.RawLabel&&observed.Url==review.SourceRef,"ATTRIBUTION_OGE_STATEMENT");
            return;
        }
        if(!corpora.TryGetValue(key,out var corpus))
        {
        await VerifyProofPdfAsync(root,p.SourcePdfFile,p.SourcePdfSha256,verifiedPdfs,"ATTRIBUTION_PDF_DIGEST",ct);
        var witnessBytes=await Bytes(SafeFile(root,p.WitnessFile),4*1024*1024,ct);
        Need(Hash(witnessBytes)==p.WitnessSha256,"ATTRIBUTION_WITNESS");
        if(p.CorpusMode==AttributionMeasurement)
        {
            var observation=await Bytes(SafeFile(root,p.ObservationFile!),4*1024*1024,ct);
            Need(Hash(observation)==p.ObservationSha256,"ATTRIBUTION_OBSERVATION");
            // Fixed independently reviewed original PDF; bounded read only.
            var pdf=await Bytes(SafeFile(root,p.SourcePdfFile),16*1024*1024,ct);
            var measurement=ValidateMeasurementCorpus(p,review,raw,witnessBytes,observation,pdf,ct);
            corpus=new(new AttributionWitness("tas-base02-native-table-source-witness-v1",p.SourcePdfSha256,p.SourceCount,[]),
                new(StringComparer.Ordinal),new(StringComparer.Ordinal),Measurement:measurement);
            Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,corpus);
        }
        else if(p.CorpusMode==AttributionNativeSelection)
        {
            var observation=await Bytes(SafeFile(root,p.ObservationFile!),4*1024*1024,ct);
            Need(Hash(observation)==p.ObservationSha256,"ATTRIBUTION_OBSERVATION");
            RequireReviewedNativeCorpus(p,review,observation);
            var native=ValidateNativeSelectionCorpus(p,review,raw,witnessBytes,observation,ct);
            // Distinct immutable corpus receipt. No current answer/solution access.
            corpus=new(new AttributionWitness("tas-native-selection-source-witness-v1",p.SourcePdfSha256,p.SourceCount,[]),
                new(StringComparer.Ordinal),new(StringComparer.Ordinal),native);
            Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,corpus);
        }
        else if(p.CorpusMode==AttributionApartmentReceipt)
        {
            var observation=await Bytes(SafeFile(root,p.ObservationFile!),64*1024,ct);
            corpus=ValidateApartmentReceiptCorpus(p,review,raw,witnessBytes,observation,ct);
            Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,corpus);
        }
        else
        {
        using(var witnessDoc=JsonDocument.Parse(witnessBytes))
        {
            var witnessRoot=witnessDoc.RootElement;
            Need(UniqueKeys(witnessRoot),"ATTRIBUTION_WITNESS");
            if(p.CorpusMode is AttributionInlineText or AttributionLiteralMath or AttributionHydratedText||StructuralDirect(p.CorpusMode))
                Need(ExactHomogeneousFields(witnessRoot,["schema","sourcePdfSha256","count","rows"])&&
                    witnessRoot.GetProperty("rows").ValueKind==JsonValueKind.Array&&witnessRoot.GetProperty("rows").EnumerateArray().All(
                        x=>ExactHomogeneousFields(x,["ordinal","statement","blocks"])&&x.GetProperty("statement").ValueKind==JsonValueKind.Null),
                    "ATTRIBUTION_WITNESS");
            if(HomogeneousMathAttribution(p.CorpusMode))
                Need(ExactHomogeneousFields(witnessRoot,["schemaVersion","captureSchema","captureSha256","originalPdfSha256","originalPageUrl","sourceExam","sourceSubject","number","topic","subtopic","rawLabel","bankId","observedAt","exportedAt","visibleCount","receiptSha256","pdfOccurrences"])&&
                    witnessRoot.GetProperty("pdfOccurrences").ValueKind==JsonValueKind.Array&&witnessRoot.GetProperty("pdfOccurrences").EnumerateArray().All(
                        x=>ExactHomogeneousFields(x,["ordinal","sourceCondition","normalizedKaTex"])),"ATTRIBUTION_WITNESS");
        }
        if(HomogeneousAttribution(review))
        {
            Need(p.SourcePdfSha256==p.HistoricalPdfSha256&&p.SourcePdfOrdinal==p.HistoricalOrdinal,"ATTRIBUTION_HOMOGENEOUS_IDENTITY");
            var map=JsonSerializer.Deserialize<HomogeneousMap>(witnessBytes,Json);
            Need(map is {SchemaVersion:1,CaptureSchema:LegacyCaptureSchema}&&map.CaptureSha256==review.CaptureSha256&&
                map.OriginalPdfSha256==p.HistoricalPdfSha256&&map.OriginalPageUrl==p.ThematicUrl&&map.SourceExam==p.Exam&&map.SourceSubject==p.Subject&&
                map.Number==p.Number&&map.Topic==p.Topic&&map.Subtopic==p.Subtopic&&map.RawLabel==review.RawLabel&&map.BankId==review.BankId&&
                map.ObservedAt==p.CapturedUtc&&ExactUtc(map.ExportedAt)&&DateTimeOffset.Parse(map.ObservedAt,CultureInfo.InvariantCulture)<=DateTimeOffset.Parse(map.ExportedAt,CultureInfo.InvariantCulture)&&
                map.VisibleCount==p.SourceCount&&map.ReceiptSha256==p.ObservationSha256&&map.PdfOccurrences is not null&&map.PdfOccurrences.Length==map.VisibleCount&&
                map.PdfOccurrences.All(x=>x is not null&&(HomogeneousMathAttribution(p.CorpusMode)?x.NormalizedKaTex is not null:x.NormalizedKaTex is null)),"ATTRIBUTION_HOMOGENEOUS_MAP");
            var receiptBytes=await Bytes(SafeFile(root,p.ObservationFile!),64*1024,ct);
            Need(Hash(receiptBytes)==p.ObservationSha256,"ATTRIBUTION_OBSERVATION");
            var receipt=JsonSerializer.Deserialize<AttributionHomogeneousReceipt>(receiptBytes,Json);
            using var receiptDoc=JsonDocument.Parse(receiptBytes);var receiptRoot=receiptDoc.RootElement;
            Need(receiptRoot.ValueKind==JsonValueKind.Object&&UniqueKeys(receiptRoot),"ATTRIBUTION_OBSERVATION");
            if(HomogeneousMathAttribution(p.CorpusMode))
                Need(ExactHomogeneousFields(receiptRoot,["observedCount","bankBadge","figureCount","time","pdfExportTime","thematicUrl","selectedFilter","exportOptions","pdfSha256","pdfPages","compactRowsFnv1a32","compactRowsChars","warning"]),"ATTRIBUTION_OBSERVATION");
            var anyAnswerField=receiptRoot.TryGetProperty("explicitAnyValidAnswer",out var anyAnswerCount);
            Need(!anyAnswerField||(p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&p.Number==19&&
                p.Topic=="Числа и их свойства"&&p.Subtopic=="Ограничения на цифры и делимость"&&anyAnswerCount.ValueKind==JsonValueKind.Number&&
                anyAnswerCount.TryGetInt32(out var count)&&count>=0&&count<=p.SourceCount),"ATTRIBUTION_OBSERVATION");
            Need(receipt is not null&&receipt.ObservedCount==map.VisibleCount&&receipt.BankBadge==map.RawLabel+" (all "+map.VisibleCount+" observed independently, not inferred from selected filter)"&&
                receipt.FigureCount==0&&receipt.Time==map.ObservedAt&&receipt.PdfExportTime==map.ExportedAt&&receipt.ThematicUrl==map.OriginalPageUrl&&
                receipt.SelectedFilter=="Все банки"&&receipt.ExportOptions=="solutions ON, main method, explanations OFF"&&receipt.PdfSha256==map.OriginalPdfSha256&&
                receipt.PdfPages is >=1 and <=10000&&ValidText(receipt.Warning,2000),"ATTRIBUTION_OBSERVATION");
            RequireHomogeneousMultiset(map,receipt.CompactRowsFnv1a32,receipt.CompactRowsChars,false,raw);
            using(var lines=new StringReader(new UTF8Encoding(false,true).GetString(raw)))
            {
                string? line;int observedAnyAnswer=0;while((line=lines.ReadLine()) is not null)
                {
                    using var card=JsonDocument.Parse(line);var r=card.RootElement;
                    Need(ExactSingleAttributionBadge(r,map.RawLabel),"ATTRIBUTION_BADGE");
                    if(HomogeneousMathAttribution(p.CorpusMode))
                        Need(ExactHomogeneousFields(r,["observedOrdinal","sourceUuid","sourceUrl","topic","subtopic","number","exam","subject","thematicUrl","selectedFilter","rawBankBadge","sourceCondition","normalizedKaTex","sourceFigureCount","observedAt","exportedAt","reexportPdfSha256","sourceProof"]),"ATTRIBUTION_CAPTURE");
                    var hasAny=r.TryGetProperty("explicitAnyValidAnswer",out var flag);
                    Need(hasAny==anyAnswerField&&(!hasAny||flag.ValueKind is JsonValueKind.True or JsonValueKind.False),"ATTRIBUTION_OBSERVATION");
                    if(hasAny&&flag.ValueKind==JsonValueKind.True)observedAnyAnswer++;
                }
                Need(anyAnswerField?receipt.ExplicitAnyValidAnswer==observedAnyAnswer:receipt.ExplicitAnyValidAnswer is null,"ATTRIBUTION_OBSERVATION");
            }
            var homogeneousWitness=new AttributionWitness("tas-homogeneous-attribution-v1",p.SourcePdfSha256,p.SourceCount,
                map.PdfOccurrences.OrderBy(x=>x.Ordinal).Select(x=>HomogeneousMathAttribution(p.CorpusMode)?new AttributionWitnessRow(x.Ordinal,null,JsonSerializer.SerializeToElement(AttributionHomogeneousMathBlocks(x.SourceCondition,x.NormalizedKaTex),Json)):new AttributionWitnessRow(x.Ordinal,x.SourceCondition)).ToArray());
            corpus=new(homogeneousWitness,new(StringComparer.Ordinal),new(StringComparer.Ordinal));
            Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,corpus);
        }
        else
        {
        var witness=JsonSerializer.Deserialize<AttributionWitness>(witnessBytes,Json);
        Need(witness is not null&&witness.Schema=="tas-attribution-pdf-statement-corpus-v1"&&witness.SourcePdfSha256==p.SourcePdfSha256&&
            witness.Count==p.SourceCount&&witness.Rows is not null&&witness.Rows.Length==p.SourceCount&&
            witness.Rows.All(x=>x is not null)&&witness.Rows.Select(x=>x.Ordinal).SequenceEqual(Enumerable.Range(1,p.SourceCount)),"ATTRIBUTION_WITNESS");
        if(p.CorpusMode is AttributionPower or AttributionStructuralObserved)
        {
            var observation=await Bytes(SafeFile(root,p.ObservationFile!),4*1024*1024,ct);
            Need(Hash(observation)==p.ObservationSha256,"ATTRIBUTION_OBSERVATION");
            using var observationDoc=JsonDocument.Parse(observation);var rawObservation=observationDoc.RootElement;
            Need(rawObservation.ValueKind==JsonValueKind.Object&&UniqueKeys(rawObservation)&&rawObservation.TryGetProperty("sourceObservations",out var observations)&&observations.ValueKind==JsonValueKind.Array,"ATTRIBUTION_OBSERVATION");
            string? ObservationText(JsonElement o,string name)=>o.ValueKind==JsonValueKind.Object&&o.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.String?x.GetString():null;
            int ObservationInt(JsonElement o,string name)=>o.ValueKind==JsonValueKind.Object&&o.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.Number&&x.TryGetInt32(out var n)?n:-1;
            var matches=rawObservation.GetProperty("sourceObservations").EnumerateArray().Where(o=>ObservationText(o,"manifestSha256")==review.CaptureSha256).ToArray();
            Need(matches.Length==1,"ATTRIBUTION_OBSERVATION");var o=matches[0];
            Need(ObservationText(o,"url")==p.ThematicUrl&&ObservationText(o,"filterDisplayed")=="Все банки"&&ObservationText(o,"observationStartUtc")==p.CapturedUtc&&
                ObservationInt(o,"count")==p.SourceCount&&ObservationText(o,"exam")==p.Exam&&ObservationText(o,"subject")==p.Subject&&
                ObservationInt(o,"number")==p.Number&&ObservationText(o,"topic")==p.Topic&&ObservationText(o,"subtopic")==p.Subtopic,"ATTRIBUTION_OBSERVATION");
        }
        HydratedCompactReceipt? hydratedReceipt=null;byte[]? hydratedMap=null;
        if(p.CorpusMode==AttributionHydratedText)
        {
            var bytes=await Bytes(SafeFile(root,p.ObservationFile!),64*1024,ct);Need(Hash(bytes)==p.ObservationSha256,"ATTRIBUTION_OBSERVATION");
            using var rd=JsonDocument.Parse(bytes);
            Need(UniqueKeys(rd.RootElement)&&ExactHomogeneousFields(rd.RootElement,["schema","observedCount","thematicUrl","exam","subject","number","topic","subtopic","selectedFilter","figureCount","observedCompletedUtc","exportedUtc","sourcePdfSha256","rawMapBase64","rawMapSha256","decodedMapSha256"]),"ATTRIBUTION_OBSERVATION");
            hydratedReceipt=JsonSerializer.Deserialize<HydratedCompactReceipt>(bytes,Json);Need(hydratedReceipt is not null,"ATTRIBUTION_OBSERVATION");
            hydratedMap=ValidateHydratedMap(hydratedReceipt!,p);
        }
        AttributionHomogeneousReceipt? linearReceipt=null;
        if(p.CorpusMode==AttributionStructuralLinear)
        {
            var bytes=await Bytes(SafeFile(root,p.ObservationFile!),64*1024,ct);Need(Hash(bytes)==p.ObservationSha256,"ATTRIBUTION_OBSERVATION");
            using var rd=JsonDocument.Parse(bytes);
            Need(UniqueKeys(rd.RootElement)&&ExactHomogeneousFields(rd.RootElement,["observedCount","bankBadge","figureCount","time","pdfExportTime","thematicUrl","selectedFilter","exportOptions","pdfSha256","pdfPages","compactRowsFnv1a32","compactRowsChars","warning"]),"ATTRIBUTION_OBSERVATION");
            linearReceipt=JsonSerializer.Deserialize<AttributionHomogeneousReceipt>(bytes,Json);
            Need(linearReceipt is not null&&p.Number==17&&linearReceipt.ObservedCount==p.SourceCount&&linearReceipt.BankBadge=="ФИПИ (all "+p.SourceCount+" observed independently, not inferred from selected filter)"&&
                linearReceipt.FigureCount==0&&linearReceipt.Time==p.CapturedUtc&&ExactUtc(linearReceipt.PdfExportTime)&&
                DateTimeOffset.Parse(linearReceipt.PdfExportTime,CultureInfo.InvariantCulture)>=DateTimeOffset.Parse(p.CapturedUtc,CultureInfo.InvariantCulture)&&
                linearReceipt.ThematicUrl==p.ThematicUrl&&linearReceipt.SelectedFilter=="Все банки"&&linearReceipt.ExportOptions=="solutions ON, main method, explanations OFF"&&
                linearReceipt.PdfSha256==p.SourcePdfSha256&&linearReceipt.PdfPages is >=1 and <=10000&&ValidText(linearReceipt.Warning,2000),"ATTRIBUTION_OBSERVATION");
        }
        var linearCompact=new List<string>();
        var pdfCounts=witness.Rows.Select(x=>WitnessStatementKey(x,p.CorpusMode,p.Number)).GroupBy(x=>x,StringComparer.Ordinal).ToDictionary(x=>x.Key,x=>x.Count(),StringComparer.Ordinal);
        // Same immutable historical PDF may already have a literal-mode receipt.
        // Reuse it only when the complete prior exact witness/capture still validates.
        var compatiblePdfCounts=p.CompatibleCorpusMode is {} compatibleMode?witness.Rows.Select(x=>WitnessStatementKey(x,compatibleMode,p.Number)).GroupBy(x=>x,StringComparer.Ordinal).ToDictionary(x=>x.Key,x=>x.Count(),StringComparer.Ordinal):null;
        var compatibleSourceCounts=new Dictionary<string,int>(StringComparer.Ordinal);
        string rawText;try{rawText=new UTF8Encoding(false,true).GetString(raw);}catch(DecoderFallbackException){throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ATTRIBUTION_CAPTURE");}
        var lines=rawText.Split('\n');
        if(lines.Length>0&&lines[^1]=="")lines=lines[..^1];
        Need(lines.Length==p.SourceCount&&lines.All(x=>x.Length is >0 and <=65536),"ATTRIBUTION_CORPUS");
        var uuids=new HashSet<string>(StringComparer.Ordinal);var corpusCounts=new Dictionary<string,int>(StringComparer.Ordinal);
        var sourceRows=new Dictionary<string,(string Text,string Badge,string Url)>(StringComparer.Ordinal);int ordinal=0;
        foreach(var line in lines)
        {
            ct.ThrowIfCancellationRequested();ordinal++;
            using var doc=JsonDocument.Parse(line);var r=doc.RootElement;
            Need(r.ValueKind==JsonValueKind.Object&&UniqueKeys(r),"ATTRIBUTION_CAPTURE");
            string? Get(string name)=>r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.String?x.GetString():null;
            int Number(string name)=>r.TryGetProperty(name,out var x)&&x.ValueKind==JsonValueKind.Number&&x.TryGetInt32(out var n)?n:-1;
            var uuid=Get("sourceUuid");
            Need(Guid.TryParseExact(uuid,"D",out var u)&&u!=Guid.Empty&&uuid==u.ToString("D")&&uuids.Add(uuid!)&&
                Get("sourceUrl")=="https://bank-zadach.ru/task/"+uuid&&Get("thematicUrl")==p.ThematicUrl&&
                Number("observedOrdinal")==ordinal&&Get("reexportPdfSha256")==p.SourcePdfSha256&&
                Get("exam")==p.Exam&&Number("number")==p.Number&&Get("topic")==p.Topic&&Get("subtopic")==p.Subtopic&&
                (p.CorpusMode==AttributionPlain&&Get("selectedFilter")=="Все банки"&&Get("observedAt")==p.CapturedUtc&&
                  Get("historicalPdfSha256")==p.HistoricalPdfSha256&&Get("subject")==p.Subject&&Number("sourceFigureCount")==0&&
                  (!r.TryGetProperty("sourceFigureMetadata",out var media)||media.ValueKind==JsonValueKind.Array&&media.GetArrayLength()==0)
                 ||(p.CorpusMode is AttributionInlineText or AttributionLiteralMath or AttributionStructural)&&ExactNewLegacyCard(r,p)
                 ||p.CorpusMode==AttributionStructuralObserved&&ExactObservedMathCard(r,p)
                 ||p.CorpusMode==AttributionHydratedText&&hydratedReceipt is not null&&hydratedMap is not null&&ExactHomogeneousFields(r,HydratedCompactCardFields)&&
                    Get("subject")==p.Subject&&Get("selectedFilter")=="Все банки"&&Number("sourceFigureCount")==0&&
                    Get("observedAt")==p.CapturedUtc&&Get("exportedAt")==hydratedReceipt.ExportedUtc&&Get("sourceProof")==HydratedSourceProof&&
                    Get("sourceCondition") is {} sourceCondition&&Get("rawBankBadge") is {} badge&&HydratedMapRowMatches(hydratedMap,ordinal,uuid!,badge,sourceCondition)
                 ||p.CorpusMode==AttributionStructuralLinear&&linearReceipt is not null&&ExactHomogeneousFields(r,AttributionLinearCardFields)&&
                    Get("subject")==p.Subject&&Get("selectedFilter")=="Все банки"&&Get("rawBankBadge")=="ФИПИ"&&Number("sourceFigureCount")==0&&
                    Get("observedAt")==p.CapturedUtc&&Get("exportedAt")==linearReceipt.PdfExportTime&&ValidText(Get("sourceProof"),2000)
                 ||p.CorpusMode==AttributionLegacyNumeric&&ExactHomogeneousFields(r,AttributionLegacyCardFields)&&
                   Get("track")=="ege_math_base"&&p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&Get("subject")==p.Subject&&
                   Get("expectedPdfSha256")==p.HistoricalPdfSha256&&Get("rawBankBadgeStatus")=="observed from fully hydrated same card"&&
                   Get("observationStartUtc")==p.CapturedUtc&&ExactUtc(Get("observedUtc"))&&
                   DateTimeOffset.Parse(Get("observedUtc")!,CultureInfo.InvariantCulture)>=DateTimeOffset.Parse(p.CapturedUtc,CultureInfo.InvariantCulture)&&
                   r.GetProperty("selectedBank").ValueKind==JsonValueKind.Null&&r.GetProperty("sourceFigureAlt").ValueKind==JsonValueKind.Null&&
                   r.GetProperty("figureBytesVerified").ValueKind==JsonValueKind.False&&Get("evidenceStatus")=="exact verified PDF hash and rendered card condition; requires content match, never ordinal"
                 ||p.CorpusMode==AttributionPower&&Get("track")=="ege_math_base"&&p.Exam=="ЕГЭ (базовый уровень)"&&p.Subject==PracticeMathBlueprint.Subject&&
                   p.SourcePdfSha256==p.HistoricalPdfSha256&&Get("expectedPdfSha256")==p.HistoricalPdfSha256&&
                   Get("rawBankBadgeStatus")=="observed from fully hydrated card"&&r.TryGetProperty("selectedBank",out var selectedBank)&&selectedBank.ValueKind==JsonValueKind.Null&&
                   r.TryGetProperty("sourceFigureAlt",out var figureAlt)&&figureAlt.ValueKind==JsonValueKind.Null&&
                   r.TryGetProperty("figureBytesVerified",out var figureBytes)&&figureBytes.ValueKind==JsonValueKind.Null)&&
                DirectV3Badge(Get("rawBankBadge"))&&ExactSingleAttributionBadge(r,Get("rawBankBadge")!)&&Get(p.CorpusMode==AttributionHydratedText?"sourceCondition":"sourceConditionLatex") is not null,"ATTRIBUTION_CAPTURE");
            try{PracticeBankAudit.CheckReferences(r);}catch(PracticeBankAuditRejected){Need(false,"ATTRIBUTION_CAPTURE");}
            if(linearReceipt is not null)linearCompact.Add(ordinal.ToString(CultureInfo.InvariantCulture)+"\t"+uuid+"\t"+Get("sourceConditionLatex"));
            var normalized=SourceStatementKey(Get(p.CorpusMode==AttributionHydratedText?"sourceCondition":"sourceConditionLatex")!,p.CorpusMode,p.Number);
            if(p.CompatibleCorpusMode is {} oldMode)
            {
                Need(oldMode!=AttributionLiteralMath||ExactHomogeneousFields(r,AttributionOlderCardFields),"ATTRIBUTION_COMPATIBLE_CORPUS");
                var oldKey=SourceStatementKey(Get("sourceConditionLatex")!,oldMode,p.Number);
                compatibleSourceCounts[oldKey]=compatibleSourceCounts.GetValueOrDefault(oldKey)+1;
            }
            corpusCounts[normalized]=corpusCounts.GetValueOrDefault(normalized)+1;
            sourceRows.Add(uuid!,(normalized,Get("rawBankBadge")!,Get("sourceUrl")!));
        }
        if(linearReceipt is not null)
        {
            var compact=string.Join("\n",linearCompact);uint fnv=2166136261;
            foreach(var ch in compact)fnv=unchecked((fnv^ch)*16777619u);
            Need(compact.Length==linearReceipt.CompactRowsChars&&fnv.ToString("x8",CultureInfo.InvariantCulture)==linearReceipt.CompactRowsFnv1a32,"ATTRIBUTION_OBSERVATION");
        }
        Need(pdfCounts.Count==corpusCounts.Count&&pdfCounts.All(x=>corpusCounts.TryGetValue(x.Key,out var count)&&count==x.Value),"ATTRIBUTION_CORPUS");
        Need(compatiblePdfCounts is null||(compatiblePdfCounts.Count==compatibleSourceCounts.Count&&compatiblePdfCounts.All(x=>compatibleSourceCounts.TryGetValue(x.Key,out var count)&&count==x.Value)),"ATTRIBUTION_COMPATIBLE_CORPUS");
        corpus=new(witness,pdfCounts,sourceRows);
        Need(corpora.Count<32,"ATTRIBUTION_CORPUS");corpora.Add(key,corpus);
        }
        }
        }
        if(p.CorpusMode==AttributionMeasurement)
        {
            Need(corpus.Measurement is not null,"ATTRIBUTION_MEASUREMENT_WITNESS");
            ValidateMeasurementSelected(row,review,corpus.Measurement!);
            return;
        }
        if(p.CorpusMode==AttributionNativeSelection)
        {
            Need(corpus.Native is not null,"ATTRIBUTION_NATIVE_WITNESS");
            await ValidateNativeSelectedSvgAsync(root,row,review,corpus.Native,ct);
            return;
        }
        if(HomogeneousAttribution(review))
        {
            Need(p.SourcePdfSha256==p.HistoricalPdfSha256&&p.SourcePdfOrdinal==p.HistoricalOrdinal&&
                (HomogeneousMathAttribution(p.CorpusMode)?WitnessStatementKey(corpus.Witness.Rows[p.SourcePdfOrdinal-1],p.CorpusMode,p.Number)==(StructuralAttribution(p.CorpusMode)?p.StatementStructureDigest:p.StatementExactDigest):
                corpus.Witness.Rows[p.SourcePdfOrdinal-1].Statement is {} exact&&AttributionStatementDigest(exact)==p.StatementExactDigest),"ATTRIBUTION_STATEMENT");
            return;
        }
        var text=WitnessStatementKey(corpus.Witness.Rows[p.SourcePdfOrdinal-1],p.CorpusMode,p.Number);
        Need(((p.CorpusMode is AttributionPlain or AttributionLegacyNumeric)?AttributionStatementDigest(text):text)==(StructuralAttribution(p.CorpusMode)?p.StatementStructureDigest:p.StatementExactDigest)&&corpus.PdfCounts[text]==1&&
            corpus.SourceRows.TryGetValue(review.ObservedSourceId!,out var selected)&&selected.Text==text&&selected.Badge==review.RawLabel&&selected.Url==review.SourceRef,
            "ATTRIBUTION_STATEMENT");
    }

    private sealed record PublicStructuralRow(Guid Id,int Number,string? Statement);
    // One bounded public-only scan per archive, under the same advisory catalog
    // transaction as the signed plan/apply and current revision CAS.
    private static async Task RequireUniqueCurrentStructuresAsync(PlatformDbContext db,Guid w,IEnumerable<Evidence> evidence,CancellationToken ct)
    {
        await RequireUniqueCurrentNativeTablesAsync(db,w,evidence,ct);
        await RequireUniqueCurrentMeasurementsAsync(db,w,evidence,ct);
        var selected=evidence.Where(e=>IsAttribution(e)&&StructuralDirect(e.Attribution!.CorpusMode)).ToArray();
        if(selected.Length==0)return;
        var numbers=selected.Select(e=>e.Attribution!.Number).Distinct().ToArray();
        var rows=await db.Database.SqlQuery<PublicStructuralRow>($"""
            SELECT t.id AS "Id",r.number AS "Number",
               CASE WHEN octet_length(r.statement::text)<=16384 THEN r.statement::text ELSE NULL END AS "Statement"
            FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r
                ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
            WHERE t.workspace_id={w} AND r.exam='ЕГЭ (базовый уровень)' AND r.subject={PracticeMathBlueprint.Subject}
                AND r.number=ANY({numbers})
            LIMIT 10001
            """).ToArrayAsync(ct);
        Need(rows.Length<=10000,"ATTRIBUTION_CURRENT_SCOPE");
        var counts=new Dictionary<string,(int Count,Guid Id)>(StringComparer.Ordinal);
        foreach(var row in rows)
        {
            ct.ThrowIfCancellationRequested();if(row.Statement is null)continue;
            using var doc=JsonDocument.Parse(row.Statement);
            var digest=PracticeMathStructureV1.Digest(doc.RootElement,row.Number);if(digest is null)continue;
            counts[digest]=(counts.GetValueOrDefault(digest).Count+1,row.Id);
        }
        foreach(var e in selected)
            Need(counts.TryGetValue(e.Attribution!.StatementStructureDigest!,out var match)&&match.Count==1&&match.Id==e.TaskId,"ATTRIBUTION_CURRENT_SCOPE");
    }

    private static async Task RequireCurrentAttributionAsync(PlatformDbContext db,Guid w,Guid id,int rev,Evidence evidence,CancellationToken ct)
    {
        var p=evidence.Attribution!;var href=evidence.SourceRef;var observed=evidence.ObservedSourceId;var homogeneous=HomogeneousAttribution(evidence);
        // Exact current statement fingerprint, never expose private fields.
        var content=await db.Database.SqlQuery<string>($"""
            SELECT r.statement::text AS "Value" FROM platform."PracticeTaskRevisions" r
             JOIN platform."PracticeTaskAnswers" a USING(workspace_id,task_id,revision)
             WHERE r.workspace_id={w} AND r.task_id={id} AND r.revision={rev}
              AND r.source_url={p.ThematicUrl} AND r.exam={p.Exam} AND r.subject={p.Subject} AND r.number={p.Number} AND r.topic={p.Topic} AND r.subtopic={p.Subtopic}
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
              AND ({homogeneous} OR NOT EXISTS(SELECT FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" s
                 ON (t.workspace_id,t.id,t.latest_revision)=(s.workspace_id,s.task_id,s.revision)
                 WHERE t.workspace_id={w} AND t.id<>{id} AND s.statement=r.statement))
              AND NOT EXISTS(SELECT FROM platform."PracticeTasks" t WHERE t.workspace_id={w} AND t.id<>{id} AND (t.source_id={href} OR t.source_id={observed}))
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskRevisions" s WHERE s.workspace_id={w} AND s.task_id<>{id} AND s.source_url={href})
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskBanks" b WHERE b.workspace_id={w} AND b.task_id<>{id} AND b.source_ref={href})
            """).SingleOrDefaultAsync(ct);
        Need(content is not null,"ATTRIBUTION_CURRENT_SCOPE");
        using var doc=JsonDocument.Parse(content);var statement=doc.RootElement;
        Need((StructuralAttribution(p.CorpusMode)?PracticeMathStructureV1.Digest(statement,p.Number)==p.StatementStructureDigest:ValidAttributionBlocks(statement,p.CorpusMode))&&
            PracticeAliasFingerprintV1.Statement(statement).StatementExactDigest==p.StatementExactDigest&&
            (p.CorpusMode!=AttributionMixedInline||PracticeAliasFingerprintV1.Statement(statement).ReadingCandidateDigest==p.MixedInlineSelection!.ReadingCandidateDigest)&&
            (p.CorpusMode!=AttributionNumberedText||PracticeAliasFingerprintV1.Statement(statement).ReadingCandidateDigest==p.NumberedTextSelection!.ReadingCandidateDigest)&&
            (p.CorpusMode!=AttributionProfileMathEge||PracticeAliasFingerprintV1.Statement(statement).ReadingCandidateDigest==p.ProfileNativeSelection!.ReadingCandidateDigest)&&
            (p.CorpusMode!=AttributionFormulaProse||PracticeAliasFingerprintV1.Statement(statement).ReadingCandidateDigest==p.FormulaProseSelection!.ReadingCandidateDigest)&&
            (p.CorpusMode!=AttributionCompactNonfigure||PracticeAliasFingerprintV1.Statement(statement).ReadingCandidateDigest==p.CompactNonfigureSelection!.ReadingCandidateDigest)&&
            (p.CorpusMode!=AttributionConstructText||PracticeAliasFingerprintV1.Statement(statement).ReadingCandidateDigest==p.ConstructTextSelection!.ReadingCandidateDigest)&&
            (p.CorpusMode!=AttributionComparisonFresh||PracticeAliasFingerprintV1.Statement(statement).ReadingCandidateDigest==p.ComparisonFreshSelection!.ReadingCandidateDigest)&&
            (p.CorpusMode!=AttributionOfferFresh||PracticeAliasFingerprintV1.Statement(statement).ReadingCandidateDigest==p.OfferFreshSelection!.ReadingCandidateDigest)&&
            (p.CorpusMode is not (AttributionReviewedDescriptor or AttributionReviewedDescriptorV2)||PracticeAliasFingerprintV1.Statement(statement).ReadingCandidateDigest==p.ReviewedDescriptorSelection!.ReadingCandidateDigest),"ATTRIBUTION_CURRENT_STATEMENT");
    }
}
