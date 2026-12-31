using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.Studio;
using Xunit;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioDrawingTests
{
    private static readonly Guid Actor = Guid.Parse("aabbccdd-1111-2222-3333-444455556666");
    private static readonly Guid Other = Guid.Parse("aabbccdd-1111-2222-3333-444455557777");
    private const string Source = """
        {"schemaVersion":1,"title":"Studio","pages":[{"id":"page","blocks":[
        {"id":"canvas","type":"drawing","version":1,"config":{"label":"Чертёж","prompt":"Постройте треугольник","grid":true}},
        {"id":"question","type":"numeric-question","version":1,"config":{"prompt":"Число вершин"},"rubric":{"correctAnswer":3,"tolerance":0}}]}]}
        """;

    private static Submission Ink(string raw,string? target=null) =>
        new(1,Guid.NewGuid(),0,"shared","ink",target??"studio:ink:canvas:"+Actor.ToString("N"),
            JsonSerializer.Deserialize<JsonElement>(raw));
    private static JsonElement Doc => JsonSerializer.Deserialize<JsonElement>(Source);
    private static void Accept(string role,string stream,string mode,Submission submission) =>
        StudioInteractiveEventPolicy.ValidateDocument(Doc,mode,role,Actor,stream,submission);
    private static void Reject(string role,string stream,string mode,Submission submission) =>
        Assert.Equal("INVALID_EVENT",Assert.Throws<HubException>(()=>Accept(role,stream,mode,submission)).Message);

    [Fact]
    public void Author_shape_has_no_mutable_ink_and_student_view_has_no_grade()
    {
        Assert.Empty(StudioDocument.Validate(Doc));
        var student=StudioDeliveryDocument.StudentView(Doc);
        var config=student.GetProperty("pages")[0].GetProperty("blocks")[0].GetProperty("config");
        Assert.Equal(new[]{"grid","label","prompt"},config.EnumerateObject().Select(p=>p.Name).OrderBy(n=>n,StringComparer.Ordinal));
        var invalid=JsonSerializer.Deserialize<JsonElement>(Source.Replace("\"grid\":true","\"grid\":true,\"strokes\":[]"));
        Assert.Equal("unexpected_field",Assert.Single(StudioDocument.Validate(invalid)).Code);
        var tooMany=JsonSerializer.SerializeToElement(new{schemaVersion=1,title="Test",pages=new[]{new{id="p",
            blocks=Enumerable.Range(1,5).Select(i=>new{id="draw"+i,type="drawing",version=1,config=new{label="Label",prompt="Prompt",grid=true}})}}});
        Assert.Equal("limit",Assert.Single(StudioDocument.Validate(tooMany)).Code);
        Assert.False(StudioDeliveryDocument.TryNormalize(Doc,[new("canvas",JsonSerializer.Deserialize<JsonElement>("3"))],true,out _,out _));
    }

    [Fact]
    public void Only_authenticated_actor_and_pinned_drawing_block_may_write_allowed_stream()
    {
        var s=Ink("""{"strokes":[[[0,0],[1000,600]]]}""");
        Accept("teacher","shared","teacher-led",s);
        Accept("student","shared","shared",s);
        Accept("student","student/"+Actor.ToString("N"),"teacher-led",s);
        Reject("student","shared","teacher-led",s);
        Reject("teacher","student/"+Actor.ToString("N"),"shared",s);
        Reject("student","student/"+Other.ToString("N"),"shared",s);
        Reject("student","shared","shared",s with {Target="studio:ink:canvas:"+Other.ToString("N")});
        Reject("teacher","shared","shared",s with {Target="studio:ink:question:"+Actor.ToString("N")});
        Reject("teacher","shared","shared",s with {Target="studio:ink:absent:"+Actor.ToString("N")});
        Reject("teacher","shared","shared",s with {Target=s.Target+":extra"});
        // An empty snapshot clears only this actor's ink.
        Accept("teacher","shared","teacher-led",Ink("""{"strokes":[]}"""));
        Assert.True(Validate(s)>0);
    }

    [Fact]
    public void OverlayUsesOnlyPinnedBlockOrGameSceneAndOwnActor()
    {
        var ink=Ink("""{"strokes":[[[0,0],[1000,600]]]}""","studio:annotation:p0.b1:"+Actor.ToString("N"));
        Accept("teacher","shared","teacher-led",ink); // numeric prompt, not authored drawing block
        Accept("student","shared","shared",ink);
        Accept("student","student/"+Actor.ToString("N"),"teacher-led",ink);
        Reject("student","shared","teacher-led",ink);
        foreach(var target in new[]{"p00.b1","p1.b0","p0.b2","p0.b1.s0","p0.b0.s0"})
            Reject("teacher","shared","shared",ink with{Target="studio:annotation:"+target+":"+Actor.ToString("N")});
        Reject("teacher","shared","shared",ink with{Target="studio:annotation:p0.b1:"+Other.ToString("N")});
        Assert.True(Validate(ink)>0);

        var game=JsonSerializer.Deserialize<JsonElement>("""
            {"schemaVersion":1,"title":"Scene","pages":[{"id":"scene","blocks":[
              {"id":"maze","type":"maze","version":1,"config":{"label":"Maze","start":"q","nodes":[
                {"id":"q","kind":"question","prompt":"2+2","answerKind":"numeric","next":"finish","wrong":"fix"},
                {"id":"fix","kind":"correction","text":"Try again","returnTo":"q"},
                {"id":"finish","kind":"finish","text":"Done"}]},
                "rubric":{"answers":[{"nodeId":"q","kind":"numeric","correctAnswer":4,"tolerance":0}]}}]}]}
            """);
        var scene=ink with{Target="studio:annotation:p0.b0.s1:"+Actor.ToString("N")};
        StudioInteractiveEventPolicy.ValidateDocument(game,"teacher-led","teacher",Actor,"shared",scene);
        StudioInteractiveEventPolicy.ValidateDocument(game,"shared","student",Actor,"student/"+Actor.ToString("N"),scene);
        Assert.Throws<HubException>(()=>StudioInteractiveEventPolicy.ValidateDocument(game,"shared","student",Actor,"shared",scene));
        Assert.Throws<HubException>(()=>StudioInteractiveEventPolicy.ValidateDocument(game,"shared","teacher",Actor,"shared",scene with{Target="studio:annotation:p0.b0.s3:"+Actor.ToString("N")}));
        Assert.Throws<HubException>(()=>StudioInteractiveEventPolicy.ValidateDocument(game,"shared","teacher",Actor,"shared",scene with{Target="studio:annotation:p0.b0:"+Actor.ToString("N")}));
    }

    [Fact]
    public void DetectiveAnnotationsRequireBoundedCaseAndPrivateLearnerStream()
    {
        var game=JsonSerializer.Deserialize<JsonElement>("""
            {"pages":[{"blocks":[{"type":"error-detective","config":{"cases":[{},{}]}}]}]}
            """);
        var scene=Ink("""{"strokes":[[[0,0],[1000,600]]]}""","studio:annotation:p0.b0.s1:"+Actor.ToString("N"));
        StudioInteractiveEventPolicy.ValidateDocument(game,"teacher-led","teacher",Actor,"shared",scene);
        StudioInteractiveEventPolicy.ValidateDocument(game,"shared","student",Actor,"student/"+Actor.ToString("N"),scene);
        Assert.Throws<HubException>(()=>StudioInteractiveEventPolicy.ValidateDocument(game,"shared","student",Actor,"shared",scene));
        Assert.Throws<HubException>(()=>StudioInteractiveEventPolicy.ValidateDocument(game,"shared","teacher",Actor,"shared",scene with{Target="studio:annotation:p0.b0.s2:"+Actor.ToString("N")}));
        Assert.Throws<HubException>(()=>StudioInteractiveEventPolicy.ValidateDocument(game,"shared","teacher",Actor,"shared",scene with{Target="studio:annotation:p0.b0:"+Actor.ToString("N")}));
    }

    [Fact]
    public void SafePocketAndPhaseAnnotationsStayInBoundedPrivateScenes()
    {
        var game=JsonSerializer.Deserialize<JsonElement>("""
            {"pages":[{"blocks":[{"type":"safe-quest","config":{"pockets":[{},{}]}}]}]}
            """);
        var scene=Ink("""{"strokes":[[[0,0],[1000,600]]]}""","studio:annotation:p0.b0.s6:"+Actor.ToString("N"));
        StudioInteractiveEventPolicy.ValidateDocument(game,"teacher-led","teacher",Actor,"shared",scene);
        StudioInteractiveEventPolicy.ValidateDocument(game,"shared","student",Actor,"student/"+Actor.ToString("N"),scene);
        Assert.Throws<HubException>(()=>StudioInteractiveEventPolicy.ValidateDocument(game,"shared","student",Actor,"shared",scene));
        Assert.Throws<HubException>(()=>StudioInteractiveEventPolicy.ValidateDocument(game,"shared","teacher",Actor,"shared",scene with{Target="studio:annotation:p0.b0.s7:"+Actor.ToString("N")}));
        Assert.Throws<HubException>(()=>StudioInteractiveEventPolicy.ValidateDocument(game,"shared","teacher",Actor,"shared",scene with{Target="studio:annotation:p0.b0:"+Actor.ToString("N")}));
    }

    [Theory]
    [InlineData("""{"strokes":[[]]}""")]
    [InlineData("""{"strokes":[[[0,0,1]]]}""")]
    [InlineData("""{"strokes":[[[1001,0]]]}""")]
    [InlineData("""{"strokes":[[[0,-1]]]}""")]
    [InlineData("""{"strokes":[[[0,601]]]}""")]
    [InlineData("""{"strokes":[[[0.5,0]]]}""")]
    [InlineData("""{"strokes":[[[1e-90000,0]]]}""")]
    [InlineData("""{"strokes":[],"strokes":[]}""")]
    [InlineData("""{"strokes":[],"score":1}""")]
    [InlineData("""{"strokes":"https://bad.example"}""")]
    public void Invalid_ink_shape_rejected(string raw) => Reject("student","shared","shared",Ink(raw));

    [Fact]
    public void Snapshot_limits_and_integer_normalization_hold_before_same_journal_write()
    {
        static string Stroke(int strokes,int points) => JsonSerializer.Serialize(new{strokes=Enumerable.Range(0,strokes)
            .Select(_=>Enumerable.Range(0,points).Select(_=>new[]{1000,600}))});
        // Max total 1024 valid points with every coordinate at its max.
        var max=Ink(Stroke(8,128));Accept("teacher","shared","shared",max);Assert.True(Validate(max)<16*1024+256);
        Reject("teacher","shared","shared",Ink(Stroke(9,128)));
        Reject("teacher","shared","shared",Ink(Stroke(33,1)));
        Reject("teacher","shared","shared",Ink(Stroke(1,129)));
        var raw=Ink("""{"strokes":[[[1e3,6e2],[0.0,1.0]]]}""");
        Accept("teacher","shared","shared",raw);
        Assert.Equal("""{"strokes":[[[1000,600],[0,1]]]}""",StudioInteractiveEventPolicy.Normalize(raw).Value.GetRawText());
    }
}
