using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.InteractiveLessons;
using Xunit;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class Derivative12EventPolicyTests
{
    private static readonly Guid Member=Guid.Parse("aabbccdd-1111-2222-3333-444455556666");
    private static Session Room(string mode="shared",int version=1)=>new(Guid.NewGuid(),Derivative12EventPolicy.MaterialId,version,mode,"group",Guid.NewGuid(),2,1);
    private static Submission Event(string value,string kind="object",string target="derivative12:action")=>new(1,Guid.NewGuid(),0,"shared",kind,target,JsonSerializer.Deserialize<JsonElement>(value));
    private static void Accept(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>Derivative12EventPolicy.Validate(session??Room(),role,Member,stream,seat,request);
    private static void Deny(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>Assert.Equal("INVALID_EVENT",Assert.Throws<HubException>(()=>Accept(request,role,stream,seat,session)).Message);
    [Fact]
    public void Every_bounded_step_and_card_shared_or_personal()
    {
        var all=Enumerable.Range(1,7).SelectMany(i=>Enumerable.Range(0,4).Select(n=>Event(JsonSerializer.Serialize(new{type="step",proto=$"proto{i}",step=n}))))
            .Concat(Enumerable.Range(0,16).Select(i=>Event(JsonSerializer.Serialize(new{type="flip",index=i,open=true}))));
        foreach(var req in all){Accept(req);Accept(req,"student","shared",1);Accept(req,"student","student/"+Member.ToString("N"),1,Room("teacher-led"));Deny(req,"student","shared",1,Room("teacher-led"));Deny(req,session:Room(version:2));}
    }
    [Theory]
    [InlineData("""{"type":"step","proto":"proto8","step":0}""")]
    [InlineData("""{"type":"step","proto":"proto1","step":4}""")]
    [InlineData("""{"type":"flip","index":16,"open":true}""")]
    [InlineData("""{"type":"flip","index":1,"open":"true"}""")]
    [InlineData("""{"type":"focus","anchor":"notes","ratio":0}""")]
    [InlineData("""{"type":"focus","anchor":"pad","ratio":0}""")]
    [InlineData("""{"type":"note","text":"private"}""")]
    [InlineData("""{"type":"step","proto":"proto1","step":1,"text":"private"}""")]
    public void Reject_unknown_or_private_payload(string value)=>Deny(Event(value));
    [Fact]
    public void Private_notebook_canvas_is_never_an_anchor_and_teacher_focus_only()
    {
        var focus=Event("""{"type":"focus","anchor":"proto4","ratio":800}""");Accept(focus);Deny(focus,"student","shared",1);Deny(focus,"student","student/"+Member.ToString("N"),1);
        var id="derivative12:stroke:1:"+Guid.NewGuid().ToString("D");
        foreach(var anchor in new[]{"p2protos","proto1","p3"})Accept(Event(JsonSerializer.Serialize(new{epoch=0,rev=1,anchor,color="#b0392b",width=6,done=false,points=new[]{new[]{0,0}}}),"ink",id),"student","shared",1);
        foreach(var anchor in new[]{"notes","pad","notepad"})Deny(Event(JsonSerializer.Serialize(new{epoch=0,rev=1,anchor,color="#b0392b",width=6,done=false,points=new[]{new[]{0,0}}}),"ink",id),"student","student/"+Member.ToString("N"),1);
    }
}
