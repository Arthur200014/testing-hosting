using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.InteractiveLessons;
using Xunit;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class EquationsGuideEventPolicyTests
{
    private static readonly Guid Member=Guid.Parse("aabbccdd-1111-2222-3333-444455556666");
    private static Session Room(string mode="shared",int version=1)=>new(Guid.NewGuid(),EquationsGuideEventPolicy.MaterialId,version,mode,"group",Guid.NewGuid(),2,1);
    private static Submission Raw(string value,string kind="object",string target="equations-guide:action")=>new(1,Guid.NewGuid(),0,"shared",kind,target,JsonSerializer.Deserialize<JsonElement>(value));
    private static void Accept(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>EquationsGuideEventPolicy.Validate(session??Room(),role,Member,stream,seat,request);
    private static void Deny(Submission request,string role="teacher",string stream="shared",int seat=0,Session? session=null)=>Assert.Equal("INVALID_EVENT",Assert.Throws<HubException>(()=>Accept(request,role,stream,seat,session)).Message);
    [Theory]
    [InlineData("{\"angleRange\":135}",true)] [InlineData("{\"angleRange\":136}",false)] [InlineData("{\"angleRange\":1e2}",false)]
    [InlineData("{\"angleRange\":135,\"angleRange\":30}",false)] [InlineData("{\"tabs\":{\"reduction\":\"three\"}}",true)]
    [InlineData("{\"tips\":{\"p9\":true}}",true)] [InlineData("{\"details\":{\"faq:35\":true,\"base:2\":false}}",true)] [InlineData("{\"details\":{\"faq:36\":true}}",false)]
    [InlineData("{\"faqFilter\":\"score\"}",true)] [InlineData("{\"score\":100}",false)] [InlineData("{\"circleOverlayOpen\":true}",true)] [InlineData("{}",false)]
    public void Strict_typed_patch(string patch,bool valid){var request=Raw("{\"type\":\"patch\",\"patch\":"+patch+"}");if(valid)Accept(request);else Deny(request);}
    [Fact]
    public void Exact_authored_slots_and_steps_and_seed()
    {
        var c=Raw("""{"type":"patch","patch":{"practice":{"p7":{"seed":null,"cards":[{"index":0,"open":false,"shown":0},{"index":4,"open":true,"shown":6},{"index":5,"open":true,"shown":5}]}}}}""");Accept(c);
        var text=c.Value.GetRawText();Deny(Raw(text.Replace("\"shown\":6","\"shown\":7")));Deny(Raw(text.Replace("\"index\":4","\"index\":3")));Deny(Raw(text.Replace("\"shown\":0","\"shown\":1")));Deny(Raw(text.Replace("\"seed\":null","\"seed\":1")));
        var b=Raw("""{"type":"patch","patch":{"practice":{"skill-b-generator":{"seed":2147483646,"cards":[{"index":0,"open":true,"shown":3}]}}}}""");Accept(b);Deny(Raw(b.Value.GetRawText().Replace("2147483646","2147483647")));Deny(Raw(b.Value.GetRawText().Replace("2147483646","0")));
    }
    [Fact]
    public void Private_shared_roles_stroke_and_teacher_pull()
    {
        var personal="student/"+Member.ToString("N");var patch=Raw("""{"type":"patch","patch":{"angleRange":90}}""");Accept(patch,"student","shared",1);Deny(patch,"student","shared",1,Room("teacher-led"));Accept(patch,"student",personal,1,Room("teacher-led"));Deny(patch,"student","student/"+Guid.NewGuid().ToString("N"),1);
        var pull=Raw("""{"type":"scroll","sectionId":"p9","sectionRatio":10,"pageRatio":800}""");Accept(pull);Deny(pull,"student","shared",1);Deny(pull,"student",personal,1);Deny(Raw(pull.Value.GetRawText().Replace("p9","unknown")));
        var own=Raw("""{"epoch":1,"rev":1,"anchor":"page-document","color":"#fdc651","width":6,"done":false,"points":[[0,262144],[1000,11020]]}""","ink","equations-guide:stroke:1:"+Guid.NewGuid().ToString("D"));Accept(own,"student","shared",1);Deny(own,"student","shared",2);Deny(own,"teacher","shared",0);Deny(own with {Value=JsonSerializer.Deserialize<JsonElement>(own.Value.GetRawText().Replace("262144","262145"))},"student","shared",1);
        Accept(own with {Value=JsonSerializer.Deserialize<JsonElement>("""{"epoch":1,"rev":2,"deleted":true}""")});
        Deny(Raw("""{"type":"clearBoard"}"""),"student","shared",1);Accept(Raw("""{"type":"clearBoard"}"""),"student",personal,1);Deny(patch,session:Room(version:2));
    }
}
