using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.InteractiveLessons;
using Xunit;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class Finance16EventPolicyTests
{
    private static readonly Guid Member=Guid.Parse("aabbccdd-1111-2222-3333-444455556666");
    private static Session Room(string mode="shared",int version=1)=>new(Guid.NewGuid(),Finance16EventPolicy.MaterialId,version,mode,"group",Guid.NewGuid(),2,1);
    private static Submission Event(string value,string kind="object",string target="finance16:action")=>new(1,Guid.NewGuid(),0,"shared",kind,target,JsonSerializer.Deserialize<JsonElement>(value));
    private static void Accept(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null){InteractiveProtocol.Validate(request);Finance16EventPolicy.Validate(session??Room(),role,Member,stream,seat,request);}
    private static void Deny(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>Assert.Equal("INVALID_EVENT",Assert.Throws<HubException>(()=>Accept(request,role,stream,seat,session)).Message);
    [Fact]
    public void Twelve_views_and_seventy_two_task_anchors_pass_exact_generic_and_material_policies()
    {
        for(var s=0;s<12;s++)
        {
            var view=Event(JsonSerializer.Serialize(new{type="view",sheet=s}));Accept(view);Accept(view,"student","shared",1);Deny(view,"student","shared",1,Room("teacher-led"));Accept(view,"student","student/"+Member.ToString("N"),1,Room("teacher-led"));Deny(view,session:Room(version:2));
            for(var t=0;t<6;t++)
            {
                var anchor=$"s{s}-t{t}";var ink=Event(JsonSerializer.Serialize(new{epoch=0,rev=1,anchor,color="#b0392b",width=6,done=false,points=new[]{new[]{10,20}}}),"ink","finance16:stroke:1:"+Guid.NewGuid().ToString("D"));
                Accept(ink,"student","shared",1);Deny(ink,"student","shared",2);Deny(ink,"student","shared",1,Room("teacher-led"));Accept(ink,"student","student/"+Member.ToString("N"),1,Room("teacher-led"));
            }
        }
    }
    [Theory]
    [InlineData("""{"type":"view","sheet":12}""")]
    [InlineData("""{"type":"view","sheet":-1}""")]
    [InlineData("""{"type":"view","sheet":1,"prototype":4}""")]
    [InlineData("""{"type":"view","sheet":1,"score":100}""")]
    [InlineData("""{"type":"focus","anchor":"s11-t6","ratio":0}""")]
    [InlineData("""{"type":"focus","anchor":"s11-t5","ratio":1001}""")]
    [InlineData("""{"type":"solution","html":"private"}""")]
    public void Unknown_local_solution_or_score_payload_denied(string value)=>Deny(Event(value));
    [Fact]
    public void Focus_teacher_only_whole_sheet_ink_denied()
    {
        var focus=Event("""{"type":"focus","anchor":"s11-t5","ratio":800}""");Accept(focus);Deny(focus,"student","shared",1);Deny(focus,"student","student/"+Member.ToString("N"),1);
        var id="finance16:stroke:1:"+Guid.NewGuid().ToString("D");
        foreach(var anchor in new[]{"s11","s0-t6","solutionModal"})Deny(Event(JsonSerializer.Serialize(new{epoch=0,rev=1,anchor,color="#b0392b",width=6,done=false,points=new[]{new[]{0,0}}}),"ink",id),"student","student/"+Member.ToString("N"),1);
    }
}
