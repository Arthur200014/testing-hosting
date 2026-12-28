using System.Text.Json;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StructuredHomeworkScoringTests
{
    private static JsonElement Json(string value) => JsonSerializer.Deserialize<JsonElement>(value);
    private static JsonElement Text(string value) => JsonSerializer.SerializeToElement(value);

    private static PracticePrivateAnswer Exact(params string[] accepted) =>
        new(JsonSerializer.Serialize(new { kind = "exact", accepted }), "[]", "ОГЭ", "Математика", "exact", null);

    private static PracticePrivateAnswer Choice() =>
        new("""{"kind":"choice","accepted":["second"],"choices":["first","second","third"]}""",
            "[]", "ОГЭ", "Математика", "choice", null);

    private static PracticePrivateAnswer Table() =>
        new("""
            {"kind":"ordered-table","spec":{"columns":2,"maxRows":4,"requiredRows":2},
              "acceptedTables":[[["é","−9"],["34","5"]],[["other","8"],["35","6"]]]}
            """, "[]", "ЕГЭ", "Информатика", "ordered-table", """{"columns":2,"maxRows":4,"requiredRows":2}""");

    private static PracticePrivateAnswer Manual() =>
        new("""{"kind":"manual"}""", "[]", "ЕГЭ (профильный уровень)", "Математика", "manual", null);

    [Theory]
    [InlineData("-9", true)]
    [InlineData("  −9  ", true)]
    [InlineData("-09", false)]
    [InlineData("-18/2", false)]
    [InlineData("-9.0", false)]
    [InlineData("- 9", false)]
    public void ExactUsesBankAcceptedSpellingsNotAlgebraOrClientCoercion(string input, bool correct)
    {
        Assert.Equal(new StructuredHomeworkScore(correct, "exact"), StructuredHomeworkScoring.Score(Exact("-9"), Text(input), default));
    }

    [Fact]
    public void ExactExplicitVariantsAndCanonicalUnicodeMatch()
    {
        var rubric = Exact("é", "0,5", "0.5");
        Assert.True(StructuredHomeworkScoring.Score(rubric, Text(" e\u0301 "), default).Correct);
        Assert.True(StructuredHomeworkScoring.Score(rubric, Text("0,5"), default).Correct);
        Assert.True(StructuredHomeworkScoring.Score(rubric, Text("0.5"), default).Correct);
        Assert.False(StructuredHomeworkScoring.Score(rubric, Text("1/2"), default).Correct);
        Assert.False(StructuredHomeworkScoring.Score(rubric, Text("É"), default).Correct);

        var language = Exact("слово") with { Exam = "ЕГЭ", Subject = "Русский язык" };
        Assert.True(StructuredHomeworkScoring.Score(language, Text("СЛОВО"), default).Correct);
    }

    [Fact]
    public void ChoiceUsesExplicitAcceptedValuesNotPositionOrSubmittedCorrectFlag()
    {
        var rubric = Choice();
        Assert.Equal(new StructuredHomeworkScore(true, "choice"), StructuredHomeworkScoring.Score(rubric, Text("second"), default));
        Assert.False(StructuredHomeworkScoring.Score(rubric, Text("first"), default).Correct);
        Assert.False(StructuredHomeworkScoring.Score(rubric, Text("2"), default).Correct);
        Assert.False(StructuredHomeworkScoring.Score(rubric, Text("SECOND"), default).Correct);
        Assert.Throws<ArgumentException>(() => StructuredHomeworkScoring.Score(rubric, Json("""{"answer":"first","correct":true}"""), default));
    }

    [Fact]
    public void BlankAutoItemAndManualPendingAreNotConflatedWithCorrect()
    {
        Assert.Equal(new StructuredHomeworkScore(null, "exact"), StructuredHomeworkScoring.Score(Exact("5"), default, default));
        Assert.Null(StructuredHomeworkScoring.Score(Exact("5"), Json("null"), default).Correct);
        Assert.Null(StructuredHomeworkScoring.Score(Exact("5"), Text("  "), default).Correct);
        Assert.Equal(new StructuredHomeworkScore(null, "choice"), StructuredHomeworkScoring.Score(Choice(), default, default));

        Assert.Equal(new StructuredHomeworkScore(null, "manual"), StructuredHomeworkScoring.Score(Manual(), default, default));
        Assert.Equal(new StructuredHomeworkScore(null, "manual"),
            StructuredHomeworkScoring.Score(Manual(), Text("Доказательство:\n\tИз теоремы следует..."), default));
        Assert.Equal(new StructuredHomeworkScore(null, "manual"),
            StructuredHomeworkScoring.Score(Manual(), Text(new string('x', 8000)), default));
    }

    [Fact]
    public void OrderedTableUsesBankAlternativesAndPreservesRowCellOrder()
    {
        var rubric = Table();
        Assert.Equal(new StructuredHomeworkScore(true, "ordered-table"),
            StructuredHomeworkScoring.Score(rubric, default, Json("""[[" e\u0301 ","-9"],["34","5"],[""," "]]""")));
        Assert.True(StructuredHomeworkScoring.Score(rubric, default, Json("""[["other","8"],["35","6"]]""")).Correct);
        Assert.False(StructuredHomeworkScoring.Score(rubric, default, Json("""[["34","5"],["é","-9"]]""")).Correct);
        Assert.False(StructuredHomeworkScoring.Score(rubric, default, Json("""[["é","5"],["34","-9"]]""")).Correct);

        Assert.Equal(new StructuredHomeworkScore(null, "ordered-table"), StructuredHomeworkScoring.Score(rubric, default, default));
        Assert.Null(StructuredHomeworkScoring.Score(rubric, default, Json("[]")).Correct);
        Assert.Null(StructuredHomeworkScoring.Score(rubric, default, Json("""[["",""],[" ",""]]""")).Correct);
        Assert.False(StructuredHomeworkScoring.Score(rubric, default, Json("""[["é","-9"],["",""]]""")).Correct);
        Assert.False(StructuredHomeworkScoring.Score(rubric, default, Json("""[["é","-9"],["34",""]]""")).Correct);
        Assert.False(StructuredHomeworkScoring.Score(rubric, default, Json("""[["",""],["é","-9"],["34","5"]]""")).Correct);
    }

    [Fact]
    public void InvalidShapesAndUntrustedPayloadsAreRejectedWithoutLeakingBankAnswer()
    {
        var rubric = Exact("secret");
        Assert.Throws<ArgumentException>(() => StructuredHomeworkScoring.Score(rubric, Json("5"), default));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkScoring.Score(rubric, Text("5"), Json("[]")));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkScoring.Score(rubric, default, Json("""[["secret"]]""")));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkScoring.Score(rubric, Text(new string('x',1001)), default));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkScoring.Score(rubric, Text("5\n"), default));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkScoring.Score(Manual(), Text(new string('x',8001)), default));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkScoring.Score(Manual(), Text("x\0"), default));

        var table = Table();
        Assert.Throws<ArgumentException>(() => StructuredHomeworkScoring.Score(table, Text("secret"), default));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkScoring.Score(table, default, Json("""[["é",9],["34","5"]]""")));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkScoring.Score(table, default, Json("""[["only-one-cell"]]""")));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkScoring.Score(table, default, Json("""[["",""],["",""],["",""],["",""],["",""]]""")));
    }

    [Fact]
    public void MalformedStoredRubricIsUnavailableNotScoredWrongOrBlank()
    {
        var corrupt = new[] {
            Exact("5") with { AnswerJson = "not json" },
            Exact("5") with { AnswerKind = "choice" },
            Exact("5") with { AnswerJson = """{"kind":"exact","accepted":[]}""" },
            Choice() with { AnswerJson = """{"kind":"choice","accepted":["second"],"choices":["first","third"]}""" },
            Manual() with { AnswerJson = """{"kind":"manual","accepted":["secret"]}""" },
            Table() with { AnswerSpecJson = """{"columns":3,"maxRows":4,"requiredRows":2}""" },
            Table() with { AnswerJson = """{"kind":"ordered-table","acceptedTables":[]}""" }
        };
        foreach (var rubric in corrupt)
        {
            var ex = Assert.Throws<InvalidOperationException>(() => StructuredHomeworkScoring.Score(rubric, default, default));
            Assert.DoesNotContain("secret", ex.Message, StringComparison.Ordinal);
        }
    }
}

