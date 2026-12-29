using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace TestingHosting.Platform.Practice;

// Proposed pure helper. Retrieval fingerprints only, NOT alias proof.
// No private answer or solution JSON is accepted or hashed by this class.
internal static class PracticeAliasFingerprintV1
{
    private static readonly UTF8Encoding Utf8=new(false,true);
    private static readonly string[] Fields=["type","text","latex","assetId","display","alt"];
    private static readonly string[] SpecFields=["columns","maxRows","requiredRows"];
    private const string Domain="tas-alias-fingerprint-v1";
    internal sealed record StatementResult(string FingerprintVersion,string StatementExactDigest,string ReadingCandidateDigest,
        string FigureShapeDigest,string FigureByteRefDigest,int StatementBlocks,int StatementMediaBlocks);
    internal sealed record PublicAnswerResult(string AnswerKind,string PublicAnswerShapeDigest);

    private static void Need(bool condition,string code){if(!condition)throw new FormatException(code);}
    private static string Digest(string domain,IEnumerable<string> tokens)
    {
        using var hash=IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        void Frame(string value)
        {
            var bytes=Utf8.GetBytes(value);
            hash.AppendData(Utf8.GetBytes(bytes.Length.ToString(CultureInfo.InvariantCulture)+":"));
            hash.AppendData(bytes);
        }
        Frame(Domain+"/"+domain);
        foreach(var value in tokens)Frame(value);
        return Convert.ToHexStringLower(hash.GetHashAndReset());
    }
    private static string[] Value(JsonElement block,string key)
    {
        if(!block.TryGetProperty(key,out var v))return ["missing",""];
        return v.ValueKind switch
        {
            JsonValueKind.Null=>["null",""],
            JsonValueKind.True=>["boolean","true"],
            JsonValueKind.False=>["boolean","false"],
            JsonValueKind.String=>["string",v.GetString()!],
            _=>throw new FormatException("UNSUPPORTED_STATEMENT_FIELD")
        };
    }
    private static bool Space(char c)=>c is ' ' or '\t' or '\n' or '\v' or '\f' or '\r' or '\u00a0' or '\u202f';
    private static string TextKey(string value)
    {
        var normalized=value.Normalize(NormalizationForm.FormC);var result=new StringBuilder();bool space=true;
        foreach(var c in normalized)
        {
            if(Space(c)){if(!space)result.Append(' ');space=true;}
            else{result.Append(c);space=false;}
        }
        return result.ToString().Trim(' ');
    }
    private static string MathKey(string value)=>value.Normalize(NormalizationForm.FormC)
        .Trim(' ','\t','\n','\v','\f','\r','\u00a0','\u202f');
    internal static StatementResult Statement(JsonElement statement)
    {
        Need(statement.ValueKind==JsonValueKind.Array&&statement.GetArrayLength()>0,"NO_STATEMENT");
        var exact=new List<string>();var mediaExact=new List<string>();var mediaShape=new List<string>();
        var reading=new List<(string Kind,string Value)>();var n=0;
        foreach(var b in statement.EnumerateArray())
        {
            n++;
            Need(b.ValueKind==JsonValueKind.Object&&b.EnumerateObject().All(p=>Fields.Contains(p.Name,StringComparer.Ordinal))&&
                b.EnumerateObject().Select(p=>p.Name).Distinct(StringComparer.Ordinal).Count()==b.EnumerateObject().Count(),"UNSUPPORTED_STATEMENT_BLOCK");
            var type=b.TryGetProperty("type",out var t)&&t.ValueKind==JsonValueKind.String?t.GetString():null;
            Need(type is "text" or "math" or "image" or "attachment","UNSUPPORTED_STATEMENT_BLOCK");
            foreach(var key in Fields)exact.AddRange(Value(b,key));
            if(type=="text")
            {
                Need(b.TryGetProperty("text",out var text)&&text.ValueKind==JsonValueKind.String,"INVALID_TEXT");
                var v=TextKey(text.GetString()!);
                if(reading.Count>0&&reading[^1].Kind=="text")reading[^1]=("text",(reading[^1].Value+" "+v).Trim(' '));
                else reading.Add(("text",v));
            }
            else if(type=="math")
            {
                Need(b.TryGetProperty("latex",out var latex)&&latex.ValueKind==JsonValueKind.String,"INVALID_MATH");
                reading.Add(("math",MathKey(latex.GetString()!)));
            }
            else
            {
                var asset=b.TryGetProperty("assetId",out var a)&&a.ValueKind==JsonValueKind.String?a.GetString():null;
                Need(asset is {Length:64}&&asset.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f'),"INVALID_MEDIA_REFERENCE");
                reading.Add((type!,""));mediaShape.Add(type!);
                mediaExact.AddRange([n.ToString(CultureInfo.InvariantCulture),type!,asset!,..Value(b,"alt")]);
            }
        }
        return new(Domain,Digest("statement-exact",exact),Digest("reading-candidate",reading.SelectMany(x=>new[]{x.Kind,x.Value})),
            Digest("media-shape",mediaShape),Digest("media-byte-refs",mediaExact),n,mediaShape.Count);
    }
    internal static PublicAnswerResult PublicAnswer(string kind,JsonElement choices,JsonElement spec)
    {
        Need(kind is "manual" or "exact" or "choice" or "ordered-table","UNSUPPORTED_ANSWER_KIND");
        var hasChoices=choices.ValueKind is not (JsonValueKind.Undefined or JsonValueKind.Null);
        Need(!hasChoices||choices.ValueKind==JsonValueKind.Array&&choices.EnumerateArray().All(x=>x.ValueKind==JsonValueKind.String),"INVALID_PUBLIC_CHOICES");
        var values=hasChoices?choices.EnumerateArray().Select(x=>x.GetString()!).ToArray():[];
        var tokens=new List<string>{kind,hasChoices?"choices-present":"choices-absent",values.Length.ToString(CultureInfo.InvariantCulture)};tokens.AddRange(values);
        var hasSpec=spec.ValueKind is not (JsonValueKind.Undefined or JsonValueKind.Null);
        Need(!hasSpec||spec.ValueKind==JsonValueKind.Object&&spec.EnumerateObject().All(p=>SpecFields.Contains(p.Name,StringComparer.Ordinal)),"INVALID_PUBLIC_SPEC");
        tokens.Add(hasSpec?"spec-present":"spec-absent");
        foreach(var key in SpecFields)
        {
            if(!hasSpec||!spec.TryGetProperty(key,out var v)||v.ValueKind==JsonValueKind.Null)tokens.Add("");
            else
            {
                Need(v.ValueKind==JsonValueKind.Number&&v.TryGetInt32(out _),"INVALID_PUBLIC_SPEC");
                tokens.Add(v.GetInt32().ToString(CultureInfo.InvariantCulture));
            }
        }
        return new(kind,Digest("public-answer-shape",tokens));
    }
}
