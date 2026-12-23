using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using TestingHosting.Platform.Studio;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioDocumentTests
{
    private const string Template = """
        {"schemaVersion":1,"title":"Параметр","pages":[{"id":"page","blocks":[
          {"id":"theory","type":"theory","version":1,"config":{"text":"При a < 0 решений нет."}},
          {"id":"graph","type":"graph","version":1,"config":{"label":"y = x²","points":[{"x":-1,"y":1},{"x":0,"y":0},{"x":1,"y":1}],"parameter":{"label":"a","min":-2,"max":8,"step":0.25,"initial":2}}},
          {"id":"question","type":"numeric-question","version":1,"config":{"prompt":"Сколько корней у x² = a при a = 0?"},"rubric":{"correctAnswer":1,"tolerance":0}}
        ]}]}
        """;

    [Fact]
    public void Valid_parameter_lesson_is_canonical_and_reopens_without_changing_rubric()
    {
        using var source = JsonDocument.Parse(Template);
        Assert.Empty(StudioDocument.Validate(source.RootElement));
        var canonical = StudioDocument.CanonicalJson(source.RootElement);
        using var reopened = JsonDocument.Parse(canonical);
        Assert.Empty(StudioDocument.Validate(reopened.RootElement));
        Assert.Equal(canonical, StudioDocument.CanonicalJson(reopened.RootElement));
        var rubric = reopened.RootElement.GetProperty("pages")[0].GetProperty("blocks")[2].GetProperty("rubric");
        Assert.True(StudioDocument.MatchesNumericRubric(1, rubric));
        Assert.False(StudioDocument.MatchesNumericRubric(0, rubric));
        Assert.False(StudioDocument.MatchesNumericRubric(2, rubric));
    }

    [Theory]
    [InlineData("\"schemaVersion\":1", "\"schemaVersion\":1,\"schemaVersion\":1", "duplicate_field")]
    [InlineData("\"schemaVersion\":1", "\"schemaVersion\":2", "unsupported_version")]
    [InlineData("\"id\":\"graph\"", "\"id\":\"theory\"", "duplicate_id")]
    [InlineData("\"type\":\"graph\"", "\"type\":\"script\"", "unknown_type")]
    [InlineData("При a < 0 решений нет.", "<img src=x onerror=alert(1)>", "unsafe_text")]
    [InlineData("При a < 0 решений нет.", "bad\\u0000text", "unsafe_text")]
    [InlineData("При a < 0 решений нет.", "bad\\uD800text", "invalid_text")]
    [InlineData("\"initial\":2", "\"initial\":0.1", "invalid_parameter")]
    [InlineData("\"step\":0.25", "\"step\":0.000001", "invalid_parameter")]
    [InlineData("\"x\":1,\"y\":1", "\"x\":0,\"y\":1", "unordered_points")]
    [InlineData("\"correctAnswer\":1", "\"correctAnswer\":1e-20", "invalid_number")]
    [InlineData("\"correctAnswer\":1", "\"correctAnswer\":1e-90000", "invalid_number")]
    [InlineData("\"correctAnswer\":1", "\"correctAnswer\":1e1000", "invalid_number")]
    [InlineData("\"tolerance\":0", "\"tolerance\":-1", "invalid_number")]
    [InlineData("\"tolerance\":0", "\"tolerance\":0,\"secret\":42", "unexpected_field")]
    public void Invalid_document_returns_only_fixed_diagnostics(string find, string replacement, string code)
    {
        using var source = JsonDocument.Parse(Template.Replace(find, replacement, StringComparison.Ordinal));
        var issue = Assert.Single(StudioDocument.Validate(source.RootElement));
        Assert.Equal(code, issue.Code);
        Assert.StartsWith("$", issue.Path);
        Assert.DoesNotContain("alert", issue.Path, StringComparison.Ordinal);
        Assert.DoesNotContain("secret", issue.Path, StringComparison.Ordinal);
    }

    [Fact]
    public void Jsonb_whitespace_does_not_inflate_the_validated_canonical_budget()
    {
        var document = JsonNode.Parse(Template)!.AsObject();
        var blocks = document["pages"]![0]!["blocks"]!.AsArray();
        blocks.Clear();
        for (var index = 0; index < 8; index++)
            blocks.Add(new JsonObject { ["id"] = $"b{index}", ["type"] = "theory", ["version"] = 1,
                ["config"] = new JsonObject { ["text"] = new string('я', 4000) } });
        using var source = JsonDocument.Parse(document.ToJsonString());
        Assert.Empty(StudioDocument.Validate(source.RootElement));
        Assert.InRange(Encoding.UTF8.GetByteCount(StudioDocument.CanonicalJson(source.RootElement)), 64000, 65536);
        blocks.Add(new JsonObject { ["id"] = "overflow", ["type"] = "theory", ["version"] = 1,
            ["config"] = new JsonObject { ["text"] = new string('я', 1000) } });
        using var oversized = JsonDocument.Parse(document.ToJsonString());
        Assert.Equal("limit", Assert.Single(StudioDocument.Validate(oversized.RootElement)).Code);
    }

    [Fact]
    public void Reviews_numerical_boundary_without_widening_exact_zero_tolerance_or_accepting_nonfinite()
    {
        using var tolerant = JsonDocument.Parse("""{"correctAnswer":0.2,"tolerance":0.1}""");
        using var exact = JsonDocument.Parse("""{"correctAnswer":1,"tolerance":0}""");
        Assert.True(StudioDocument.MatchesNumericRubric(0.3, tolerant.RootElement));
        Assert.False(StudioDocument.MatchesNumericRubric(0.3001, tolerant.RootElement));
        Assert.False(StudioDocument.MatchesNumericRubric(1.0001, exact.RootElement));
        Assert.False(StudioDocument.MatchesNumericRubric(double.NaN, exact.RootElement));
        using var narrow = JsonDocument.Parse("""{"correctAnswer":1000000000,"tolerance":1e-12}""");
        Assert.False(StudioDocument.MatchesNumericRubric(999999999.9999999, narrow.RootElement));
        using var wide = JsonDocument.Parse("""{"correctAnswer":1000000000,"tolerance":1000000000}""");
        Assert.False(StudioDocument.MatchesNumericRubric(-1e-12, wide.RootElement));
        Assert.True(StudioDocument.MatchesNumericRubric(1e-12, wide.RootElement));
        using var tiny = JsonDocument.Parse("""{"correctAnswer":0,"tolerance":1e-12}""");
        Assert.False(StudioDocument.MatchesNumericRubric(1.0000000000000002e-12, tiny.RootElement));
        using var underflow = JsonDocument.Parse("1e-90000");
        Assert.False(StudioDocument.TryNumericAnswer(underflow.RootElement, out _));
        using var zero = JsonDocument.Parse("-0.000e-90000");
        Assert.True(StudioDocument.TryNumericAnswer(zero.RootElement, out var answer));
        Assert.Equal(0d, answer);
    }
}
