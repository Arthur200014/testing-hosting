using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.InteractiveLessons;
using Xunit;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class MinecraftGuideEventPolicyTests
{
    private static readonly Guid Member=Guid.Parse("aabbccdd-1111-2222-3333-444455556666");
    private static Session Room(string mode="shared",int version=1)=>new(Guid.NewGuid(),MinecraftGuideEventPolicy.MaterialId,version,mode,"group",Guid.NewGuid(),2,1);
    private static Submission Event(string value,string kind="object",string target="minecraft-guide:action")=>new(1,Guid.NewGuid(),0,"shared",kind,target,JsonSerializer.Deserialize<JsonElement>(value));
    private static void Accept(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>MinecraftGuideEventPolicy.Validate(session??Room(),role,Member,stream,seat,request);
    private static void Deny(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>Assert.Equal("INVALID_EVENT",Assert.Throws<HubException>(()=>Accept(request,role,stream,seat,session)).Message);
    [Theory]
    [InlineData("""{"type":"set","id":0,"value":3}""")]
    [InlineData("""{"type":"set","id":42,"value":16777215}""")]
    [InlineData("""{"type":"set","id":52,"value":36}""")]
    [InlineData("""{"type":"set","id":122,"value":7}""")]
    [InlineData("""{"type":"set","id":160,"value":-1}""")]
    [InlineData("""{"type":"set","id":187,"value":2}""")]
    [InlineData("""{"type":"pulse","id":0}""")]
    [InlineData("""{"type":"pulse","id":1}""")]
    [InlineData("""{"type":"pull","anchor":"pad-p1","y":1000,"viewportY":0}""")]
    [InlineData("""{"type":"clearBoard"}""")]
    public void Valid_finite_controls(string value)=>Accept(Event(value));
    [Theory]
    [InlineData("""{"type":"set","id":-1,"value":0}""")]
    [InlineData("""{"type":"set","id":188,"value":0}""")]
    [InlineData("""{"type":"set","id":52,"value":37}""")]
    [InlineData("""{"type":"set","id":52,"value":1.0}""")]
    [InlineData("""{"type":"set","id":52,"value":1e0}""")]
    [InlineData("""{"type":"set","id":52,"value":1e-90000}""")]
    [InlineData("""{"type":"set","id":52,"value":0,"value":1}""")]
    [InlineData("""{"type":"set","id":52,"value":0,"selector":"#anything"}""")]
    [InlineData("""{"type":"set","id":52,"value":"1"}""")]
    [InlineData("""{"type":"set","id":42,"value":16777216}""")]
    [InlineData("""{"type":"set","id":160,"value":-2}""")]
    [InlineData("""{"type":"pulse","id":2}""")]
    [InlineData("""{"type":"pull","anchor":"other","y":0,"viewportY":0}""")]
    [InlineData("""{"type":"pull","anchor":"start","y":1001,"viewportY":0}""")]
    [InlineData("""{"type":"clearBoard","score":100}""")]
    [InlineData("""{"type":"submit","score":100}""")]
    public void Other_wire_data_rejected(string value)=>Deny(Event(value));
    [Fact]
    public void Scope_roles_clear_and_anchored_ink()
    {
        var personal="student/"+Member.ToString("N");
        var set=Event("""{"type":"set","id":52,"value":36}""");
        Accept(set,"student","shared",1);Accept(set,"student",personal,1,Room("teacher-led"));
        Deny(set,"student","shared",1,Room("teacher-led"));Deny(set,"student","student/wrong",1);Deny(set,"student",personal,3);
        Deny(set,session:Room(version:2));Deny(set with {Kind="answer"});Deny(set with {Target="arbitrary:firebase:path"});
        var pull=Event("""{"type":"pull","anchor":"p1","y":0,"viewportY":22}""");
        Deny(pull,"student","shared",1);Deny(pull,"student",personal,1);Accept(pull);
        var clear=Event("""{"type":"clearBoard"}""");Deny(clear,"student","shared",1);Accept(clear,"student",personal,1);
        var own=Event("""{"epoch":0,"rev":1,"anchor":"pad-p1","color":"#b0392b","width":6,"done":false,"points":[[0,0],[1000,600]]}""","ink","minecraft-guide:stroke:1:"+Guid.NewGuid().ToString("D"));
        Accept(own,"student","shared",1);Accept(own,"student",personal,1,Room("teacher-led"));
        Deny(own,"student","shared",1,Room("teacher-led"));Deny(own,"student","shared",2);Deny(own);
        Accept(own with {Value=JsonSerializer.Deserialize<JsonElement>("""{"epoch":0,"rev":2,"deleted":true}""")});
        Deny(own with {Value=JsonSerializer.Deserialize<JsonElement>("""{"epoch":0,"rev":1,"anchor":"unknown","color":"#b0392b","width":6,"done":false,"points":[[0,0]]}""")},"student","shared",1);
    }
}
