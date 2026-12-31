using System.Text.Json;
using System.Text.Json.Nodes;
using TestingHosting.Platform.Studio;
using TestingHosting.Platform.Studio.Mechanics;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioSafeQuestNativeTests
{
    private static object Numeric(string id,string prompt,double answer)=>new {source="authored",id,prompt,kind="numeric",correctNumber=answer,tolerance=0};
    internal static JsonElement Block()=>JsonSerializer.SerializeToElement(new
    {
        id="safe-a",type="safe-quest",version=1,config=new {label="Сейф",pockets=new[]{new{id="frac",label="Дроби"},new{id="sign",label="Знаки"},new{id="eq",label="Уравнения"}}},
        rubric=new {pockets=new[]{
            new{id="frac",primary=Numeric("p1","3/4 + 1/4 = ?",1),remedial=Numeric("r1","1/5 + 2/5 = ?",.6),fragment="8"},
            new{id="sign",primary=Numeric("p2","−3 × 2 = ?",-6),remedial=Numeric("r2","−1 × 2 = ?",-2),fragment="2"},
            new{id="eq",primary=Numeric("p3","2x + 5 = 13",4),remedial=Numeric("r3","x + 5 = 9",4),fragment="7"}
        }}
    });
    private static JsonElement Document(JsonElement block)=>JsonSerializer.SerializeToElement(new {schemaVersion=1,title="Сейф",pages=new[]{new{id="p",blocks=new[]{block}}}});
    internal static SafeQuestCommand Answer(string pocket,string phase,string value)=>new(Guid.NewGuid(),"answer",pocket,value,pocket+":"+phase);
    [Fact]
    public void Native_schema_and_public_projection_are_separate_and_no_grade_is_created()
    {
        var block=Block();var doc=Document(block);Assert.Empty(StudioDocument.Validate(doc));
        var visible=StudioDeliveryDocument.StudentView(doc).GetProperty("pages")[0].GetProperty("blocks")[0];
        Assert.Equal("safe-quest",visible.GetProperty("type").GetString());Assert.Equal(3,visible.GetProperty("config").GetProperty("pockets").GetArrayLength());
        foreach(var secret in new[]{"rubric","primary","remedial","correctNumber","fragment","prompt","source"})Assert.DoesNotContain(secret,visible.GetRawText());
        Assert.True(StudioDeliveryDocument.TryNormalize(doc,[],true,out _,out var score));Assert.Equal(new StudioScore(0,0),score);
        var adapter=StudioFormativeGameAdapters.SafeQuest;Assert.Equal(("safe-quest",1),(adapter.Type,adapter.Version));
        var state=Assert.IsType<SafeQuestState>(adapter.Replay(block,[]));Assert.All(state.Pockets,p=>Assert.Null(p.Fragment));
        var wrong=Answer("sign","primary","6");var eq=Answer("eq","primary","4");
        state=Assert.IsType<SafeQuestState>(adapter.Replay(block,[wrong,eq]));Assert.Equal("remedial",state.Pockets[1].Phase);Assert.Equal("7",state.Pockets[2].Fragment);
        Assert.Null(adapter.Replay(block,[wrong,Answer("sign","primary","-6")]));
        Assert.Equal(StudioGameAppend.Retry,StudioFormativeGameStore.Classify([wrong],[wrong],adapter.OperationId,adapter.SameCommand));
    }
    [Fact]
    public void Native_author_validation_rejects_fake_source_duplicate_tasks_and_private_fields_in_public_config()
    {
        foreach(var mutate in new Action<JsonNode>[] {
            b=>b["rubric"]!["pockets"]![0]!["primary"]!["source"]="practice",
            b=>b["rubric"]!["pockets"]![0]!["primary"]!["id"]="r1",
            b=>b["rubric"]!["pockets"]![0]!["primary"]!["unexpected"]=true,
            b=>b["rubric"]!["pockets"]![0]!["fragment"]="99",
            b=>b["config"]!["pockets"]![0]!["prompt"]="leaked",
            b=>b["rubric"]!["pockets"]![0]!["primary"]!["prompt"]="<svg/>"
        }){var node=JsonNode.Parse(Block().GetRawText())!;mutate(node);Assert.NotEmpty(StudioDocument.Validate(Document(JsonSerializer.SerializeToElement(node))));}
    }
}
