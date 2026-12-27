using TestingHosting.Platform.Practice;
using Microsoft.AspNetCore.Http.HttpResults;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeLinkedFamilyTests
{
    [Fact]
    public void ExactRequestIsBoundedToOneTeacherFamilyWithoutCompetingFilters()
    {
        bool Check(string? provider="bank",string? stimulus="set",string? exam="ОГЭ",string? subject="Математика",
            int? number=null,string? topic=null,string? subtopic=null,string? bank=null,string? difficulty=null,
            string? search=null,int? offset=0,int? limit=5)
            =>PracticeLinkedFamily.ValidRequest(provider,stimulus,exam,subject,number,topic,subtopic,bank,difficulty,search,offset,limit);
        Assert.True(Check());
        Assert.True(Check(bank:"source-bank"));
        Assert.False(Check(provider:null));Assert.False(Check(stimulus:null));
        Assert.False(Check(provider:new string('a',101)));Assert.False(Check(stimulus:"a\nb"));
        Assert.False(Check(exam:"ЕГЭ"));Assert.False(Check(subject:"Информатика"));
        Assert.False(Check(number:1));Assert.False(Check(topic:"topic"));Assert.False(Check(subtopic:"prototype"));
        Assert.False(Check(difficulty:"2"));Assert.False(Check(search:"p"));Assert.False(Check(offset:1));Assert.False(Check(limit:6));
    }

    [Fact]
    public async Task StudentCannotRequestExactTeacherFilterEvenBeforeAnyDatabaseRead()
    {
        var actor=new PracticeActor(Guid.NewGuid(),Guid.NewGuid(),"student");
        var result=await PracticeLinkedFamily.ReadAsync(null!,actor,"provider","stimulus",null,CancellationToken.None);
        Assert.IsType<ForbidHttpResult>(result);
    }

    [Fact]
    public void AllFiveExactPinsAreRequiredIncludingProviderBankAndOrderedPositions()
    {
        var rows=Enumerable.Range(1,5).Select(i=>new PracticeLinkedCandidate("provider-a","stimulus",i,i,Guid.NewGuid(),1,true)).ToArray();
        Assert.True(PracticeLinkedFamily.ValidGroup(rows,"provider-a","stimulus"));
        Assert.False(PracticeLinkedFamily.ValidGroup(rows[..4],"provider-a","stimulus"));
        Assert.False(PracticeLinkedFamily.ValidGroup([..rows,rows[0]],"provider-a","stimulus"));
        Assert.False(PracticeLinkedFamily.ValidGroup(rows.Reverse().ToArray(),"provider-a","stimulus"));
        foreach(var changed in new[]{rows[4] with {Provider="provider-b"},rows[4] with {StimulusId="other"},rows[4] with {Position=4},
            rows[4] with {InBank=false},rows[4] with {Id=rows[0].Id},rows[4] with {Revision=0},rows[4] with {Number=4}})
            Assert.False(PracticeLinkedFamily.ValidGroup([..rows[..4],changed],"provider-a","stimulus"));
    }
}
