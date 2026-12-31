using System.Text;
using System.Text.Json;
using TestingHosting.Platform.Studio;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class Sa10StudioCompositionTests
{
    private static StudioCompositionPlan Read(string json)
    {
        Assert.True(StudioLessonDefinition.TryRead(Encoding.UTF8.GetBytes(json), out var plan, out var issue), issue);
        return Assert.IsType<StudioCompositionPlan>(plan);
    }
    private static string Plan(string steps, int minutes = 10) => "{\"schemaVersion\":1,\"title\":\"ОГЭ\",\"minutes\":" + minutes + ",\"steps\":" + steps + "}";
    private static Task<StudioCompositionFragment?> None(StudioCompositionStep step, CancellationToken ct) => Task.FromResult<StudioCompositionFragment?>(null);

    [Fact]
    public async Task Compiles_existing_local_templates_deterministically_without_duplicate_ids()
    {
        var plan = Read(Plan("""
            [{"id":"a","minutes":2,"kind":"theory","text":"Проверенная теория"},
             {"id":"b","minutes":4,"kind":"template","spec":{"schemaVersion":1,"title":"Треугольник","template":"right-triangle","options":{"width":3,"height":4}}},
             {"id":"c","minutes":4,"kind":"template","spec":{"schemaVersion":1,"title":"Окружность","template":"circle-radius","options":{"radius":4}}}]
            """));
        var a = await StudioLessonDefinition.CompileAsync(plan, None, default);
        var b = await StudioLessonDefinition.CompileAsync(plan, None, default);
        var result = Assert.IsType<StudioCompositionResult>(a.Result);
        Assert.Null(a.Issue); Assert.Equal(result.DocumentSha256, b.Result!.DocumentSha256);
        Assert.Equal(3, result.Document.GetProperty("pages").GetArrayLength());
        Assert.Empty(StudioDocument.Validate(result.Document));
        Assert.Equal(10, result.Minutes); Assert.Empty(result.SourcePins);
        var student = StudioDeliveryDocument.StudentView(result.Document);
        Assert.DoesNotContain("correctAnswer", student.GetRawText());
    }

    [Theory]
    [InlineData("[{\"id\":\"a\",\"minutes\":9,\"kind\":\"theory\",\"text\":\"Теория\"}]")]
    [InlineData("[{\"id\":\"a\",\"minutes\":10,\"kind\":\"theory\",\"text\":\"<script>\"}]")]
    [InlineData("[{\"id\":\"a\",\"minutes\":10,\"kind\":\"theory\",\"text\":\"x\",\"workspaceId\":\"spoof\"}]")]
    [InlineData("[{\"id\":\"a\",\"minutes\":10,\"kind\":\"theory\",\"text\":\"x\",\"text\":\"y\"}]")]
    [InlineData("[{\"id\":\"a\",\"minutes\":5,\"kind\":\"theory\",\"text\":\"x\"},{\"id\":\"a\",\"minutes\":5,\"kind\":\"theory\",\"text\":\"y\"}]")]
    [InlineData("[{\"id\":\"a\",\"minutes\":10,\"kind\":\"script\",\"code\":\"x\"}]")]
    [InlineData("[{\"id\":\"a\",\"minutes\":10,\"kind\":\"practice-task\",\"taskId\":\"00000000-0000-0000-0000-000000000001\",\"revision\":0}]")]
    public void Fails_before_resolving_unsupported_unsafe_or_unbounded_steps(string steps)
    {
        Assert.False(StudioLessonDefinition.TryRead(Encoding.UTF8.GetBytes(Plan(steps)), out _, out _));
    }

    [Fact]
    public async Task Exact_bank_revision_pin_is_required_and_no_private_answer_is_copied()
    {
        var taskId = Guid.NewGuid();
        var plan = Read(Plan(JsonSerializer.Serialize(new[]{ new { id="a", minutes=10, kind="practice-task", taskId, revision=3 } })));
        var source = new PracticeTaskRow(taskId, 3, "source", null, "ОГЭ", "Математика", 13, "Тема", "Тип", null, null,
            "source", "[]", """[{"type":"text","text":"Решите неравенство."}]""", "exact", null, null, null, null, "[]", 1);
        var step = Assert.Single(plan.Steps);
        Assert.Null(StudioCompositionEndpoints.PracticeFragment(step, source with { StimulusId = "context" }));
        Assert.Null(StudioCompositionEndpoints.PracticeFragment(step, source with { Number = 2 }));
        Assert.Null(StudioCompositionEndpoints.PracticeFragment(step, source with { StatementJson = """[{"type":"math","latex":"x"}]""" }));
        var fragment = Assert.IsType<StudioCompositionFragment>(StudioCompositionEndpoints.PracticeFragment(step, source));
        var ok = await StudioLessonDefinition.CompileAsync(plan, (_,_) => Task.FromResult<StudioCompositionFragment?>(fragment), default);
        Assert.NotNull(ok.Result);
        Assert.Equal("native-practice", Assert.Single(ok.Result.SourcePins).Grading);
        Assert.DoesNotContain("rubric", ok.Result.Document.GetRawText());
        var wrong = await StudioLessonDefinition.CompileAsync(plan, (_,_) => Task.FromResult<StudioCompositionFragment?>(fragment with { Pin=fragment.Pin with { Revision=4 } }), default);
        Assert.Equal("source_unavailable", wrong.Issue);
        var missing = await StudioLessonDefinition.CompileAsync(plan, None, default);
        Assert.Equal("source_unavailable", missing.Issue);
    }

    [Fact]
    public async Task Exact_text_source_digest_and_chunk_pin_are_required()
    {
        var id = Guid.NewGuid(); var text = "Теорема. Изменяем знак неравенства.";
        var bytes = Encoding.UTF8.GetBytes(text); var digest = StudioLessonDefinition.Hash(text);
        var index = Assert.IsType<StudioSourceIndex>(StudioPrivateSource.Create(id, 1, bytes, digest));
        Assert.Equal(text, Assert.Single(StudioPrivateSource.Search(index, "знак")).Text);
        var nativeStoredUppercase = digest.ToUpperInvariant();
        Assert.Equal(digest, StudioPrivateSource.NormalizeStoredDigest(nativeStoredUppercase));
        Assert.Equal(digest, Assert.IsType<StudioSourceIndex>(StudioPrivateSource.Create(id, 1, bytes, nativeStoredUppercase)).FileSha256);
        Assert.Null(StudioPrivateSource.NormalizeStoredDigest(new string('G',64)));
        Assert.Null(StudioPrivateSource.Create(id, 1, bytes, new string('A',64)));
        Assert.Empty(StudioPrivateSource.Search(index, "проценты"));
        Assert.Null(StudioPrivateSource.Create(id, 1, bytes, new string('0',64)));
        var plan = Read(Plan(JsonSerializer.Serialize(new[]{new { id="a", minutes=10, kind="private-source",materialId=id,revision=1,fileSha256=digest,chunkIndex=0 }})));
        var fragment = new StudioCompositionFragment(StudioLessonDefinition.Theory(text), new("a","private-source",id,1,digest,0));
        var result = await StudioLessonDefinition.CompileAsync(plan, (_,_)=>Task.FromResult<StudioCompositionFragment?>(fragment), default);
        Assert.NotNull(result.Result); Assert.Contains(text, result.Result.Document.GetProperty("pages")[0].GetProperty("blocks")[0].GetProperty("config").GetProperty("text").GetString());
        var wrong = await StudioLessonDefinition.CompileAsync(plan, (_,_)=>Task.FromResult<StudioCompositionFragment?>(fragment with{Pin=fragment.Pin with{ChunkIndex=1}}), default);
        Assert.Equal("source_unavailable", wrong.Issue);
    }

    [Fact]
    public void Private_source_index_is_bounded_strict_utf8_and_inert_text()
    {
        var id = Guid.NewGuid();
        var text = new string('а', 1400) + "\nПрямоугольник и треугольник";
        var x = Assert.IsType<StudioSourceIndex>(StudioPrivateSource.Create(id, 1, Encoding.UTF8.GetBytes(text), StudioLessonDefinition.Hash(text)));
        Assert.True(x.Chunks.Count > 1);
        Assert.Contains("треугольник", Assert.Single(StudioPrivateSource.Search(x, "треугольник")).Text);
        Assert.Null(StudioPrivateSource.Create(id, 1, Encoding.UTF8.GetBytes("<script>"), StudioLessonDefinition.Hash("<script>")));
        Assert.Null(StudioPrivateSource.Create(id, 1, new byte[StudioPrivateSource.MaximumBytes + 1], new string('0',64)));
    }
}
