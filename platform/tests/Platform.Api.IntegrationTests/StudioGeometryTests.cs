using System.Text.Json;
using TestingHosting.Platform.Studio;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioGeometryTests
{
    private const string GeometryLesson = """
        {"schemaVersion":1,"title":"Геометрия","pages":[{"id":"page","blocks":[{
        "id":"geometry","type":"geometry","version":1,"config":{"label":"Треугольник ABC",
        "points":[{"id":"A","label":"A","x":-3,"y":0},{"id":"B","label":"B","x":3,"y":0},
        {"id":"C","label":"C","x":0,"y":3},{"id":"O","label":"O","x":0,"y":0}],
        "lines":[{"from":"A","to":"B"},{"from":"B","to":"C"},{"from":"C","to":"A"}],
        "circles":[{"center":"O","radius":3}]}},{
        "id":"q","version":1,"type":"numeric-question","config":{"prompt":"Число точек"},"rubric":{"correctAnswer":4,"tolerance":0}}]}]}
        """;

    [Fact]
    public void Geometry_template_is_valid_and_student_projection_contains_only_known_data()
    {
        using var source = JsonDocument.Parse(GeometryLesson);
        Assert.Empty(StudioDocument.Validate(source.RootElement));
        var canonical = StudioDocument.CanonicalJson(source.RootElement);
        using var reopened = JsonDocument.Parse(canonical);
        Assert.Empty(StudioDocument.Validate(reopened.RootElement));
        var student = StudioDeliveryDocument.StudentView(reopened.RootElement);
        var config = student.GetProperty("pages")[0].GetProperty("blocks")[0].GetProperty("config");
        Assert.Equal(new[] { "circles", "label", "lines", "points" }, config.EnumerateObject().Select(x => x.Name).OrderBy(x => x, StringComparer.Ordinal));
        var points = config.GetProperty("points").EnumerateArray().ToDictionary(p => p.GetProperty("id").GetString()!);
        Assert.All(new[] { "A", "B", "C" }, id =>
        {
            var point = points[id];
            var center = points["O"];
            var dx = point.GetProperty("x").GetDouble() - center.GetProperty("x").GetDouble();
            var dy = point.GetProperty("y").GetDouble() - center.GetProperty("y").GetDouble();
            Assert.Equal(9d, dx * dx + dy * dy);
        });
        Assert.DoesNotContain("rubric", student.GetRawText(), StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("correctAnswer", student.GetRawText(), StringComparison.OrdinalIgnoreCase);
    }

    [Theory]
    [InlineData("\"id\":\"B\"", "\"id\":\"A\"", "duplicate_id")]
    [InlineData("\"label\":\"B\"", "\"label\":\"A\"", "duplicate_label")]
    [InlineData("\"x\":3,\"y\":0", "\"x\":-3,\"y\":0", "coincident_point")]
    [InlineData("\"x\":3,\"y\":0", "\"x\":10001,\"y\":0", "invalid_number")]
    [InlineData("\"label\":\"B\"", "\"label\":\"<svg/> \"", "unsafe_text")]
    [InlineData("\"from\":\"A\",\"to\":\"B\"", "\"from\":\"A\",\"to\":\"A\"", "invalid_reference")]
    [InlineData("\"from\":\"A\",\"to\":\"B\"", "\"from\":\"A\",\"to\":\"foreign\"", "invalid_reference")]
    [InlineData("\"from\":\"B\",\"to\":\"C\"", "\"from\":\"B\",\"to\":\"A\"", "duplicate_shape")]
    [InlineData("\"center\":\"O\",\"radius\":3", "\"center\":\"other\",\"radius\":3", "invalid_reference")]
    [InlineData("\"radius\":3", "\"radius\":0", "invalid_number")]
    [InlineData("\"radius\":3", "\"radius\":1e-90000", "invalid_number")]
    [InlineData("\"radius\":3", "\"radius\":3,\"url\":\"https://bad.example/a.svg\"", "unexpected_field")]
    [InlineData("{\"center\":\"O\",\"radius\":3}", "{\"center\":\"O\",\"radius\":3},{\"center\":\"O\",\"radius\":3}", "duplicate_shape")]
    public void Invalid_geometry_is_rejected_by_server_before_publication(string original, string replacement, string code)
    {
        using var source = JsonDocument.Parse(GeometryLesson.Replace(original, replacement, StringComparison.Ordinal));
        var error = Assert.Single(StudioDocument.Validate(source.RootElement));
        Assert.Equal(code, error.Code);
        Assert.DoesNotContain("bad.example", error.Path);
    }

    [Fact]
    public void Static_geometry_cannot_be_submitted_or_scored_as_a_question()
    {
        using var source = JsonDocument.Parse(GeometryLesson);
        Assert.Empty(StudioDocument.Validate(source.RootElement));
        using var value = JsonDocument.Parse("4");
        Assert.False(StudioDeliveryDocument.TryNormalize(source.RootElement,
            [new("geometry", value.RootElement)], true, out _, out _));
        Assert.True(StudioDeliveryDocument.TryNormalize(source.RootElement,
            [new("q", value.RootElement)], true, out _, out var score));
        Assert.Equal(new StudioScore(1,1), score);
    }
}
