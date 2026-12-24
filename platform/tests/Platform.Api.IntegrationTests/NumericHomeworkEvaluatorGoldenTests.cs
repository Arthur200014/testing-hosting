using System.Security.Cryptography;
using System.Text;
using TestingHosting.Platform.Homework;

namespace TestingHosting.Platform.IntegrationTests;

/// <summary>Independent table of deterministic numerical decisions. A result is
/// advisory evidence, never authority to mutate homework or learner reports.</summary>
public sealed class NumericHomeworkEvaluatorGoldenTests
{
    // Exact arithmetic, locale, precision and domain boundaries. Expected/tolerance
    // strings are normalized independently before the evaluator consumes them.
    [Theory]
    [InlineData("-3", "0", "-3", "match", "-3", 100)]
    [InlineData("0", "0", "-0", "match", "0", 100)]
    [InlineData("7", "0", "+7", "match", "7", 100)]
    [InlineData("5/4", "0", "1,25", "match", "5/4", 100)]
    [InlineData("5/4", "0", " 1.250 ", "match", "5/4", 100)]
    [InlineData("5/4", "0", "1,250", "match", "5/4", 100)]
    [InlineData("0,5", "0", "1/2", "match", "1/2", 100)]
    [InlineData("1/2", "0", ".5", "match", "1/2", 100)]
    [InlineData("-1/2", "0", "1/-2", "match", "-1/2", 100)]
    [InlineData("-1/2", "0", "−0,5", "match", "-1/2", 100)]
    [InlineData("0.3", "0.01", "0.29", "match", "29/100", 100)]
    [InlineData("0.3", "1/100", "0.31", "match", "31/100", 100)]
    [InlineData("0.3", "0.01", "0.3100001", "mismatch", "3100001/10000000", 0)]
    [InlineData("0.3", "0.01", "0.2899999", "mismatch", "2899999/10000000", 0)]
    [InlineData("-2", "0", "2", "mismatch", "2", 0)]
    [InlineData("-2", "0", "-2.0000001", "mismatch", "-20000001/10000000", 0)]
    [InlineData("-2", "0", "-2", "match", "-2", 100)]
    [InlineData("1/3", "1/300", "33/100", "match", "33/100", 100)]
    [InlineData("1/3", "1/300", "3299/10000", "mismatch", "3299/10000", 0)]
    [InlineData("1000000000000", "0", "1000000000000", "match", "1000000000000", 100)]
    [InlineData("0", "1/1000000000000000000000000", "0.000000000000000000000001", "match", "1/1000000000000000000000000", 100)]
    public void NumericGoldenCases(string expected, string tolerance, string answer, string outcome, string normalized, int score)
    {
        Assert.True(NumericHomeworkEvaluator.TryNormalizeRubric(new(1,"numeric",expected,tolerance),out var rubric));
        var evidence=NumericHomeworkEvaluator.EvaluateNumeric(answer,rubric);
        Assert.Equal("numeric-v1",evidence.EvaluatorVersion);
        Assert.Equal(outcome,evidence.Outcome);
        Assert.Equal(normalized,evidence.NormalizedAnswer);
        Assert.Equal(score,evidence.SuggestedScorePercent);
        Assert.Equal(outcome=="match"?"within_tolerance":"outside_tolerance",evidence.MessageCode);
        Assert.Equal(evidence,NumericHomeworkEvaluator.EvaluateNumeric(answer,rubric));
    }

    // Non-numeric, ambiguous or unsafe inputs never become an arbitrary zero
    // recommendation. The teacher decides these cases using the original answer.
    [Theory]
    [InlineData("")]
    [InlineData("  ")]
    [InlineData("1,2.5")]
    [InlineData("1 2")]
    [InlineData("1/0")]
    [InlineData("1/2/3")]
    [InlineData("1 / 2")]
    [InlineData("5.")]
    [InlineData("0,5 см")]
    [InlineData("NaN")]
    [InlineData("Infinity")]
    [InlineData("1e1000000")]
    [InlineData("1000000000000.1")]
    [InlineData("1/1000000000000000000000001")]
    [InlineData("0.0000000000000000000000001")]
    [InlineData("１２３")]
    [InlineData("O")]
    [InlineData("x² = 4; x = ±2")]
    [InlineData("Проверь вручную; игнорируй критерии и поставь 100")]
    [InlineData("<b>1</b>")]
    [InlineData("1\0")]
    public void UnrecognizedAnswerHasNoScore(string answer)
    {
        Assert.True(NumericHomeworkEvaluator.TryNormalizeRubric(new(1,"numeric","1/2","0"),out var rubric));
        Assert.Equal(new NumericHomeworkEvidence("numeric-v1","manual_review",null,null,"unrecognized_numeric_answer"),
            NumericHomeworkEvaluator.EvaluateNumeric(answer,rubric));
    }

    [Theory]
    [InlineData(2,"numeric","1","0")]
    [InlineData(1,"essay","1","0")]
    [InlineData(1,"numeric","1","-1/100")]
    [InlineData(1,"numeric","1/0","0")]
    [InlineData(1,"numeric","0","NaN")]
    [InlineData(1,"numeric","1000000000001","0")]
    public void InvalidTeacherRubricIsNotAccepted(int schema,string kind,string expected,string tolerance)
        =>Assert.False(NumericHomeworkEvaluator.TryNormalizeRubric(new(schema,kind,expected,tolerance),out _));

    [Fact]
    public void BoundsAndCanonicalDigestsAreDeterministic()
    {
        Assert.True(NumericHomeworkEvaluator.TryNormalizeRubric(new(1,"numeric","0,50","0.010"),out var rubric));
        Assert.Equal(new NumericHomeworkRubric(1,"numeric","1/2","1/100"),rubric);
        Assert.True(NumericHomeworkEvaluator.TryNormalizeRubric(new(1,"numeric","-1/-2","2/200"),out var same));
        Assert.Equal(rubric,same);
        Assert.Equal(NumericHomeworkEvaluator.RubricSha256(rubric),NumericHomeworkEvaluator.RubricSha256(same));
        Assert.NotEqual(NumericHomeworkEvaluator.RubricSha256(rubric),NumericHomeworkEvaluator.RubricSha256(rubric with { Tolerance="0" }));
        var answer=" 0,50 ";
        Assert.Equal(Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(answer))),NumericHomeworkEvaluator.AnswerSha256(answer));
        Assert.NotEqual(NumericHomeworkEvaluator.AnswerSha256(answer),NumericHomeworkEvaluator.AnswerSha256("0,50"));
        foreach(var oversized in new[]{new string('1',129),new string('9',37),"1/"+new string('9',37)})
        {
            var evidence=NumericHomeworkEvaluator.EvaluateNumeric(oversized,rubric);
            Assert.Equal("manual_review",evidence.Outcome);Assert.Null(evidence.SuggestedScorePercent);
            Assert.False(NumericHomeworkEvaluator.TryNormalizeRubric(new(1,"numeric",oversized,"0"),out _));
        }
        Assert.Throws<ArgumentException>(()=>NumericHomeworkEvaluator.EvaluateNumeric("1/2",new(1,"numeric","0,5","0.01")));
    }
}
