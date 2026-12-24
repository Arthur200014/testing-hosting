using System.Text.Json;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
using static TestingHosting.Platform.InteractiveLessons.BoundedAnchoredGuideEventPolicy;

namespace TestingHosting.Platform.InteractiveLessons;
internal static class EquationsGuideEventPolicy
{
    internal const string MaterialId="ege13-guide-corporation-equations-v9";
    private static readonly string[] Tips=Enumerable.Range(1,9).Select(i=>"p"+i).ToArray();
    private static readonly string[] Details=["base:1","base:2",..Tips.Select(x=>x+":1"),..Enumerable.Range(1,35).Select(i=>"faq:"+i)];
    private static readonly string[] Sections=["","route","base","restrictions","partb",..Tips,"format","ideal","score","finish","faq"];
    private static readonly string[] Practices=["skill-restriction-find","skill-restriction-zone","skill-tangent-branch","skill-candidate-check","skill-b-generator",..Tips];
    private static readonly int[] Static=[5,5,5,5,5,5];
    private static readonly IReadOnlyDictionary<string,int[]> Banks=new Dictionary<string,int[]>(StringComparer.Ordinal)
    { ["p1"]=Static,["p2"]=[5,5,5,5,5,6],["p3"]=Static,["p4"]=Static,["p5"]=[6,6,6,6,6,6],["p6"]=[5,5,5,5,5,6],["p7"]=[5,5,5,5,6,5],["p8"]=Static,["p9"]=Static };
    private static bool Map(JsonElement value,IReadOnlyCollection<string> keys,Func<JsonProperty,bool> valid)
    {
        if(value.ValueKind!=JsonValueKind.Object)return false;
        var seen=new HashSet<string>(StringComparer.Ordinal);
        foreach(var p in value.EnumerateObject())if(!keys.Contains(p.Name,StringComparer.Ordinal)||!seen.Add(p.Name)||!valid(p))return false;
        return seen.Count>0;
    }
    private static bool Practice(JsonProperty p)
    {
        var v=p.Value;var generated=p.Name=="skill-b-generator";
        if(!Shape(v,"seed","cards")||(generated?!Integer(v.GetProperty("seed"),1,2147483646,out _):v.GetProperty("seed").ValueKind!=JsonValueKind.Null))return false;
        var cards=v.GetProperty("cards");if(cards.ValueKind!=JsonValueKind.Array||cards.GetArrayLength()!=(generated?1:3))return false;
        Banks.TryGetValue(p.Name,out var steps);int slot=0;
        foreach(var c in cards.EnumerateArray())
        {
            if(!Shape(c,"index","open","shown")||!Integer(c.GetProperty("index"),0,5,out var index)||(steps is null?index!=0:index!=slot&&index!=slot+3)||!Bool(c.GetProperty("open")))return false;
            var open=c.GetProperty("open").GetBoolean();if(!Integer(c.GetProperty("shown"),open?1:0,open?(steps is null?3:steps[(int)index]):0,out _))return false;
            slot++;
        }
        return true;
    }
    private static bool Patch(JsonElement v)=>Map(v,["angleRange","tabs","details","tips","practice","circleOverlayOpen","faqFilter"],p=>p.Name switch
    {
        "angleRange"=>Integer(p.Value,0,360,out var n)&&n%15==0,
        "tabs"=>Map(p.Value,["reduction","simple"],x=>x.Name=="reduction"?ReadString(x.Value) is "half" or "pi" or "three":ReadString(x.Value) is "sin" or "cos" or "tan"),
        "details"=>Map(p.Value,Details,x=>Bool(x.Value)),"tips"=>Map(p.Value,Tips,x=>Bool(x.Value)),"practice"=>Map(p.Value,Practices,Practice),
        "circleOverlayOpen"=>Bool(p.Value),"faqFilter"=>ReadString(p.Value) is "all" or "a" or "b" or "score",_=>false
    });
    private static bool Action(JsonElement v)=>Shape(v,"type")&&ReadString(v.GetProperty("type"))=="clearBoard"||Shape(v,"type","patch")&&ReadString(v.GetProperty("type"))=="patch"&&Patch(v.GetProperty("patch"))||Shape(v,"type","sectionId","sectionRatio","pageRatio")&&ReadString(v.GetProperty("type"))=="scroll"&&Sections.Contains(ReadString(v.GetProperty("sectionId")),StringComparer.Ordinal)&&Integer(v.GetProperty("sectionRatio"),0,1000,out _)&&Integer(v.GetProperty("pageRatio"),0,1000,out _);
    internal static void Validate(Session session,string role,Guid member,string stream,int seat,Submission request)
    {
        BoundedAnchoredGuideEventPolicy.Validate(session,role,member,stream,seat,request,MaterialId,"equations-guide",["page-document"],Action,262144);
        if(request.Kind=="object"&&request.Target=="equations-guide:action"&&ReadString(request.Value.GetProperty("type"))=="scroll"&&(role!="teacher"||stream!="shared"))throw Invalid();
    }
}
