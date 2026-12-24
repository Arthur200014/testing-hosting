using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.InteractiveLessons;
using Xunit;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class LogTheoryEventPolicyTests
{
    private static readonly Guid Member=Guid.Parse("aabbccdd-1111-2222-3333-444455556666");
    private static Session Room(string mode="shared",int version=1)=>new(Guid.NewGuid(),LogTheoryEventPolicy.MaterialId,version,mode,"group",Guid.NewGuid(),2,1);
    private static Submission Event(string value,string kind="object",string target="log-theory:action")=>new(1,Guid.NewGuid(),0,"shared",kind,target,JsonSerializer.Deserialize<JsonElement>(value));
    private static void Accept(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>LogTheoryEventPolicy.Validate(session??Room(),role,Member,stream,seat,request);
    private static void Deny(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>Assert.Equal("INVALID_EVENT",Assert.Throws<HubException>(()=>Accept(request,role,stream,seat,session)).Message);
    [Theory]
    [InlineData("""{"type":"patch","patch":{"s1":{"a":5,"n":3},"done":["s1"]}}""")]
    [InlineData("""{"type":"patch","patch":{"s2":{"n":5,"touched":3}}}""")]
    [InlineData("""{"type":"patch","patch":{"s3":{"A":3,"B":1,"OP":"−"}}}""")]
    [InlineData("""{"type":"patch","patch":{"s3":{"A":null,"B":null,"OP":null}}}""")]
    [InlineData("""{"type":"patch","patch":{"s4":{"k":4}}}""")]
    [InlineData("""{"type":"patch","patch":{"s5":{"a":64}}}""")]
    [InlineData("""{"type":"patch","patch":{"s6":{"order":["2-5","7-9","3-2","5-7"],"placed":[[3,2],[2,5]]}}}""")]
    [InlineData("""{"type":"patch","patch":{"s7":{"solved":[0,3],"hintKind":"correct","question":3,"tip":null,"reset":false}}}""")]
    [InlineData("""{"type":"patch","patch":{"s7":{"solved":[0],"hintKind":"error","question":3,"tip":3,"reset":false}}}""")]
    [InlineData("""{"type":"patch","patch":{"s7":{"solved":[],"hintKind":"idle","question":null,"tip":null,"reset":true}}}""")]
    public void Valid_finite_station_records(string value)=>Accept(Event(value));
    [Theory]
    [InlineData("""{"type":"patch","patch":{"s1":{"a":5,"n":11}}}""")]
    [InlineData("""{"type":"patch","patch":{"s1":{"a":1,"n":0}}}""")]
    [InlineData("""{"type":"patch","patch":{"s1":{"a":5,"n":1e-90000}}}""")]
    [InlineData("""{"type":"patch","patch":{"done":["s8"]}}""")]
    [InlineData("""{"type":"patch","patch":{"done":["s1","s1"]}}""")]
    [InlineData("""{"type":"patch","patch":{"s3":{"A":3,"B":1,"OP":"<script>"}}}""")]
    [InlineData("""{"type":"patch","patch":{"s6":{"order":["2-5","7-9","3-2","5-7"],"placed":[[2,5]]}}}""")]
    [InlineData("""{"type":"patch","patch":{"s6":{"order":["2-5","2-5","3-2","5-7"],"placed":[]}}}""")]
    [InlineData("""{"type":"patch","patch":{"s7":{"solved":[0,0],"hintKind":"correct","question":0,"tip":null,"reset":false}}}""")]
    [InlineData("""{"type":"patch","patch":{"s7":{"solved":[0],"hintKind":"complete","question":null,"tip":null,"reset":false}}}""")]
    [InlineData("""{"type":"patch","patch":{"s7":{"solved":[0],"hintKind":"error","question":0,"tip":0,"reset":false}}}""")]
    [InlineData("""{"type":"patch","patch":{"s7":{"solved":[0],"hintKind":"<img>","question":0,"tip":null,"reset":false}}}""")]
    [InlineData("""{"type":"patch","patch":{"s7":{"solved":[0],"hintKind":"correct","question":0,"tip":null,"reset":false,"hint":"private"}}}""")]
    [InlineData("""{"type":"patch","patch":{"score":100}}""")]
    [InlineData("""{"type":"patch","patch":{"s2":{"n":1,"touched":4}}}""")]
    [InlineData("""{"type":"patch","patch":{"participants":{}}}""")]
    public void Other_wire_data_rejected(string value)=>Deny(Event(value));
    [Fact]
    public void Anchored_ink_role_and_stream_scope()
    {
        var own=Event("""{"epoch":0,"rev":1,"anchor":"s7","color":"#b0392b","width":6,"done":false,"points":[[0,0],[1000,600]]}""","ink","log-theory:stroke:1:"+Guid.NewGuid().ToString("D"));
        var personal="student/"+Member.ToString("N");Accept(own,"student","shared",1);Accept(own,"student",personal,1,Room("teacher-led"));
        Deny(own,"student","shared",1,Room("teacher-led"));Deny(own,"student","shared",2);Deny(own,"teacher","shared",0);
        Deny(own with {Value=JsonSerializer.Deserialize<JsonElement>("""{"epoch":0,"rev":1,"anchor":"private-notebook","color":"#b0392b","width":6,"done":false,"points":[[0,0]]}""")},"student","shared",1);
        Accept(own with {Value=JsonSerializer.Deserialize<JsonElement>("""{"epoch":0,"rev":2,"deleted":true}""")},"teacher","shared",0);
        Deny(Event("""{"type":"clearBoard"}"""),"student","shared",1);Accept(Event("""{"type":"clearBoard"}"""),"student",personal,1);
        Deny(Event("""{"type":"patch","patch":{"done":[]}}"""),session:Room(version:2));
        Deny(Event("""{"type":"patch","patch":{"done":[]}}""",target:"arbitrary:firebase:path"));
    }
}
