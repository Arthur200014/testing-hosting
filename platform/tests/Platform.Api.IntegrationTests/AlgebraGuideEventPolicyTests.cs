using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.InteractiveLessons;
using Xunit;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class AlgebraGuideEventPolicyTests
{
    private static readonly Guid Member=Guid.Parse("aabbccdd-1111-2222-3333-444455556666");
    private static Session Room(string mode="shared",int version=1)=>new(Guid.NewGuid(),AlgebraGuideEventPolicy.MaterialId,version,mode,"group",Guid.NewGuid(),2,1);
    private static Dictionary<string,object?> Ui(string station="",string mode="show",int demo=0,int count=0,long seed=0,int practice=0,object? choice=null)=>new()
    {
        ["screen"]=station.Length==0?"map":"station",["stationId"]=station,["mode"]=mode,["demoStep"]=demo,["xrayIndex"]=0,["bossIndex"]=0,["bossStep"]=0,["firstMoveIndex"]=0,["firstMoveStep"]=0,["practiceIndex"]=practice,["seed"]=seed,["count"]=count,["choice"]=choice,["transferSolved"]=false
    };
    private static Submission Event(Dictionary<string,object?> ui)=>new(1,Guid.NewGuid(),0,"shared","object","algebra-guide:action",JsonSerializer.SerializeToElement(new{type="ui",ui}));
    private static Submission Raw(string value,string kind="object",string target="algebra-guide:action")=>new(1,Guid.NewGuid(),0,"shared",kind,target,JsonSerializer.Deserialize<JsonElement>(value));
    private static void Accept(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>AlgebraGuideEventPolicy.Validate(session??Room(),role,Member,stream,seat,request);
    private static void Deny(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>Assert.Equal("INVALID_EVENT",Assert.Throws<HubException>(()=>Accept(request,role,stream,seat,session)).Message);
    [Theory]
    [InlineData("transfer",4)] [InlineData("balance",2)] [InlineData("signs",2)] [InlineData("brackets",2)]
    [InlineData("fractions",2)] [InlineData("denominator",4)] [InlineData("tower",3)] [InlineData("flip",3)]
    [InlineData("proportion",4)] [InlineData("bulldozer",4)] [InlineData("powers",2)] [InlineData("roots",4)] [InlineData("inequality",2)] [InlineData("isolate",2)]
    public void Actual_curriculum_limits(string station,int demo)
    {
        Accept(Event(Ui(station,demo:demo)));Deny(Event(Ui(station,demo:demo+1)));
        Accept(Event(Ui(station,"self",count:15,seed:4294967295,practice:14,choice:new{scope="practice",option=3})));
        Deny(Event(Ui(station,"self",count:15,seed:4294967296)));Deny(Event(Ui(station,"self",count:15,seed:0)));
    }
    [Fact]
    public void Map_and_special_transforms_and_seeded_transfer_are_exact()
    {
        Accept(Event(Ui()));var map=Ui();map["demoStep"]=1;Deny(Event(map));
        var transfer=Ui("transfer","guided",seed:5);transfer["transferSolved"]=true;Accept(Event(transfer));
        Accept(Event(Ui("balance","guided",count:1,seed:17,choice:new{scope="practice",option=0})));
        Deny(Event(Ui("balance","guided",count:15,seed:17)));Deny(Event(Ui("balance","guided",count:1,seed:17,practice:1)));
        Accept(Event(Ui("xray","guided",demo:1,choice:new{scope="transform",option=3})));Deny(Event(Ui("xray","guided",demo:3)));
        var first=Ui("firstmove","guided",choice:new{scope="transform",option=1});first["firstMoveIndex"]=2;first["firstMoveStep"]=1;Accept(Event(first));first["firstMoveStep"]=3;Deny(Event(first));
        var boss=Ui("boss","guided",choice:new{scope="boss",option=2});boss["bossStep"]=4;Accept(Event(boss));boss["bossStep"]=5;Deny(Event(boss));
        boss["choice"]=null;Accept(Event(boss));
    }
    [Fact]
    public void No_html_or_user_strings_or_scores_can_enter_the_journal()
    {
        var valid=Ui("balance","self",count:15,seed:17,practice:0,choice:new{scope="practice",option=0});
        var extra=new Dictionary<string,object?>(valid){["practiceItems"]=new[]{new{formula="<svg/>"}}};Deny(Event(extra));
        extra=new(valid){["choice"]=new{scope="practice",option=0,message="<svg/>"}};Deny(Event(extra));
        extra=new(valid){["choice"]=new{scope="practice",option=4}};Deny(Event(extra));
        extra=new(valid){["stationId"]="<svg/>"};Deny(Event(extra));extra=new(valid){["score"]=100};Deny(Event(extra));
        var raw=JsonSerializer.Serialize(new{type="ui",ui=valid}).Replace("\"seed\":17","\"seed\":1e-90000",StringComparison.Ordinal);Deny(Raw(raw));
        Deny(Raw("""{"type":"submitTest","score":100}"""));Deny(Event(valid),session:Room(version:2));
    }
    [Fact]
    public void Shared_and_personal_scope_and_anchored_ink()
    {
        var personal="student/"+Member.ToString("N");var task=Event(Ui("balance","self",count:15,seed:55));Accept(task,"student","shared",1);Deny(task,"student","shared",1,Room("teacher-led"));Accept(task,"student",personal,1,Room("teacher-led"));
        var own=Raw("""{"epoch":1,"rev":1,"anchor":"document","color":"#b0392b","width":6,"done":false,"points":[[0,0],[1000,600]]}""","ink","algebra-guide:stroke:1:"+Guid.NewGuid().ToString("D"));
        Accept(own,"student","shared",1);Deny(own,"student","shared",2);Deny(own,"teacher","shared",0);Accept(own,"student",personal,1,Room("teacher-led"));
        Deny(own with {Value=JsonSerializer.Deserialize<JsonElement>("""{"epoch":1,"rev":1,"anchor":"arbitrary","color":"#b0392b","width":6,"done":false,"points":[[0,0]]}""")},"student","shared",1);
        Accept(own with {Value=JsonSerializer.Deserialize<JsonElement>("""{"epoch":1,"rev":2,"deleted":true}""")},"teacher","shared",0);
        Deny(Raw("""{"type":"clearBoard"}"""),"student","shared",1);Accept(Raw("""{"type":"clearBoard"}"""),"student",personal,1);
        Deny(task,"teacher","shared",0,Room("personal"));
    }
}
