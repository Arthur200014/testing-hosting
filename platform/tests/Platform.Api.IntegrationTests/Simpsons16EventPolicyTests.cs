using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.InteractiveLessons;
using Xunit;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class Simpsons16EventPolicyTests
{
    private static readonly Guid Member=Guid.Parse("aabbccdd-1111-2222-3333-444455556666");
    private static Session Room(string mode="shared",int version=1)=>new(Guid.NewGuid(),Simpsons16EventPolicy.MaterialId,version,mode,"group",Guid.NewGuid(),2,1);
    private static Submission Event(string value,string kind="object",string target="simpsons16:action")=>new(1,Guid.NewGuid(),0,"shared",kind,target,JsonSerializer.Deserialize<JsonElement>(value));
    private static void Accept(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null){InteractiveProtocol.Validate(request);Simpsons16EventPolicy.Validate(session??Room(),role,Member,stream,seat,request);}
    private static void Deny(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>Assert.Equal("INVALID_EVENT",Assert.Throws<HubException>(()=>Accept(request,role,stream,seat,session)).Message);
    [Fact]
    public void Exact_generic_and_material_match_on_all_integer_bounds_and_roles()
    {
        var fields=new (string,long,long)[]{("pBase",0,1_000_000_000_000),("pRate",0,1_000_000),("a1",-1_000_000_000,1_000_000_000),("d",-1_000_000_000,1_000_000_000),("n",1000,100000),("sysRealX",-1_000_000,1_000_000),("sysRealY",-1_000_000,1_000_000),("sysA",-100000,100000),("sysB",-100000,100000)};
        foreach(var (field,min,max) in fields){Submission Change(long units)=>Event(JsonSerializer.Serialize(new{type="number",field,units}));foreach(var v in new[]{min,max}){var evt=Change(v);Accept(evt);Accept(evt,"student","shared",1);Deny(evt,"student","shared",1,Room("teacher-led"));Accept(evt,"student","student/"+Member.ToString("N"),1,Room("teacher-led"));Deny(evt,session:Room(version:2));}Deny(Change(min-1));Deny(Change(max+1));}
    }
    [Theory]
    [InlineData("""{"type":"number","field":"n","units":1001}""")]
    [InlineData("""{"type":"number","field":"pBase","units":1.25}""")]
    [InlineData("""{"type":"number","field":"pBase","units":1e3}""")]
    [InlineData("""{"type":"number","field":"pBase","units":"1000"}""")]
    [InlineData("""{"type":"number","field":"pBase","units":1,"answer":"private"}""")]
    [InlineData("""{"type":"mode","mode":"inc","score":100}""")]
    [InlineData("""{"type":"mode","mode":"wrong"}""")]
    [InlineData("""{"type":"focus","anchor":"skill-system","ratio":1001}""")]
    [InlineData("""{"type":"answer","text":"private"}""")]
    [InlineData("""{"type":"number","field":"pBase","units":1000,"prototype":4}""")]
    public void Local_answer_score_identity_and_noncanonical_numeric_payload_denied(string value)=>Deny(Event(value));
    [Fact]
    public void Focus_teacher_only_and_bounded_anchors()
    {
        var focus=Event("""{"type":"focus","anchor":"skill-percent","ratio":800}""");Accept(focus);Deny(focus,"student","shared",1);Deny(focus,"student","student/"+Member.ToString("N"),1);
        Accept(Event("""{"type":"mode","mode":"inc"}"""));Accept(Event("""{"type":"mode","mode":"dec"}"""));
        var id="simpsons16:stroke:1:"+Guid.NewGuid().ToString("D");
        Submission Ink(string anchor)=>Event(JsonSerializer.Serialize(new{epoch=0,rev=1,anchor,color="#b0392b",width=6,done=false,points=new[]{new[]{0,0}}}),"ink",id);
        Accept(Ink("dep3-practice"),"student","shared",1);Deny(Ink("dep3-practice"),"student","shared",2);Accept(Ink("skill-system"),"student","student/"+Member.ToString("N"),1,Room("teacher-led"));Deny(Ink("choicePortal"),"student","shared",1);Deny(Ink("collabRoot"),"student","shared",1);
    }
}
