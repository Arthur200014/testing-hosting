using System.Globalization;
using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.InteractiveLessons;

// RT-05: this ungraded diary admits only its finite teaching actions and
// scoped ink/cursor data. There is no generic Firebase path, grade or result.
internal static class TrigTheoryEventPolicy
{
    internal const string MaterialId = "ege13-trig-diary-shared-guide-v1";
    private const string StrokePrefix = "trig:stroke:";
    private static readonly string[] Chips = new[] { "0", "30", "45", "90", "180", "270" }.SelectMany(d => new[] { "a-"+d, "c-"+d }).ToArray();
    private static readonly IReadOnlyDictionary<string,double> Coordinates = new Dictionary<string,double>(StringComparer.Ordinal)
    {
        ["−1"]=-1, ["−√3/2"]=-0.8660254037844386, ["−√2/2"]=-0.7071067811865476, ["−1/2"]=-0.5,
        ["0"]=0, ["1/2"]=0.5, ["√2/2"]=0.7071067811865476, ["√3/2"]=0.8660254037844386, ["1"]=1,
        ["−√3/3"]=-0.5773502691896257, ["√3/3"]=0.5773502691896257
    };

    internal static void Validate(Session session,string role,Guid member,string stream,int seat,Submission request)
    {
        if (member==Guid.Empty || session.MaterialId != MaterialId || session.MaterialVersion != 1 || role is not ("teacher" or "student") ||
            role == "teacher" && (seat != 0 || stream != "shared" || session.Mode == "personal") ||
            role == "student" && (seat is < 1 or > 2 || stream == "shared" && session.Mode != "shared" ||
                stream != "shared" && stream!="student/"+member.ToString("N")))
            throw Invalid();
        var value = request.Value;
        if(request.Kind == "object" && request.Target == "trig:action")
        {
            if(!ValidAction(value) || value.GetProperty("type").ValueEquals("clearBoard") && role=="student" && stream=="shared") throw Invalid();
            return;
        }
        if(request.Kind == "object" && request.Target == "trig:cursor")
        {
            if(role!="teacher" || stream!="shared" || !Shape(value,"x","y","rev") ||
                !Integer(value.GetProperty("x"),0,1000,out _) || !Integer(value.GetProperty("y"),0,1000,out _) ||
                !Integer(value.GetProperty("rev"),1,9_007_199_254_740_991,out _)) throw Invalid();
            return;
        }
        if(request.Kind!="ink" || !TryStrokeTarget(request.Target,out var owner) || !ValidInk(value)) throw Invalid();
        var deleted=value.TryGetProperty("deleted",out var flag)&&flag.ValueKind==JsonValueKind.True;
        if(owner!=seat && !(role=="teacher" && stream=="shared" && deleted)) throw Invalid();
    }

