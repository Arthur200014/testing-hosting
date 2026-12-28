using TestingHosting.Platform.Homework;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StructuredHomeworkMatchingTests
{
    [Fact]
    public void FindsFeasibleOverlappingEquivalentPoolsThatGreedyRejects()
    {
        IReadOnlyList<IReadOnlyList<string>> pools = [["a","b"],["a","c"],["a","c"]];
        Assert.True(StructuredHomeworkMatching.TryAssign(pools, x => x, out var selected));
        Assert.Equal(new[]{"b","c","a"}, selected);
        Assert.True(StructuredHomeworkMatching.TryAssign(pools, x => x, out var again));
        Assert.Equal(selected, again);
        for (var i = 0; i < pools.Count; i++) Assert.Contains(selected[i],pools[i]);
    }

    [Fact]
    public void CanReassignSeveralDependentSlotsInOneAugmentingPath()
    {
        IReadOnlyList<IReadOnlyList<string>> pools = [["a","b"],["b","c"],["c","d"],["a","b"]];
        Assert.True(StructuredHomeworkMatching.TryAssign(pools,x=>x,out var selected));
        Assert.Equal(new[]{"a","c","d","b"},selected);
    }

    [Fact]
    public void NarrowPoolsAreOptimizedButOriginalSlotOrderIsPreserved()
    {
        IReadOnlyList<IReadOnlyList<string>> pools = [["a","b","c"],["a"],["b"]];
        Assert.True(StructuredHomeworkMatching.TryAssign(pools, x => x, out var selected));
        Assert.Equal(new[]{"c","a","b"}, selected);
    }

    private sealed record Pin(Guid Id,int Revision);

    [Fact]
    public void RevisionsOfTheSameTaskAreOneResourceAndCannotBeAssignedTwice()
    {
        var id = Guid.NewGuid();
        var first = new Pin(id,1);
        var second = new Pin(id,2);
        IReadOnlyList<IReadOnlyList<Pin>> duplicate = [[first],[second]];
        Assert.False(StructuredHomeworkMatching.TryAssign(duplicate,x=>x.Id,out var none,out var limited));
        Assert.False(limited);
        Assert.Empty(none);
        var alternative = new Pin(Guid.NewGuid(),3);
        IReadOnlyList<IReadOnlyList<Pin>> pools = [[first,alternative],[second]];
        Assert.True(StructuredHomeworkMatching.TryAssign(pools,x=>x.Id,out var selected));
        Assert.Equal(new[]{alternative,second},selected);
    }

    private sealed record Family(string Provider,string Stimulus,StructuredHomeworkSelectionPin[] Pins);
    private static Family Group(string provider,string stimulus,int revision) =>
        new(provider,stimulus,Enumerable.Range(1,5).Select(n =>
            new StructuredHomeworkSelectionPin(Guid.NewGuid(),revision,"ОГЭ","Математика",provider,n,stimulus,n)).ToArray());

    [Fact]
    public void EquivalentGroupsMoveAsOneCompleteProviderQualifiedResource()
    {
        var a = Group("bank-A","same-stimulus",1);
        var b = Group("bank-B","same-stimulus",2);
        var c = Group("bank-C","other-stimulus",3);
        IReadOnlyList<IReadOnlyList<Family>> pools = [[a,b],[a,c],[a,c]];
        Assert.True(StructuredHomeworkMatching.TryAssign(pools,x=>(x.Provider,x.Stimulus),out var selected));
        Assert.Equal(new[]{b,c,a},selected);
        Assert.Equal(3,selected.Select(x=>(x.Provider,x.Stimulus)).Distinct().Count());
        Assert.Equal(15,selected.SelectMany(x=>x.Pins).Select(x=>x.Id).Distinct().Count());
        var expected = new[]{b,c,a};
        for (var i = 0; i < selected.Length; i++)
        {
            var family=selected[i];
            StructuredHomeworkSelection.Validate(family.Pins);
            Assert.Equal(Enumerable.Range(1,5),family.Pins.Select(x=>x.Number));
            Assert.All(family.Pins,pin=>Assert.Equal(family.Provider,pin.Provider));
            // No recomputation of selected task revisions or mixing stems.
            Assert.Same(expected[i],family);
            Assert.Same(expected[i].Pins,family.Pins);
        }
    }

    [Fact]
    public void EmptyAndImpossibleSelectionsHaveUnambiguousAtomicResults()
    {
        IReadOnlyList<IReadOnlyList<string>> empty = [];
        Assert.True(StructuredHomeworkMatching.TryAssign(empty,x=>x,out var selected));
        Assert.Empty(selected);

        IReadOnlyList<IReadOnlyList<string>> noCandidate = [["a"],[]];
        Assert.False(StructuredHomeworkMatching.TryAssign(noCandidate,x=>x,out selected,out var limited));
        Assert.Empty(selected);
        Assert.False(limited);

        IReadOnlyList<IReadOnlyList<string>> impossible = [["a","b"],["a","b"],["a","b"]];
        Assert.False(StructuredHomeworkMatching.TryAssign(impossible,x=>x,out selected,out limited));
        Assert.Empty(selected);
        Assert.False(limited);
    }

    [Fact]
    public void WorkBudgetAndPoolBoundsFailClosedWithoutPartialAssignments()
    {
        IReadOnlyList<IReadOnlyList<string>> pools = [["a","b"],["a","c"],["a","c"]];
        Assert.False(StructuredHomeworkMatching.TryAssign(pools,x=>x,out var partial,out var limited,candidateProbeBudget:2));
        Assert.True(limited);
        Assert.Empty(partial);

        var tooManySlots = Enumerable.Repeat<IReadOnlyList<string>>(["a"],StructuredHomeworkMatching.MaxSlots+1).ToArray();
        Assert.False(StructuredHomeworkMatching.TryAssign(tooManySlots,x=>x,out partial,out limited));
        Assert.True(limited);
        Assert.Empty(partial);

        IReadOnlyList<IReadOnlyList<string>> tooLargePool = [Enumerable.Repeat("a",StructuredHomeworkMatching.MaxCandidatesPerSlot+1).ToArray()];
        Assert.False(StructuredHomeworkMatching.TryAssign(tooLargePool,x=>x,out partial,out limited));
        Assert.True(limited);
        Assert.Empty(partial);
    }
}
