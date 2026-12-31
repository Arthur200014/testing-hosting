using System.Text.Json;
using System.Text.Json.Nodes;
using TestingHosting.Platform.Studio;
using TestingHosting.Platform.Studio.Mechanics;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioMathSortNativeTests
{
    private static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web);
    internal static StudioMathSortDefinition Fixture(string id="power-structures")=>StudioMathSortTests.ReviewedDefinition(id);
    internal static JsonElement Block(string fixtureId="power-structures")
    {
        var d=Fixture(fixtureId);
        return JsonSerializer.SerializeToElement(new
        {
            id="sort-a",type="math-sort",version=1,
            config=new {title=d.Title,instruction=d.Instruction,mode=d.Mode,buckets=d.Buckets,cards=d.Cards},
            rubric=new {rules=d.Rules,explanation=d.Explanation}
        },Wire);
    }
    private static JsonElement Document(JsonElement block)=>JsonSerializer.SerializeToElement(new
    {
        schemaVersion=1,title="Тренировка",pages=new[]{new{id="page",blocks=new[]{block}}}
    },Wire);
    internal static StudioMathSortCommand Place(string cardId,params string[] buckets)=>new(Guid.NewGuid(),"place",cardId,buckets);
    internal static StudioMathSortCommand Correct(string cardId,string choiceId)=>new(Guid.NewGuid(),"correct",cardId,ChoiceId:choiceId);

    [Fact]
    public void Reviewed_sorting_documents_admit_exact_shapes_and_publish_only_bounds()
    {
        foreach(var id in new[]{"solution-shapes","power-structures","equation-methods"})
        {
            var d=Fixture(id);var doc=Document(Block(id));
            Assert.Empty(StudioDocument.Validate(doc));
            var student=StudioDeliveryDocument.StudentView(doc);var visible=student.GetProperty("pages")[0].GetProperty("blocks")[0];
            Assert.Equal("math-sort",visible.GetProperty("type").GetString());Assert.False(visible.TryGetProperty("rubric",out _));
            var c=visible.GetProperty("config");Assert.Equal(new[]{"title","mode","cardCount","bucketCount"},c.EnumerateObject().Select(p=>p.Name));
            Assert.Equal(d.Cards.Length,c.GetProperty("cardCount").GetInt32());Assert.Equal(d.Buckets.Length,c.GetProperty("bucketCount").GetInt32());
            foreach(var secret in new[]{"rules","acceptedPlacements","correction","correctChoiceId","explanation","instruction","buckets","cards"})Assert.DoesNotContain("\""+secret+"\"",visible.GetRawText());
            Assert.True(StudioDeliveryDocument.TryNormalize(doc,[],true,out _,out var score));Assert.Equal(new StudioScore(0,0),score);
            foreach(var pages in new[]{doc.GetProperty("pages"),student.GetProperty("pages")})
            {
                Assert.True(StudioAnnotationSurface.Valid(pages,"p0.b0.s0",out var dynamic));Assert.True(dynamic);
                Assert.False(StudioAnnotationSurface.Valid(pages,"p0.b0",out _));Assert.False(StudioAnnotationSurface.Valid(pages,"p0.b0.s1",out _));
            }
        }
    }

    [Fact]
    public void Native_admission_rejects_bad_shapes_mode_and_hidden_key_in_config()
    {
        foreach(var mutate in new Action<JsonNode>[]
        {
            b=>b["config"]!["mode"]="one-of",
            b=>b["config"]!["cards"]![0]!["acceptedPlacements"]=JsonNode.Parse("[[\"nested\"]]"),
            b=>b["config"]!["buckets"]![0]!["criterion"]="<svg/>",
            b=>b["rubric"]!["rules"]![0]!["correction"]!["correctChoiceId"]="forged",
            b=>b["rubric"]!["rules"]![0]!["acceptedPlacements"]=JsonNode.Parse("[[\"nested\"],[\"product\"]]"),
            b=>((JsonObject)b["rubric"]!["rules"]![0]!["correction"]!).Remove("hint"),
            b=>((JsonObject)b).Remove("rubric"),b=>b["version"]=2
        })
        {
            var b=JsonNode.Parse(Block().GetRawText())!;mutate(b);Assert.NotEmpty(StudioDocument.Validate(Document(JsonSerializer.SerializeToElement(b))));
        }
    }

    [Fact]
    public void Generic_adapter_persists_exact_sort_history_and_correction_keys_are_stage_private()
    {
        var a=StudioFormativeGameAdapters.MathSort;Assert.Equal(("math-sort",1),(a.Type,a.Version));
        Assert.Null(a.Replay(StudioMazeTests.MazeBlock(),[]));Assert.Null(a.Replay(StudioProofBridgeNativeTests.Block(),[]));
        var b=Block();var d=Fixture();var first=d.Rules[0];var next=d.Rules[1];
        var wrong=Place(first.CardId,"nested");var fix=Correct(first.CardId,first.Correction.CorrectChoiceId);var second=Place(next.CardId,next.AcceptedPlacements[0]);var sort=Place(first.CardId,"product","nested");
        var stage=Assert.IsType<StudioMathSortState>(a.Replay(b,[wrong,second]));Assert.Equal("remedial",stage.Cards[0].Phase);Assert.Equal("placed",stage.Cards[1].Phase);
        var visible=JsonSerializer.Serialize(stage,Wire);Assert.Contains(first.Correction.Prompt,stage.Cards[0].Remediation!.Prompt);Assert.DoesNotContain("correctChoiceId",visible);Assert.DoesNotContain("acceptedPlacements",visible);Assert.DoesNotContain("\"rules\"",visible);
        var history=new[]{wrong,second,fix,sort};var result=Assert.IsType<StudioMathSortState>(a.Replay(b,history));Assert.Equal("placed",result.Cards[0].Phase);Assert.Null(result.Cards[0].Remediation);
        var stored=new StudioFormativeGameStore.Stored(history.Length,JsonSerializer.Serialize(history,Wire));var read=Assert.IsType<StudioMathSortCommand[]>(stored.Read<StudioMathSortCommand>());
        Assert.Null(stored.Read<StudioMazeCommand>());Assert.Equal(StudioGameAppend.Retry,StudioFormativeGameStore.Classify(read,history,a.OperationId,a.SameCommand));
        Assert.Equal(StudioGameAppend.Conflict,StudioFormativeGameStore.Classify(read,[wrong,second,fix,sort with{BucketIds=["nested","product"]}],a.OperationId,a.SameCommand));
        Assert.Equal(StudioGameAppend.Invalid,StudioFormativeGameStore.Classify(read,[..history,sort],a.OperationId,a.SameCommand));Assert.Equal(StudioGameAppend.Append,StudioFormativeGameStore.Classify(history[..^1],history,a.OperationId,a.SameCommand));
    }
}
