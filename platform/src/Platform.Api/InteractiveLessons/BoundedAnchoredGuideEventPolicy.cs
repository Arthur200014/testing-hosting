using System.Globalization;
using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.InteractiveLessons;

// Common protected anchored-ink/role/event envelope for separately registered finite guides.
internal static class BoundedAnchoredGuideEventPolicy
{
    internal static HubException Invalid()=>new("INVALID_EVENT");
    internal static string? ReadString(JsonElement v)=>v.ValueKind==JsonValueKind.String?v.GetString():null;
    internal static bool Shape(JsonElement v,params string[] fields)
    {
        if(v.ValueKind!=JsonValueKind.Object)return false;
        var names=new HashSet<string>(StringComparer.Ordinal);
        foreach(var p in v.EnumerateObject())if(!fields.Contains(p.Name,StringComparer.Ordinal)||!names.Add(p.Name))return false;
        return names.Count==fields.Length;
    }
    internal static bool Integer(JsonElement v,long min,long max,out long n)
    {
        n=0;
        return v.ValueKind==JsonValueKind.Number&&v.TryGetInt64(out n)&&n>=min&&n<=max&&v.GetRawText()==n.ToString(CultureInfo.InvariantCulture);
    }
    internal static bool Bool(JsonElement v)=>v.ValueKind is JsonValueKind.True or JsonValueKind.False;
    private static bool Stroke(string target,string prefix,int maxSeat,out int owner)
    {
        owner=-1;if(!target.StartsWith(prefix,StringComparison.Ordinal))return false;
        var s=target.AsSpan(prefix.Length);
        if(s.Length!=38||s[0]<'0'||s[0]>'0'+maxSeat||s[1]!=':'||!Guid.TryParseExact(s[2..],"D",out var id)||id==Guid.Empty||!s[2..].SequenceEqual(id.ToString("D")))return false;
        owner=s[0]-'0';return true;
    }
    private static bool Ink(JsonElement v,IReadOnlyCollection<string> anchors,int inkYMax)
    {
        if(v.ValueKind!=JsonValueKind.Object||!v.TryGetProperty("epoch",out var epoch)||!v.TryGetProperty("rev",out var rev)||!Integer(epoch,0,65536,out _)||!Integer(rev,1,65536,out _))return false;
        if(v.TryGetProperty("deleted",out var flag))return Shape(v,"epoch","rev","deleted")&&flag.ValueKind==JsonValueKind.True;
        if(!Shape(v,"epoch","rev","anchor","color","width","done","points")||!anchors.Contains(ReadString(v.GetProperty("anchor")),StringComparer.Ordinal)||ReadString(v.GetProperty("color")) is not {Length:7} color||
            color[0]!='#'||!color.AsSpan(1).ToString().All(Uri.IsHexDigit)||!Integer(v.GetProperty("width"),1,30,out _)||!Bool(v.GetProperty("done")))return false;
        var points=v.GetProperty("points");return points.ValueKind==JsonValueKind.Array&&points.GetArrayLength() is >=1 and <=256&&points.EnumerateArray().All(p=>
            p.ValueKind==JsonValueKind.Array&&p.GetArrayLength()==2&&Integer(p[0],0,1000,out _)&&Integer(p[1],0,inkYMax,out _));
    }
    internal static void Validate(Session session,string role,Guid member,string stream,int seat,Submission request,string materialId,string prefix,IReadOnlyCollection<string> anchors,Func<JsonElement,bool> action,int inkYMax=1000,int maxSeat=2)
    {
        if(maxSeat<1||maxSeat>8||member==Guid.Empty||session.MaterialId!=materialId||session.MaterialVersion!=1||role is not("teacher" or "student")||
            role=="teacher"&&(seat!=0||stream!="shared"||session.Mode=="personal")||role=="student"&&((seat<1||seat>maxSeat)||stream=="shared"&&session.Mode!="shared"||stream!="shared"&&stream!="student/"+member.ToString("N")))throw Invalid();
        var v=request.Value;
        if(request.Kind=="object"&&request.Target==prefix+":action")
        {
            if(!action(v)||ReadString(v.GetProperty("type"))=="clearBoard"&&role=="student"&&stream=="shared")throw Invalid();
            return;
        }
        if(request.Kind=="object"&&request.Target==prefix+":cursor")
        {
            if(role!="teacher"||stream!="shared"||!Shape(v,"anchor","x","y","rev")||!anchors.Contains(ReadString(v.GetProperty("anchor")),StringComparer.Ordinal)||!Integer(v.GetProperty("x"),0,1000,out _)||!Integer(v.GetProperty("y"),0,1000,out _)||!Integer(v.GetProperty("rev"),1,9_007_199_254_740_991,out _))throw Invalid();
            return;
        }
        if(request.Kind!="ink"||!Stroke(request.Target,prefix+":stroke:",maxSeat,out var owner)||!Ink(v,anchors,inkYMax)||owner!=seat&&!(role=="teacher"&&stream=="shared"&&v.TryGetProperty("deleted",out var deleted)&&deleted.ValueKind==JsonValueKind.True))throw Invalid();
    }
}
