using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using TestingHosting.Platform.Studio;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioGenerationTemplateTests
{
    private static byte[] Request(string template, string options, string title = "Урок") =>
        Encoding.UTF8.GetBytes("""{"schemaVersion":1,"title":""" + JsonSerializer.Serialize(title) +
            ",\"template\":" + JsonSerializer.Serialize(template) + ",\"options\":" + options + "}");

    private static StudioGeneratedCandidate Generate(byte[] request)
    {
        Assert.True(StudioGenerationTemplate.TryNormalizeRequest(request, out var canonical, out var inputSha, out var error), error);
        Assert.True(StudioGenerationTemplate.TryGenerate(request, out var candidate, out error), error);
        Assert.NotNull(candidate);
        Assert.Equal(inputSha, candidate.InputSha256);
        Assert.Equal(Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(canonical!))), inputSha);
        Assert.Equal(Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(StudioDocument.CanonicalJson(candidate.Document)))),candidate.DocumentSha256);
        Assert.Equal("local-deterministic",candidate.Provider);
        Assert.Equal("template-v1",candidate.Model);
        Assert.Equal("studio-template-v1",candidate.TemplateVersion);
        Assert.Empty(StudioDocument.Validate(candidate.Document));
        Assert.Null(StudioGenerationTemplate.ValidateCandidate(request,candidate.Document));
        Assert.True(StudioGenerationTemplate.TryGenerate(Encoding.UTF8.GetBytes(canonical!),out var roundTrip,out error),error);
        Assert.Equal(candidate.DocumentSha256,roundTrip!.DocumentSha256);
        return candidate;
    }

    private static double[] Answers(JsonElement document) =>
        document.GetProperty("pages")[0].GetProperty("blocks").EnumerateArray()
            .Where(block => block.GetProperty("type").GetString()=="numeric-question")
            .Select(block=>block.GetProperty("rubric").GetProperty("correctAnswer").GetDouble()).ToArray();

    [Theory]
    [InlineData("parameter-level","{\"levels\":[-10,0,10]}", "0,1,2")]
    [InlineData("parameter-level","{\"levels\":[10,1,0,-1,-10]}", "2,2,1,0,0")]
    [InlineData("right-triangle","{\"width\":3,\"height\":5}", "7.5")]
    [InlineData("right-triangle","{\"width\":1,\"height\":20}", "10")]
    [InlineData("right-triangle","{\"width\":20,\"height\":20}", "200")]
    [InlineData("circle-radius","{\"radius\":1}", "2")]
    [InlineData("circle-radius","{\"radius\":20}", "40")]
    [InlineData("cube","{\"side\":1}", "1,6")]
    [InlineData("cube","{\"side\":20}", "8000,2400")]
    [InlineData("cuboid","{\"width\":3,\"depth\":5,\"height\":7}", "105,142")]
    [InlineData("square-pyramid","{\"side\":5,\"height\":3}", "25")]
    [InlineData("square-pyramid","{\"side\":20,\"height\":30}", "4000")]
    public void Golden_math_matches_expected_and_reopens_canonical(string template,string options,string expected)
    {
        var candidate=Generate(Request(template,options));
        Assert.Equal(expected.Split(',').Select(x=>double.Parse(x,System.Globalization.CultureInfo.InvariantCulture)),Answers(candidate.Document));
    }

    [Fact]
    public void Subject_neutral_material_preserves_teacher_facts_and_has_no_numeric_rubric()
    {
        var request=Request("fact-matching","""
            {"intro":"Исторический материал преподавателя. Факты 1 и 2.",
             "pairs":[{"term":"Событие А","definition":"Факт №1"},{"term":"Событие Б","definition":"Факт №2"}]}
            """);
        var candidate=Generate(request);
        var blocks=candidate.Document.GetProperty("pages")[0].GetProperty("blocks");
        Assert.Equal("Исторический материал преподавателя. Факты 1 и 2.",blocks[0].GetProperty("config").GetProperty("text").GetString());
        var pairs=blocks[1].GetProperty("config").GetProperty("pairs");
        Assert.Equal("Событие А",pairs[0].GetProperty("left").GetString());
        Assert.Equal("Факт №2",pairs[1].GetProperty("right").GetString());
        Assert.Empty(Answers(candidate.Document));
        Assert.DoesNotContain("\"rubric\"",candidate.Document.GetRawText());
    }

    [Fact]
    public void Canonical_identity_ignores_key_order_whitespace_and_title_boundary_spaces_but_not_meaning()
    {
        var a=Generate(Request("cuboid","{\"width\":3,\"depth\":5,\"height\":7}","  Урок  "));
        var b=Generate(Encoding.UTF8.GetBytes("""{"options":{"depth":5,"height":7,"width":3},"title":"Урок","template":"cuboid","schemaVersion":1}"""));
        Assert.Equal(a.InputSha256,b.InputSha256);
        Assert.Equal(a.DocumentSha256,b.DocumentSha256);
        var c=Generate(Request("cuboid","{\"width\":4,\"depth\":5,\"height\":7}"));
        Assert.NotEqual(a.InputSha256,c.InputSha256);
        Assert.NotEqual(a.DocumentSha256,c.DocumentSha256);
    }

    [Theory]
    [InlineData("parameter-level","{\"levels\":[]}")]
    [InlineData("parameter-level","{\"levels\":[0,0]}")]
    [InlineData("parameter-level","{\"levels\":[0,11]}")]
    [InlineData("parameter-level","{\"levels\":[0,1,2,3,4,5]}")]
    [InlineData("parameter-level","{\"levels\":[1.25]}")]
    [InlineData("parameter-level","{\"levels\":[1],\"expression\":\"alert(1)\"}")]
    [InlineData("right-triangle","{\"width\":2,\"height\":0}")]
    [InlineData("right-triangle","{\"width\":2,\"width\":3,\"height\":4}")]
    [InlineData("circle-radius","{\"radius\":21}")]
    [InlineData("cube","{\"side\":-1}")]
    [InlineData("cuboid","{\"width\":3,\"depth\":5,\"height\":7,\"assetUrl\":\"https://example.org/a\"}")]
    [InlineData("square-pyramid","{\"side\":5,\"height\":4}")]
    [InlineData("square-pyramid","{\"side\":5,\"height\":31}")]
    [InlineData("fact-matching","{\"intro\":\"http://example.org\",\"pairs\":[{\"term\":\"A\",\"definition\":\"B\"},{\"term\":\"C\",\"definition\":\"D\"}]}")]
    [InlineData("fact-matching","{\"intro\":\"<script>alert(1)</script>\",\"pairs\":[{\"term\":\"A\",\"definition\":\"B\"},{\"term\":\"C\",\"definition\":\"D\"}]}")]
    [InlineData("fact-matching","{\"intro\":\"intro\",\"pairs\":[{\"term\":\"A\",\"definition\":\"B\"},{\"term\":\"A\",\"definition\":\"D\"}]}")]
    [InlineData("fact-matching","{\"intro\":\"intro\",\"pairs\":[{\"term\":\"A\",\"definition\":\"B\"},{\"term\":\"C\",\"definition\":\"B\"}]}")]
    [InlineData("arbitrary-html","{\"code\":\"<div></div>\"}")]
    public void Invalid_spec_rejected_at_admission_before_generation(string template,string options)
    {
        var request=Request(template,options);
        Assert.False(StudioGenerationTemplate.TryNormalizeRequest(request,out var normalized,out var hash,out var issue));
        Assert.Null(normalized);
        Assert.Null(hash);
        Assert.Equal("invalid_generation_spec",issue);
        Assert.False(StudioGenerationTemplate.TryGenerate(request,out var result,out issue));
        Assert.Null(result);
        Assert.Equal("invalid_generation_spec",issue);
    }

    [Fact]
    public void Invalid_titles_duplicate_top_field_and_oversized_input_are_rejected()
    {
        foreach(var request in new[]{
            Request("cube","{\"side\":1}","  "),
            Request("cube","{\"side\":1}","Lesson\u202Ehidden"),
            Request("cube","{\"side\":1}",new string('x',141)),
            Request("cube","{\"side\":1}","data:text/html;base64,xxx"),
            Encoding.UTF8.GetBytes("""{"schemaVersion":1,"title":"A","title":"B","template":"cube","options":{"side":1}}"""),
            Request("cube","{\"side\":1}"+new string(' ',4096))
        })
        {
            Assert.False(StudioGenerationTemplate.TryNormalizeRequest(request,out _,out _,out _));
        }
    }

    private static JsonArray Blocks(JsonNode node)=>node["pages"]![0]!["blocks"]!.AsArray();
    private static void RejectSchemaValidMutation(byte[] request,Action<JsonArray> mutate)
    {
        var original=Generate(request);
        var node=JsonNode.Parse(original.Document.GetRawText())!;
        mutate(Blocks(node));
        var forged=JsonSerializer.SerializeToElement(node);
        // This assertion establishes that the stronger mathematical/content gate,
        // not the ordinary schema alone, is responsible for failing the artifact.
        Assert.Empty(StudioDocument.Validate(forged));
        Assert.Equal("template_mismatch",StudioGenerationTemplate.ValidateCandidate(request,forged));
    }

    [Fact]
    public void Wrong_rubric_nonzero_tolerance_and_valid_wrong_graph_are_rejected()
    {
        var request=Request("parameter-level","{\"levels\":[-10,0,10]}");
        RejectSchemaValidMutation(request,blocks=>blocks[2]!["rubric"]!["correctAnswer"]=2);
        RejectSchemaValidMutation(request,blocks=>blocks[3]!["rubric"]!["tolerance"]=1);
        RejectSchemaValidMutation(request,blocks=>blocks[1]!["config"]!["points"]![1]!["y"]=0);
        RejectSchemaValidMutation(request,blocks=>blocks[1]!["config"]!["parameter"]!["initial"]=2);
        RejectSchemaValidMutation(request,blocks=>blocks[2]!["config"]!["prompt"]="Уравнение x² = 2");
    }

    [Fact]
    public void Correct_schema_but_wrong_geometric_positions_radius_or_incidences_are_rejected()
    {
        RejectSchemaValidMutation(Request("right-triangle","{\"width\":3,\"height\":5}"),
            blocks=>blocks[1]!["config"]!["points"]![1]!["x"]=4);
        RejectSchemaValidMutation(Request("circle-radius","{\"radius\":3}"),
            blocks=>blocks[1]!["config"]!["circles"]![0]!["radius"]=4);
        RejectSchemaValidMutation(Request("cube","{\"side\":3}"),
            blocks=>blocks[1]!["config"]!["edges"]![0]!["to"]=2);
        RejectSchemaValidMutation(Request("cuboid","{\"width\":3,\"depth\":5,\"height\":7}"),
            blocks=>blocks[1]!["config"]!["vertices"]![6]!["z"]=8);
        RejectSchemaValidMutation(Request("square-pyramid","{\"side\":5,\"height\":3}"),
            blocks=>blocks[1]!["config"]!["vertices"]![4]!["x"]=1);
    }

    [Fact]
    public void Altered_teacher_fact_or_added_executable_block_cannot_be_materialized_as_generated_candidate()
    {
        var request=Request("fact-matching","""
            {"intro":"Our source","pairs":[{"term":"A","definition":"One"},{"term":"B","definition":"Two"}]}
            """);
        RejectSchemaValidMutation(request,blocks=>blocks[1]!["config"]!["pairs"]![1]!["right"]="Invented");
        var original=Generate(request);
        var node=JsonNode.Parse(original.Document.GetRawText())!;
        Blocks(node).Add(JsonNode.Parse("""{"id":"unsafe","type":"html","version":1,"config":{"code":"<script/>"}}"""));
        Assert.Equal("invalid_generated_document",StudioGenerationTemplate.ValidateCandidate(request,JsonSerializer.SerializeToElement(node)));
    }
}
