using System.Text.Json;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
using static TestingHosting.Platform.InteractiveLessons.BoundedAnchoredGuideEventPolicy;

namespace TestingHosting.Platform.InteractiveLessons;

// RT-05: this learning-only guide uses finite station records and scoped
// annotated surfaces. There is no grade, arbitrary path or HTML contract.
internal static class MudTrigEventPolicy
{
    internal const string MaterialId = "ege07-mud-academy-trig-any-angle-guide";
    private static readonly string[] Anchors=["hero","station1","station2","station3","station4","station5"];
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
    internal static void Validate(Session session,string role,Guid member,string stream,int seat,Submission request)
        =>BoundedAnchoredGuideEventPolicy.Validate(session,role,member,stream,seat,request,MaterialId,"mud-trig",Anchors,Action);
}
