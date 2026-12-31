using System.Text.Json;
using TestingHosting.Platform.Practice;
using TestingHosting.Platform.Studio;
using TestingHosting.Platform.Studio.Knowledge;
using TestingHosting.Platform.Studio.Mechanics;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioFormativeKnowledgeTests
{
    private static readonly JsonSerializerOptions Wire=new(JsonSerializerDefaults.Web);
    private static readonly KnowledgeScope Scope=new(Guid.NewGuid(),Guid.NewGuid());
    private static readonly BktParameters Parameters=new(.2m,.1m,.2m,.1m);
    private static StudioPersonalStore.AssignmentRow Row(JsonElement block)=>new(Guid.NewGuid(),Guid.NewGuid(),7,
        Guid.NewGuid(),null,Scope.LearnerMembershipId,Guid.NewGuid(),null,DateTimeOffset.UnixEpoch,"Проверка",
        JsonSerializer.Serialize(new{schemaVersion=1,title="Проверка",pages=new[]{new{id="p",blocks=new[]{block}}}},Wire));
    private static StudioFormativeGameStore.Stored Stored<T>(params T[] commands)=>new(commands.Length,JsonSerializer.Serialize(commands,Wire));
    private static StudioMazeCommand Answer(string node,string value)=>new(Guid.NewGuid(),node,"answer",value);
    private static StudioMazeCommand Continue(string node)=>new(Guid.NewGuid(),node,"continue");

    [Fact]
    public void ActualMazeStorePrefixAndReducerPreserveFirstFailureAfterRemediation()
    {
        var row=Row(StudioMazeTests.MazeBlock());var wrong=Answer("q1","5");var retry=Answer("q1","6");var next=Answer("q2","b");
        var stored=Stored(wrong,Continue("c1"),retry,next);
        var cues=StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"maze-a",stored);
        Assert.Collection(cues, first=>{Assert.Equal(wrong.OperationId,first.OperationId);Assert.Equal(1,first.LocalPrefix);Assert.False(first.Correct);},
            second=>{Assert.Equal(next.OperationId,second.OperationId);Assert.Equal(4,second.LocalPrefix);Assert.True(second.Correct);});
        Assert.DoesNotContain(cues,c=>c.OperationId==retry.OperationId);
        Assert.Empty(StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"maze-a",Stored(wrong,wrong)));
        Assert.Empty(StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"maze-a",Stored(next)));
        Assert.Empty(StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"maze-a",stored with{Revision=500}));
        Assert.Empty(StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"missing",stored));
        Assert.Empty(StudioFormativeHistoryEvidence.InspectCommitted(Scope with{LearnerMembershipId=Guid.NewGuid()},row,"maze-a",stored));
    }

    [Fact]
    public void ActualSafeStoreKeepsOnlyFirstPrimaryResponsesAndNoRemedialOrCodeCredit()
    {
        var row=Row(StudioSafeQuestNativeTests.Block());var wrong=StudioSafeQuestNativeTests.Answer("sign","primary","6");
        var fix=StudioSafeQuestNativeTests.Answer("sign","remedial","-2");var retry=StudioSafeQuestNativeTests.Answer("sign","primary","-6");
        var eq=StudioSafeQuestNativeTests.Answer("eq","primary","4");var frac=StudioSafeQuestNativeTests.Answer("frac","primary","1");
        var open=new SafeQuestCommand(Guid.NewGuid(),"open",Answer:"827");
        var cues=StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"safe-a",Stored(wrong,fix,retry,eq,frac,open));
        Assert.Equal(new[]{wrong.OperationId,eq.OperationId,frac.OperationId},cues.Select(c=>c.OperationId));
        Assert.Equal(new[]{false,true,true},cues.Select(c=>c.Correct));Assert.Equal(new[]{1,4,5},cues.Select(c=>c.LocalPrefix));
    }

    [Fact]
    public void ActualDetectiveStoreHintAndScaffoldingCannotBecomeIndependentCredit()
    {
        var row=Row(StudioDetectiveNativeTests.Block(1));
        var hint=new StudioDetectiveCommand(Guid.NewGuid(),"case-a","hint");
        var find=new StudioDetectiveCommand(Guid.NewGuid(),"case-a","find","l3");
        var classify=new StudioDetectiveCommand(Guid.NewGuid(),"case-a","classify","c3");
        var repair=new StudioDetectiveCommand(Guid.NewGuid(),"case-a","repair",TokenIds:["t3","t6","t1"]);
        var cue=Assert.Single(StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"detective-a",Stored(hint,find,classify,repair)));
        Assert.Equal(find.OperationId,cue.OperationId);Assert.True(cue.Correct);Assert.True(cue.RecordedHint);Assert.Equal(2,cue.LocalPrefix);
        var (receipt,pin)=SyntheticReceipt(cue);
        Assert.Null(StudioFormativeHistoryEvidence.Promote(cue,receipt,pin));
        var withoutHint=Assert.Single(StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"detective-a",Stored(find,classify,repair)));
        Assert.False(withoutHint.RecordedHint);Assert.Equal(find.OperationId,withoutHint.OperationId);
    }

    [Fact]
    public void ActualPaperFactoryStoreRetainsFirstPrimaryAndFlagsLaterGuidedOrders()
    {
        var row=Row(StudioPaperFactoryNativeTests.Block());var wrong=StudioPaperFactoryNativeTests.Answer("cut","11");
        var remediation=StudioPaperFactoryNativeTests.Answer("cut","6","remedial");var retry=StudioPaperFactoryNativeTests.Answer("cut","10");
        var next=StudioPaperFactoryNativeTests.Answer("pack","4");
        var cues=StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"factory-a",Stored(wrong,remediation,retry,next));
        Assert.Collection(cues, first=>{Assert.Equal(wrong.OperationId,first.OperationId);Assert.Equal("cut",first.ChallengeId);Assert.False(first.Correct);Assert.False(first.RecordedHint);},
            second=>{Assert.Equal(next.OperationId,second.OperationId);Assert.Equal("pack",second.ChallengeId);Assert.True(second.Correct);Assert.True(second.RecordedHint);});
        var (receipt,pin)=SyntheticReceipt(cues[1]);Assert.Null(StudioFormativeHistoryEvidence.Promote(cues[1],receipt,pin));
        Assert.Empty(StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"factory-a",Stored(wrong,retry)));
    }

    [Fact]
    public void ActualProofBridgeStoreExcludesHintsFinishAndGuidedOrRepeatedClaims()
    {
        var row=Row(StudioProofBridgeNativeTests.Block());var rules=StudioProofBridgeNativeTests.Fixture().Rules.ToDictionary(r=>r.Id);
        var early=new StudioProofBridgeCommand(Guid.NewGuid(),"finish");
        var wrong=StudioProofBridgeNativeTests.Prove(rules["d04"]);var hint=new StudioProofBridgeCommand(Guid.NewGuid(),"hint");
        var initial=StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"bridge-a",Stored(wrong));
        Assert.False(Assert.Single(initial).Correct);Assert.False(initial[0].RecordedHint);
        var guided=StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"bridge-a",Stored(early,wrong,hint));
        var first=Assert.Single(guided);Assert.Equal(wrong.OperationId,first.OperationId);Assert.True(first.RecordedHint);Assert.False(first.Correct);
        var (receipt,pin)=SyntheticReceipt(first);Assert.Null(StudioFormativeHistoryEvidence.Promote(first,receipt,pin));
        Assert.Empty(StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"bridge-a",Stored(early,hint)));
        Assert.Empty(StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"bridge-a",Stored(wrong,wrong)));
        var ratio=StudioProofBridgeNativeTests.Prove(rules["d02"]);var half=StudioProofBridgeNativeTests.Prove(rules["d03"]);
        var midpoint=StudioProofBridgeNativeTests.Prove(rules["d01"]);var retry=StudioProofBridgeNativeTests.Prove(rules["d04"]);
        var finish=new StudioProofBridgeCommand(Guid.NewGuid(),"finish");
        var repaired=StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"bridge-a",Stored(early,wrong,hint,ratio,half,midpoint,retry,finish));
        Assert.Equal(new[]{wrong.OperationId,ratio.OperationId,half.OperationId,midpoint.OperationId},repaired.Select(c=>c.OperationId));
        Assert.False(repaired[0].Correct);Assert.All(repaired,c=>Assert.True(c.RecordedHint));
    }

    [Fact]
    public void NoReceiptNoMasteryAndSyntheticExactReceiptIsIdempotentNotOfficialGrade()
    {
        var row=Row(StudioMazeTests.MazeBlock());var wrong=Answer("q1","5");
        var cue=Assert.Single(StudioFormativeHistoryEvidence.InspectCommitted(Scope,row,"maze-a",Stored(wrong,Continue("c1"),Answer("q1","6"))));
        var (receipt,pin)=SyntheticReceipt(cue);var other=pin with{Task=new(Guid.NewGuid(),2)};
        var foreign=other with{WorkspaceId=Guid.NewGuid()};var stale=other with{Task=other.Task with{Revision=1}};
        var model=new BayesianKnowledgeModel("fixture-only",[new(pin.SkillPin,Parameters)],
            [new(pin.TaskPin,pin.SkillPin,0),new(other.TaskPin,pin.SkillPin,1),new(stale.TaskPin,pin.SkillPin,2)]);
        Assert.Null(StudioFormativeHistoryEvidence.Promote(cue,null,pin));
        Assert.Null(StudioFormativeHistoryEvidence.Promote(cue,receipt,null));
        Assert.Equal(new SkillMastery(.2m,0),model.Project(Scope,[]).BySkill[pin.SkillPin]);
        Assert.Null(StudioFormativeHistoryEvidence.Next(Scope,model,model.Project(Scope,[]),[other],[other.TaskPin],[]));
        foreach(var bad in new[]{receipt with{IndependentAttested=false},receipt with{CommittedSequence=0},
            receipt with{ReviewedByMembershipId=Guid.Empty},receipt with{Scope=Scope with{LearnerMembershipId=Guid.NewGuid()}},
            receipt with{PublishedVersion=8},receipt with{PublicationSha256=new string('a',64)},
            receipt with{ChallengeId="q2"},receipt with{OperationId=Guid.NewGuid()},receipt with{Task=other.Task},
            receipt with{TaskSha256=new string('b',64)},receipt with{SkillSha256=new string('c',64)}})
            Assert.Null(StudioFormativeHistoryEvidence.Promote(cue,bad,pin));
        Assert.Null(StudioFormativeHistoryEvidence.Promote(cue,receipt,pin with{WorkspaceId=Guid.NewGuid()}));
        var evidence=Assert.IsType<KnowledgeEvidence>(StudioFormativeHistoryEvidence.Promote(cue,receipt,pin));
        Assert.Equal(42,evidence.Sequence);Assert.NotEqual(cue.LocalPrefix,evidence.Sequence);
        Assert.Equal(KnowledgeObservation.IndependentIncorrect,evidence.Observation);
        var mastery=model.Project(Scope,[evidence,evidence]);Assert.Equal(1,mastery.BySkill[pin.SkillPin].IndependentAttempts);
        Assert.Equal(7m/55m,mastery.BySkill[pin.SkillPin].Probability,25);
        Assert.Null(StudioFormativeHistoryEvidence.Next(Scope,model,mastery,[pin,foreign,stale],[pin.TaskPin,other.TaskPin],[evidence]));
        var recommendation=StudioFormativeHistoryEvidence.Next(Scope,model,mastery,[pin,other,stale],[pin.TaskPin,other.TaskPin],[evidence]);
        Assert.Equal(other.TaskPin,recommendation!.Task);Assert.Equal(2,other.Task.Revision);
        var publication=StudioDeliveryDocument.Read(row.Document)!.Value;
        Assert.True(StudioDeliveryDocument.TryNormalize(publication,[],true,out _,out var score));Assert.Equal(new StudioScore(0,0),score);
    }

    // Deliberately test-only: no real reviewed binding or independence sequence
    // exists yet in current persisted StudioFormativeGames rows.
    private static (FormativeKnowledgeReceipt,VerifiedFormativeCatalogPin) SyntheticReceipt(FormativeHistoryCue cue)
    {
        var pin=new VerifiedFormativeCatalogPin(cue.Scope.WorkspaceId,new(Guid.NewGuid(),1),new string('d',64),Guid.NewGuid(),new string('e',64));
        return (new(cue.Scope,cue.AssignmentId,cue.LessonId,cue.PublishedVersion,cue.PublicationSha256,cue.BlockId,cue.Mechanic,cue.ChallengeId,
            cue.OperationId,42,pin.Task,pin.TaskSha256,pin.SkillId,pin.SkillSha256,Guid.NewGuid(),true),pin);
    }
}
