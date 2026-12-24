using System.Text.Json;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
using static TestingHosting.Platform.InteractiveLessons.BoundedAnchoredGuideEventPolicy;
namespace TestingHosting.Platform.InteractiveLessons;
internal static class Simpsons16EventPolicy
{
    internal const string MaterialId="ege16-simpsons-guide-v5-realbank";
    private static readonly string[] Anchors=["universal","basics","calculation","skills","deposit","equal","different","ap","complex","error-lab","situations","faq","finish","skill-percent","skill-prog","skill-system","dep3-practice","dep4-practice","eq19-practice","eq20-practice","diff33-practice","diff34-practice","ap45-practice","ap46-practice","cx71-practice","cx72-practice"];
    private static readonly IReadOnlyDictionary<string,(long Min,long Max)> Fields=new Dictionary<string,(long,long)>(StringComparer.Ordinal)
    { ["pBase"]=(0,1_000_000_000_000),["pRate"]=(0,1_000_000),["a1"]=(-1_000_000_000,1_000_000_000),["d"]=(-1_000_000_000,1_000_000_000),["n"]=(1000,100000),["sysRealX"]=(-1_000_000,1_000_000),["sysRealY"]=(-1_000_000,1_000_000),["sysA"]=(-100000,100000),["sysB"]=(-100000,100000)};
    private static bool Action(JsonElement v)
    {
        if(Shape(v,"type")&&ReadString(v.GetProperty("type"))=="clearBoard")return true;
        if(Shape(v,"type","field","units")&&ReadString(v.GetProperty("type"))=="number")
        {
            var field=ReadString(v.GetProperty("field"));return field is not null&&Fields.TryGetValue(field,out var bounds)&&Integer(v.GetProperty("units"),bounds.Min,bounds.Max,out var units)&&(field!="n"||units%1000==0);
        }
        if(Shape(v,"type","mode")&&ReadString(v.GetProperty("type"))=="mode")return ReadString(v.GetProperty("mode")) is ("inc" or "dec");
        return Shape(v,"type","anchor","ratio")&&ReadString(v.GetProperty("type"))=="focus"&&Anchors.Contains(ReadString(v.GetProperty("anchor")),StringComparer.Ordinal)&&Integer(v.GetProperty("ratio"),0,1000,out _);
    }
    internal static void Validate(Session session,string role,Guid member,string stream,int seat,Submission request)
    {
        if(request.Value.ValueKind==JsonValueKind.Object&&request.Value.TryGetProperty("type",out var action)&&ReadString(action)=="focus"&&(role!="teacher"||stream!="shared"))throw Invalid();
        BoundedAnchoredGuideEventPolicy.Validate(session,role,member,stream,seat,request,MaterialId,"simpsons16",Anchors,Action);
    }
}