public sealed class StructuredHomeworkSelectionTests
{
    private static StructuredHomeworkSelectionPin Pin(int number, string? stimulus = null, int? position = null,
        string provider = "provider-a", string exam = "ОГЭ", int revision = 1) =>
        new(Guid.NewGuid(), revision, exam, "Математика", provider, number, stimulus, position);

    private static StructuredHomeworkSelectionPin[] Group(string stimulus, string provider = "provider-a", int revision = 1) =>
        Enumerable.Range(1,5).Select(n => Pin(n, stimulus, n, provider, revision:revision)).ToArray();

    [Fact]
    public void CoherentThematicGroupsRemainContiguousAndProviderQualified()
    {
        var a = Group("tires");
        var b = Group("paper");
        var alternativeProvider = Group("tires", "provider-b");
        StructuredHomeworkSelection.Validate([..a, Pin(6), ..b, ..alternativeProvider, Pin(17)]);
        // Historical exact pins remain valid; validation never silently upgrades.
        StructuredHomeworkSelection.Validate([..Group("historic", revision:2)]);
        StructuredHomeworkSelection.Validate([Pin(14, exam:"ЕГЭ (профильный уровень)"), Pin(17, exam:"ЕГЭ (профильный уровень)")]);
        StructuredHomeworkSelection.Validate([Pin(8, exam:"ЕГЭ (базовый уровень)")]);
        StructuredHomeworkSelection.Validate([Pin(18, exam:"ЕГЭ (профильный уровень, сборник Ященко 2027)")]);
    }

