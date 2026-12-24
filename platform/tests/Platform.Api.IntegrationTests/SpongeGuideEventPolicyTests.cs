using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.InteractiveLessons;
using Xunit;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class SpongeGuideEventPolicyTests
{
    private static readonly Guid Member=Guid.Parse("aabbccdd-1111-2222-3333-444455556666");
    private static Session Room(string mode="shared",int version=1)=>new(Guid.NewGuid(),SpongeGuideEventPolicy.MaterialId,version,mode,"group",Guid.NewGuid());
    private static Submission Event(object value,string kind="object",string target="sponge-guide:action")=>new(1,Guid.NewGuid(),0,"shared",kind,target,JsonSerializer.SerializeToElement(value));
    private static object Ink(string anchor)=>new{epoch=0,rev=1,anchor,color="#e53935",width=6,done=false,points=new[]{new[]{10,20},new[]{30,40}}};
    private static void Accept(Submission request,string role="teacher",string stream="shared",int seat=0,int roster=8,Session? session=null){InteractiveProtocol.Validate(request);SpongeGuideEventPolicy.Validate(session??Room(),role,Member,stream,seat,roster,request);}
    private static void Deny(Submission request,string role="teacher",string stream="shared",int seat=0,int roster=8,Session? session=null)=>Assert.Equal("INVALID_EVENT",Assert.Throws<HubException>(()=>Accept(request,role,stream,seat,roster,session)).Message);
    [Fact]
    public void Every_seat_and_anchor_is_exactly_bounded_and_no_peer_can_forge_owner()
    {
        string[] topics=["algo","stepen","korni","pokaz","log","kvadrat","parabola","drobi","edinicy","errors"];
        string[] anchors=["hero","tail",..topics,..topics[1..^1].Select(s=>"practice-"+s),..topics[1..^1].Select(s=>"pad-"+s)];
        Assert.Equal(28,anchors.Length);
        foreach(var anchor in anchors)
        {
            Accept(Event(new{anchor,x=0,y=1000,rev=1},"object","sponge-guide:cursor"));
            for(var seat=1;seat<=8;seat++)
            {
                var target=$"sponge-guide:stroke:{seat}:{Guid.NewGuid():D}";
                var req=Event(Ink(anchor),"ink",target);Accept(req,"student","shared",seat);
                Accept(req,"student","student/"+Member.ToString("N"),seat,session:Room("teacher-led"));
                Deny(req,"student","shared",seat,session:Room("teacher-led"));Deny(req,"student","shared",seat%8+1);
                Deny(req,"teacher");Accept(Event(new{epoch=0,rev=2,deleted=true},"ink",target));
                if(seat>1)Deny(Event(new{epoch=0,rev=2,deleted=true},"ink",target),roster:seat-1);
            }
        }
        Deny(Event(Ink("algo"),"ink",$"sponge-guide:stroke:9:{Guid.NewGuid():D}"),"student","shared",9);
        Deny(Event(Ink("algo"),"ink",$"sponge-guide:stroke:8:{Guid.NewGuid():D}"),"student","shared",8,7);
        Deny(Event(Ink("global-document"),"ink",$"sponge-guide:stroke:0:{Guid.NewGuid():D}"));
        Deny(Event(Ink("musicBtn"),"ink",$"sponge-guide:stroke:0:{Guid.NewGuid():D}"));
        Deny(Event(Ink("algo"),"ink",$"sponge-guide:stroke:0:{Guid.NewGuid():D}"),session:Room(version:2));
    }
    [Fact]
    public void Only_teacher_can_clear_shared_and_student_can_clear_own_private()
    {
        var clear=Event(new{type="clearBoard"});Accept(clear);Deny(clear,"student","shared",8);
        Accept(clear,"student","student/"+Member.ToString("N"),8,session:Room("personal"));
        Deny(clear,"student","student/"+Guid.NewGuid().ToString("N"),8);
        Deny(Event(new{type="clearBoard",score=100}));Deny(Event(new{type="sync-ui",id="algo",value="private"}));
        Deny(Event(new{type="view",id="algo"}));Deny(Event(new{anchor="algo",x=1,y=4,rev=2},"object","sponge-guide:cursor"),"student","shared",1);
    }
}
