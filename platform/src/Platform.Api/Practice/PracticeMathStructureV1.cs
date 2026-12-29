using System.Security.Cryptography;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Practice;

// Public, exact ordered notation only. Never evaluates, simplifies or reorders.
internal static class PracticeMathStructureV1
{
    internal const string Version="tas-public-math-structure-v1";
    private const string ExpressionPrompt="Найдите значение выражения.",EquationPrompt="Найдите корень уравнения.",SolvePrompt="Решите уравнение.";
    internal static string? Digest(JsonElement statement,int number)
    {
        if(number is not (14 or 16 or 17)||statement.ValueKind!=JsonValueKind.Array||statement.GetArrayLength()!=2)return null;
        var t=statement[0];var m=statement[1];
        if(!ExactKeys(t,["type","text"])||!ExactKeys(m,["type","latex","display"])||
            Text(t,"type")!="text"||Text(m,"type")!="math"||m.GetProperty("display").ValueKind!=JsonValueKind.True)return null;
        return Digest(Text(t,"text"),Text(m,"latex"),number);
    }
    private static bool ExactKeys(JsonElement r,string[] keys)=>r.ValueKind==JsonValueKind.Object&&r.EnumerateObject().Count()==keys.Length&&
        r.EnumerateObject().Select(x=>x.Name).ToHashSet(StringComparer.Ordinal).SetEquals(keys);
    private static string? Text(JsonElement r,string key)=>r.TryGetProperty(key,out var v)&&v.ValueKind==JsonValueKind.String?v.GetString():null;
    internal static string? Digest(string? prompt,string? latex,int number)
    {
        if(number is not (14 or 16 or 17)||prompt is not (ExpressionPrompt or EquationPrompt or SolvePrompt)||
            (number==17)!=(prompt!=ExpressionPrompt)||latex is not {Length:>0 and <=1024})return null;
        try
        {
            var mixed=number==14;var canonical=new Parser(latex,mixed).Parse(prompt!=ExpressionPrompt);
            var input=Version+"\0"+(mixed?"mixed":"expression")+"\0"+prompt+"\0"+canonical;
            return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(input))).ToLowerInvariant();
        }
        catch(FormatException){return null;}
    }
    private static void Need(bool condition){if(!condition)throw new FormatException("UNSUPPORTED_MATH_STRUCTURE");}
    private sealed class Parser(string source,bool mixed)
    {
        private string s=source;private int i,depth,nodes;
        private static readonly Regex CommandPattern=new(@"\A\\[A-Za-z]+",RegexOptions.CultureInvariant);
        private static readonly Regex NumberPattern=new(@"\A(?:[0-9]+(?:(?:\{,\}|[.,])[0-9]+)?|\.[0-9]+)",RegexOptions.CultureInvariant);
        private static readonly Regex IndexPattern=new(@"\A(?:[1-9][0-9]|[2-9])",RegexOptions.CultureInvariant);
        private static readonly Regex SizedPattern=new(@"\A\\(left|right)[ \t\r\n]*([()])",RegexOptions.CultureInvariant);
        private static readonly Regex IntegerNode=new(@"\An\([0-9]+\)\z",RegexOptions.CultureInvariant);
        private static readonly Regex IntegerFraction=new(@"\AF\(n\(([0-9]+)\);n\(([0-9]+)\)\)\z",RegexOptions.CultureInvariant);
        private readonly record struct Node(string Value,char Kind);
        private void Whitespace(){while(i<s.Length&&s[i] is ' ' or '\t' or '\r' or '\n')i++;}
        private char Peek(){Whitespace();return i<s.Length?s[i]:'\0';}
        private bool Take(string token)
        {
            Whitespace();if(!s.AsSpan(i).StartsWith(token,StringComparison.Ordinal))return false;
            i+=token.Length;return true;
        }
        private void Require(string t)=>Need(Take(t));
        private string? Command()
        {
            Whitespace();if(i>=s.Length||s[i]!='\\')return null;
            var m=CommandPattern.Match(s[i..]);if(!m.Success)return null;
            i+=m.Length;return m.Value;
        }
        private bool AtomStart()=>Peek() is >= '0' and <= '9' or '.' or '(' or 'x' or '\\';
        private string Seq(char stop='\0')
        {
            Need(++depth<=32);
            string sign="";
            if(Peek() is '+' or '-' or '−'){sign=s[i]=='+'?"u+":"u-";i++;}
            var left=Term();var value=new StringBuilder(sign).Append(left.Value);char lastOp='\0';
            while(true)
            {
                var c=Peek();if(c=='\0'||(stop!='\0'&&c==stop)||c=='=')break;
                char op='\0';
                if(c is '+' or '-' or '−' or '*' or '/' or ':' or '·' or '×')
                {
                    i++;op=c switch{'−'=>'-','·' or '×'=>'*',':'=>'/',_=>c};
                }
                else if(c=='\\')
                {
                    int saved=i;var cmd=Command();
                    op=cmd switch{"\\cdot" or "\\times"=>'*',"\\div" or "\\colon"=>'/',_=>'\0'};
                    if(op=='\0')i=saved;
                }
                if(op!='\0')
                {
                    Need(AtomStart());left=Term();value.Append(op).Append(left.Value);lastOp=op;
                }
                else if(AtomStart())
                {
                    var right=Term();
                    // Never interpret adjacent numeric/fraction atoms as implicit multiplication.
                    Need(lastOp!='/'&&left.Kind!='l'&&right.Kind is not ('n' or 'f'));
                    value.Append('*').Append(right.Value);left=right;lastOp='*';
                }
                else throw new FormatException("UNSUPPORTED_MATH_STRUCTURE");
            }
            depth--;return value.ToString();
        }
        private string Braced(){Require("{");var x=Seq('}');Require("}");return x;}
        private string Script()
        {
            if(Peek()=='{')return Braced();
            char c=Peek();Need(c is >= '0' and <= '9' or 'x');i++;
            return c=='x'?"v(x)":"n("+c+")";
        }
        private string Frac(){var a=Braced();var b=Braced();return "F("+a+";"+b+")";}
        private Node Term()
        {
            var atom=Atom();
            if(mixed&&atom.Kind=='n'&&IntegerNode.IsMatch(atom.Value))
            {
                var saved=i;var cmd=Command();
                if(cmd is "\\frac" or "\\dfrac" or "\\tfrac")
                {
                    var fraction=Frac();var match=IntegerFraction.Match(fraction);
                    Need(match.Success&&long.TryParse(match.Groups[1].Value,NumberStyles.None,CultureInfo.InvariantCulture,out var numerator)&&
                        long.TryParse(match.Groups[2].Value,NumberStyles.None,CultureInfo.InvariantCulture,out var denominator)&&
                        long.TryParse(atom.Value[2..^1],NumberStyles.None,CultureInfo.InvariantCulture,out var whole)&&
                        whole>0&&numerator>0&&numerator<denominator);
                    atom=new("M("+atom.Value+";"+fraction+")",'m');
                }
                else i=saved;
            }
            if(Take("^"))
            {
                // A postfix power on an unparenthesized log has ambiguous binding.
                Need(atom.Kind!='l');atom=new("W("+atom.Value+";"+Script()+")",'w');
            }
            return atom;
        }
        private Node Atom()
        {
            Need(++nodes<=512);var c=Peek();
            if(c=='('){Require("(");var body=Seq(')');Require(")");return new("P("+body+")",'p');}
            if(c=='x'){i++;return new("v(x)",'v');}
            if(c=='\\')
            {
                var cmd=Command();Need(cmd is not null);
                if(cmd is "\\frac" or "\\dfrac" or "\\tfrac")return new(Frac(),'f');
                if(cmd=="\\sqrt")
                {
                    string ix="2";
                    if(Take("["))
                    {
                        Whitespace();var index=IndexPattern.Match(s[i..]);Need(index.Success);
                        ix=index.Value;i+=index.Length;Require("]");
                    }
                    return new("R("+ix+";"+Braced()+")",'r');
                }
                if(cmd=="\\pi")return new("c(pi)",'c');
                if(cmd is "\\log" or "\\lg" or "\\ln")
                {
                    string @base;
                    if(cmd=="\\log"){Require("_");@base=Script();}
                    else @base=cmd=="\\lg"?"n(10)":"c(e)";
                    var arg=Atom();Need(arg.Kind is not ('l' or 'm'));
                    var value=arg.Kind=='p'?arg.Value[2..^1]:arg.Value;
                    return new("L("+@base+";"+value+")",'l');
                }
                throw new FormatException("UNSUPPORTED_MATH_STRUCTURE");
            }
            Whitespace();var num=NumberPattern.Match(s[i..]);Need(num.Success);i+=num.Length;
            return new("n("+num.Value.Replace("{,}",".",StringComparison.Ordinal).Replace(',','.')+")",'n');
        }
        private void NormalizeSizing()
        {
            var output=new StringBuilder();var stack=new Stack<bool>();
            for(int j=0;j<s.Length;)
            {
                var m=s[j]=='\\'?SizedPattern.Match(s[j..]):null;
                if(m is {Success:true})
                {
                    var cmd=m.Groups[1].Value;var d=m.Groups[2].Value[0];
                    if(cmd=="left"){Need(d=='(');stack.Push(true);}
                    else Need(d==')'&&stack.Count>0&&stack.Pop());
                    output.Append(d);j+=m.Length;
                }
                else
                {
                    var c=s[j++];
                    if(c=='(')stack.Push(false);
                    else if(c==')')Need(stack.Count>0&&!stack.Pop());
                    output.Append(c);
                }
                Need(stack.Count<=32);
            }
            Need(stack.Count==0);
            s=output.ToString();Need(!s.Contains("\\left",StringComparison.Ordinal)&&!s.Contains("\\right",StringComparison.Ordinal));
        }
        internal string Parse(bool equation)
        {
            NormalizeSizing();var x=Seq();
            if(equation){Require("=");x="Q("+x+";"+Seq()+")";}
            Need(Peek()=='\0'&&i==s.Length);return x;
        }
    }
}
