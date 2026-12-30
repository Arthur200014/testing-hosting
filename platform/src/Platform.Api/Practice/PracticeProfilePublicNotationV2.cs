using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace TestingHosting.Platform.Practice;

// Candidate retrieval ONLY. Never an attribution identity, an answer/solution
// equivalence proof, or a request to expose native blocks. Standalone opt-in V2.
internal static class PracticeProfilePublicNotationV2
{
    internal const string Version = "tas-profile-public-notation-v2";
    private const int MaxBlocks=32, MaxText=4096, MaxMath=2048, MaxTotal=16384, MaxTokens=256, MaxDepth=24;
    private static readonly UTF8Encoding Utf8=new(false,true);
    internal static string? Digest(JsonElement statement,string exam,string subject,bool standalone,int mediaCount)
    {
        try
        {
            if(exam!="ЕГЭ (профильный уровень)"||subject!=PracticeMathBlueprint.Subject||!standalone||mediaCount!=0)return null;
            if(statement.ValueKind!=JsonValueKind.Array||statement.GetArrayLength() is <1 or >MaxBlocks)return null;
            using var hash=IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            void Frame(string value)
            {
                var bytes=Utf8.GetBytes(value);
                hash.AppendData(Utf8.GetBytes(bytes.Length.ToString(CultureInfo.InvariantCulture)+":"));
                hash.AppendData(bytes);
            }
            Frame(Version);Frame(statement.GetArrayLength().ToString(CultureInfo.InvariantCulture));
            int total=0,math=0,relations=0;
            foreach(var b in statement.EnumerateArray())
            {
                if(b.ValueKind!=JsonValueKind.Object)return null;
                var seen=new HashSet<string>(StringComparer.Ordinal);
                foreach(var p in b.EnumerateObject())if(!seen.Add(p.Name)||p.Name is not ("type" or "text" or "latex" or "display" or "assetId" or "alt"))return null;
                if(!b.TryGetProperty("type",out var kind)||kind.ValueKind!=JsonValueKind.String)return null;
                bool Null(string k)=>!b.TryGetProperty(k,out var v)||v.ValueKind==JsonValueKind.Null;
                if(!Null("assetId")||!Null("alt"))return null;
                var type=kind.GetString();if(type is not ("text" or "math"))return null;
                var field=type=="text"?"text":"latex";
                if(!Null(type=="text"?"latex":"text")||!b.TryGetProperty(field,out var v)||v.ValueKind!=JsonValueKind.String)return null;
                var s=v.GetString()!; total+=s.Length;
                if(s.Length==0||s.Length>(type=="text"?MaxText:MaxMath)||total>MaxTotal||!s.IsNormalized(NormalizationForm.FormC)||s.Any(c=>char.IsSurrogate(c)||char.IsControl(c)&&c is not ('\n' or '\t')||char.GetUnicodeCategory(c)==UnicodeCategory.Format))return null;
                if(b.TryGetProperty("display",out var display)&&display.ValueKind is not (JsonValueKind.Null or JsonValueKind.False or JsonValueKind.True))return null;
                Frame(type);
                if(type=="text")
                {
                    // Keep exact prose, separators, case, punctuation, and block boundaries.
                    // Reject explicit embedded TeX, relations and roots rather than guessing. Other prose is exact, not normalized.
                    if(s.Contains("систем",StringComparison.OrdinalIgnoreCase)||s.Contains("таблиц",StringComparison.OrdinalIgnoreCase))return null;
                    if(!Null("display")&&display.ValueKind!=JsonValueKind.False||s.IndexOfAny(['$','\\','{','}','√','≤','≥','^','_','|','<','>','='])>=0)return null;
                    Frame(s);
                }
                else
                {
                    math++;var parser=new Parser(s);var tree=parser.Parse();if(tree is null||parser.Relation&&++relations>1)return null;
                    // display is presentation only, never operand, grouping, or relation.
                    Frame(tree);
                }
            }
            return math==0?null:Convert.ToHexStringLower(hash.GetHashAndReset());
        }
        catch(FormatException){return null;}
        catch(ArgumentException){return null;}
    }

