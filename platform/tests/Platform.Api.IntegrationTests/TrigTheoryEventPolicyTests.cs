using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.InteractiveLessons;
using Xunit;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class TrigTheoryEventPolicyTests
{
    private static readonly Guid Member=Guid.Parse("aabbccdd-1111-2222-3333-444455556666");
    private static readonly Guid Other=Guid.Parse("aabbccdd-1111-2222-3333-444455557777");
    private static Session Room(string mode="shared",int version=1)=>new(Guid.NewGuid(),TrigTheoryEventPolicy.MaterialId,version,mode,"group",Guid.NewGuid(),2,1);
    private static Submission Event(string value,string kind="object",string target="trig:action")=>new(1,Guid.NewGuid(),0,"shared",kind,target,JsonSerializer.Deserialize<JsonElement>(value));
    private static void Accept(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)
        =>TrigTheoryEventPolicy.Validate(session??Room(),role,Member,stream,seat,request);
    private static void Deny(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)
        =>Assert.Equal("INVALID_EVENT",Assert.Throws<HubException>(()=>Accept(request,role,stream,seat,session)).Message);

    [Theory]
    [InlineData("""{"type":"home"}""")]
    [InlineData("""{"type":"startLevel","level":5}""")]
    [InlineData("""{"type":"axis","axis":"Y"}""")]
    [InlineData("""{"type":"value","value":0.7071067811865476,"label":"√2/2"}""")]
    [InlineData("""{"type":"angles","values":["30","5π/6"]}""")]
    [InlineData("""{"type":"startSort","order":[8,7,6,5,4,3,2,1,0]}""")]
    [InlineData("""{"type":"startAssemble","order":["a-0","c-0","a-30","c-30","a-45","c-45","a-90","c-90","a-180","c-180","a-270","c-270"]}""")]
    [InlineData("""{"type":"placeChip","id":"a-45","slotKind":"a","slotDeg":"45"}""")]
    public void Valid_finite_actions(string value)=>Accept(Event(value));

    [Theory]
    [InlineData("""{"type":"screen","screen":"game"}""")]
    [InlineData("""{"type":"startLevel","level":6}""")]
    [InlineData("""{"type":"startLevel","level":1e0}""")]
    [InlineData("""{"type":"axis","axis":"unknown"}""")]
    [InlineData("""{"type":"value","value":0,"label":"<svg/>"}""")]
    [InlineData("""{"type":"value","value":1e-90000,"label":"0"}""")]
    [InlineData("""{"type":"angles","values":["<svg/>"]}""")]
    [InlineData("""{"type":"startSort","order":[1,1,2,3,4,5,6,7,8]}""")]
    [InlineData("""{"type":"home","score":100}""")]
    [InlineData("""{"type":"home","type":"levels"}""")]
    public void Other_actions_denied(string value)=>Deny(Event(value));

    [Fact]
    public void Ink_and_stream_actor_scope()
    {
        const string stroke="""{"epoch":0,"rev":1,"color":"#b0392b","width":6,"done":false,"points":[[0,0],[1000,600]]}""";
        var own=Event(stroke,"ink","trig:stroke:1:"+Guid.NewGuid().ToString("D"));
        Accept(own,"student","shared",1);
        Accept(own,"student","student/"+Member.ToString("N"),1,Room("teacher-led"));
        Deny(own,"student","shared",1,Room("teacher-led"));
        Deny(own,"student","shared",2);
        Deny(own,"student","student/"+Other.ToString("N"),1);
        Deny(own,"teacher","shared",0);
        Accept(own with {Value=JsonSerializer.Deserialize<JsonElement>("""{"epoch":0,"rev":2,"deleted":true}""")},"teacher","shared",0);
        Deny(own with {Value=JsonSerializer.Deserialize<JsonElement>("""{"epoch":0,"rev":1,"color":"#b0392b","width":6,"done":false,"points":[[1e-90000,0]]}""")},"student","shared",1);
        Deny(Event("""{"type":"clearBoard"}"""),"student","shared",1);
        Accept(Event("""{"type":"clearBoard"}"""),"student","student/"+Member.ToString("N"),1);
        Deny(Event("""{"type":"home"}"""),session:Room(version:2));
        Deny(Event("""{"type":"home"}""",target:"arbitrary:firebase:path"));
    }
}
