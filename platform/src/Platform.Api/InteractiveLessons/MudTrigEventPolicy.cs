using System.Globalization;
using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.InteractiveLessons;

// RT-05: this learning-only guide uses finite station records and scoped
// annotated surfaces. There is no grade, arbitrary path or HTML contract.
internal static class MudTrigEventPolicy
{
    internal const string MaterialId = "ege07-mud-academy-trig-any-angle-guide";
    private const string Prefix="mud-trig:stroke:";
    private static readonly string[] Anchors=["hero","station1","station2","station3","station4","station5"];
    private static HubException Invalid()=>new("INVALID_EVENT");
    private static string? ReadString(JsonElement v)=>v.ValueKind==JsonValueKind.String?v.GetString():null;
    private static bool Shape(JsonElement v,params string[] fields)
    {
        if(v.ValueKind!=JsonValueKind.Object)return false;
        var names=new HashSet<string>(StringComparer.Ordinal);
        foreach(var p in v.EnumerateObject())if(!fields.Contains(p.Name,StringComparer.Ordinal)||!names.Add(p.Name))return false;
        return names.Count==fields.Length;
    }
    private static bool Integer(JsonElement v,long min,long max,out long n)
    {
        n=0;
        return v.ValueKind==JsonValueKind.Number&&v.TryGetInt64(out n)&&n>=min&&n<=max&&v.GetRawText()==n.ToString(CultureInfo.InvariantCulture);
    }
    private static bool Bool(JsonElement v)=>v.ValueKind is JsonValueKind.True or JsonValueKind.False;
    private static bool Anchor(JsonElement v)=>Anchors.Contains(ReadString(v),StringComparer.Ordinal);
    private static bool Distinct(JsonElement v,int min,int max,out HashSet<long> values)
    {
        values=[];
        if(v.ValueKind!=JsonValueKind.Array||v.GetArrayLength()>max-min+1)return false;
        foreach(var item in v.EnumerateArray())if(!Integer(item,min,max,out var n)||!values.Add(n))return false;
        return true;
    }
    private static bool Exam(JsonElement v)
    {
        if(!Shape(v,"started","questionIndex","currentStep","questionClean","finished")||!Bool(v.GetProperty("started"))||!Bool(v.GetProperty("questionClean"))||!Bool(v.GetProperty("finished"))||
            !Integer(v.GetProperty("questionIndex"),0,19,out var q)||!Integer(v.GetProperty("currentStep"),0,4,out var step))return false;
        var started=v.GetProperty("started").GetBoolean();var finished=v.GetProperty("finished").GetBoolean();
        return (!finished||!started&&q==19&&step==4)&&(started||finished||q==0&&step==0&&v.GetProperty("questionClean").GetBoolean());
    }
    private static bool Field(string name,JsonElement v)=>name switch
    {
        "journeyStarted"=>Bool(v),
        "done"=>Distinct(v,1,5,out _),
        "s1"=>Shape(v,"angle")&&Integer(v.GetProperty("angle"),-360,720,out var angle)&&angle%15==0,
        "s2"=>Shape(v,"step")&&Integer(v.GetProperty("step"),0,3,out _),
        "s3"=>Shape(v,"active","visited")&&Distinct(v.GetProperty("visited"),1,4,out var visited)&&
            (v.GetProperty("active").ValueKind==JsonValueKind.Null&&visited.Count==0||Integer(v.GetProperty("active"),1,4,out var a)&&visited.Contains(a)),
        "s4"=>Shape(v,"gate","touched")&&ReadString(v.GetProperty("gate")) is "even" or "odd"&&Bool(v.GetProperty("touched")),
        "exam"=>Exam(v),
        _=>false
    };
    private static bool Action(JsonElement v)
    {
        if(Shape(v,"type")&&ReadString(v.GetProperty("type"))=="clearBoard")return true;
        if(!Shape(v,"type","patch")||ReadString(v.GetProperty("type"))!="patch"||v.GetProperty("patch").ValueKind!=JsonValueKind.Object)return false;
        var keys=new HashSet<string>(StringComparer.Ordinal);
        foreach(var p in v.GetProperty("patch").EnumerateObject())if(!keys.Add(p.Name)||!Field(p.Name,p.Value))return false;
        return keys.Count is >=1 and <=2;
    }
    private static bool Stroke(string target,out int owner)
    {
        owner=-1;if(!target.StartsWith(Prefix,StringComparison.Ordinal))return false;
        var s=target.AsSpan(Prefix.Length);
        if(s.Length!=38||s[0] is <'0' or >'2'||s[1]!=':'||!Guid.TryParseExact(s[2..],"D",out var id)||id==Guid.Empty||!s[2..].SequenceEqual(id.ToString("D")))return false;
        owner=s[0]-'0';return true;
    }
    private static bool Ink(JsonElement v)
    {
        if(v.ValueKind!=JsonValueKind.Object||!v.TryGetProperty("epoch",out var epoch)||!v.TryGetProperty("rev",out var rev)||!Integer(epoch,0,65536,out _)||!Integer(rev,1,65536,out _))return false;
        if(v.TryGetProperty("deleted",out var flag))return Shape(v,"epoch","rev","deleted")&&flag.ValueKind==JsonValueKind.True;
        if(!Shape(v,"epoch","rev","anchor","color","width","done","points")||!Anchor(v.GetProperty("anchor"))||ReadString(v.GetProperty("color")) is not {Length:7} color||
            color[0]!='#'||!color.AsSpan(1).ToString().All(Uri.IsHexDigit)||!Integer(v.GetProperty("width"),1,30,out _)||!Bool(v.GetProperty("done")))return false;
        var points=v.GetProperty("points");return points.ValueKind==JsonValueKind.Array&&points.GetArrayLength() is >=1 and <=256&&points.EnumerateArray().All(p=>
            p.ValueKind==JsonValueKind.Array&&p.GetArrayLength()==2&&p.EnumerateArray().All(n=>Integer(n,0,1000,out _)));
    }
    internal static void Validate(Session session,string role,Guid member,string stream,int seat,Submission request)
    {
        if(member==Guid.Empty||session.MaterialId!=MaterialId||session.MaterialVersion!=1||role is not("teacher" or "student")||
            role=="teacher"&&(seat!=0||stream!="shared"||session.Mode=="personal")||role=="student"&&(seat is <1 or >2||stream=="shared"&&session.Mode!="shared"||stream!="shared"&&stream!="student/"+member.ToString("N")))throw Invalid();
        var v=request.Value;
        if(request.Kind=="object"&&request.Target=="mud-trig:action")
        {
            if(!Action(v)||ReadString(v.GetProperty("type"))=="clearBoard"&&role=="student"&&stream=="shared")throw Invalid();
            return;
        }
        if(request.Kind=="object"&&request.Target=="mud-trig:cursor")
        {
            if(role!="teacher"||stream!="shared"||!Shape(v,"anchor","x","y","rev")||!Anchor(v.GetProperty("anchor"))||!Integer(v.GetProperty("x"),0,1000,out _)||!Integer(v.GetProperty("y"),0,1000,out _)||!Integer(v.GetProperty("rev"),1,9_007_199_254_740_991,out _))throw Invalid();
            return;
        }
        if(request.Kind!="ink"||!Stroke(request.Target,out var owner)||!Ink(v)||owner!=seat&&!(role=="teacher"&&stream=="shared"&&v.TryGetProperty("deleted",out var deleted)&&deleted.ValueKind==JsonValueKind.True))throw Invalid();
    }
}
