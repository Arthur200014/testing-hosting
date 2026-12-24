using System.Text.Json;
using TestingHosting.Platform.Studio;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioPracticeTests
{
    private const string Source = """
        {"schemaVersion":1,"title":"Studio","pages":[{"id":"page","blocks":[
        {"id":"shape","type":"geometry-3d","version":1,"config":{"label":"Призма",
        "vertices":[{"label":"A","x":0,"y":0,"z":0},{"label":"B","x":2,"y":0,"z":0},{"label":"C","x":1,"y":2,"z":1}],
        "edges":[{"from":0,"to":1},{"from":1,"to":2}]}},
        {"id":"proof","type":"proof-practice","version":1,"config":{"given":"Дано условие","goal":"Докажите утверждение",
        "steps":[{"id":"s1","label":"Шаг 1","hint":"Подсказка 1"},{"id":"s2","label":"Шаг 2"}]}},
        {"id":"game","type":"matching","version":1,"config":{"prompt":"Соотнесите термин и определение",
        "pairs":[{"id":"a","left":"Медиана","right":"Середина"},{"id":"b","left":"Высота","right":"Перпендикуляр"}]}},
        {"id":"question","type":"numeric-question","version":1,"config":{"prompt":"Число вершин"},"rubric":{"correctAnswer":3,"tolerance":0}}]}]}
        """;

    [Fact]
    public void Expanded_registry_and_student_projection_keep_only_public_content()
    {
        using var source = JsonDocument.Parse(Source);
        Assert.Empty(StudioDocument.Validate(source.RootElement));
        using var reopened = JsonDocument.Parse(StudioDocument.CanonicalJson(source.RootElement));
        Assert.Empty(StudioDocument.Validate(reopened.RootElement));
        var student = StudioDeliveryDocument.StudentView(reopened.RootElement);
        var blocks = student.GetProperty("pages")[0].GetProperty("blocks");
        Assert.Equal(3, blocks[0].GetProperty("config").GetProperty("vertices").GetArrayLength());
        Assert.Equal(1, blocks[0].GetProperty("config").GetProperty("edges")[0].GetProperty("to").GetInt32());
        var steps = blocks[1].GetProperty("config").GetProperty("steps");
        Assert.Equal("Подсказка 1", steps[0].GetProperty("hint").GetString());
        Assert.False(steps[1].TryGetProperty("hint", out _));
        Assert.Equal("Перпендикуляр", blocks[2].GetProperty("config").GetProperty("pairs")[1].GetProperty("right").GetString());
        Assert.DoesNotContain("rubric", student.GetRawText(), StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("correctAnswer", student.GetRawText(), StringComparison.OrdinalIgnoreCase);
    }

    [Theory]
    [InlineData("\"label\":\"B\"", "\"label\":\"A\"", "duplicate_label")]
    [InlineData("\"x\":2,\"y\":0,\"z\":0", "\"x\":0,\"y\":0,\"z\":0", "coincident_point")]
    [InlineData("\"x\":2,\"y\":0,\"z\":0", "\"x\":1000001,\"y\":0,\"z\":0", "invalid_number")]
    [InlineData("\"x\":2,\"y\":0,\"z\":0", "\"x\":1e-90000,\"y\":0,\"z\":0", "invalid_number")]
    [InlineData("\"label\":\"B\"", "\"label\":\"<svg/>\"", "unsafe_text")]
    [InlineData("\"from\":0,\"to\":1", "\"from\":0,\"to\":0", "invalid_reference")]
    [InlineData("\"from\":0,\"to\":1", "\"from\":0,\"to\":3", "invalid_reference")]
    [InlineData("\"from\":0,\"to\":1", "\"from\":0,\"to\":1.5", "invalid_reference")]
    [InlineData("\"from\":1,\"to\":2", "\"from\":1,\"to\":0", "duplicate_shape")]
    [InlineData("\"from\":1,\"to\":2", "\"from\":1,\"to\":2,\"url\":\"https://bad.example\"", "unexpected_field")]
    [InlineData("\"given\":\"Дано условие\"", "\"given\":\"<img src=x>\"", "unsafe_text")]
    [InlineData("\"goal\":\"Докажите утверждение\"", "\"goal\":\"   \"", "invalid_text")]
    [InlineData("\"id\":\"s2\"", "\"id\":\"s1\"", "duplicate_id")]
    [InlineData("\"id\":\"s2\"", "\"id\":\"s1\\n\"", "invalid_id")]
    [InlineData("\"hint\":\"Подсказка 1\"", "\"hint\":\"\\u0000\"", "unsafe_text")]
    [InlineData("\"hint\":\"Подсказка 1\"", "\"hint\":\"Шаг\",\"score\":3", "unexpected_field")]
    [InlineData("\"id\":\"b\"", "\"id\":\"a\"", "duplicate_id")]
    [InlineData("\"left\":\"Высота\"", "\"left\":\"Медиана\"", "duplicate_label")]
    [InlineData("\"right\":\"Перпендикуляр\"", "\"right\":\"Середина\"", "duplicate_label")]
    [InlineData("\"right\":\"Перпендикуляр\"", "\"right\":\"<a href=x>\"", "unsafe_text")]
    [InlineData("\"left\":\"Высота\"", "\"left\":\"\"", "invalid_text")]
    [InlineData("\"left\":\"Высота\"", "\"left\":\"Высота\",\"score\":1", "unexpected_field")]
    public void Invalid_expanded_blocks_rejected(string original, string replacement, string code)
    {
        using var source = JsonDocument.Parse(Source.Replace(original, replacement, StringComparison.Ordinal));
        var error = Assert.Single(StudioDocument.Validate(source.RootElement));
        Assert.Equal(code, error.Code);
        Assert.DoesNotContain("bad.example",error.Path);
    }

    [Fact]
    public void Practice_and_geometry_cannot_be_submitted_or_scored_as_official_answers()
    {
        using var source = JsonDocument.Parse(Source);
        using var answer = JsonDocument.Parse("3");
        Assert.Empty(StudioDocument.Validate(source.RootElement));
        foreach (var id in new[] {"shape","proof","game"})
            Assert.False(StudioDeliveryDocument.TryNormalize(source.RootElement,
                [new(id,answer.RootElement)],true,out _,out _));
        Assert.True(StudioDeliveryDocument.TryNormalize(source.RootElement,
            [new("question",answer.RootElement)],true,out _,out var score));
        Assert.Equal(new StudioScore(1,1),score);
    }
}
