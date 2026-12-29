using System.Text;

namespace TestingHosting.Platform.Practice;

// Closed token/argument grammar for the reviewed OGE8 corpus only, not an
// algebraic simplifier. Does not equate explicit and implicit multiplication.
internal static class PracticeCurrentSourceMathV1
{
    internal static string? Key(string source)
    {
        if(source.Length is <1 or >2048||source.Any(c=>c!=' '&&char.IsWhiteSpace(c)))return null;
        try{var parser=new Parser(source);var v=parser.Expression(0,'\0');parser.Space();return parser.End?v:null;}
        catch(FormatException){return null;}
    }
    private sealed class Parser(string s)
    {
        private int i;private int nodes;
        public bool End=>i==s.Length;
        private char Peek=>End?'\0':s[i];
        public void Space(){while(Peek==' ')i++;}
        private char Get(){if(End)throw new FormatException();return s[i++];}
        private void Need(bool condition){if(!condition)throw new FormatException();}
        private void Step(int depth){Need(depth<=24&&++nodes<=512);}
        private string Command(){Need(Get()=='\\');var start=i;while(Peek is >= 'a' and <= 'z')i++;Need(i>start);return s[start..i];}
        private bool NextCommand(string command){return s.AsSpan(i).StartsWith("\\"+command,StringComparison.Ordinal)&&(i+1+command.Length==s.Length||s[i+1+command.Length] is not (>= 'a' and <= 'z'));}
        public string Expression(int depth,char stop)
        {
            Step(depth);Space();var b=new StringBuilder();bool first=true;bool priorNumber=false;
            while(!End&&Peek!=stop&&!(stop==')'&&NextCommand("right")))
            {
                if(first){if(Peek=='-'){b.Append("neg;");i++;Space();}}
                else if(Peek is '+' or '-'){b.Append(Get()).Append(';');Space();priorNumber=false;}
                else if(NextCommand("cdot")){Command();b.Append("mul;");Space();priorNumber=false;}
                else{Need(Peek is >= '0' and <= '9' or >= 'a' and <= 'b' or 'x' or 'y' or '(' or '\\');Need(!(priorNumber&&char.IsAsciiDigit(Peek)));b.Append("adj;");}
                Need(!End&&Peek!=stop);var atom=Atom(depth+1,false,out priorNumber);b.Append(atom).Append(';');first=false;Space();
            }
            Need(!first);return b.ToString();
        }
        private string Atom(int depth,bool oneToken,out bool number)
        {
            Step(depth);Space();number=false;string a;
            if(char.IsAsciiDigit(Peek)){var start=i++;if(!oneToken)while(char.IsAsciiDigit(Peek))i++;a="n:"+s[start..i];number=true;}
            else if(Peek is 'a' or 'b' or 'x' or 'y'){a="v:"+Get();}
            else if(!oneToken&&Peek=='('){Get();a="g("+Expression(depth+1,')')+")";Need(Get()==')');}
            else if(!oneToken&&Peek=='\\')
            {
                var cmd=Command();
                if(cmd is "frac" or "dfrac")a="f("+Argument(depth+1)+")("+Argument(depth+1)+")";
                else if(cmd=="sqrt") {Space();var braced=Peek=='{';a="r("+Argument(depth+1)+")";if(!braced)Need(!char.IsAsciiDigit(Peek));}
                else if(cmd=="left") {Space();Need(Get()=='(');a="g("+Expression(depth+1,')')+")";Need(NextCommand("right"));Command();Space();Need(Get()==')');}
                else throw new FormatException();
            }
            else throw new FormatException();
            if(!oneToken){Space();if(Peek=='^'){Get();Space();var braced=Peek=='{';a="p("+a+")("+Argument(depth+1)+")";if(!braced)Need(!char.IsAsciiDigit(Peek));number=false;}}
            return a;
        }
        private string Argument(int depth)
        {
            Space();if(Peek=='{'){Get();var v=Expression(depth+1,'}');Need(Get()=='}');return v;}
            return Atom(depth+1,true,out _)+";";
        }
    }
}