    [Fact]
    public void ProfileAndYashchenkoManualPinsCanShareOneHomeworkWhileOtherTracksStaySeparate()
    {
        var profile = Pin(13, exam:"ЕГЭ (профильный уровень)");
        var yash = Pin(13, exam:"ЕГЭ (профильный уровень, сборник Ященко 2027)");
        StructuredHomeworkSelection.Validate([profile,yash]);
        StructuredHomeworkSelection.Validate([yash,profile]);
        // Same raw number does not make the tasks equivalent: both retain their
        // exact source numbering and revision, and ID is the deduplication key.
        Assert.Throws<ArgumentException>(()=>StructuredHomeworkSelection.Validate([profile,yash with{Id=profile.Id}]));
        Assert.Throws<ArgumentException>(()=>StructuredHomeworkSelection.Validate([profile,Pin(13,exam:"ЕГЭ (базовый уровень)")]));
        Assert.Throws<ArgumentException>(()=>StructuredHomeworkSelection.Validate([yash,Pin(13)]));
        Assert.Throws<ArgumentException>(()=>StructuredHomeworkSelection.Validate([yash,profile with{Subject="Информатика"}]));
    }

    [Fact]
    public void MissingScrambledOrMixedContextCannotBecomeHomework()
    {
        var a = Group("tires");
        var b = Group("paper");
        var wrongProvider = Group("tires","provider-b");
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([a[0], a[1], a[2], a[3]]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([a[0], a[2], a[1], a[3], a[4]]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([a[0], a[1], b[2], a[3], a[4]]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([a[0], a[1], wrongProvider[2], a[3], a[4]]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([a[0], a[1], Pin(6), a[2], a[3], a[4]]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([Pin(1), Pin(2), Pin(3), Pin(4), Pin(5)]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([a[0], a[1] with { Position = 3 }, a[2], a[3], a[4]]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([..a, ..Group("tires")]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([..a, Pin(6,"tires",6)]));
    }

    [Fact]
    public void DuplicateTasksUnsupportedTrackAndUnpinnedRevisionAreRejected()
    {
        var pin = Pin(6);
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([pin, pin]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([pin, pin with { Revision = 2 }]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([pin with { Id = Guid.Empty }]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([pin with { Revision = 0 }]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([pin with { Provider = "" }]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([pin with { Subject = "Информатика" }]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([pin with { Exam = "ЕГЭ" }]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([pin, Pin(6, exam:"ЕГЭ (базовый уровень)")]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate([]));
        Assert.Throws<ArgumentException>(() => StructuredHomeworkSelection.Validate(Enumerable.Range(6, 51).Select(n => Pin(n)).ToArray()));
    }
}
