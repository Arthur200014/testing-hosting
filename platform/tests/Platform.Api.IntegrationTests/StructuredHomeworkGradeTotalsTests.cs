using TestingHosting.Platform.Homework;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StructuredHomeworkGradeTotalsTests
{
    [Fact]
    public void UsesActualWeightedPointsInsteadOfCountingCorrectFlags()
    {
        // One correctly graded one-point item and one wrong three-point item.
        var summary = StructuredHomeworkGradeTotals.Summarize([(1m,1),(0m,3)]);
        Assert.Equal(new StructuredHomeworkGradeSummary(1m,4,0,25), summary);
        // Full first-part point, zero on another, teacher's partial 1.5/3.
        Assert.Equal(new StructuredHomeworkGradeSummary(2.5m,5,0,50),
            StructuredHomeworkGradeTotals.Summarize([(1m,1),(0m,1),(1.5m,3)]));
    }

    [Fact]
    public void ManualPendingIsNotZeroAndCannotPublishAFinalPercentage()
    {
        var summary = StructuredHomeworkGradeTotals.Summarize([(1m,1),(null,3),(0m,1)]);
        Assert.Equal(new StructuredHomeworkGradeSummary(1m,5,1,null), summary);
        Assert.Null(StructuredHomeworkGradeTotals.Calculate([(null,2)]));
        // Explicit teacher judgement of zero completes the previously pending
        // item; it is now incorrect evidence, unlike the null state.
        Assert.Equal(20,StructuredHomeworkGradeTotals.Calculate([(1m,1),(0m,3),(0m,1)]));
    }

    [Fact]
    public void PercentageRoundsOnceAfterExactDecimalAggregation()
    {
        Assert.Equal(13,StructuredHomeworkGradeTotals.Calculate([(1m,8)]));
        Assert.Equal(33,StructuredHomeworkGradeTotals.Calculate([(1m,3)]));
        Assert.Equal(67,StructuredHomeworkGradeTotals.Calculate([(2m,3)]));
        Assert.Equal(0,StructuredHomeworkGradeTotals.Calculate([(0m,10)]));
        Assert.Equal(100,StructuredHomeworkGradeTotals.Calculate([(1m,1),(10m,10)]));
        Assert.Equal(100,StructuredHomeworkGradeTotals.Calculate(Enumerable.Repeat(((decimal?)10m,10),50).ToArray()));
    }

    [Fact]
    public void RejectsInvalidPointBoundsEvenWhenAnotherItemIsPending()
    {
        Assert.Throws<ArgumentException>(() => StructuredHomeworkGradeTotals.Calculate([]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkGradeTotals.Calculate([(null,0)]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkGradeTotals.Calculate([(null,11)]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkGradeTotals.Calculate([(null,1),(-1m,3)]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkGradeTotals.Calculate([(null,1),(3.01m,3)]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkGradeTotals.Calculate([(null,1),(1.001m,3)]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkGradeTotals.Calculate(Enumerable.Repeat(((decimal?)1m,1),51).ToArray()));
    }
}
