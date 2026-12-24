using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.InteractiveLessons;
using Xunit;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class Swamp7EventPolicyTests
{
    private static readonly Guid Member=Guid.Parse("aabbccdd-1111-2222-3333-444455556666");
    private static Session Room(string mode="shared",int version=1)=>new(Guid.NewGuid(),Swamp7EventPolicy.MaterialId,version,mode,"group",Guid.NewGuid(),2,1);
    private static Submission Event(string value,string kind="object",string target="swamp7:action")=>new(1,Guid.NewGuid(),0,"shared",kind,target,JsonSerializer.Deserialize<JsonElement>(value));
    private static void Accept(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>Swamp7EventPolicy.Validate(session??Room(),role,Member,stream,seat,request);
    private static void Deny(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>Assert.Equal("INVALID_EVENT",Assert.Throws<HubException>(()=>Accept(request,role,stream,seat,session)).Message);
    [Theory]
    [InlineData("powers",7)][InlineData("roots",7)][InlineData("logs",12)][InlineData("trig",15)][InlineData("mixed",41)]
    public void Every_bounded_recipe_family(string topic,int count)
    {
        foreach(var kind in Enumerable.Range(0,count))
        {
            var req=Event(JsonSerializer.Serialize(new{type="pair",topic,kind,seeds=new[]{0,29999}}));Accept(req);Accept(req,"student","shared",1);Accept(Event(JsonSerializer.Serialize(new{type="slot",slot=topic+"-a",kind,seed=300})),"student","shared",1);
            Accept(req,"student","student/"+Member.ToString("N"),1,Room("teacher-led"));Deny(req,"student","shared",1,Room("teacher-led"));Deny(req,session:Room(version:2));
        }
        Deny(Event(JsonSerializer.Serialize(new{type="pair",topic,kind=count,seeds=new[]{0,1}})));
    }
    [Theory]
    [InlineData("""{"type":"pair","topic":"powers","kind":0,"seeds":[0,1],"tex":"untrusted"}""")]
    [InlineData("""{"type":"pair","topic":"powers","kind":0,"seeds":[0,0]}""")]
    [InlineData("""{"type":"pair","topic":"powers","kind":0,"seeds":[0,30000]}""")]
    [InlineData("""{"type":"pair","topic":"__proto__","kind":0,"seeds":[0,1]}""")]
    [InlineData("""{"type":"property","topic":"trig","index":0}""")]
    [InlineData("""{"type":"property","topic":"logs","index":4}""")]
    [InlineData("""{"type":"solution","slot":"powers-a","kind":0,"seed":0,"count":9}""")]
    [InlineData("""{"type":"solution","slot":"powers-z","kind":0,"seed":0,"count":2}""")]
    [InlineData("""{"type":"solution","slot":"powers-a","kind":0,"seed":0,"count":2,"answer":"private"}""")]
    [InlineData("""{"type":"angle","angle":90}""")]
    [InlineData("""{"type":"score","value":100}""")]
    public void Unknown_or_private_payload_is_denied(string value)=>Deny(Event(value));
    [Fact]
    public void Teacher_solution_pull_and_ink_scope()
    {
        var pull=Event("""{"type":"pull","anchor":"practice-trig","ratio":500}""");var reveal=Event("""{"type":"solution","slot":"powers-a","kind":0,"seed":0,"count":2}""");
        foreach(var req in new[]{pull,reveal}){Accept(req);Deny(req,"student","shared",1);Deny(req,"student","student/"+Member.ToString("N"),1);}
        var ink=Event("""{"epoch":0,"rev":1,"anchor":"practice-powers","color":"#b0392b","width":6,"done":false,"points":[[0,0],[1000,600]]}""","ink","swamp7:stroke:1:"+Guid.NewGuid().ToString("D"));
        Accept(ink,"student","shared",1);Deny(ink,"student","shared",2);Deny(ink,"student","shared",1,Room("teacher-led"));Accept(ink,"student","student/"+Member.ToString("N"),1,Room("teacher-led"));
    }
}
