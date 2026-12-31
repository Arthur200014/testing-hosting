using System.Text.Json;
using System.Text.Json.Nodes;
using TestingHosting.Platform.Studio;
using TestingHosting.Platform.Studio.Mechanics;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioDetectiveNativeTests
{
    private static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web);
    internal static JsonElement Block(int count = 4) {
        var definition = StudioErrorDetectiveTests.Fixture();
        return JsonSerializer.SerializeToElement(new
        {
            id = "detective-a", type = "error-detective", version = 1,
            config = new { title = definition.Title, cases = definition.Cases.Take(count) },
            rubric = new { cases = definition.Rubrics.Take(count) }
        }, Wire);
    }
    private static JsonElement Document(JsonElement block) => JsonSerializer.SerializeToElement(new
    {
        schemaVersion = 1, title = "Тренировка", pages = new[] { new { id = "page", blocks = new[] { block } } }
    }, Wire);

    [Fact]
    public void Native_teacher_contract_projects_only_title_and_count_and_excludes_formative_game_from_grade()
    {
        var doc = Document(Block());
        Assert.Empty(StudioDocument.Validate(doc));
        var visible = StudioDeliveryDocument.StudentView(doc).GetProperty("pages")[0].GetProperty("blocks")[0];
        Assert.Equal("error-detective", visible.GetProperty("type").GetString());
        Assert.False(visible.TryGetProperty("rubric", out _));
        var config = visible.GetProperty("config");
        Assert.Equal(new[] { "title", "caseCount" }, config.EnumerateObject().Select(p => p.Name));
        Assert.Equal(4, config.GetProperty("caseCount").GetInt32());
        foreach (var secret in new[] { "acceptedRepairs", "errorStepId", "repairTokens", "statement", "errorTypes", "explanation" })
            Assert.DoesNotContain(secret, visible.GetRawText());
        Assert.True(StudioDeliveryDocument.TryNormalize(doc, [], true, out _, out var score));
        Assert.Equal(new StudioScore(0, 0), score);
    }

    [Fact]
    public void Native_validator_rejects_bad_rubric_reference_and_nested_unexpected_members()
    {
        foreach (var mutation in new Action<JsonNode>[]
        {
            b => b["rubric"]!["cases"]![0]!["errorStepId"] = "missing",
            b => b["config"]!["cases"]![0]!["steps"]![0]!["answer"] = true,
            b => ((JsonObject)b["config"]!["cases"]![0]!).Remove("repairPrompt"),
            b => b["config"]!["cases"]![0]!["steps"]![0]!["label"] = "<svg/>",
            b => b["config"]!["cases"]![1]!["id"] = "case-a",
            b => b["rubric"]!["cases"]![0]!["acceptedRepairs"] = JsonNode.Parse("[[\"t3\",\"t3\"]]"),
            b => b["version"] = 2,
            b => ((JsonObject)b).Remove("rubric")
        })
        {
            var node = JsonNode.Parse(Block().GetRawText())!;
            mutation(node);
            Assert.NotEmpty(StudioDocument.Validate(Document(JsonSerializer.SerializeToElement(node))));
        }
    }

    [Fact]
    public void Typed_adapters_use_exact_immutable_game_commands_and_store_idempotent_token_order()
    {
        var native = StudioFormativeGameAdapters.Detective;
        var maze = StudioFormativeGameAdapters.Maze;
        Assert.Equal(("error-detective", 1), (native.Type, native.Version));
        Assert.Equal(("maze", 1), (maze.Type, maze.Version));
        var block = Block(1);
        var find = new StudioDetectiveCommand(Guid.NewGuid(), "case-a", "find", "l3");
        var classify = new StudioDetectiveCommand(Guid.NewGuid(), "case-a", "classify", "c3");
        var repair = new StudioDetectiveCommand(Guid.NewGuid(), "case-a", "repair", TokenIds: ["t3", "t6", "t1"]);
        Assert.Null(native.Replay(StudioMazeTests.MazeBlock(), []));
        Assert.Equal("find", native.Replay(block, [])!.Phase);
        Assert.Null(native.Replay(block, [repair]));
        Assert.Equal("review", native.Replay(block, [find, classify, repair])!.Phase);
        var persisted = new[] { find, classify, repair };
        var store = new StudioFormativeGameStore.Stored(3, JsonSerializer.Serialize(persisted, Wire));
        var read = Assert.IsType<StudioDetectiveCommand[]>(store.Read<StudioDetectiveCommand>());
        Assert.Null(store.Read<StudioMazeCommand>());
        Assert.Equal(StudioGameAppend.Retry, StudioFormativeGameStore.Classify(read, persisted, native.OperationId, native.SameCommand));
        Assert.Equal(StudioGameAppend.Conflict, StudioFormativeGameStore.Classify(read, [find, classify, repair with { TokenIds = ["t1", "t6", "t3"] }], native.OperationId, native.SameCommand));
        Assert.Equal(StudioGameAppend.Append, StudioFormativeGameStore.Classify(read, [.. persisted, new(Guid.NewGuid(), "case-a", "continue")], native.OperationId, native.SameCommand));
        Assert.Equal(StudioGameAppend.Invalid, StudioFormativeGameStore.Classify(read, [.. persisted, repair], native.OperationId, native.SameCommand));
    }
}
