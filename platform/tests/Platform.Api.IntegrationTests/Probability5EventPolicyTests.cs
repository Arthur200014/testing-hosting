using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.InteractiveLessons;
using Xunit;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class Probability5EventPolicyTests
{
    private static readonly Guid Member=Guid.Parse("aabbccdd-1111-2222-3333-444455556666");
    private static Session Room(string mode="shared",int version=1)=>new(Guid.NewGuid(),Probability5EventPolicy.MaterialId,version,mode,"group",Guid.NewGuid(),2,1);
    private static Submission Event(string value,string kind="object",string target="probability5:action")=>new(1,Guid.NewGuid(),0,"shared",kind,target,JsonSerializer.Deserialize<JsonElement>(value));
    private static void Accept(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>Probability5EventPolicy.Validate(session??Room(),role,Member,stream,seat,request);
    private static void Deny(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>Assert.Equal("INVALID_EVENT",Assert.Throws<HubException>(()=>Accept(request,role,stream,seat,session)).Message);
    [Theory]
    [InlineData("p1","p05-01")]
    [InlineData("p1","p05-02")]
    [InlineData("p1","p05-07")]
    [InlineData("p2","p05-03")]
    [InlineData("p2","p05-04")]
    [InlineData("p2","p05-05")]
    [InlineData("p2","p05-06")]
    [InlineData("p3","p05-08")]
    [InlineData("p3","p05-12")]
    [InlineData("p3","p05-15")]
    [InlineData("p4","p05-09")]
    [InlineData("p4","p05-10")]
    [InlineData("p4","p05-11")]
    [InlineData("p4","p05-16")]
    [InlineData("p4","p05-17")]
    [InlineData("p5","p05-13")]
    [InlineData("p5","p05-14")]
    public void Every_finite_prototype_recipe_is_allowed(string chapter,string kind)
    {
        var request=Event(JsonSerializer.Serialize(new{type="chapter",chapter,value=new{kind,mode="two",seeds=new[]{0,int.MaxValue},
            revealed=new[]{false,true},visStep=new[]{0,4}}}));
        Accept(request);
        Accept(request,"student","shared",1);
        Accept(request,"student","student/"+Member.ToString("N"),1,Room("teacher-led"));
        Deny(request,"student","shared",1,Room("teacher-led"));
        Deny(request,session:Room(version:2));
    }

    [Theory]
    [InlineData("""{"type":"chapter","chapter":"p1","value":{"kind":"p05-17","mode":"two","seeds":[0,1],"revealed":[false,true],"visStep":[0,0]}}""")]
    [InlineData("""{"type":"chapter","chapter":"p1","value":{"kind":"p05-01","mode":"two","seeds":[1,1],"revealed":[false,true],"visStep":[0,0]}}""")]
    [InlineData("""{"type":"chapter","chapter":"p1","value":{"kind":"p05-01","mode":"two","seeds":[0,2147483648],"revealed":[false,true],"visStep":[0,0]}}""")]
    [InlineData("""{"type":"chapter","chapter":"p1","value":{"kind":"p05-01","mode":"two","seeds":[1e-90000,1],"revealed":[false,true],"visStep":[0,0]}}""")]
    [InlineData("""{"type":"chapter","chapter":"p1","value":{"kind":"p05-01","mode":"two","seeds":[0,1],"revealed":[false,true],"visStep":[0,8]}}""")]
    [InlineData("""{"type":"chapter","chapter":"p1","value":{"kind":"p05-01","mode":"two","seeds":[0,1],"revealed":[false,true],"visStep":[0,0],"answer":"private"}}""")]
    [InlineData("""{"type":"chapter","chapter":"p1","value":{"kind":"p05-01","mode":"two","seeds":[0,1],"revealed":[false,true],"visStep":[0,0],"score":100}}""")]
    [InlineData("""{"type":"answer","text":"private"}""")]
    [InlineData("""{"type":"pull","chapter":"document","ratio":0}""")]
    [InlineData("""{"type":"pull","chapter":"p1","ratio":1001}""")]
    public void Arbitrary_payload_or_wrong_prototype_is_denied(string value)=>Deny(Event(value));

    [Fact]
    public void Only_teacher_can_pull_shared_scroll_and_ink_is_anchored_and_owned()
    {
        var pull=Event("""{"type":"pull","chapter":"p5","ratio":0}""");
        Accept(pull);Deny(pull,"student","shared",1);Deny(pull,"student","student/"+Member.ToString("N"),1);
        var ink=Event("""{"epoch":0,"rev":1,"anchor":"prob5-grid-p3","color":"#b0392b","width":6,"done":false,"points":[[0,0],[1000,600]]}""","ink","probability5:stroke:1:"+Guid.NewGuid().ToString("D"));
        Accept(ink,"student","shared",1);Deny(ink,"student","shared",2);
        Deny(ink,"student","shared",1,Room("teacher-led"));
        Accept(ink,"student","student/"+Member.ToString("N"),1,Room("teacher-led"));
        Deny(ink with{Value=JsonSerializer.Deserialize<JsonElement>("""{"epoch":0,"rev":1,"anchor":"document","color":"#b0392b","width":6,"done":false,"points":[[0,0]]}""")},"student","shared",1);
        Deny(ink with{Value=JsonSerializer.Deserialize<JsonElement>("""{"epoch":0,"rev":1,"anchor":"private-notebook","color":"#b0392b","width":6,"done":false,"points":[[0,0]]}""")},"student","shared",1);
        Deny(Event("""{"type":"clearBoard"}"""),"student","shared",1);
        Accept(Event("""{"type":"clearBoard"}"""),"student","student/"+Member.ToString("N"),1);
        Deny(Event("""{"type":"clearBoard"}""",target:"arbitrary:firebase:path"));
    }
}
