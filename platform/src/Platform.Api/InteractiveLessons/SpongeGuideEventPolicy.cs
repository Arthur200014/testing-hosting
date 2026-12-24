using System.Text.Json;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;
using static TestingHosting.Platform.InteractiveLessons.BoundedAnchoredGuideEventPolicy;
namespace TestingHosting.Platform.InteractiveLessons;
internal static class SpongeGuideEventPolicy
{
    internal const string MaterialId="ege9-spongebob-guide-current-v1";
    private static readonly string[] Topics=["algo","stepen","korni","pokaz","log","kvadrat","parabola","drobi","edinicy","errors"];
    private static readonly string[] Anchors=["hero","tail",..Topics,..Topics[1..^1].Select(s=>"practice-"+s),..Topics[1..^1].Select(s=>"pad-"+s)];
    private static bool Action(JsonElement v)=>Shape(v,"type")&&ReadString(v.GetProperty("type"))=="clearBoard";
    internal static void Validate(Session session,string role,Guid member,string stream,int seat,int rosterCount,Submission request)
    {
        BoundedAnchoredGuideEventPolicy.Validate(session,role,member,stream,seat,request,MaterialId,"sponge-guide",Anchors,Action,maxSeat:rosterCount);
    }
}
