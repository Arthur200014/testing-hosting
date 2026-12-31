using System.Text.Json;
using System.Text.Json.Nodes;
using TestingHosting.Platform.Studio;
using TestingHosting.Platform.Studio.Mechanics;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioPaperFactoryNativeTests
{
    internal static JsonElement Block()=>JsonSerializer.SerializeToElement(new
    {
        id="factory-a",type="paper-factory",version=1,config=new {label="Фабрика",theme="paper",orderCount=5},
        rubric=new {source="authored",authoredGroupId="paper-authored-1-5",authoredRevision=1,openingA3=18,openingRubles=300,librarySheets=20,packCapacity=5,packRubles=10,officeSheets=20,supplierRublesPerSheet=4,officeRublesPerSheet=6}
    });
    private static JsonElement Document(JsonElement block)=>JsonSerializer.SerializeToElement(new {schemaVersion=1,title="Фабрика",pages=new[]{new{id="p",blocks=new[]{block}}}});
    internal static PaperFactoryCommand Answer(string stage,string answer,string phase="primary")=>new(Guid.NewGuid(),"answer",stage,stage+":"+phase,answer);

    [Fact]
    public void Native_schema_and_adapter_preserve_phase_privacy_no_grade_and_private_annotation_scenes()
    {
        var block=Block();var doc=Document(block);Assert.Empty(StudioDocument.Validate(doc));
        var visible=StudioDeliveryDocument.StudentView(doc).GetProperty("pages")[0].GetProperty("blocks")[0];
        Assert.Equal("paper-factory",visible.GetProperty("type").GetString());Assert.Equal(5,visible.GetProperty("config").GetProperty("orderCount").GetInt32());
        foreach(var secret in new[]{"rubric","authoredGroupId","openingA3","openingRubles","supplierRublesPerSheet","prompt","source"})Assert.DoesNotContain(secret,visible.GetRawText());
        Assert.True(StudioDeliveryDocument.TryNormalize(doc,[],true,out _,out var score));Assert.Equal(new StudioScore(0,0),score);
        var adapter=StudioFormativeGameAdapters.PaperFactory;Assert.Equal(("paper-factory",1),(adapter.Type,adapter.Version));
        var state=Assert.IsType<PaperFactoryState>(adapter.Replay(block,[]));Assert.Equal("cut:primary",state.Question!.Challenge);Assert.Equal(18,state.Resources.A3);
        var wrong=Answer("cut","11");state=Assert.IsType<PaperFactoryState>(adapter.Replay(block,[wrong]));Assert.Equal("remedial",state.Phase);Assert.Equal(18,state.Resources.A3);
        Assert.Null(adapter.Replay(block,[wrong,Answer("cut","10")]));
        Assert.Equal(StudioGameAppend.Retry,StudioFormativeGameStore.Classify([wrong],[wrong],adapter.OperationId,adapter.SameCommand));
        var pages=doc.GetProperty("pages");Assert.True(StudioAnnotationSurface.Valid(pages,"p0.b0.s0",out var dynamicScene));Assert.True(dynamicScene);
        Assert.True(StudioAnnotationSurface.Valid(pages,"p0.b0.s10",out dynamicScene));Assert.True(dynamicScene);
        Assert.False(StudioAnnotationSurface.Valid(pages,"p0.b0.s11",out _));Assert.False(StudioAnnotationSurface.Valid(pages,"p0.b0",out _));
    }

    [Fact]
    public void Rejects_forged_bank_source_infeasible_author_facts_bad_shape_and_fake_order_count()
    {
        foreach(var mutate in new Action<JsonNode>[] {
            b=>b["rubric"]!["source"]="practice",b=>b["rubric"]!["source"]=42,b=>b["config"]!["theme"]=new JsonObject(),b=>b["rubric"]!["openingA3"]=9,b=>b["rubric"]!["openingRubles"]=55,
            b=>b["rubric"]!["officeSheets"]=10,b=>b["rubric"]!["packCapacity"]=0,b=>b["rubric"]!["packRubles"]=1.5,
            b=>b["rubric"]!["expectedAnswer"]=10,b=>b["config"]!["orderCount"]=6,b=>b["config"]!["orderCount"]="five",b=>b["config"]!["theme"]="tires"
        }){var node=JsonNode.Parse(Block().GetRawText())!;mutate(node);Assert.NotEmpty(StudioDocument.Validate(Document(JsonSerializer.SerializeToElement(node))));}
    }
}
