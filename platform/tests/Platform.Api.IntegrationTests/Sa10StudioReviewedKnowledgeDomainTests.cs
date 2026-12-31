using System.Text.Json;
using TestingHosting.Platform.Studio;
using TestingHosting.Platform.Studio.Knowledge;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class Sa10StudioReviewedKnowledgeDomainTests
{
    [Theory]
    [InlineData("Development",true,true,true)]
    [InlineData("Testing",true,true,true)]
    [InlineData("Production",true,true,false)]
    [InlineData("production",true,true,false)]
    [InlineData("Development",false,true,false)]
    [InlineData("Development",true,false,false)]
    public void GateRequiresBothFlagsAndNeverProduction(string env,bool bank,bool review,bool expected)=>
        Assert.Equal(expected,StudioReviewedKnowledgeEndpoints.GateEnabled(env,bank,review));

    [Theory]
    [InlineData("Absent","Absent","Absent")]
    [InlineData("Ready","Ready","Ready")]
    [InlineData("Ready","Absent","Partial")]
    [InlineData("Absent","Ready","Partial")]
    [InlineData("Partial","Ready","Partial")]
    [InlineData("Ready","Partial","Partial")]
    [InlineData("Partial","Absent","Partial")]
    [InlineData("Absent","Partial","Partial")]
    [InlineData("Partial","Partial","Partial")]
    public void SchemaRequiresBothRelationsAndLedger(string heads,string evidence,string expected)=>
        Assert.Equal(expected,StudioReviewedKnowledgeStore.CombineSchema(
            Enum.Parse<StudioSchemaReadiness.State>(heads),Enum.Parse<StudioSchemaReadiness.State>(evidence)).ToString());

    [Fact]
    public void ExactPinAndUnaidedConfirmationCannotBeInferredOrDuplicated()
    {
        var id=Guid.NewGuid();var skill=Guid.NewGuid();var digest=new string('a',64);
        var pin=new StudioReviewedKnowledgeStore.ReviewPin(id,skill,digest,4,true);
        var label=new StudioReviewedKnowledgeStore.Skill(skill,"Fixture",digest,4,"ОГЭ","Математика");
        Assert.True(StudioReviewedKnowledgeStore.ValidPin(pin));
        Assert.False(StudioReviewedKnowledgeStore.ValidPin(pin with{ConfirmedUnaided=false}));
        Assert.False(StudioReviewedKnowledgeStore.ValidPin(pin with{SkillDigest="guessed"}));
        Assert.Null(StudioReviewedKnowledgeStore.Choose([label],pin with{SkillPosition=5}));
        Assert.Null(StudioReviewedKnowledgeStore.Choose([label,label],pin));
        Assert.Null(StudioReviewedKnowledgeStore.Choose([label],pin with{SkillDigest=new string('b',64)}));
        Assert.Equal(label,StudioReviewedKnowledgeStore.Choose([label],pin));
        Assert.NotEqual(StudioReviewedKnowledgeStore.ReviewDigest(id,skill,pin),StudioReviewedKnowledgeStore.ReviewDigest(id,skill,pin with{SkillPosition=5}));
    }

    [Fact]
    public void CompletedSubmissionDigestRequiresExactImmutableRowsAndSameTimestamp()
    {
        var assignment=Guid.NewGuid();var itemId=Guid.NewGuid();var now=DateTimeOffset.UnixEpoch;var digest=new string('a',64);
        var item=new StudioBankAssessmentStore.Item(itemId,1,Guid.NewGuid(),1,digest,digest,digest,"exact");
        var answer=new StudioBankAssessmentStore.Answer(itemId,"2",true,"exact",now);
        var header=new StudioBankAssessmentStore.Header(assignment,digest,now,now,Guid.NewGuid(),
            StudioReviewedKnowledgeStore.Hash(new[]{new{itemId,answer=answer.Text}}));
        Assert.NotNull(StudioReviewedKnowledgeStore.Completed(header,[item],[answer]));
        Assert.Null(StudioReviewedKnowledgeStore.Completed(header with{SubmittedAt=null},[item],[answer]));
        Assert.Null(StudioReviewedKnowledgeStore.Completed(header,[item],[answer with{Text="3"}]));
        Assert.Null(StudioReviewedKnowledgeStore.Completed(header,[item],[answer with{SubmittedAt=now.AddSeconds(1)}]));
        Assert.Null(StudioReviewedKnowledgeStore.Completed(header,[item],[answer,answer]));
        Assert.Null(StudioReviewedKnowledgeStore.Completed(header,[item with{Position=2}],[answer]));
        Assert.Null(StudioReviewedKnowledgeStore.Completed(header,[item],[answer with{Kind="manual"}]));
    }
    [Fact]
    public void SubmittedBlankDoesNotDisqualifyOtherIndependentExactItemsOrCountAsEvidence()
    {
        var assignment=Guid.NewGuid();var now=DateTimeOffset.UnixEpoch;var digest=new string('a',64);
        var exact=new StudioBankAssessmentStore.Item(Guid.NewGuid(),1,Guid.NewGuid(),1,digest,digest,digest,"exact");
        var blank=new StudioBankAssessmentStore.Item(Guid.NewGuid(),2,Guid.NewGuid(),1,digest,digest,digest,"exact");
        var answer=new StudioBankAssessmentStore.Answer(exact.ItemId,"2",true,"exact",now);
        var omitted=new StudioBankAssessmentStore.Answer(blank.ItemId,null,null,"exact",now);
        var header=new StudioBankAssessmentStore.Header(assignment,digest,now,now,Guid.NewGuid(),
            StudioBankAssessmentStore.SubmissionDigest([(exact.ItemId,answer.Text),(blank.ItemId,omitted.Text)]));
        var completed=StudioReviewedKnowledgeStore.Completed(header,[blank,exact],[omitted,answer]);
        Assert.NotNull(completed);
        Assert.Equal(exact.ItemId,completed.Items[0].Item.ItemId);
        Assert.Null(StudioReviewedKnowledgeStore.Completed(header,[exact,blank],[answer,omitted with{Text=""}]));
        var rubric=new TestingHosting.Platform.Practice.PracticePrivateAnswer("""{"kind":"exact","accepted":["2"]}""","[]","ОГЭ","Математика","exact",null);
        Assert.True(StudioReviewedKnowledgeStore.Reviewable(completed.Items[0],new(exact,"Synthetic",rubric)));
        Assert.False(StudioReviewedKnowledgeStore.Reviewable(completed.Items[1],new(blank,"Synthetic",rubric)));
        Assert.Equal(StudioReviewedKnowledgeStore.Hash(new[]{new{itemId=exact.ItemId,answer=answer.Text}}),
            StudioBankAssessmentStore.SubmissionDigest([(exact.ItemId,answer.Text)])); // pre-fix non-null identity preserved
    }

    [Fact]
    public void RecomputedNativeCorrectnessRejectsBlankManualAndContradictoryRows()
    {
        var digest=new string('a',64);var id=Guid.NewGuid();var item=new StudioBankAssessmentStore.Item(id,1,Guid.NewGuid(),1,digest,digest,digest,"exact");
        var rubric=new TestingHosting.Platform.Practice.PracticePrivateAnswer("""{"kind":"exact","accepted":["0.5"]}""","[]","ОГЭ","Математика","exact",null);
        var resolved=new StudioBankAssessmentStore.Resolved(item,"Synthetic",rubric);
        var answer=new StudioBankAssessmentStore.Answer(id,"0,5",true,"exact",DateTimeOffset.UnixEpoch);
        Assert.True(StudioReviewedKnowledgeStore.Reviewable(new(item,answer),resolved));
        Assert.True(StudioReviewedKnowledgeStore.Reviewable(new(item,answer with{Text="2",Correct=false}),resolved));
        Assert.False(StudioReviewedKnowledgeStore.Reviewable(new(item,answer with{Correct=false}),resolved));
        Assert.False(StudioReviewedKnowledgeStore.Reviewable(new(item,answer with{Text=" "}),resolved));
        Assert.False(StudioReviewedKnowledgeStore.Reviewable(new(item,answer with{Correct=null}),resolved));
        Assert.False(StudioReviewedKnowledgeStore.Reviewable(new(item,answer),resolved with{Item=item with{TaskRevision=2}}));
        Assert.False(StudioReviewedKnowledgeStore.Reviewable(new(item with{AnswerKind="manual"},answer with{Kind="manual",Correct=null}),resolved));
    }

}
