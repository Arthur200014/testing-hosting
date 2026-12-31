using System.Text.Json;
using TestingHosting.Platform.Studio.Mechanics;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioPaperFactoryTests
{
    // Explicit authored thematic group; these are not actual Practice task IDs.
    internal static PaperFactoryDefinition Fixture()=>new("paper-authored-1-5",1,"Математическая фабрика: бумага",18,300,20,5,10,20,4,6);
    private static PaperFactoryCommand Answer(string stage,string answer,string phase="primary")=>new(Guid.NewGuid(),"answer",stage,stage+":"+phase,answer);
    private static PaperFactoryCommand[] Perfect()=>[Answer("cut","10"),Answer("pack","4"),Answer("source","4"),Answer("ship","120"),Answer("close","64")];

    [Fact]
    public void One_shared_paper_stimulus_and_real_order_movements_conserve_stock_and_cash()
    {
        var game=Assert.IsType<StudioPaperFactory>(StudioPaperFactory.Seal(Fixture()));
        var moves=Perfect();var initial=Assert.IsType<PaperFactoryState>(game.Replay([]));
        Assert.Equal("paper",initial.Theme);Assert.Contains("18 листов A3",initial.SharedPrompt);Assert.Contains("300 руб.",initial.SharedPrompt);
        Assert.Equal(new PaperFactoryResources(18,0,300,0,0,0,0,0,0),initial.Resources);
        Assert.Equal("cut:primary",initial.Question!.Challenge);
        // 20 A4 / 2 per A3 = 10 A3; the warehouse changes only after confirmation.
        var cut=Assert.IsType<PaperFactoryState>(game.Replay(moves[..1]));
        Assert.Equal((8,20,300),(cut.Resources.A3,cut.Resources.A4,cut.Resources.CashRubles));
        // 20 A4 / 5 per pack = 4, pay 40 rubles and deliver 20.
        var packed=game.Replay(moves[..2])!;
        Assert.Equal((8,0,260,4,20),(packed.Resources.A3,packed.Resources.A4,packed.Resources.CashRubles,packed.Resources.LibraryPacks,packed.Resources.LibraryDelivered));
        // Remaining 8 A3 yield 16 A4; office needs 20, so buy 4 at 4 rubles.
        var supplied=game.Replay(moves[..3])!;
        Assert.Equal((0,20,244,16),(supplied.Resources.A3,supplied.Resources.A4,supplied.Resources.CashRubles,supplied.Resources.SupplierSpent));
        // Deliver 20, receive 120 rubles. Closing reconciles 364−300=64.
        var shipped=game.Replay(moves[..4])!;
        Assert.Equal((0,20,364,120),(shipped.Resources.A4,shipped.Resources.OfficeDelivered,shipped.Resources.CashRubles,shipped.Resources.OfficeReceipts));
        Assert.Equal("руб.",shipped.Question!.Unit);Assert.False(shipped.Completed);
        var final=game.Replay(moves)!;
        Assert.True(final.Completed);Assert.Null(final.Question);Assert.Null(final.Stage);Assert.Equal(5,final.Steps);
        Assert.Equal(shipped.Resources,final.Resources);Assert.All(final.Orders,x=>Assert.Equal("done",x.Status));
        Assert.Equal(final.Resources.CashRubles,Fixture().OpeningRubles-final.Resources.PackagingSpent-final.Resources.SupplierSpent+final.Resources.OfficeReceipts);
        Assert.Equal(2*Fixture().OpeningA3+4,final.Resources.LibraryDelivered+final.Resources.OfficeDelivered+final.Resources.A4+2*final.Resources.A3);
        foreach(var state in new[]{initial,cut,packed,supplied,shipped,final})Assert.Equal(initial.SharedPrompt,state.SharedPrompt);
        var json=JsonSerializer.Serialize(initial);
        foreach(var secret in new[]{"AuthoredGroupId","AuthoredRevision","CorrectAnswer","Tolerance","Rubric","Expected","Points","Score"})Assert.DoesNotContain(secret,json,StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Пробный",json); // future remedial questions are phase gated
    }

    [Fact]
    public void Wrong_and_remedial_orders_do_not_move_resources_and_block_skips()
    {
        var game=StudioPaperFactory.Seal(Fixture())!;PaperFactoryCommand wrong=Answer("cut","11"),remedialWrong=Answer("cut","7","remedial"),remedial=Answer("cut","6","remedial"),right=Answer("cut","10,0");
        var start=game.Replay([])!;
        var state=game.Replay([wrong])!;Assert.Equal("remedial",state.Phase);Assert.Equal("remedial_required",state.LastResult);Assert.Equal(start.Resources,state.Resources);
        Assert.Null(game.Replay([wrong,right]));Assert.Null(game.Replay([wrong,Answer("pack","4")]));
        state=game.Replay([wrong,remedialWrong])!;Assert.Equal("remedial_retry",state.LastResult);Assert.Equal(2,state.Errors);Assert.Equal(start.Resources,state.Resources);
        state=game.Replay([wrong,remedialWrong,remedial])!;Assert.Equal("primary",state.Phase);Assert.Equal("remedial_solved",state.LastResult);Assert.Equal(start.Resources,state.Resources);
        state=game.Replay([wrong,remedialWrong,remedial,right,right])!;Assert.Equal("pack",state.Stage);Assert.Equal(4,state.Steps);Assert.Equal(8,state.Resources.A3);Assert.Equal(2,state.Errors);
        Assert.Null(game.Replay([wrong,wrong with {Answer="10"}]));Assert.Null(game.Replay([wrong,remedial,right,Answer("cut","10")]));
    }

    [Fact]
    public void Odd_sheet_order_partial_pack_and_exact_cash_boundary_are_feasible()
    {
        // 21 A4 needs 11 A3 (22 A4), 5 packs costing 50; 1 A4 + 7×2 = 15,
        // office needs 20, buy 5 at 4 = 20; exact initial budget 70 leaves 0.
        var d=Fixture() with {LibrarySheets=21,OpeningRubles=70};var game=Assert.IsType<StudioPaperFactory>(StudioPaperFactory.Seal(d));
        PaperFactoryCommand[] moves=[Answer("cut","11"),Answer("pack","5"),Answer("source","5"),Answer("ship","120"),Answer("close","50")];
        Assert.Equal((7,22),(game.Replay(moves[..1])!.Resources.A3,game.Replay(moves[..1])!.Resources.A4));
        Assert.Equal(1,game.Replay(moves[..2])!.Resources.A4);Assert.Equal(0,game.Replay(moves[..3])!.Resources.CashRubles);
        Assert.True(game.Replay(moves)!.Completed);Assert.Equal(120,game.Replay(moves)!.Resources.CashRubles);
        Assert.Null(StudioPaperFactory.Seal(d with {OpeningRubles=69})); // cannot finance real purchase
        // The final reconciliation may legitimately be negative in another feasible shift.
        var loss=StudioPaperFactory.Seal(Fixture() with {OfficeRublesPerSheet=1})!;
        Assert.True(loss.Replay([Answer("cut","10"),Answer("pack","4"),Answer("source","4"),Answer("ship","20"),Answer("close","-36")])!.Completed);
    }

    [Fact]
    public void Strict_bounded_history_and_infeasible_scenarios_fail_closed()
    {
        var d=Fixture();var game=StudioPaperFactory.Seal(d)!;var moves=Perfect();
        foreach(var invalid in new[]{d with {OpeningA3=9},d with {OfficeSheets=10},d with {PackCapacity=0},d with {OpeningRubles=-1},d with {Label="<svg/>"},d with {AuthoredGroupId=""},d with {AuthoredRevision=0}})Assert.Null(StudioPaperFactory.Seal(invalid));
        Assert.Null(game.Replay([moves[0] with {OperationId=Guid.Empty}]));Assert.Null(game.Replay([null]));Assert.Null(game.Replay([moves[0] with {Kind="award"}]));
        Assert.Null(game.Replay([moves[0] with {Challenge="cut:remedial"}]));Assert.Null(game.Replay([moves[0] with {Answer="1e1"}]));Assert.Null(game.Replay([moves[0] with {Answer="10 листов"}]));
        Assert.Null(game.Replay([moves[1]]));Assert.Null(game.Replay([..moves,Answer("close","64")]));Assert.True(game.Replay([..moves,moves[^1]])!.Completed);
        Assert.Equal(1,game.Replay(Enumerable.Repeat(moves[0],80).ToArray())!.Steps);Assert.Null(game.Replay(Enumerable.Repeat(moves[0],81).ToArray()));
        var manyWrong=Enumerable.Range(0,80).Select(i=>Answer("cut", "99",i==0?"primary":"remedial")).ToArray();
        var bounded=game.Replay(manyWrong)!;Assert.Equal(80,bounded.Errors);Assert.Equal(80,bounded.Steps);Assert.Equal(game.Replay([])!.Resources,bounded.Resources);
    }
}
