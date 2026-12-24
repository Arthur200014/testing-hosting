using System.Text.Json;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
using static TestingHosting.Platform.InteractiveLessons.BoundedAnchoredGuideEventPolicy;

namespace TestingHosting.Platform.InteractiveLessons;

// RT-05: generated task HTML is never in the journal. Only seeded/versioned
// curriculum coordinates and a locally resolved option ordinal are admitted.
internal static class AlgebraGuideEventPolicy
{
    internal const string MaterialId="ege9-algebra-bikini-bottom-guide-v2";
    private static readonly IReadOnlyDictionary<string,int> Demos=new Dictionary<string,int>(StringComparer.Ordinal)
    {
        ["transfer"]=4,["balance"]=2,["signs"]=2,["brackets"]=2,["fractions"]=2,["denominator"]=4,["tower"]=3,["flip"]=3,["proportion"]=4,["bulldozer"]=4,["powers"]=2,["roots"]=4,["inequality"]=2,["isolate"]=2
    };
    private static readonly int[] Xray=[2,2,2,5,5,5],First=[3,4,2,4,5],Boss=[5,5,5];
    private static bool Ui(JsonElement v)
    {
        if(!Shape(v,"screen","stationId","mode","demoStep","xrayIndex","bossIndex","bossStep","firstMoveIndex","firstMoveStep","practiceIndex","seed","count","choice","transferSolved"))return false;
        var screen=ReadString(v.GetProperty("screen"));var id=ReadString(v.GetProperty("stationId"));var mode=ReadString(v.GetProperty("mode"));
        if(id is null||screen is not("map" or "station")||mode is not("show" or "guided" or "self")||
            !Integer(v.GetProperty("demoStep"),0,5,out var demo)||!Integer(v.GetProperty("xrayIndex"),0,5,out var xray)||!Integer(v.GetProperty("bossIndex"),0,2,out var boss)||!Integer(v.GetProperty("bossStep"),0,5,out var bs)||
            !Integer(v.GetProperty("firstMoveIndex"),0,4,out var first)||!Integer(v.GetProperty("firstMoveStep"),0,5,out var fs)||!Integer(v.GetProperty("practiceIndex"),0,15,out var practice)||!Integer(v.GetProperty("seed"),0,4294967295,out var seed)||
            !Integer(v.GetProperty("count"),0,15,out var count)||count is not(0 or 1 or 15)||!Bool(v.GetProperty("transferSolved")))return false;
        var solved=v.GetProperty("transferSolved").GetBoolean();var choice=v.GetProperty("choice");var noChoice=choice.ValueKind==JsonValueKind.Null;string? scope=null;
        if(!noChoice){if(!Shape(choice,"scope","option")||!Integer(choice.GetProperty("option"),0,3,out _))return false;scope=ReadString(choice.GetProperty("scope"));if(scope is not("practice" or "transform" or "boss"))return false;}
        if(screen=="map")return id.Length==0&&mode=="show"&&demo==0&&xray==0&&boss==0&&bs==0&&first==0&&fs==0&&practice==0&&seed==0&&count==0&&noChoice&&!solved;
        var normal=Demos.TryGetValue(id,out var maxDemo);var special=id is "xray" or "firstmove" or "boss";
        if(!normal&&!special)return false;
        if(mode=="show")return count==0&&seed==0&&practice==0&&noChoice&&!solved&&(normal?demo<=maxDemo:id=="xray"?demo<=Xray[(int)xray]:demo==0);
        if(special)
        {
            if(count!=0||seed!=0||practice!=0||solved)return false;
            var step=id=="xray"?demo:id=="firstmove"?fs:bs;var limit=id=="xray"?Xray[(int)xray]:id=="firstmove"?First[(int)first]:Boss[(int)boss];
            return step<=limit&&(noChoice||step<limit&&scope==(id=="boss"?"boss":"transform"));
        }
        if(id=="transfer"&&mode=="guided")return seed>=1&&count==0&&practice==0&&noChoice;
        var required=mode=="guided"?1:15;
        return count==required&&seed>=1&&practice<=(mode=="guided"?0:required)&&!solved&&(noChoice||scope=="practice"&&practice<count);
    }
    private static bool Action(JsonElement v)=>Shape(v,"type")&&ReadString(v.GetProperty("type"))=="clearBoard"||Shape(v,"type","ui")&&ReadString(v.GetProperty("type"))=="ui"&&Ui(v.GetProperty("ui"));
    internal static void Validate(Session session,string role,Guid member,string stream,int seat,Submission request)
        =>BoundedAnchoredGuideEventPolicy.Validate(session,role,member,stream,seat,request,MaterialId,"algebra-guide",["document"],Action);
}
