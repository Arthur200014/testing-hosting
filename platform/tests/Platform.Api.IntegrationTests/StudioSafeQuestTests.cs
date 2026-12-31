using System.Text.Json;
using TestingHosting.Platform.Practice;
using TestingHosting.Platform.Studio.Mechanics;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioSafeQuestTests
{
    private static PracticeTaskPin Pin(int n)=>new(Guid.Parse($"00000000-0000-4000-8000-{n:D12}"),1);
    internal static SafeQuestDefinition Fixture()=>new("Сейф вычислений",[
        new("fraction","Дроби",new(Pin(1),"Вычислите 3/4 + 1/4.","numeric",CorrectNumber:1,Tolerance:0),
            new(Pin(2),"Вычислите 1/5 + 2/5.","numeric",CorrectNumber:.6,Tolerance:0),"8"),
        new("sign","Знаки",new(Pin(3),"Найдите значение −3 × 2.","choice",[new("plus","6"),new("minus","−6")],CorrectChoice:"minus"),
            new(Pin(4),"Какой знак у произведения двух отрицательных чисел?","choice",[new("pos","Плюс"),new("neg","Минус")],CorrectChoice:"pos"),"2"),
        new("equation","Уравнения",new(Pin(5),"Решите 2x + 5 = 13.","numeric",CorrectNumber:4,Tolerance:0),
            new(Pin(6),"Решите x + 5 = 9.","numeric",CorrectNumber:4,Tolerance:0),"7")]);
    private static SafeQuestCommand Answer(string pocket,int pin,string answer)=>new(Guid.NewGuid(),"answer",pocket,answer,pocket+":"+(pin%2==1?"primary":"remedial"));
    private static SafeQuestCommand Open(string code)=>new(Guid.NewGuid(),"open",Answer:code);

    [Fact]
    public void Independent_order_wrong_answer_requires_scored_remediation_and_all_clues_unlock_safe()
    {
        var game=Assert.IsType<StudioSafeQuest>(StudioSafeQuest.Seal(Fixture()));
        var wrong=Answer("sign",3,"plus");var eq=Answer("equation",5,"4");var wrongRemedy=Answer("sign",4,"neg");
        var remedy=Answer("sign",4,"pos");var fractions=Answer("fraction",1,"1,0");var signs=Answer("sign",3,"minus");
        var open=Open("827");
        var state=Assert.IsType<SafeQuestState>(game.Replay([wrong,eq]));
        Assert.False(state.Ready);Assert.Equal("remedial",state.Pockets[1].Phase);Assert.Equal("sign:remedial",state.Pockets[1].Question!.Challenge);
        Assert.Equal("earned",state.Pockets[2].Phase);Assert.Equal("7",state.Pockets[2].Fragment);
        Assert.Null(state.Pockets[1].Fragment);Assert.Null(game.Replay([wrong,signs])); // no bypass or stale task pin
        Assert.Null(game.Replay([wrong,eq,open])); // partial code cannot open
        state=Assert.IsType<SafeQuestState>(game.Replay([wrong,eq,wrongRemedy,remedy]));
        Assert.Equal("primary",state.Pockets[1].Phase);Assert.Equal(2,state.Pockets[1].Errors);Assert.Null(state.Pockets[1].Fragment);
        state=Assert.IsType<SafeQuestState>(game.Replay([wrong,eq,wrongRemedy,remedy,fractions,signs,Open("872")]));
        Assert.True(state.Ready);Assert.False(state.Opened);Assert.Equal("wrong_code",state.LastResult);
        state=Assert.IsType<SafeQuestState>(game.Replay([wrong,eq,wrongRemedy,remedy,fractions,signs,open,open]));
        Assert.True(state.Opened);Assert.Equal(7,state.Steps);Assert.Equal(["8","2","7"],state.Pockets.Select(p=>p.Fragment));
        Assert.Null(game.Replay([wrong,eq,wrongRemedy,remedy,fractions,signs,open,Open("827")]));
    }

    [Fact]
    public void Projection_is_private_until_earned_and_definition_is_sealed_against_author_mutation()
    {
        var authored=Fixture();var game=Assert.IsType<StudioSafeQuest>(StudioSafeQuest.Seal(authored));
        authored.Locks[1].Primary.Options![1]=new("changed","Новая подсказка");authored.Locks[0]=authored.Locks[0] with {Fragment="0"};
        var initial=Assert.IsType<SafeQuestState>(game.Replay([]));var json=JsonSerializer.Serialize(initial);
        Assert.All(initial.Pockets,p=>Assert.Null(p.Fragment));Assert.All(initial.Pockets,p=>Assert.NotNull(p.Question));
        Assert.DoesNotContain("CorrectChoice",json,StringComparison.OrdinalIgnoreCase);Assert.DoesNotContain("CorrectNumber",json,StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Tolerance",json,StringComparison.OrdinalIgnoreCase);Assert.DoesNotContain(Pin(1).Id.ToString(),json,StringComparison.OrdinalIgnoreCase);Assert.DoesNotContain("Remedial",json,StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Новая подсказка",json);Assert.Equal("minus",initial.Pockets[1].Question!.Options![1].Id);
        Assert.Equal("8",game.Replay([Answer("fraction",1,"1")])!.Pockets[0].Fragment);
    }

    [Fact]
    public void Strict_validation_and_invalid_history_never_mutate_state()
    {
        var def=Fixture();var game=Assert.IsType<StudioSafeQuest>(StudioSafeQuest.Seal(def));
        Assert.Null(StudioSafeQuest.Seal(def with {Locks=[def.Locks[0],def.Locks[0],def.Locks[2]]}));
        Assert.Null(StudioSafeQuest.Seal(def with {Locks=[def.Locks[0],def.Locks[1],def.Locks[2] with {Fragment="XX"}]}));
        Assert.Null(StudioSafeQuest.Seal(def with {Locks=[def.Locks[0],def.Locks[1],def.Locks[2] with {Primary=def.Locks[2].Primary with {Pin=Pin(1)}}]}));
        Assert.Null(StudioSafeQuest.Seal(def with {Locks=[def.Locks[0],def.Locks[1],def.Locks[2] with {Primary=def.Locks[2].Primary with {Prompt="<svg/>"}}]}));
        Assert.Null(StudioSafeQuest.Seal(def with {Locks=[def.Locks[0],def.Locks[1],def.Locks[2] with {Primary=def.Locks[2].Primary with {CorrectNumber=double.NaN}}]}));
        var move=Answer("fraction",1,"1");
        Assert.Null(game.Replay([move,move with {Answer="5"}]));Assert.Null(game.Replay([move,Answer("fraction",1,"1")]));
        Assert.Null(game.Replay([Answer("sign",3,"forged")]));Assert.Null(game.Replay([Answer("equation",5,"4e0")]));
        Assert.Null(game.Replay([move with {Challenge="fraction:remedial"}]));Assert.Null(game.Replay([move with {Challenge="equation:primary"}]));
        Assert.Null(game.Replay([move with {OperationId=Guid.Empty}]));Assert.Null(game.Replay([null]));
        Assert.Null(game.Replay(Enumerable.Repeat(move,81).ToArray()));Assert.Equal(1,game.Replay(Enumerable.Repeat(move,80).ToArray())!.Steps);
        Assert.Equal(0,game.Replay([])!.Steps);
    }
}