    private sealed class Parser(string source)
    {
        private int i,tokens,depth;
        private static bool Digit(char c)=>c is >= '0' and <= '9';
        // Single ASCII-letter variables are literal, case-sensitive, never renamed.
        private static bool Letter(char c)=>c is >= 'a' and <= 'z' or >= 'A' and <= 'Z';
        private string current="";
        internal bool Relation {get;private set;}
        private static FormatException Bad()=>new("UNSUPPORTED_PROFILE_NOTATION");
        private void Next()
        {
            if(++tokens>MaxTokens)throw Bad();
            while(i<source.Length&&source[i] is ' ' or '\t' or '\n')i++;
            if(i==source.Length){current="end";return;}
            var c=source[i++];
            if(Digit(c))
            {
                int start=i-1;while(i<source.Length&&Digit(source[i]))i++;
                if(i<source.Length&&source[i]=='.') {i++;if(i==source.Length||!Digit(source[i]))throw Bad();while(i<source.Length&&Digit(source[i]))i++;}
                else if(source.AsSpan(i).StartsWith("{,}",StringComparison.Ordinal)){i+=3;if(i==source.Length||!Digit(source[i]))throw Bad();while(i<source.Length&&Digit(source[i]))i++;}
                current="num:"+source[start..i].Replace("{,}",",",StringComparison.Ordinal);return;
            }
            if(Letter(c)){current="var:"+c;return;}
            if(c=='\\')
            {
                int start=i;while(i<source.Length&&Letter(source[i]))i++;
                var command=source[start..i];
                current=command switch
                {
                    "frac" or "dfrac" or "tfrac"=>"frac", "sqrt"=>"sqrt", "sin" or "cos" or "tan" or "cot" or "ln" or "log"=>command,
                    "cdot" or "times"=>"*", "leq" or "le"=>"<=", "geq" or "ge"=>">=", "neq" or "ne"=>"!=", "pi"=>"const:pi",
                    "left"=>"left", "right"=>"right", _=>throw Bad()
                };return;
            }
            current=c switch{'−'=>"-",'×' or '·'=>"*",'≤'=>"<=",'≥'=>">=",'≠'=>"!=",'π'=>"const:pi",'+' or '-' or '*' or '/' or '^' or '_' or '(' or ')' or '{' or '}' or '=' or '<' or '>'=>c.ToString(),_=>throw Bad()};
        }
        private bool Take(string t){if(current!=t)return false;Next();return true;}
        private void Require(string t){if(!Take(t))throw Bad();}
        private static string Node(string op,params string[] children)=>"("+op+" "+string.Join(" ",children)+")";
        private string Nested(Func<string> f){if(++depth>MaxDepth)throw Bad();try{return f();}finally{depth--;}}
        internal string? Parse()
        {
            Next();var value=Sum();
            if(current is "=" or "<" or ">" or "<=" or ">=" or "!=") {Relation=true;var op=current;Next();value=Node(op,value,Sum());}
            return current=="end"?value:null;
        }
        private string Sum(){var value=Product();while(current is "+" or "-"){var op=current;Next();value=Node(op,value,Product());}return value;}
        private string Product(){var value=Unary();while(current is "*" or "/"){var op=current;Next();value=Node(op,value,Unary());}return value;}
        private string Unary(){if(Take("+"))return Node("u+",Nested(Unary));if(Take("-"))return Node("u-",Nested(Unary));return Power();}
        private string Power(){var value=Atom();if(Take("^")){// unbraced TeX exponent is one token only; a multi-digit number is ambiguous.
            string exponent;if(current=="{")exponent=Braced();else if(current.StartsWith("var:",StringComparison.Ordinal)||current.StartsWith("num:",StringComparison.Ordinal)&&current.Length==5){exponent=current;Next();}else throw Bad();
            value=Node("^",value,exponent);}
            return value;}
        private string Braced(){Require("{");var v=Nested(Sum);Require("}");return v;}
        private string Parenthesized(){bool sized=Take("left");Require("(");var v=Nested(Sum);if(sized)Require("right");Require(")");return v;}
        private string Atom()
        {
            if(current.StartsWith("num:",StringComparison.Ordinal)||current.StartsWith("var:",StringComparison.Ordinal)||current=="const:pi") {var v=current;Next();return v;}
            if(current is "(" or "left")return Parenthesized();
            if(Take("frac"))return Node("/",Braced(),Braced());
            if(Take("sqrt"))return Node("sqrt",Braced());
            if(current is "sin" or "cos" or "tan" or "cot" or "ln") {var name=current;Next();return Node(name,Parenthesized());}
            if(Take("log")){Require("_");return Node("log",Braced(),Parenthesized());}
            throw Bad();
        }
    }
}
