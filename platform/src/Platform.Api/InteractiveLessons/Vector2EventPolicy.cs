using System.Text.Json;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
using static TestingHosting.Platform.InteractiveLessons.BoundedAnchoredGuideEventPolicy;
namespace TestingHosting.Platform.InteractiveLessons;
internal static class Vector2EventPolicy
{
    internal const string MaterialId="ege-task02-vector-worksheets-v1";
    private static readonly string[] Sheets=Enumerable.Range(0,5).SelectMany(p=>Enumerable.Range(0,2).Select(s=>$"p{p}-s{s}")).ToArray();
    private static readonly string[] Anchors=Sheets.SelectMany(k=>Enumerable.Range(0,6).Select(t=>$"{k}-t{t}")).ToArray();
    private static bool Action(JsonElement v)
    {
        if(Shape(v,"type")&&ReadString(v.GetProperty("type"))=="clearBoard")return true;
        if(Shape(v,"type","prototypeIndex","sheet")&&ReadString(v.GetProperty("type"))=="view")return Integer(v.GetProperty("prototypeIndex"),0,4,out _)&&Integer(v.GetProperty("sheet"),0,1,out _);
        if(!Shape(v,"type","anchor","ratio")||ReadString(v.GetProperty("type"))!="focus")return false;
        var anchor=ReadString(v.GetProperty("anchor"));return (Sheets.Contains(anchor,StringComparer.Ordinal)||Anchors.Contains(anchor,StringComparer.Ordinal))&&Integer(v.GetProperty("ratio"),0,1000,out _);
    }
    internal static void Validate(Session session,string role,Guid member,string stream,int seat,Submission request)
    {
        if(request.Value.ValueKind==JsonValueKind.Object&&request.Value.TryGetProperty("type",out var action)&&ReadString(action)=="focus"&&(role!="teacher"||stream!="shared"))throw Invalid();
        BoundedAnchoredGuideEventPolicy.Validate(session,role,member,stream,seat,request,MaterialId,"vector2",Anchors,Action);
    }
}
