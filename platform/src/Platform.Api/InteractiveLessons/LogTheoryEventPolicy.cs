using System.Text.Json;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
using static TestingHosting.Platform.InteractiveLessons.BoundedAnchoredGuideEventPolicy;

namespace TestingHosting.Platform.InteractiveLessons;

// RT-05: seven ungraded finite station records, explicit lesson-only state.
internal static class LogTheoryEventPolicy
{
    internal const string MaterialId="ege06-log-academy-shrek-guide";
    private static readonly string[] Stations=["s1","s2","s3","s4","s5","s6","s7"];
    private static readonly string[] Anchors=["hero",..Stations];
    private static readonly string[] Tiles=["3-2","2-5","5-7","7-9"];
    private static bool NullableInt(JsonElement v,int min,int max)=>v.ValueKind==JsonValueKind.Null||Integer(v,min,max,out _);
    private static bool OneOf(JsonElement v,params long[] values)=>Integer(v,values.Min(),values.Max(),out var n)&&values.Contains(n);
    private static bool UniqueStrings(JsonElement v,string[] allowed)
    {
        if(v.ValueKind!=JsonValueKind.Array||v.GetArrayLength()>allowed.Length)return false;
        var names=new HashSet<string>(StringComparer.Ordinal);
        foreach(var item in v.EnumerateArray())if(ReadString(item) is not { } s||!allowed.Contains(s,StringComparer.Ordinal)||!names.Add(s))return false;
        return true;
    }
    private static bool Chain(JsonElement v)
    {
        if(v.ValueKind!=JsonValueKind.Array||v.GetArrayLength()>4)return false;
        var i=0;
        foreach(var pair in v.EnumerateArray())
        {
            if(pair.ValueKind!=JsonValueKind.Array||pair.GetArrayLength()!=2||!Integer(pair[0],2,9,out var a)||!Integer(pair[1],2,9,out var b)||$"{a}-{b}"!=Tiles[i++])return false;
        }
        return true;
    }
    private static bool Practice(JsonElement v)
    {
        if(!Shape(v,"solved","hintKind","question","tip","reset")||v.GetProperty("solved").ValueKind!=JsonValueKind.Array||v.GetProperty("solved").GetArrayLength()>8||
            !NullableInt(v.GetProperty("tip"),0,7)||!Bool(v.GetProperty("reset")))return false;
        var solved=new HashSet<long>();foreach(var item in v.GetProperty("solved").EnumerateArray())if(!Integer(item,0,7,out var n)||!solved.Add(n))return false;
        var hint=ReadString(v.GetProperty("hintKind"));var question=v.GetProperty("question");var tip=v.GetProperty("tip");
        if(hint=="idle")return v.GetProperty("reset").GetBoolean()&&solved.Count==0&&question.ValueKind==JsonValueKind.Null&&tip.ValueKind==JsonValueKind.Null;
        if(hint=="complete")return solved.Count==8&&question.ValueKind==JsonValueKind.Null;
        return Integer(question,0,7,out var q)&&(hint=="correct"&&solved.Contains(q)||hint=="error"&&!solved.Contains(q)&&Integer(tip,0,7,out var t)&&q==t);
    }
    private static bool Field(string name,JsonElement v)=>name switch
    {
        "done"=>UniqueStrings(v,Stations),
        "s1"=>Shape(v,"a","n")&&OneOf(v.GetProperty("a"),2,3,5,10)&&Integer(v.GetProperty("n"),0,5,out _),
        "s2"=>Shape(v,"n","touched")&&Integer(v.GetProperty("n"),0,5,out _)&&Integer(v.GetProperty("touched"),0,3,out _),
        "s3"=>Shape(v,"A","B","OP")&&NullableInt(v.GetProperty("A"),1,5)&&NullableInt(v.GetProperty("B"),1,5)&&(v.GetProperty("OP").ValueKind==JsonValueKind.Null||ReadString(v.GetProperty("OP")) is "+" or "−"),
        "s4"=>Shape(v,"k")&&Integer(v.GetProperty("k"),0,4,out _),
        "s5"=>Shape(v,"a")&&(v.GetProperty("a").ValueKind==JsonValueKind.Null||OneOf(v.GetProperty("a"),2,4,8,64)),
        "s6"=>Shape(v,"order","placed")&&UniqueStrings(v.GetProperty("order"),Tiles)&&v.GetProperty("order").GetArrayLength()==4&&Chain(v.GetProperty("placed")),
        "s7"=>Practice(v),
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
        =>BoundedAnchoredGuideEventPolicy.Validate(session,role,member,stream,seat,request,MaterialId,"log-theory",Anchors,Action);
}
