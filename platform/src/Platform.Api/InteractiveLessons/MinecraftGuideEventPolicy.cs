using System.Text.Json;
using static TestingHosting.Platform.InteractiveLessons.BoundedAnchoredGuideEventPolicy;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.InteractiveLessons;

// Closed finite policy for the original ungraded task-10 curriculum. Only
// numeric control IDs and values; no arbitrary DOM action or learner result.
internal static class MinecraftGuideEventPolicy
{
    internal const string MaterialId="ege10-minecraft-guide-v15-stable-ui-systems";
    private static readonly string[] Anchors=["start","algorithm","equation-lab","p1","p2","p4","p5","p6","p7","finish","pad-p1","pad-p2","pad-p4","pad-p5","pad-p6","pad-p7"];
    // IDs match the checked-in material adapter's fixed descriptor order.
    private static readonly (int Min,int Max)[] Bounds=[
        (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3),
        (0,3), (0,3), (0,1), (0,1), (0,1), (0,1), (0,1), (0,1), (0,1), (0,1),
        (0,1), (0,1), (0,1), (0,1), (0,1), (0,1), (0,1), (0,1), (0,1), (0,1),
        (0,1), (0,1), (0,1), (0,1), (0,1), (0,1), (0,1), (0,12), (0,30), (0,30),
        (0,89), (0,89), (0,16777215), (0,16777215), (0,75), (0,75), (0,80), (0,80), (0,55), (0,55),
        (0,3), (0,3), (0,36), (0,69), (0,31), (0,11), (0,20), (0,18), (0,18), (0,19),
        (0,11), (0,16), (0,18), (0,18), (0,16), (0,20), (0,20), (0,3), (0,3), (0,3),
        (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3),
        (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3),
        (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3),
        (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3),
        (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3), (0,3),
        (0,3), (0,3), (0,7), (0,4), (0,5), (0,4), (0,5), (0,3), (0,4), (0,4),
        (0,5), (0,4), (0,4), (0,4), (0,5), (0,2), (0,2), (0,2), (0,2), (0,2),
        (0,2), (0,5), (0,5), (0,7), (0,5), (0,5), (0,5), (0,5), (0,4), (0,5),
        (0,5), (0,5), (0,5), (0,5), (0,5), (0,5), (0,4), (0,4), (0,4), (0,2),
        (-1,2), (-1,2), (-1,2), (-1,2), (-1,2), (-1,2), (-1,2), (-1,2), (-1,2), (-1,2),
        (-1,2), (-1,2), (-1,2), (-1,2), (-1,2), (-1,2), (-1,2), (-1,2), (0,3), (0,3),
        (0,4), (0,4), (0,4), (0,4), (0,4), (-1,2), (0,1), (0,2)
    ];
    internal static bool Action(JsonElement v)
    {
        if(v.ValueKind!=JsonValueKind.Object||!v.TryGetProperty("type",out var type))return false;
        return ReadString(type) switch
        {
            "clearBoard"=>Shape(v,"type"),
            "set"=>Shape(v,"type","id","value")&&Integer(v.GetProperty("id"),0,Bounds.Length-1,out var id)&&
                Integer(v.GetProperty("value"),Bounds[(int)id].Min,Bounds[(int)id].Max,out _),
            "pulse"=>Shape(v,"type","id")&&Integer(v.GetProperty("id"),0,1,out _),
            "pull"=>Shape(v,"type","anchor","y","viewportY")&&Anchors.Contains(ReadString(v.GetProperty("anchor")),StringComparer.Ordinal)&&
                Integer(v.GetProperty("y"),0,1000,out _)&&Integer(v.GetProperty("viewportY"),0,1000,out _),
            _=>false
        };
    }
    internal static void Validate(Session session,string role,Guid member,string stream,int seat,Submission request)
    {
        BoundedAnchoredGuideEventPolicy.Validate(session,role,member,stream,seat,request,MaterialId,"minecraft-guide",Anchors,Action);
        if(request.Kind=="object"&&request.Target=="minecraft-guide:action"&&
            ReadString(request.Value.GetProperty("type"))=="pull"&&(role!="teacher"||stream!="shared"))throw Invalid();
    }
}
