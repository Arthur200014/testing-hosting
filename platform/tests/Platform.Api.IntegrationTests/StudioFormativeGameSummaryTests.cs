using System.Text.Json;
using TestingHosting.Platform.Studio;
using TestingHosting.Platform.Studio.Mechanics;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioFormativeGameSummaryTests
{
    private static readonly JsonSerializerOptions Wire=new(JsonSerializerDefaults.Web);
    private static readonly DateTimeOffset Start=DateTimeOffset.Parse("2026-12-30T12:00:00Z");
    private static StudioFormativeGameSummary.StoredRow Stored<T>(JsonElement b,params T[] commands)=>
      new(b.GetProperty("id").GetString()!,commands.Length,JsonSerializer.Serialize(commands,Wire),Start,Start.AddMinutes(2));
    private static StudioGameSummary View<T>(JsonElement b,params T[] commands)=>StudioFormativeGameSummary.Summarize(b,Stored(b,commands));

    [Fact]
    public void Gate_is_off_and_never_implicitly_enabled_in_production_and_not_started_is_explicit()
    {
        Assert.False(StudioFormativeGameSummary.GateEnabled("Testing",false));
        Assert.False(StudioFormativeGameSummary.GateEnabled("Production",true));
        Assert.True(StudioFormativeGameSummary.GateEnabled("Testing",true));
        foreach(var b in new[]{StudioMazeTests.MazeBlock(),StudioDetectiveNativeTests.Block(1),StudioSafeQuestNativeTests.Block(),StudioProofBridgeNativeTests.Block(),StudioPaperFactoryNativeTests.Block(),StudioMathSortNativeTests.Block()})
        {
            var empty=StudioFormativeGameSummary.Summarize(b,null);
            Assert.Equal("not-started",empty.Status);Assert.Equal(0,empty.Commands);Assert.Null(empty.FirstActivityAt);
        }
    }

    [Fact]
    public void Maze_first_wrong_survives_correction_and_complete_result_contains_no_answers()
    {
        var b=StudioMazeTests.MazeBlock();
        StudioMazeCommand[] history=[new(Guid.NewGuid(),"q1","answer","5"),new(Guid.NewGuid(),"c1","continue"),new(Guid.NewGuid(),"q1","answer","6"),new(Guid.NewGuid(),"q2","answer","b")];
        var progress=View(b,history[..1]);Assert.Equal("in-progress",progress.Status);Assert.Equal(1,progress.FirstWrong);
        var summary=View(b,history);Assert.Equal("complete",summary.Status);Assert.Equal(4,summary.Commands);Assert.Equal(1,summary.FirstCorrect);Assert.Equal(1,summary.FirstWrong);
        Assert.Equal(2,summary.CorrectMoves);Assert.Equal(1,summary.WrongMoves);Assert.Equal(1,summary.Remediations);Assert.Null(summary.Hints);
        Assert.Equal(Start,summary.FirstActivityAt);Assert.Equal(Start.AddMinutes(2),summary.LastActivityAt);
        var wire=JsonSerializer.Serialize(summary,Wire);foreach(var key in new[]{"operationId","rubric","nodeId","answer","grade","score"})Assert.DoesNotContain(key,wire,StringComparison.OrdinalIgnoreCase);
        var stored=Stored(b,history);
        foreach(var corrupted in new[]{stored with{Revision=5},stored with{Commands="[]"},stored with{CreatedAt=Start.AddDays(1)},stored with{BlockId="other"},Stored(b,history[0],history[0]),Stored(b,history[3])})
        {
            var invalid=StudioFormativeGameSummary.Summarize(b,corrupted);Assert.Equal("unavailable",invalid.Status);Assert.Null(invalid.Commands);Assert.Null(invalid.FirstActivityAt);
        }
    }

    [Fact]
    public void Safe_and_factory_count_actual_remedial_answers_without_rewriting_first_attempt()
    {
        var b=StudioSafeQuestNativeTests.Block();
        var summary=View(b,StudioSafeQuestNativeTests.Answer("sign","primary","6"),StudioSafeQuestNativeTests.Answer("sign","remedial","-2"),StudioSafeQuestNativeTests.Answer("sign","primary","-6"));
        Assert.Equal("in-progress",summary.Status);Assert.Equal(1,summary.FirstWrong);Assert.Equal(0,summary.FirstCorrect);Assert.Equal(2,summary.CorrectMoves);Assert.Equal(1,summary.Remediations);
        var factory=View(StudioPaperFactoryNativeTests.Block(),StudioPaperFactoryNativeTests.Answer("cut","11"),StudioPaperFactoryNativeTests.Answer("cut","6","remedial"));
        Assert.Equal("in-progress",factory.Status);Assert.Equal(1,factory.FirstWrong);Assert.Equal(1,factory.CorrectMoves);Assert.Equal(1,factory.Remediations);
    }

    [Fact]
    public void Detective_explicit_hint_and_scaffolded_moves_are_separate_from_first_find_and_proof_hint_is_not_a_graded_move()
    {
        var b=StudioDetectiveNativeTests.Block(1);
        var summary=View(b,new StudioDetectiveCommand(Guid.NewGuid(),"case-a","hint"),new StudioDetectiveCommand(Guid.NewGuid(),"case-a","find","l3"),
            new StudioDetectiveCommand(Guid.NewGuid(),"case-a","classify","c3"));
        Assert.Equal("in-progress",summary.Status);Assert.Equal(1,summary.FirstCorrect);Assert.Equal(2,summary.CorrectMoves);Assert.Equal(1,summary.Hints);Assert.Null(summary.Remediations);
        var proof=View(StudioProofBridgeNativeTests.Block(),new StudioProofBridgeCommand(Guid.NewGuid(),"hint"));
        Assert.Equal("in-progress",proof.Status);Assert.Equal(1,proof.Commands);Assert.Equal(0,proof.CorrectMoves);Assert.Equal(0,proof.WrongMoves);Assert.Equal(1,proof.Hints);
    }
    [Fact]
    public void Sorting_first_placement_stays_wrong_after_remedial_correct_and_replacement()
    {
        var b=StudioMathSortNativeTests.Block();
        var definition=StudioMathSortNativeTests.Fixture();var first=definition.Rules[0];var next=definition.Rules[1];
        var summary=View(b,StudioMathSortNativeTests.Place(first.CardId,"nested"),
            new StudioMathSortCommand(Guid.NewGuid(),"hint",first.CardId),
            StudioMathSortNativeTests.Place(next.CardId,next.AcceptedPlacements[0]),
            StudioMathSortNativeTests.Correct(first.CardId,first.Correction.CorrectChoiceId),
            StudioMathSortNativeTests.Place(first.CardId,"product","nested"));
        Assert.Equal("in-progress",summary.Status);Assert.Equal(1,summary.FirstWrong);Assert.Equal(1,summary.FirstCorrect);
        Assert.Equal(3,summary.CorrectMoves);Assert.Equal(1,summary.WrongMoves);Assert.Equal(1,summary.Remediations);Assert.Equal(1,summary.Hints);
    }
}
