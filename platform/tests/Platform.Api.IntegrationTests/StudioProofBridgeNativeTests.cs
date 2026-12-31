using System.Text.Json;
using System.Text.Json.Nodes;
using TestingHosting.Platform.Studio;
using TestingHosting.Platform.Studio.Mechanics;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioProofBridgeNativeTests
{
    private static readonly JsonSerializerOptions Wire = new(JsonSerializerDefaults.Web);
    internal static StudioProofBridgeDefinition Fixture(string id = "ege-17-25-a") => StudioProofBridgeTests.ReviewedDefinition(id);
    internal static JsonElement Block(string fixtureId = "ege-17-25-a")
    {
        var d = Fixture(fixtureId);
        return JsonSerializer.SerializeToElement(new
        {
            id = "bridge-a", type = "proof-bridge", version = 1,
            config = new { title = d.Title, statement = d.Statement, claims = d.Claims, reasons = d.Reasons, givenIds = d.GivenIds, goalIds = d.GoalIds },
            rubric = new { rules = d.Rules, explanation = d.Explanation }
        }, Wire);
    }
    private static JsonElement Document(JsonElement block) => JsonSerializer.SerializeToElement(new
    {
        schemaVersion = 1, title = "Тренировка", pages = new[] { new { id = "page", blocks = new[] { block } } }
    }, Wire);
    internal static StudioProofBridgeCommand Prove(StudioBridgeRule rule) =>
        new(Guid.NewGuid(), "prove", rule.ClaimId, rule.ReasonId, rule.PremiseIds.ToArray());

    [Fact]
    public void All_reviewed_native_documents_are_valid_and_project_only_title_and_card_bounds()
    {
        foreach (var id in new[] { "oge-24-1", "oge-24-3", "oge-24-5", "ege-17-25-a" })
        {
            var d = Fixture(id);
            var doc = Document(Block(id));
            Assert.Empty(StudioDocument.Validate(doc));
            var student = StudioDeliveryDocument.StudentView(doc);
            var visible = student.GetProperty("pages")[0].GetProperty("blocks")[0];
            Assert.Equal("proof-bridge", visible.GetProperty("type").GetString());
            Assert.False(visible.TryGetProperty("rubric", out _));
            var config = visible.GetProperty("config");
            Assert.Equal(new[] { "title", "claimCount", "goalCount" }, config.EnumerateObject().Select(p => p.Name));
            Assert.Equal(d.Claims.Length, config.GetProperty("claimCount").GetInt32());
            Assert.Equal(d.GoalIds.Length, config.GetProperty("goalCount").GetInt32());
            foreach (var secret in new[] { "rules", "explanation", "claims", "reasons", "statement", "givenIds", "goalIds" })
                Assert.DoesNotContain(secret, visible.GetRawText());
            Assert.True(StudioDeliveryDocument.TryNormalize(doc, [], true, out _, out var score));
            Assert.Equal(new StudioScore(0, 0), score);

            var pages = doc.GetProperty("pages");
            Assert.True(StudioAnnotationSurface.Valid(pages, "p0.b0.s0", out var dynamic));
            Assert.True(dynamic);
            Assert.False(StudioAnnotationSurface.Valid(pages, "p0.b0", out _));
            Assert.False(StudioAnnotationSurface.Valid(pages, "p0.b0.s1", out _));
        }
    }

    [Fact]
    public void Strict_native_admission_rejects_bad_edges_unexpected_members_and_cycles()
    {
        foreach (var mutate in new Action<JsonNode>[]
        {
            b => b["rubric"]!["rules"]![0]!["reasonId"] = "missing",
            b => b["config"]!["claims"]![0]!["label"] = "<svg/>",
            b => b["config"]!["claims"]![0]!["score"] = 1,
            b => b["rubric"]!["rules"]![0]!["premiseIds"] = JsonNode.Parse("[\"goal\"]"),
            b => b["rubric"]!["rules"]![0]!["premiseIds"] = JsonNode.Parse("[\"medians\",\"medians\"]"),
            b => b["config"]!["goalIds"] = JsonNode.Parse("[\"medians\"]"),
            b => ((JsonObject)b["rubric"]!).Remove("explanation"),
            b => b["version"] = 2,
            b => ((JsonObject)b).Remove("rubric")
        })
        {
            var block = JsonNode.Parse(Block().GetRawText())!;
            mutate(block);
            Assert.NotEmpty(StudioDocument.Validate(Document(JsonSerializer.SerializeToElement(block))));
        }
    }

    [Fact]
    public void Generic_typed_adapter_replays_alternatives_and_preserves_exact_durable_history()
    {
        var adapter = StudioFormativeGameAdapters.ProofBridge;
        Assert.Equal(("proof-bridge", 1), (adapter.Type, adapter.Version));
        Assert.Null(adapter.Replay(StudioMazeTests.MazeBlock(), []));
        Assert.Null(adapter.Replay(StudioDetectiveNativeTests.Block(1), []));
        Assert.Null(adapter.Replay(StudioSafeQuestNativeTests.Block(), []));
        var b = Block();
        var rules = Fixture().Rules.ToDictionary(r => r.Id);
        var first = Prove(rules["d02"]);
        var second = Prove(rules["d03"]);
        var third = Prove(rules["d01"]);
        var finish = new StudioProofBridgeCommand(Guid.NewGuid(), "finish");
        var history = new[] { first, second, third, Prove(rules["d04"]), finish };
        var state = Assert.IsType<StudioProofBridgeState>(adapter.Replay(b, history));
        Assert.True(state.Completed);
        Assert.DoesNotContain("circle", state.EstablishedIds);
        var store = new StudioFormativeGameStore.Stored(history.Length, JsonSerializer.Serialize(history, Wire));
        var read = Assert.IsType<StudioProofBridgeCommand[]>(store.Read<StudioProofBridgeCommand>());
        Assert.Null(store.Read<StudioMazeCommand>());
        Assert.Equal(StudioGameAppend.Retry, StudioFormativeGameStore.Classify(read, history, adapter.OperationId, adapter.SameCommand));
        Assert.Equal(StudioGameAppend.Conflict, StudioFormativeGameStore.Classify(read, [first, second with { PremiseIds = ["ratio", "given"] }, third, history[3], finish], adapter.OperationId, adapter.SameCommand));
        Assert.Equal(StudioGameAppend.Invalid, StudioFormativeGameStore.Classify(read, [.. history, finish], adapter.OperationId, adapter.SameCommand));
        Assert.Equal(StudioGameAppend.Append, StudioFormativeGameStore.Classify(history[..^1], history, adapter.OperationId, adapter.SameCommand));
        Assert.True(adapter.Replay(b, [first, second, third, Prove(rules["d05"]), Prove(rules["d06"]), Prove(rules["d07"]), finish])!.Completed);
    }
}
