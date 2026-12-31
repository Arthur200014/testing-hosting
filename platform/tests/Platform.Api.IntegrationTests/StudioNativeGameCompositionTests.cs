using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioNativeGameCompositionTests
{
    private static JsonElement[] Games()=>[StudioMazeTests.MazeBlock(),StudioDetectiveNativeTests.Block(1),StudioSafeQuestNativeTests.Block(),StudioProofBridgeNativeTests.Block(),StudioPaperFactoryNativeTests.Block()];
    private static byte[] Plan(params object[] steps)=>JsonSerializer.SerializeToUtf8Bytes(new{schemaVersion=1,title="Учебные игры",minutes=steps.Length*5,steps},new JsonSerializerOptions{Encoder=System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping});
    private static object Authored(string id,JsonElement block)=>new{id,minutes=5,kind="native-game",block};
    private static object Reuse(Guid lessonId,int version,string blockId)=>new{id="reuse",minutes=5,kind="native-game-version",lessonId,version,blockId};
    private static StudioCompositionPlan Read(byte[] bytes){Assert.True(StudioLessonDefinition.TryRead(bytes,out var plan,out _));return Assert.IsType<StudioCompositionPlan>(plan);}
    private static Task<StudioCompositionFragment?> Never(StudioCompositionStep _,CancellationToken __)=>throw new InvalidOperationException("Authored stage must not resolve external content.");
    private static JsonElement Version(params JsonElement[] blocks)=>JsonSerializer.SerializeToElement(new{schemaVersion=1,title="Исходный урок",pages=new[]{new{id="first",blocks=blocks.Take(1).ToArray()},new{id="second",blocks=blocks.Skip(1).ToArray()}}});

    [Fact]
    public async Task All_five_authored_game_stages_compile_deterministically_with_existing_private_rubrics_and_no_pins_or_grades()
    {
        var games=Games();
        var bytes=Plan(games.Select((b,i)=>Authored("g"+i,b)).Append(Authored("again",games[0])).ToArray());
        var plan=Read(bytes);var first=await StudioLessonDefinition.CompileAsync(plan,Never,default);var second=await StudioLessonDefinition.CompileAsync(plan,Never,default);
        var output=Assert.IsType<StudioCompositionResult>(first.Result);Assert.Null(first.Issue);Assert.Equal(output.DocumentSha256,second.Result!.DocumentSha256);
        Assert.Empty(output.SourcePins);Assert.Equal(30,output.Minutes);Assert.Empty(StudioDocument.Validate(output.Document));
        var pages=output.Document.GetProperty("pages");Assert.Equal(6,pages.GetArrayLength());
        for(var i=0;i<pages.GetArrayLength();i++)
        {
            var block=Assert.Single(pages[i].GetProperty("blocks").EnumerateArray());var original=games[i%5];
            Assert.Equal($"page-{i+1}",pages[i].GetProperty("id").GetString());Assert.Equal($"block-{i+1}",block.GetProperty("id").GetString());
            Assert.Equal(original.GetProperty("type").GetString(),block.GetProperty("type").GetString());
            Assert.Equal(StudioDocument.CanonicalJson(original.GetProperty("config")),StudioDocument.CanonicalJson(block.GetProperty("config")));
            Assert.Equal(StudioDocument.CanonicalJson(original.GetProperty("rubric")),StudioDocument.CanonicalJson(block.GetProperty("rubric")));
        }
        var learner=StudioDeliveryDocument.StudentView(output.Document);var raw=learner.GetRawText();
        foreach(var secret in new[]{"rubric","correctAnswer","correctChoice","correctNumber","authoredGroupId","acceptedRepairs","repairHint","rules","sourcePins","blockSha256"})Assert.DoesNotContain(secret,raw,StringComparison.OrdinalIgnoreCase);
        Assert.True(StudioDeliveryDocument.TryNormalize(output.Document,[],true,out _,out var score));Assert.Equal(new StudioScore(0,0),score);
        // A stage referencing the same block twice receives distinct native block
        // IDs; its inner nodes/steps remain local to each sealed mechanic.
        var collision=JsonNode.Parse(games[0].GetRawText())!;collision["id"]="native-stage-page";
        Assert.True(StudioLessonDefinition.TryRead(Plan(Authored("collision",JsonSerializer.SerializeToElement(collision))),out _,out _));
        var reviewed=new{expectedRevision=0,definition=JsonSerializer.Deserialize<JsonElement>(bytes),expectedDocumentSha256=output.DocumentSha256,reviewed=true};
        Assert.NotNull(StudioCompositionEndpoints.ParseSaveComposition(JsonSerializer.SerializeToUtf8Bytes(reviewed)));
        Assert.Null(StudioCompositionEndpoints.ParseSaveComposition(JsonSerializer.SerializeToUtf8Bytes(reviewed with {reviewed=false})));
    }

    [Fact]
    public void Rejects_unsupported_games_forged_source_unsafe_rubric_and_bad_stage_shape_before_resolution()
    {
        var maze=StudioMazeTests.MazeBlock();
        foreach(var mutate in new Action<JsonNode>[] {
            b=>b["type"]="custom-js",b=>b["version"]=2,b=>b["script"]="alert(1)",b=>((JsonObject)b).Remove("rubric"),
            b=>b["config"]!["label"]="<script>",b=>b["config"]!["nodes"]![0]!["next"]="missing"
        }){var node=JsonNode.Parse(maze.GetRawText())!;mutate(node);Assert.False(StudioLessonDefinition.TryRead(Plan(Authored("bad",JsonSerializer.SerializeToElement(node))),out _,out _));}
        var theory=StudioLessonDefinition.Theory("Теория").GetProperty("pages")[0].GetProperty("blocks")[0];
        Assert.False(StudioLessonDefinition.TryRead(Plan(Authored("theory",theory)),out _,out _));
        var fakeFactory=JsonNode.Parse(StudioPaperFactoryNativeTests.Block().GetRawText())!;fakeFactory["rubric"]!["source"]="practice";
        Assert.False(StudioLessonDefinition.TryRead(Plan(Authored("bank",JsonSerializer.SerializeToElement(fakeFactory))),out _,out _));
        Assert.False(StudioLessonDefinition.TryRead(Plan(new{id="x",minutes=5,kind="native-game",block=maze,code="x"}),out _,out _));
        Assert.False(StudioLessonDefinition.TryRead(Plan(Reuse(Guid.Empty,1,"maze-a")),out _,out _));
        Assert.False(StudioLessonDefinition.TryRead(Plan(Reuse(Guid.NewGuid(),0,"maze-a")),out _,out _));
        Assert.False(StudioLessonDefinition.TryRead(Plan(Reuse(Guid.NewGuid(),1,"../maze-a")),out _,out _));
    }

    [Fact]
    public async Task Published_stage_reuses_only_exact_game_and_validates_whole_version_block_hash_ordinal_and_receipt()
    {
        var id=Guid.NewGuid();var maze=StudioMazeTests.MazeBlock();var factory=StudioPaperFactoryNativeTests.Block();
        var theory=StudioLessonDefinition.Theory("Не включать этот текст").GetProperty("pages")[0].GetProperty("blocks")[0];
        var source=Version(theory,maze,factory);Assert.Empty(StudioDocument.Validate(source));
        var picked=factory.GetProperty("id").GetString()!;var plan=Read(Plan(Reuse(id,2,picked)));var step=Assert.Single(plan.Steps);
        var fragment=Assert.IsType<StudioCompositionFragment>(StudioNativeGameStage.PublishedFragment(step,source));
        var pin=fragment.Pin;Assert.Equal(id,pin.SourceId);Assert.Equal(2,pin.Revision);Assert.Equal(2,pin.BlockIndex);
        Assert.Equal(StudioLessonDefinition.Hash(StudioDocument.CanonicalJson(source)),pin.Sha256);Assert.Equal(StudioLessonDefinition.Hash(StudioDocument.CanonicalJson(factory)),pin.BlockSha256);Assert.Null(pin.Grading);
        Assert.True(StudioNativeGameStage.Recheck(pin,source));
        var compiled=await StudioLessonDefinition.CompileAsync(plan,(_,_)=>Task.FromResult<StudioCompositionFragment?>(fragment),default);
        var result=Assert.IsType<StudioCompositionResult>(compiled.Result);Assert.Equal(pin,Assert.Single(result.SourcePins));
        var block=Assert.Single(result.Document.GetProperty("pages")[0].GetProperty("blocks").EnumerateArray());Assert.Equal("block-1",block.GetProperty("id").GetString());Assert.Equal("paper-factory",block.GetProperty("type").GetString());
        Assert.DoesNotContain("Не включать этот текст",StudioDocument.CanonicalJson(result.Document));
        var changed=JsonNode.Parse(source.GetRawText())!;changed["pages"]![1]!["blocks"]![1]!["config"]!["label"]="Новая фабрика";
        Assert.False(StudioNativeGameStage.Recheck(pin,JsonSerializer.SerializeToElement(changed)));
        Assert.False(StudioNativeGameStage.Recheck(pin with {BlockIndex=1},source));
        Assert.Null(StudioNativeGameStage.PublishedFragment(Read(Plan(Reuse(id,2,"theory"))).Steps[0],source));
        Assert.Null(StudioNativeGameStage.PublishedFragment(Read(Plan(Reuse(id,2,"missing"))).Steps[0],source));
        var wrongHash=new string('0',64);Assert.False(StudioNativeGameStage.Recheck(pin with {Sha256=wrongHash},source));var otherFragment=StudioNativeGameStage.PublishedFragment(Read(Plan(Reuse(id,2,maze.GetProperty("id").GetString()!))).Steps[0],source)!;
        foreach(var wrong in new[]{fragment with {Pin=pin with {Revision=1}},fragment with {Pin=pin with {SourceId=Guid.NewGuid()}},fragment with {Pin=pin with {BlockSha256=wrongHash}},fragment with {Pin=pin with {BlockIndex=128}},fragment with {Pin=pin with {Grading="native-practice"}},fragment with {Document=otherFragment.Document},fragment with {Document=source}})
        {
            var rejected=await StudioLessonDefinition.CompileAsync(plan,(_,_)=>Task.FromResult<StudioCompositionFragment?>(wrong),default);Assert.Null(rejected.Result);Assert.Equal("source_unavailable",rejected.Issue);
        }
        var missing=await StudioLessonDefinition.CompileAsync(plan,(_,_)=>Task.FromResult<StudioCompositionFragment?>(null),default);Assert.Equal("source_unavailable",missing.Issue);
    }
    [Fact]
    public async Task Sorting_joins_the_same_reviewed_native_stage_and_exact_snapshot_without_exposing_private_placement_map()
    {
        var mathSort=StudioMathSortNativeTests.Block();var plan=Read(Plan(Authored("sort",mathSort)));
        var result=await StudioLessonDefinition.CompileAsync(plan,Never,default);
        var document=Assert.IsType<StudioCompositionResult>(result.Result).Document;
        Assert.Empty(StudioDocument.Validate(document));var visible=StudioDeliveryDocument.StudentView(document).GetRawText();
        Assert.DoesNotContain("acceptedPlacements",visible);Assert.DoesNotContain("correctChoiceId",visible);
        var source=Version(mathSort,StudioMazeTests.MazeBlock());
        var reuse=Read(Plan(Reuse(Guid.NewGuid(),1,"sort-a")));
        var fragment=Assert.IsType<StudioCompositionFragment>(StudioNativeGameStage.PublishedFragment(reuse.Steps[0],source));
        Assert.True(StudioNativeGameStage.Recheck(fragment.Pin,source));
        var again=await StudioLessonDefinition.CompileAsync(reuse,(_,_)=>Task.FromResult<StudioCompositionFragment?>(fragment),default);
        Assert.NotNull(again.Result);Assert.Equal("math-sort",again.Result.Document.GetProperty("pages")[0].GetProperty("blocks")[0].GetProperty("type").GetString());
    }
}
