using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
namespace TestingHosting.Platform.Practice;
internal static partial class PracticeBankMetadataBackfill
{
    private const string AttributionOgeSlugNative="exact-oge-slug-native-prose-v1";
    private const string OgeNativeSchema="tas-oge-slug-native-prose-v1";
    private const string OgeNativeBank="bank-zadach-bank-oge";
    private const string OgeNativeBadge="Банк ОГЭ";
    private sealed record OgeNativeScope(int Number,int Count,string Pdf,string Raw,string Witness,string Url,string Topic,string Subtopic,string Start,string End,string EvidenceStatus);
    private static readonly OgeNativeScope[] OgeNativeScopes=[
        new(10,13,"add694d96d7eab1a892ca8e0144f2a1aebdfea076ab3e2c69f4bf713cc00b03d","996a963c8b67bd59817ba29e84359b4e67e7cbc1442b04411ed241ededf97268","0d45855726da287d8dd8682382a9c64563fb18a4006b95512fe3fb885df32ad8","https://bank-zadach.ru/tasks/8811c2a6-b4af-4549-a0fb-59a6c848666b","Теория вероятностей","Теория вероятностей","2026-12-29T01:39:23.581Z","2026-12-29T01:39:24.001Z","exact verified PDF hash; source identity and condition observed, owner task relation requires content proof; actual href slug preserved; never ordinal"),
        new(14,11,"9f4ef443df13182201afabade396f1e672d7a8c818e15def7ea6554c69047c9c","795d2eb7f6be76ea1d2b2c6c099356ddd5557946216ca85703584f9f8e0dc377","e878204ce2e0c060da26abc892f7c4319bbaa5b6700065d9e88c56a9a14c728a","https://bank-zadach.ru/tasks/87dc5705-441d-4b10-9a4d-d83b3e33a477","Задачи на прогрессии","Прогрессии","2026-12-29T01:41:30.690Z","2026-12-29T01:41:31.034Z","exact verified PDF hash; source identity and condition observed, owner task relation requires content proof; actual href preserved; never ordinal")];
    internal static bool OgeEvidenceStatusMatch(int number,string value)=>OgeNativeScopes.Any(x=>x.Number==number&&x.EvidenceStatus==value);
    private static bool IsOgeSlugNative(Evidence e)=>IsAttribution(e)&&(e.Attribution!.CorpusMode is AttributionOgeSlugNative or AttributionOgePreservedSolution);
    private static bool OgeSlugNativeIdentity(Evidence e,Entry row)=>e.BankId==OgeNativeBank&&e.RawLabel==OgeNativeBadge&&DirectV3SlugIdentity(e,row);
    internal static bool OgeNativeSlug(string s)
    {
        const string prefix="https://bank-zadach.ru/task/";
        if(!s.StartsWith(prefix,StringComparison.Ordinal)||s.Length>prefix.Length+200)return false;
        var slug=s[prefix.Length..];return Regex.IsMatch(slug,@"\A[a-z0-9]+(?:-[a-z0-9]+)+\z")&&!Guid.TryParse(slug,out _)&&!slug.All(c=>char.IsAsciiHexDigit(c)||c=='-');
    }
    internal static string OgeNativeProse(string raw,int number,string uuid)
    {
        Need(ValidText(raw,20000)&&raw.IsNormalized(NormalizationForm.FormC)&&!raw.Contains('\\')&&!raw.Contains("$$",StringComparison.Ordinal),"ATTRIBUTION_OGE_TEXT");
        const string probability="1e61c40d-e920-4102-99fc-8270e7489df1", progression="cd4284a3-4fd1-447c-802e-33354434ea82";
        var rendered=Regex.Replace(raw,@"(?<![\p{L}\p{N}])\$([^$]+)\$(?![\p{L}\p{N}])",m=>
        {
            var token=m.Groups[1].Value;
            if(Regex.IsMatch(token,@"\A[0-9]+(?:\{,\}[0-9]+)?\z"))return token.Replace("{,}",",",StringComparison.Ordinal);
            if(number==10&&uuid==probability)return token switch{"N=40"=>"N = 40","N(A)=28"=>"N(A) = 28","A"=>"A",_=>throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ATTRIBUTION_OGE_TEXT")};
            if(number==14&&uuid==progression&&token=="-8")return "−8";
            throw new PracticeImportRejected("PRACTICE_BANK_METADATA_ATTRIBUTION_OGE_TEXT");
        });
        Need(!rendered.Contains('$')&&!rendered.Contains('{')&&!rendered.Contains('}')&&ValidText(rendered,20000),"ATTRIBUTION_OGE_TEXT");
        return rendered;
    }
    internal static bool OgeNativeScopeIsReviewed(PdfAttributionProof p,Evidence e,string rawSha,string witnessSha)
    {
        var scope=OgeNativeScopes.SingleOrDefault(x=>x.Number==p.Number);
        return scope is not null&&(p.CorpusMode==AttributionOgeSlugNative&&p.PreservedSolutionAssets is null||p.CorpusMode==AttributionOgePreservedSolution&&p.Number==10&&p.PreservedSolutionAssets is not null)&&p.Exam=="ОГЭ"&&p.Subject==PracticeMathBlueprint.Subject&&p.SourceCount==scope.Count&&p.SourcePdfSha256==scope.Pdf&&
            e.CaptureSha256==scope.Raw&&rawSha==scope.Raw&&p.WitnessSha256==scope.Witness&&witnessSha==scope.Witness&&p.ThematicUrl==scope.Url&&
            p.Topic==scope.Topic&&p.Subtopic==scope.Subtopic&&p.CapturedUtc==scope.Start&&e.RawLabel==OgeNativeBadge&&e.BankId==OgeNativeBank;
    }
    private static VerifiedAttributionCorpus ValidateOgeNativeCorpus(PdfAttributionProof p,Evidence e,byte[] raw,byte[] witnessBytes,CancellationToken ct)
    {
        Need(OgeNativeScopeIsReviewed(p,e,Hash(raw),Hash(witnessBytes)),"ATTRIBUTION_OGE_CORPUS");
        var scope=OgeNativeScopes.Single(x=>x.Number==p.Number);
        using(var wd=JsonDocument.Parse(witnessBytes))
        {
            var w=wd.RootElement;Need(UniqueKeys(w)&&ExactHomogeneousFields(w,["schema","sourcePdfSha256","count","rows"])&&w.GetProperty("rows").ValueKind==JsonValueKind.Array&&
                w.GetProperty("rows").EnumerateArray().All(x=>ExactHomogeneousFields(x,["ordinal","statement"])),"ATTRIBUTION_OGE_WITNESS");
        }
        var witness=JsonSerializer.Deserialize<AttributionWitness>(witnessBytes,Json);
        Need(witness is not null&&witness.Schema==OgeNativeSchema&&witness.SourcePdfSha256==scope.Pdf&&witness.Count==scope.Count&&witness.Rows is not null&&witness.Rows.Length==scope.Count&&
            witness.Rows.All(x=>x is not null&&x.Blocks is null&&ValidText(x.Statement,20000))&&witness.Rows.Select(x=>x.Ordinal).SequenceEqual(Enumerable.Range(1,scope.Count)),"ATTRIBUTION_OGE_WITNESS");
        var pdfCounts=new Dictionary<string,int>(StringComparer.Ordinal);
        foreach(var x in witness.Rows)Need(pdfCounts.TryAdd(x.Statement!,1),"ATTRIBUTION_OGE_DUPLICATE");
        var sourceRows=new Dictionary<string,(string Text,string Badge,string Url)>(StringComparer.Ordinal);var sourceTexts=new HashSet<string>(StringComparer.Ordinal);var hrefs=new HashSet<string>(StringComparer.Ordinal);
        using var reader=new StringReader(new UTF8Encoding(false,true).GetString(raw));int i=0;string? line;
        while((line=reader.ReadLine()) is not null)
        {
            ct.ThrowIfCancellationRequested();Need(++i<=scope.Count,"ATTRIBUTION_OGE_CAPTURE");using var cd=JsonDocument.Parse(line);var r=cd.RootElement;
            Need(UniqueKeys(r)&&ExactHomogeneousFields(r,AttributionOlderCardFields),"ATTRIBUTION_OGE_CAPTURE");
            string Text(string name){var v=r.GetProperty(name);Need(v.ValueKind==JsonValueKind.String,"ATTRIBUTION_OGE_CAPTURE");return v.GetString()!;}
            int Number(string name){var v=r.GetProperty(name);return v.ValueKind==JsonValueKind.Number&&v.TryGetInt32(out var n)?n:-1;}
            var uid=Text("sourceUuid");var href=Text("sourceUrl");
            Need(Guid.TryParseExact(uid,"D",out var id)&&id!=Guid.Empty&&uid==id.ToString("D")&&OgeNativeSlug(href)&&hrefs.Add(href)&&
                Number("observedOrdinal")==i&&Number("number")==scope.Number&&
                Text("track")=="oge_math"&&Text("exam")==p.Exam&&Text("subject")==p.Subject&&Text("topic")==p.Topic&&Text("subtopic")==p.Subtopic&&
                Text("thematicUrl")==scope.Url&&Text("rawBankBadge")==OgeNativeBadge&&Text("rawBankBadgeStatus")=="observed from fully hydrated card"&&
                Text("expectedPdfSha256")==scope.Pdf&&Text("reexportPdfSha256")==scope.Pdf&&Text("observationStartUtc")==scope.Start&&Text("observedUtc")==scope.End&&
                r.GetProperty("sourceFigureAlt").ValueKind==JsonValueKind.Null&&r.GetProperty("figureBytesVerified").ValueKind==JsonValueKind.Null&&r.GetProperty("selectedBank").ValueKind==JsonValueKind.Null&&
                OgeEvidenceStatusMatch(scope.Number,Text("evidenceStatus")),"ATTRIBUTION_OGE_CAPTURE");
            try{PracticeBankAudit.CheckReferences(r);}catch(PracticeBankAuditRejected){Need(false,"ATTRIBUTION_OGE_CAPTURE");}
            var text=OgeNativeProse(Text("sourceConditionLatex"),scope.Number,uid);
            Need(sourceTexts.Add(text)&&pdfCounts.ContainsKey(text)&&sourceRows.TryAdd(uid,(text,OgeNativeBadge,href)),"ATTRIBUTION_OGE_MULTIPLICITY");
        }
        Need(i==scope.Count&&sourceRows.Count==scope.Count&&sourceTexts.SetEquals(pdfCounts.Keys),"ATTRIBUTION_OGE_CORPUS");
        return new(witness,pdfCounts,sourceRows);
    }
}
