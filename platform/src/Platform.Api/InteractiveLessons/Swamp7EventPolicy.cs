using System.Text.Json;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
using static TestingHosting.Platform.InteractiveLessons.BoundedAnchoredGuideEventPolicy;

namespace TestingHosting.Platform.InteractiveLessons;
internal static class Swamp7EventPolicy
{
    internal const string MaterialId="ege07-swamp-guide-shrek-scroll-v3";
    private static readonly IReadOnlyDictionary<string,int> Counts=new Dictionary<string,int>(StringComparer.Ordinal)
    { ["powers"]=7,["roots"]=7,["logs"]=12,["trig"]=15,["mixed"]=41 };
    private static readonly string[] Anchors=new[]{"intro"}.Concat(Counts.Keys.SelectMany(t=>new[]{"theory-"+t,"practice-"+t})).ToArray();
    private static bool Kind(string? key,JsonElement value)=>key is not null&&Counts.TryGetValue(key,out var count)&&Integer(value,0,count-1,out _);
    private static bool Seed(JsonElement value)=>Integer(value,0,29999,out _);
    private static bool Action(JsonElement v)
    {
        if(Shape(v,"type")&&ReadString(v.GetProperty("type"))=="clearBoard")return true;
        if(Shape(v,"type","anchor","ratio")&&ReadString(v.GetProperty("type"))=="pull")return Anchors.Contains(ReadString(v.GetProperty("anchor")),StringComparer.Ordinal)&&Integer(v.GetProperty("ratio"),0,1000,out _);
        if(Shape(v,"type","topic","index")&&ReadString(v.GetProperty("type"))=="property")return ReadString(v.GetProperty("topic")) is ("powers" or "roots" or "logs" or "mixed")&&Integer(v.GetProperty("index"),0,3,out _);
        if(Shape(v,"type","topic","kind","seeds")&&ReadString(v.GetProperty("type"))=="pair")
        {
            var seeds=v.GetProperty("seeds");return Kind(ReadString(v.GetProperty("topic")),v.GetProperty("kind"))&&seeds.ValueKind==JsonValueKind.Array&&seeds.GetArrayLength()==2&&seeds.EnumerateArray().All(Seed)&&seeds[0].GetInt32()!=seeds[1].GetInt32();
        }
        if(Shape(v,"type","slot","kind","seed")&&ReadString(v.GetProperty("type"))=="slot"&&ReadString(v.GetProperty("slot")) is string key&&key.Length>=3&&(key.EndsWith("-a",StringComparison.Ordinal)||key.EndsWith("-b",StringComparison.Ordinal)))
            return Kind(key[..^2],v.GetProperty("kind"))&&Seed(v.GetProperty("seed"));
        if(!Shape(v,"type","slot","kind","seed","count")||ReadString(v.GetProperty("type"))!="solution"||ReadString(v.GetProperty("slot")) is not string slot||slot.Length<3||(!slot.EndsWith("-a",StringComparison.Ordinal)&&!slot.EndsWith("-b",StringComparison.Ordinal)))return false;
        return Kind(slot[..^2],v.GetProperty("kind"))&&Seed(v.GetProperty("seed"))&&Integer(v.GetProperty("count"),0,8,out _);
    }
    internal static void Validate(Session session,string role,Guid member,string stream,int seat,Submission request)
    {
        if(request.Value.ValueKind==JsonValueKind.Object&&request.Value.TryGetProperty("type",out var action)&&ReadString(action) is ("pull" or "solution")&&(role!="teacher"||stream!="shared"))throw Invalid();
        BoundedAnchoredGuideEventPolicy.Validate(session,role,member,stream,seat,request,MaterialId,"swamp7",Anchors,Action);
    }
}
