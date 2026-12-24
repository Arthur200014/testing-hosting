using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.InteractiveLessons;
using Xunit;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class MudTrigEventPolicyTests
{
    private static readonly Guid Member=Guid.Parse("aabbccdd-1111-2222-3333-444455556666");
    private static Session Room(string mode="shared",int version=1)=>new(Guid.NewGuid(),MudTrigEventPolicy.MaterialId,version,mode,"group",Guid.NewGuid(),2,1);
    private static Submission Event(string value,string kind="object",string target="mud-trig:action")=>new(1,Guid.NewGuid(),0,"shared",kind,target,JsonSerializer.Deserialize<JsonElement>(value));
    private static void Accept(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>MudTrigEventPolicy.Validate(session??Room(),role,Member,stream,seat,request);
    private static void Deny(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>Assert.Equal("INVALID_EVENT",Assert.Throws<HubException>(()=>Accept(request,role,stream,seat,session)).Message);
    [Theory]
    [InlineData("""{"type":"patch","patch":{"journeyStarted":true}}""")]
    [InlineData("""{"type":"patch","patch":{"s1":{"angle":-315}}}""")]
    [InlineData("""{"type":"patch","patch":{"s2":{"step":3},"done":[1,2]}}""")]
    [InlineData("""{"type":"patch","patch":{"s3":{"active":4,"visited":[3,4,1]}}}""")]
    [InlineData("""{"type":"patch","patch":{"s4":{"gate":"odd","touched":true}}}""")]
    [InlineData("""{"type":"patch","patch":{"exam":{"started":true,"questionIndex":19,"currentStep":4,"questionClean":false,"finished":false}}}""")]
    [InlineData("""{"type":"patch","patch":{"exam":{"started":false,"questionIndex":19,"currentStep":4,"questionClean":true,"finished":true}}}""")]
    public void Valid_finite_station_records(string value)=>Accept(Event(value));
    [Theory]
    [InlineData("""{"type":"patch","patch":{"s1":{"angle":721}}}""")]
    [InlineData("""{"type":"patch","patch":{"s1":{"angle":46}}}""")]
    [InlineData("""{"type":"patch","patch":{"s1":{"angle":1e-90000}}}""")]
    [InlineData("""{"type":"patch","patch":{"s1":{"angle":15,"angle":30}}}""")]
    [InlineData("""{"type":"patch","patch":{"done":[1,1]}}""")]
    [InlineData("""{"type":"patch","patch":{"s3":{"active":3,"visited":[1,2]}}}""")]
    [InlineData("""{"type":"patch","patch":{"s4":{"gate":"<svg/>","touched":true}}}""")]
    [InlineData("""{"type":"patch","patch":{"exam":{"started":true,"questionIndex":0,"currentStep":0,"questionClean":true,"finished":true}}}""")]
    [InlineData("""{"type":"patch","patch":{"score":100}}""")]
    [InlineData("""{"type":"patch","patch":{"participants":{"foreign":"user"}}}""")]
    [InlineData("""{"type":"patch","patch":{"__proto__":{"x":1}}}""")]
    [InlineData("""{"type":"patch","patch":{"journeyStarted":true,"done":[],"s1":{"angle":30}}}""")]
    public void Other_wire_data_rejected(string value)=>Deny(Event(value));
    [Fact]
    public void Role_stream_and_anchor_scope()
    {
        var own=Event("""{"epoch":0,"rev":1,"anchor":"station4","color":"#b0392b","width":6,"done":false,"points":[[0,0],[1000,600]]}""","ink","mud-trig:stroke:1:"+Guid.NewGuid().ToString("D"));
        var personal="student/"+Member.ToString("N");
        Accept(own,"student","shared",1);
        Accept(own,"student",personal,1,Room("teacher-led"));
        Deny(own,"student","shared",1,Room("teacher-led"));Deny(own,"student","shared",2);Deny(own,"teacher","shared",0);
        Deny(own,"student","student/"+Guid.NewGuid().ToString("N"),1);
        Deny(own with {Value=JsonSerializer.Deserialize<JsonElement>("""{"epoch":0,"rev":1,"anchor":"private-notebook","color":"#b0392b","width":6,"done":false,"points":[[0,0]]}""")},"student","shared",1);
        Accept(own with {Value=JsonSerializer.Deserialize<JsonElement>("""{"epoch":0,"rev":2,"deleted":true}""")},"teacher","shared",0);
        var cursor=Event("""{"anchor":"hero","x":10,"y":500,"rev":1000}""","object","mud-trig:cursor");Accept(cursor);Deny(cursor,"student","shared",1);Deny(cursor,session:Room("personal"));
        Deny(Event("""{"type":"clearBoard"}"""),"student","shared",1);Accept(Event("""{"type":"clearBoard"}"""),"student",personal,1);
        Deny(Event("""{"type":"patch","patch":{"done":[]}}"""),session:Room(version:2));
        Deny(Event("""{"type":"patch","patch":{"done":[]}}""",target:"arbitrary:firebase:path"));
    }
}
