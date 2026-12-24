using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.InteractiveLessons;
using Xunit;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class Vector2EventPolicyTests
{
    private static readonly Guid Member=Guid.Parse("aabbccdd-1111-2222-3333-444455556666");
    private static Session Room(string mode="shared",int version=1)=>new(Guid.NewGuid(),Vector2EventPolicy.MaterialId,version,mode,"group",Guid.NewGuid(),2,1);
    private static Submission Event(string value,string kind="object",string target="vector2:action")=>new(1,Guid.NewGuid(),0,"shared",kind,target,JsonSerializer.Deserialize<JsonElement>(value));
    private static void Accept(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null){ InteractiveProtocol.Validate(request); Vector2EventPolicy.Validate(session??Room(),role,Member,stream,seat,request); }
    private static void Deny(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>Assert.Equal("INVALID_EVENT",Assert.Throws<HubException>(()=>Accept(request,role,stream,seat,session)).Message);
    [Fact]
    public void Ten_views_and_sixty_exact_task_anchors()
    {
        for(var p=0;p<5;p++)for(var s=0;s<2;s++)
        {
            var view=Event(JsonSerializer.Serialize(new{type="view",prototypeIndex=p,sheet=s}));Accept(view);Accept(view,"student","shared",1);Deny(view,"student","shared",1,Room("teacher-led"));Accept(view,"student","student/"+Member.ToString("N"),1,Room("teacher-led"));Deny(view,session:Room(version:2));
            for(var t=0;t<6;t++)
            {
                var anchor=$"p{p}-s{s}-t{t}";var ink=Event(JsonSerializer.Serialize(new{epoch=0,rev=1,anchor,color="#b0392b",width=6,done=false,points=new[]{new[]{10,20}}}),"ink","vector2:stroke:1:"+Guid.NewGuid().ToString("D"));
                Accept(ink,"student","shared",1);Deny(ink,"student","shared",2);Deny(ink,"student","shared",1,Room("teacher-led"));Accept(ink,"student","student/"+Member.ToString("N"),1,Room("teacher-led"));
            }
        }
    }
    [Fact]
    public void Generic_protocol_guard_rejects_reserved_prototype_key_but_accepts_renamed_wire()
    {
        var old=Event("""{"type":"view","prototype":4,"sheet":1}""");
        Assert.Equal("INVALID_EVENT",Assert.Throws<HubException>(()=>InteractiveProtocol.Validate(old)).Message);
        var valid=Event("""{"type":"view","prototypeIndex":4,"sheet":1}""");
        Assert.True(InteractiveProtocol.Validate(valid)>0);Accept(valid);
    }
    [Theory]
    [InlineData("""{"type":"view","prototypeIndex":5,"sheet":0}""")]
    [InlineData("""{"type":"view","prototypeIndex":0,"sheet":2}""")]
    [InlineData("""{"type":"view","prototypeIndex":0,"sheet":1,"score":100}""")]
    [InlineData("""{"type":"focus","anchor":"p4-s1-t6","ratio":0}""")]
    [InlineData("""{"type":"focus","anchor":"p4-s1-t5","ratio":1001}""")]
    [InlineData("""{"type":"answer","text":"private"}""")]
    public void Unknown_or_score_payload_denied(string value)=>Deny(Event(value));
    [Fact]
    public void Focus_teacher_only_whole_sheet_ink_denied()
    {
        var focus=Event("""{"type":"focus","anchor":"p4-s1-t5","ratio":800}""");Accept(focus);Deny(focus,"student","shared",1);Deny(focus,"student","student/"+Member.ToString("N"),1);
        var id="vector2:stroke:1:"+Guid.NewGuid().ToString("D");
        foreach(var anchor in new[]{"p4-s1","p0-s0-t6","notepad"})Deny(Event(JsonSerializer.Serialize(new{epoch=0,rev=1,anchor,color="#b0392b",width=6,done=false,points=new[]{new[]{0,0}}}),"ink",id),"student","student/"+Member.ToString("N"),1);
    }
}
