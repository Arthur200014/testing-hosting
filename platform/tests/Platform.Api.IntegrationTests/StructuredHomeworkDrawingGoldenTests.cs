using System.Text.Json;
using TestingHosting.Platform.Homework;
using Xunit;

namespace Platform.Api.IntegrationTests;

public sealed class StructuredHomeworkDrawingGoldenTests
{
    private static object Stroke(int count, string color="#222222", double x=0.25) =>
        new {color,width=2,points=Enumerable.Range(0,count).Select(_=>new {x,y=0.5}).ToArray()};
    private static JsonElement Draw(object[] first, params object[][] extras) =>
        JsonSerializer.SerializeToElement(new {strokes=first,pages=extras.Select(strokes=>new {strokes}).ToArray()});

    [Fact]
    public void Four_real_sheets_at_aggregate_cap_roundtrip_without_discarding_work()
    {
        var draw=Draw([Stroke(1024)],[Stroke(1024)],[Stroke(1024)],[Stroke(1024)]);
        Assert.True(StructuredHomeworkDrawing.Valid(draw));
        var assignment=new NativeHomeworkAssignment {Id=Guid.NewGuid()};
        var state=StructuredHomeworkState.Read(assignment);
        var item=Guid.NewGuid();
        state.Drafts[item]=new("42",null,draw);
        Assert.True(state.Save(assignment));
        var saved=StructuredHomeworkState.Read(assignment).Drafts[item];
        Assert.Equal(draw.GetRawText(),saved.Drawing!.Value.GetRawText());
        Assert.False(StructuredHomeworkDrawing.Valid(Draw([Stroke(1024)],[Stroke(1024)],[Stroke(1024)],[Stroke(1025)])));
    }
    [Fact]
    public void Rejects_unsafe_color_coordinates_and_excess_sheet_or_stroke_count()
    {
        Assert.False(StructuredHomeworkDrawing.Valid(Draw([Stroke(1,"url(https://example.invalid/x)")])));
        Assert.False(StructuredHomeworkDrawing.Valid(Draw([Stroke(1,x:1.1)])));
        Assert.False(StructuredHomeworkDrawing.Valid(Draw(Enumerable.Repeat(Stroke(1),129).ToArray())));
        Assert.False(StructuredHomeworkDrawing.Valid(Draw([],Enumerable.Repeat(new object[]{Stroke(1)},8).ToArray())));
        Assert.True(StructuredHomeworkDrawing.Valid(Draw([Stroke(1,"#B91C1C")])));
        Assert.True(StructuredHomeworkDrawing.Valid(JsonSerializer.SerializeToElement(new {strokes=new[]{Stroke(1)}})));
    }
    [Fact]
    public void Blank_table_is_not_evidence_but_nonempty_table_is()
    {
        Assert.False(new StructuredHomeworkAnswer(null,JsonSerializer.SerializeToElement(new[]{new[]{""," "}}),null).HasEvidence);
        Assert.True(new StructuredHomeworkAnswer(null,JsonSerializer.SerializeToElement(new[]{new[]{"","2"}}),null).HasEvidence);
        Assert.False(new StructuredHomeworkAnswer(null,null,Draw([],[])).HasEvidence);
        Assert.True(new StructuredHomeworkAnswer(null,null,Draw([],[Stroke(1)])).HasEvidence);
    }

    [Fact]
    public void Explicit_empty_ordered_table_draft_clears_answer_without_evidence()
    {
        var empty=JsonSerializer.SerializeToElement(Array.Empty<string[]>());
        Assert.True(StructuredHomeworkDraftRows.Valid(empty));
        Assert.False(new StructuredHomeworkAnswer(null,empty,null).HasEvidence);
        Assert.True(StructuredHomeworkDraftRows.Valid(JsonSerializer.SerializeToElement(new[]{new[]{"","2"}})));
        Assert.False(StructuredHomeworkDraftRows.Valid(JsonSerializer.SerializeToElement("not rows")));
        Assert.False(StructuredHomeworkDraftRows.Valid(JsonSerializer.SerializeToElement(new object[]{new object[]{42}})));
    }
}
