using System.Text.Json;
using TestingHosting.Platform.Studio;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioMediaContractTests
{
    private const string FileId = "aabbccdd-1111-2222-3333-444455556666";
    private const string Digest = "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";
    private static string Lesson(string fileId=FileId,string digest=Digest,string contentType="application/pdf") =>
        $$$"""
        {"schemaVersion":1,"title":"Studio","pages":[{"id":"page","blocks":[
        {"id":"media","type":"media","version":1,"config":{"label":"Приложение","contentType":"{{{contentType}}}","fileId":"{{{fileId}}}","sha256":"{{{digest}}}"}},
        {"id":"q","type":"numeric-question","version":1,"config":{"prompt":"Число"},"rubric":{"correctAnswer":1,"tolerance":0}}]}]}
        """;

    [Fact]
    public void Media_reference_is_valid_but_only_public_label_and_mime_leave_server()
    {
        using var source=JsonDocument.Parse(Lesson());
        Assert.Empty(StudioDocument.Validate(source.RootElement));
        using var canonical=JsonDocument.Parse(StudioDocument.CanonicalJson(source.RootElement));
        Assert.Empty(StudioDocument.Validate(canonical.RootElement));
        var view=StudioDeliveryDocument.StudentView(canonical.RootElement);
        var config=view.GetProperty("pages")[0].GetProperty("blocks")[0].GetProperty("config");
        Assert.Equal(new[]{"contentType","label"},config.EnumerateObject().Select(x=>x.Name).OrderBy(n=>n,StringComparer.Ordinal));
        Assert.DoesNotContain(FileId,view.GetRawText());
        Assert.DoesNotContain(Digest,view.GetRawText());
        Assert.DoesNotContain("rubric",view.GetRawText());
        Assert.False(StudioDeliveryDocument.TryNormalize(source.RootElement,
            [new("media",JsonSerializer.Deserialize<JsonElement>("3"))],true,out _,out _));
    }

    [Theory]
    [InlineData("image/png")]
    [InlineData("image/jpeg")]
    [InlineData("application/pdf")]
    public void Only_allowed_content_types(string contentType)
    {
        using var source=JsonDocument.Parse(Lesson(contentType:contentType));
        Assert.Empty(StudioDocument.Validate(source.RootElement));
    }

    [Theory]
    [InlineData("text/html")]
    [InlineData("image/svg+xml")]
    [InlineData("video/mp4")]
    [InlineData("text/plain")]
    [InlineData("Application/Pdf")]
    public void Other_content_types_denied(string type)
    {
        using var source=JsonDocument.Parse(Lesson(contentType:type));
        Assert.Equal("invalid_media_type",Assert.Single(StudioDocument.Validate(source.RootElement)).Code);
    }

    [Fact]
    public void Invalid_reference_or_extra_fields_rejected_and_cap_enforced()
    {
        foreach(var fileId in new[]{"",FileId.ToUpperInvariant(),"00000000-0000-0000-0000-000000000000",FileId.Replace("-",""),"https://bad.example"})
        {
            using var source=JsonDocument.Parse(Lesson(fileId:fileId));
            Assert.Equal("invalid_file_reference",Assert.Single(StudioDocument.Validate(source.RootElement)).Code);
        }
        foreach(var digest in new[]{"",Digest.ToUpperInvariant(),Digest+"0",Digest[..63]+"g"})
        {
            using var source=JsonDocument.Parse(Lesson(digest:digest));
            Assert.Equal("invalid_digest",Assert.Single(StudioDocument.Validate(source.RootElement)).Code);
        }
        using var extra=JsonDocument.Parse(Lesson().Replace("\"fileId\":","\"url\":\"https://bad.example\",\"fileId\":",StringComparison.Ordinal));
        Assert.Equal("unexpected_field",Assert.Single(StudioDocument.Validate(extra.RootElement)).Code);
        var over=JsonSerializer.SerializeToElement(new{schemaVersion=1,title="Studio",pages=new[]{new{id="p",
            blocks=Enumerable.Range(1,9).Select(i=>new{id="media"+i,type="media",version=1,config=new{label="Material",fileId=FileId,sha256=Digest,contentType="application/pdf"}})}}});
        Assert.Equal("limit",Assert.Single(StudioDocument.Validate(over)).Code);
    }
}
