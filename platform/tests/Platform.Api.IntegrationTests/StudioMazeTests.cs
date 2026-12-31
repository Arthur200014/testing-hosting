using System.Text.Json;
using TestingHosting.Platform.Studio;

using Xunit;
namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioMazeTests
{
    internal static JsonElement MazeBlock(double first = 6) => JsonSerializer.SerializeToElement(new
    {
        id = "maze-a", type = "maze", version = 1,
        config = new
        {
            label = "Лабиринт", start = "q1", nodes = new object[]
            {
                new { id = "q1", kind = "question", prompt = "Число", answerKind = "numeric", next = "q2", wrong = "c1" },
                new { id = "c1", kind = "correction", text = "Снова прочитайте действие.", returnTo = "q1" },
                new { id = "q2", kind = "question", prompt = "Выбор", answerKind = "choice", next = "exit", wrong = "c2",
                    options = new[] { new { id = "a", label = "А" }, new { id = "b", label = "Б" } }},
                new { id = "c2", kind = "correction", text = "Проверьте знак.", returnTo = "q2" },
                new { id = "exit", kind = "finish", text = "Готово!" }
            }
        },
        rubric = new { answers = new object[]
        {
            new { nodeId = "q1", kind = "numeric", correctAnswer = first, tolerance = 0 },
            new { nodeId = "q2", kind = "choice", correctChoice = "b" }
        }}
    });
    private static JsonElement Document(JsonElement block) => JsonSerializer.SerializeToElement(new
    {
        schemaVersion = 1, title = "Тренировка", pages = new[] { new { id = "page", blocks = new[] { block } } }
    });
    private static StudioMazeCommand Answer(string node, string value) => new(Guid.NewGuid(), node, "answer", value);
    private static StudioMazeCommand Continue(string node) => new(Guid.NewGuid(), node, "continue");

    [Fact]
    public void Valid_game_is_registered_and_public_projection_has_no_key_or_grade()
    {
        var document = Document(MazeBlock());
        Assert.Empty(StudioDocument.Validate(document));
        var student = StudioDeliveryDocument.StudentView(document);
        var visible = student.GetProperty("pages")[0].GetProperty("blocks")[0];
        Assert.Equal("maze", visible.GetProperty("type").GetString());
        Assert.False(visible.TryGetProperty("rubric", out _));
        Assert.DoesNotContain("correctAnswer", visible.GetRawText());
        Assert.DoesNotContain("correctChoice", visible.GetRawText());
        Assert.True(StudioDeliveryDocument.TryNormalize(document, [], true, out _, out var score));
        Assert.Equal(new StudioScore(0, 0), score); // not an official grade
    }

    [Theory]
    [InlineData("\"next\":\"q2\"", "\"next\":\"q1\"")] // unbounded loop
    [InlineData("\"next\":\"q2\"", "\"next\":\"exit\"")] // unreachable question
    [InlineData("\"returnTo\":\"q1\"", "\"returnTo\":\"q2\"")] // bypass
    [InlineData("\"correctChoice\":\"b\"", "\"correctChoice\":\"missing\"")]
    [InlineData("\"prompt\":\"Число\"", "\"prompt\":\"<svg/>\"")]
    [InlineData("\"tolerance\":0", "\"tolerance\":-1")]
    [InlineData("\"label\":\"А\"", "\"label\":\"Б\"")] // duplicate choices
    [InlineData("\"kind\":\"finish\"", "\"kind\":\"finish\",\"score\":9")] // client score
    public void Malformed_graph_or_private_rubric_is_rejected(string from, string to)
    {
        var original = MazeBlock().GetRawText();
        // Non-ASCII source strings in System.Text.Json are escaped by default.
        using var normalized = JsonDocument.Parse(original);
        var plain = StudioDocument.CanonicalJson(normalized.RootElement);
        Assert.Contains(from, plain);
        using var mutated = JsonDocument.Parse(plain.Replace(from, to, StringComparison.Ordinal));
        Assert.NotEmpty(StudioDocument.Validate(Document(mutated.RootElement)));
    }

    [Fact]
    public void Formative_history_appends_exactly_one_and_rejects_rewrites_or_duplicate_ids()
    {
        var wrong = Answer("q1", "5");
        var correction = Continue("c1");
        Assert.Equal(StudioGameAppend.Invalid, StudioFormativeGameStore.Classify([], []));
        Assert.Equal(StudioGameAppend.Append, StudioFormativeGameStore.Classify([], [wrong]));
        Assert.Equal(StudioGameAppend.Retry, StudioFormativeGameStore.Classify([wrong], [wrong]));
        Assert.Equal(StudioGameAppend.Conflict, StudioFormativeGameStore.Classify([wrong], [wrong with { Answer = "6" }]));
        Assert.Equal(StudioGameAppend.Invalid, StudioFormativeGameStore.Classify([wrong], [wrong,wrong]));
        Assert.Equal(StudioGameAppend.Append, StudioFormativeGameStore.Classify([wrong], [wrong,correction]));
        Assert.Equal(StudioGameAppend.Conflict, StudioFormativeGameStore.Classify([], [wrong,correction]));
        Assert.Equal(StudioGameAppend.Conflict, StudioFormativeGameStore.Classify([wrong,correction], [wrong]));
        Assert.Equal(StudioGameAppend.Invalid, StudioFormativeGameStore.Classify([], [null]));
        Assert.Equal(StudioGameAppend.Invalid, StudioFormativeGameStore.Classify([], [wrong with {OperationId=Guid.Empty}]));
    }

    [Fact]
    public void Numeric_choice_correction_and_exact_duplicate_commands()
    {
        var block = MazeBlock();
        var wrong = Answer("q1", "5");
        var correction = Continue("c1");
        var correct = Answer("q1", "6,0");
        var badChoice = Answer("q2", "a");
        var correction2 = Continue("c2");
        var rightChoice = Answer("q2", "b");
        var state = Assert.IsType<StudioMazeState>(StudioGameRegistry.Replay(block, [wrong]));
        Assert.Equal("c1", state.NodeId);
        Assert.Equal("wrong", state.LastResult);
        Assert.Empty(state.Solved);
        state = Assert.IsType<StudioMazeState>(StudioGameRegistry.Replay(block, [wrong, correction, correct, wrong]));
        Assert.Equal("q2", state.NodeId);
        Assert.Equal(3, state.Steps);
        Assert.Equal(["q1"], state.Solved);
        state = Assert.IsType<StudioMazeState>(StudioGameRegistry.Replay(block, [wrong, correction, correct, badChoice, correction2, rightChoice, rightChoice]));
        Assert.True(state.Completed);
        Assert.Equal("exit", state.NodeId);
        Assert.Equal(6, state.Steps);
        Assert.Equal(["q1", "q2"], state.Solved);
        Assert.Null(StudioGameRegistry.Replay(block, [wrong, correction, wrong with { Answer = "6" }]));
        Assert.Null(StudioGameRegistry.Replay(block, [rightChoice]));
        Assert.Null(StudioGameRegistry.Replay(block, [wrong, correct]));
        Assert.Null(StudioGameRegistry.Replay(block, [Answer("q1", "6"), Answer("q2", "forged-choice")]));
        Assert.Null(StudioGameRegistry.Replay(block, [Answer("q1", "1e90")]));
        Assert.Null(StudioGameRegistry.Replay(block, [correct, rightChoice, Continue("exit")]));
        Assert.Null(StudioGameRegistry.Replay(block, Enumerable.Repeat(wrong, StudioGameRegistry.MaximumMoves+1).ToArray()));
    }
}
