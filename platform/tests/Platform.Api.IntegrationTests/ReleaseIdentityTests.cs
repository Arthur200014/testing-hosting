using System.Net;
using System.Text.Json;
using TestingHosting.Platform.Observability;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class ReleaseIdentityTests(ApiFactory factory):IClassFixture<ApiFactory>
{
    [Fact]
    public void ReleaseIdentityRejectsMalformedOrMissingAndDistinguishesSourceOnly()
    {
        var path=Path.Combine(Path.GetTempPath(),Guid.NewGuid().ToString("N"));
        try
        {
            Assert.Null(ReleaseIdentity.Load(path));
            void Write(object value)=>File.WriteAllText(path,JsonSerializer.Serialize(value));
            var source=new string('a',64);
            Write(new{schema=1,commit="",sourceId=source});
            Assert.Equal(new ReleaseIdentity(null,source),ReleaseIdentity.Load(path));
            Write(new{schema=1,commit=new string('b',40),sourceId=source});
            Assert.Equal(new ReleaseIdentity(new string('b',40),source),ReleaseIdentity.Load(path));
            Write(new{schema=1,commit="main",sourceId=source});
            Assert.Null(ReleaseIdentity.Load(path));
            Write(new{schema=2,commit="",sourceId=source});
            Assert.Null(ReleaseIdentity.Load(path));
            Write(new{schema=1,commit="",sourceId="untrusted"});
            Assert.Null(ReleaseIdentity.Load(path));
            File.WriteAllText(path,"not-json");
            Assert.Null(ReleaseIdentity.Load(path));
        }
        finally{File.Delete(path);}
    }
    [Fact]
    public async Task MissingBuildArtifactDoesNotPretendToKnowVersion()
    {
        using var client=factory.CreateClient();
        using var version=await client.GetAsync("/health/version");
        Assert.Equal(HttpStatusCode.ServiceUnavailable,version.StatusCode);
        Assert.True(version.Headers.CacheControl?.NoStore);
        using var payload=JsonDocument.Parse(await version.Content.ReadAsStringAsync());
        Assert.Equal("unknown",payload.RootElement.GetProperty("status").GetString());
        Assert.Equal(HttpStatusCode.OK,(await client.GetAsync("/health/live")).StatusCode);
        Assert.False(version.Headers.Contains("X-TAS-Source"));
    }
}
