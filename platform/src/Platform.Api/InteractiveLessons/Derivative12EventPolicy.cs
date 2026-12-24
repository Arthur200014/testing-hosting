using System.Text.Json;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
using static TestingHosting.Platform.InteractiveLessons.BoundedAnchoredGuideEventPolicy;
namespace TestingHosting.Platform.InteractiveLessons;
internal static class Derivative12EventPolicy
{
    internal const string MaterialId="ege-task12-derivatives-guide-v1";
    private static readonly string[] Protos=Enumerable.Range(1,7).Select(i=>$"proto{i}").ToArray();
    private static readonly string[] Anchors=new[]{"p1","p2","p2protos","p3","p4"}.Concat(Protos).ToArray();
    private static bool Action(JsonElement v)
    {
        if(Shape(v,"type")&&ReadString(v.GetProperty("type"))=="clearBoard")return true;
        if(Shape(v,"type","anchor","ratio")&&ReadString(v.GetProperty("type"))=="focus")return Anchors.Contains(ReadString(v.GetProperty("anchor")),StringComparer.Ordinal)&&Integer(v.GetProperty("ratio"),0,1000,out _);
        if(Shape(v,"type","proto","step")&&ReadString(v.GetProperty("type"))=="step")return Protos.Contains(ReadString(v.GetProperty("proto")),StringComparer.Ordinal)&&Integer(v.GetProperty("step"),0,3,out _);
        return Shape(v,"type","index","open")&&ReadString(v.GetProperty("type"))=="flip"&&Integer(v.GetProperty("index"),0,15,out _)&&Bool(v.GetProperty("open"));
    }
    internal static void Validate(Session session,string role,Guid member,string stream,int seat,Submission request)
    {
        if(request.Value.ValueKind==JsonValueKind.Object&&request.Value.TryGetProperty("type",out var action)&&ReadString(action)=="focus"&&(role!="teacher"||stream!="shared"))throw Invalid();
        BoundedAnchoredGuideEventPolicy.Validate(session,role,member,stream,seat,request,MaterialId,"derivative12",Anchors,Action);
    }
}
