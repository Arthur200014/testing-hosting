using System.Text.Json;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
using static TestingHosting.Platform.InteractiveLessons.BoundedAnchoredGuideEventPolicy;

namespace TestingHosting.Platform.InteractiveLessons;

// Only the recipe of the existing ungraded probability prototype is shared;
// never accept question HTML, answer text, supplied correctness or score.
internal static class Probability5EventPolicy
{
    internal const string MaterialId="ege05-probability-minion-guide-v3";
    private static readonly IReadOnlyDictionary<string,string[]> Kinds=new Dictionary<string,string[]>(StringComparer.Ordinal)
    {
        ["p1"]=["p05-01","p05-02","p05-07"],["p2"]=["p05-03","p05-04","p05-05","p05-06"],
        ["p3"]=["p05-08","p05-12","p05-15"],["p4"]=["p05-09","p05-10","p05-11","p05-16","p05-17"],
        ["p5"]=["p05-13","p05-14"]
    };
    private static readonly string[] Anchors=Kinds.Keys.SelectMany(k=>new[]{k,"prob5-grid-"+k}).ToArray();
    private static bool Pair(JsonElement v,Func<JsonElement,bool> validate)=>v.ValueKind==JsonValueKind.Array&&
        v.GetArrayLength()==2&&v.EnumerateArray().All(validate);
    private static bool Chapter(string? key,JsonElement value)
    {
        if(key is null||!Kinds.TryGetValue(key,out var kinds)||!Shape(value,"kind","mode","seeds","revealed","visStep")||
            !kinds.Contains(ReadString(value.GetProperty("kind")),StringComparer.Ordinal)||
            ReadString(value.GetProperty("mode")) is not ("one" or "two"))return false;
        var seeds=value.GetProperty("seeds");
        return Pair(seeds,n=>Integer(n,0,int.MaxValue,out _))&&seeds[0].GetInt32()!=seeds[1].GetInt32()&&
            Pair(value.GetProperty("revealed"),Bool)&&Pair(value.GetProperty("visStep"),n=>Integer(n,0,7,out _));
    }
    private static bool Action(JsonElement value)
    {
        if(Shape(value,"type")&&ReadString(value.GetProperty("type"))=="clearBoard")return true;
        if(Shape(value,"type","chapter","ratio")&&ReadString(value.GetProperty("type"))=="pull")
            return ReadString(value.GetProperty("chapter")) is string key&&Kinds.ContainsKey(key)&&Integer(value.GetProperty("ratio"),0,1000,out _);
        return Shape(value,"type","chapter","value")&&ReadString(value.GetProperty("type"))=="chapter"&&
            Chapter(ReadString(value.GetProperty("chapter")),value.GetProperty("value"));
    }
    internal static void Validate(Session session,string role,Guid member,string stream,int seat,Submission request)
    {
        if(request.Value.ValueKind==JsonValueKind.Object&&request.Value.TryGetProperty("type",out var type)&&
            ReadString(type)=="pull"&&(role!="teacher"||stream!="shared"))throw Invalid();
        BoundedAnchoredGuideEventPolicy.Validate(session,role,member,stream,seat,request,MaterialId,"probability5",Anchors,Action);
    }
}
