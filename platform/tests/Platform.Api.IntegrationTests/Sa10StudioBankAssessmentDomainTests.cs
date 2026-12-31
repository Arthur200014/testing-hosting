using System.Text.Json;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Practice;
using TestingHosting.Platform.Studio;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class Sa10StudioBankAssessmentDomainTests
{
    [Theory]
    [InlineData("Production",true,false)]
    [InlineData("production",true,false)]
    [InlineData("IntegrationTests",false,false)]
    [InlineData("IntegrationTests",true,true)]
    public void Candidate_requires_explicit_flag_and_cannot_enable_in_production(string environment,bool flag,bool expected)
        =>Assert.Equal(expected,StudioBankAssessmentEndpoints.GateEnabled(environment,flag));

    [Theory]
    [InlineData(false,false,false,false,false,false,"Absent")]
    [InlineData(true,true,true,true,true,true,"Ready")]
    [InlineData(true,false,false,false,false,false,"Partial")]
    [InlineData(false,true,false,false,false,false,"Partial")]
    [InlineData(false,false,true,false,false,false,"Partial")]
    [InlineData(true,false,true,false,false,false,"Partial")]
    [InlineData(false,true,true,false,false,false,"Partial")]
    [InlineData(true,true,false,false,false,false,"Partial")]
    [InlineData(false,false,false,true,false,false,"Partial")]
    [InlineData(true,true,true,false,false,false,"Partial")]
    [InlineData(true,true,true,true,false,false,"Partial")]
    [InlineData(true,true,true,false,true,false,"Partial")]
    [InlineData(false,false,false,false,false,true,"Partial")]
    [InlineData(true,true,true,true,true,false,"Partial")]
    [InlineData(true,true,true,true,false,true,"Partial")]
    public void Old_unmigrated_database_skips_bank_queries_and_partial_migration_fails_closed(bool a,bool i,bool s,bool applied,bool columns,bool cancellationApplied,string expected)
        =>Assert.Equal(expected,PracticeRevealGuard.Classify(a,i,s,applied,columns,cancellationApplied).ToString());

    [Theory]
    [InlineData("assignment_withdrawn",true)]
    [InlineData("class_changed",true)]
    [InlineData("duplicate",true)]
    [InlineData("other",true)]
    [InlineData("free form private note",false)]
    [InlineData("submitted",false)]
    [InlineData(null,false)]
    public void Cancellation_only_admits_closed_reasons_and_nonempty_operation(string? reason,bool valid)
    {
        Assert.Equal(valid,StudioBankAssessmentEndpoints.ValidCancellation(new(Guid.NewGuid(),reason)));
        Assert.False(StudioBankAssessmentEndpoints.ValidCancellation(new(Guid.Empty,reason)));
    }

    [Fact]
    public void Assessed_exact_scalars_use_practice_normalization_without_changing_existing_homework()
    {
        var rubric=new PracticePrivateAnswer("""{"kind":"exact","accepted":["0.5"]}""","[]","ОГЭ","Математика","exact",null);
        var comma=JsonSerializer.SerializeToElement("0,5");
        Assert.False(StructuredHomeworkScoring.Score(rubric,comma,default).Correct); // existing native homework compatibility
        Assert.True(StructuredHomeworkScoring.Score(rubric,comma,default,foldExactDecimalSeparator:true).Correct);
        Assert.Equal(PracticeEndpoints.NormalizeScalarAnswer("0.5",true),PracticeEndpoints.NormalizeScalarAnswer("0,5",true));
        Assert.False(StructuredHomeworkScoring.Score(rubric,JsonSerializer.SerializeToElement("1/2"),default,foldExactDecimalSeparator:true).Correct);
        var manual=new PracticePrivateAnswer("""{"kind":"manual"}""","[]","ОГЭ","Математика","manual",null);
        Assert.Null(StructuredHomeworkScoring.Score(manual,JsonSerializer.SerializeToElement("Доказательство"),default,foldExactDecimalSeparator:true).Correct);
        Assert.Null(StructuredHomeworkScoring.Score(rubric,default,default,foldExactDecimalSeparator:true).Correct);
    }
}
