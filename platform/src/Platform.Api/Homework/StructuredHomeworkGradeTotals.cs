namespace TestingHosting.Platform.Homework;

// The maxima are the teacher's explicitly pinned assignment weights (default
// one point), not an inferred official exam scoring table. KnownPoints is only
// provisional while PendingCount > 0; never publish a percentage then.
internal sealed record StructuredHomeworkGradeSummary(decimal KnownPoints, int MaxPoints, int PendingCount, int? ScorePercent);

internal static class StructuredHomeworkGradeTotals
{
    internal static int? Calculate(IReadOnlyList<(decimal? Points, int MaxPoints)> scores) =>
        Summarize(scores).ScorePercent;

    internal static StructuredHomeworkGradeSummary Summarize(IReadOnlyList<(decimal? Points, int MaxPoints)> scores)
    {
        if (scores is null || scores.Count is < 1 or > StructuredHomeworkSelection.MaxTasks)
            throw new ArgumentException("Invalid structured homework grading items.", nameof(scores));

        var total = 0m;
        var maximum = 0;
        var pending = 0;
        foreach (var (points, maxPoints) in scores)
        {
            if (maxPoints is < 1 or > 10 ||
                points is { } awarded && (awarded < 0 || awarded > maxPoints || decimal.Round(awarded, 2) != awarded))
                throw new ArgumentException("Invalid structured homework points.", nameof(scores));

            maximum += maxPoints;
            if (points.HasValue) total += points.Value;
            else pending++;
        }

        int? percent = pending == 0 ? (int)decimal.Round(100m * total / maximum, 0, MidpointRounding.AwayFromZero) : null;
        return new(total, maximum, pending, percent);
    }
}
