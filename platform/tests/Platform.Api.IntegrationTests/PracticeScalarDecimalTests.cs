using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeScalarDecimalTests
{
    [Theory]
    [InlineData("0,5", "0.5")]
    [InlineData("  0,5  ", "0.5")]
    [InlineData("−0,5", "-0.5")]
    [InlineData("+12,345", "+12.345")]
    [InlineData("0.5", "0.5")]
    [InlineData("000,500", "000.500")]
    [InlineData("123", "123")]
    [InlineData("0,5,0", "0,5,0")]
    [InlineData("0,5.0", "0,5.0")]
    [InlineData("1.234,56", "1.234,56")]
    [InlineData("1 234,56", "1 234,56")]
    [InlineData("0, 5", "0, 5")]
    [InlineData("0 ,5", "0 ,5")]
    [InlineData("0,5 м", "0,5 м")]
    [InlineData("x=0,5", "x=0,5")]
    [InlineData("0,5e1", "0,5e1")]
    [InlineData(".5", ".5")]
    [InlineData(",5", ",5")]
    [InlineData("0,", "0,")]
    [InlineData("-,5", "-,5")]
    [InlineData("-+0,5", "-+0,5")]
    [InlineData("٠,٥", "٠,٥")]
    [InlineData("ёлка, йод", "ёлка, йод")]
    public void ExactScalarCanonicalizesOnlyCompleteDecimal(string input,string expected)
        =>Assert.Equal(expected,PracticeEndpoints.NormalizeScalarAnswer(input,true));

    [Theory]
    [InlineData("0,5", "0,5")]
    [InlineData(" −0,5 ", "-0,5")]
    [InlineData("0.5", "0.5")]
    public void ChoiceKeepsExistingExactSpelling(string input,string expected)
        =>Assert.Equal(expected,PracticeEndpoints.NormalizeScalarAnswer(input,false));

    [Fact]
    public void OrderedTableCellsKeepDecimalPunctuationExact()
    {
        var spec=new PracticeOrderedTableSpec(1,1,1);
        string[][][] accepted=[[["0,5"]]];
        Assert.True(PracticeOrderedTable.TryNormalize(spec,[["0.5"]],true,out var dot));
        Assert.False(PracticeOrderedTable.Matches(spec,accepted,dot));
        Assert.True(PracticeOrderedTable.TryNormalize(spec,[[" 0,5 "]],true,out var comma));
        Assert.True(PracticeOrderedTable.Matches(spec,accepted,comma));
    }
}