    private static HubException Invalid() => new("INVALID_EVENT");
    private static string? ReadString(JsonElement value) => value.ValueKind==JsonValueKind.String ? value.GetString() : null;
    private static bool Shape(JsonElement value,params string[] fields)
    {
        if(value.ValueKind!=JsonValueKind.Object)return false;
        var seen=new HashSet<string>(StringComparer.Ordinal);
        foreach(var p in value.EnumerateObject())if(!fields.Contains(p.Name,StringComparer.Ordinal)||!seen.Add(p.Name))return false;
        return seen.Count==fields.Length;
    }
    // Canonical integer/numeric lexemes only, as emitted by JSON.stringify.
    // Avoid raw huge exponents in PostgreSQL jsonb, including underflow-to-zero.
    private static bool Integer(JsonElement value,long min,long max,out long n)
    {
        n=0;
        return value.ValueKind==JsonValueKind.Number&&value.TryGetInt64(out n)&&n>=min&&n<=max&&
            value.GetRawText()==n.ToString(CultureInfo.InvariantCulture);
    }
    private static bool StringPermutation(JsonElement value,string[] expected) => value.ValueKind==JsonValueKind.Array&&
        value.GetArrayLength()==expected.Length&&value.EnumerateArray().Select(ReadString).ToHashSet(StringComparer.Ordinal).SetEquals(expected);
    private static bool IndexPermutation(JsonElement value)
    {
        if(value.ValueKind!=JsonValueKind.Array||value.GetArrayLength()!=9)return false;
        var seen=new HashSet<long>();
        foreach(var item in value.EnumerateArray())if(!Integer(item,0,8,out var n)||!seen.Add(n))return false;
        return true;
    }
    private static bool SafeAngle(JsonElement value)
    {
        var s=ReadString(value);
        return s is {Length: <=48} && s.All(c=>c>=' '&&c!='\u007f'&&c!='<'&&c!='>'&&c!='&');
    }
    private static bool ValidAction(JsonElement v)
    {
        if(v.ValueKind!=JsonValueKind.Object||!v.TryGetProperty("type",out var t))return false;
        string? kind=ReadString(t);
        return kind switch
        {
            "home" or "levels" or "perp" or "hint" or "next" or "checkSort" or "clearBoard" => Shape(v,"type"),
            "startLevel" => Shape(v,"type","level")&&Integer(v.GetProperty("level"),1,5,out _),
            "axis" => Shape(v,"type","axis")&&ReadString(v.GetProperty("axis")) is "X" or "Y" or "T" or "C",
            "value" => Shape(v,"type","value","label")&&ReadString(v.GetProperty("label")) is { } label&&
                Coordinates.TryGetValue(label,out var x)&&v.GetProperty("value").ValueKind==JsonValueKind.Number&&
                v.GetProperty("value").GetRawText()==x.ToString("R",CultureInfo.InvariantCulture),
            "angles" => Shape(v,"type","values")&&v.GetProperty("values").ValueKind==JsonValueKind.Array&&
                v.GetProperty("values").GetArrayLength() is >=1 and <=2&&v.GetProperty("values").EnumerateArray().All(SafeAngle),
            "startAssemble" => Shape(v,"type","order")&&StringPermutation(v.GetProperty("order"),Chips),
            "placeChip" => Shape(v,"type","id","slotKind","slotDeg")&&Chips.Contains(ReadString(v.GetProperty("id")),StringComparer.Ordinal)&&
                ReadString(v.GetProperty("slotKind")) is "a" or "c"&&ReadString(v.GetProperty("slotDeg")) is "0" or "30" or "45" or "90" or "180" or "270",
            "startSort" or "shuffleSort" => Shape(v,"type","order")&&IndexPermutation(v.GetProperty("order")),
            "pickSort" => Shape(v,"type","index")&&Integer(v.GetProperty("index"),0,8,out _),
            _=>false
        };
    }
    private static bool TryStrokeTarget(string target,out int seat)
    {
        seat=-1;
        if(!target.StartsWith(StrokePrefix,StringComparison.Ordinal))return false;
        var suffix=target.AsSpan(StrokePrefix.Length);
        if(suffix.Length!=38||suffix[0] is <'0' or >'2'||suffix[1]!=':'||
            !Guid.TryParseExact(suffix[2..],"D",out var id)||id==Guid.Empty||!suffix[2..].SequenceEqual(id.ToString("D")))return false;
        seat=suffix[0]-'0';
        return true;
    }
    private static bool ValidInk(JsonElement value)
    {
        if(value.ValueKind!=JsonValueKind.Object||!value.TryGetProperty("epoch",out var epoch)||
            !value.TryGetProperty("rev",out var rev)||!Integer(epoch,0,65536,out _)||!Integer(rev,1,65536,out _))return false;
        if(value.TryGetProperty("deleted",out var deleted))return Shape(value,"epoch","rev","deleted")&&deleted.ValueKind==JsonValueKind.True;
        if(!Shape(value,"epoch","rev","color","width","done","points")||ReadString(value.GetProperty("color")) is not {Length:7} color||
            color[0]!='#'||!color.AsSpan(1).ToString().All(Uri.IsHexDigit)||!Integer(value.GetProperty("width"),1,30,out _)||
            value.GetProperty("done").ValueKind is not (JsonValueKind.True or JsonValueKind.False))return false;
        var points=value.GetProperty("points");
        return points.ValueKind==JsonValueKind.Array&&points.GetArrayLength() is >=1 and <=256&&points.EnumerateArray().All(p=>
            p.ValueKind==JsonValueKind.Array&&p.GetArrayLength()==2&&p.EnumerateArray().All(n=>Integer(n,0,1000,out _)));
    }
}
