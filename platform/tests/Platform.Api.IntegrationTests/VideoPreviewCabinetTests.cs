using System.Net;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class VideoPreviewCabinetTests
{
    private const string TestedOrigin = "https://video-preview.tas.test";
    private const string Stock = "https://arthur200014-testing-hosting-8c4e.twc1.net";
    private const string Prefix = "/video-pilot/cabinet/";
    private const string Html = """
        <!doctype html>
        <html><head>
        <meta charset="utf-8">
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
        <script type="module">
        const api = 'https://arthur200014-testing-hosting-8c4e.twc1.net';
        const marker=()=>document.querySelector('meta[name="tas-video-call-preview"]');
        void (()=>import('./lesson-video-call.mjs'));
        </script>
        </head><body>Preview shell fixture</body></html>
        """;

    [Fact]
    public async Task VideoPreviewCabinetDisabledByDefaultOrOutsideIsolatedStaging()
    {
        using var assets = new TempAssets();
        foreach (var (env, settings) in new[]
        {
            ("Production", Settings()),
            ("Staging", Changed("PrivateCabinetVerified", null)),
            ("Staging", Changed("StagingMediaVerified", null)),
            ("Staging", Changed("WorkspaceAllowlist", null)),
            ("Staging", Changed("CabinetOrigin", "http://video-preview.tas.test")),
            ("Staging", Changed("CabinetOrigin", "https://video-preview.tas.twc1.net"))
        })
        {
            await using var app = await HostAsync(env, settings, assets.Root);
            using var client = app.GetTestClient();
            using var response = await client.GetAsync(TestedOrigin + Prefix + "teacher.html");
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
            Assert.DoesNotContain("tas-video-call-preview", await response.Content.ReadAsStringAsync());
        }
    }

    [Fact]
    public async Task VideoPreviewCabinetServesOnlyAllowlistedAssetsAndSameOriginTlsHtml()
    {
        using var assets = new TempAssets();
        await using var app = await HostAsync("Staging", Settings(), assets.Root);
        using var client = app.GetTestClient();
        foreach (var name in new[] { "teacher.html", "student.html" })
        {
            using var response = await client.GetAsync(TestedOrigin + Prefix + name);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("text/html", response.Content.Headers.ContentType!.MediaType);
            Assert.True(response.Headers.CacheControl?.Private);
            Assert.True(response.Headers.CacheControl?.NoStore);
            var html = await response.Content.ReadAsStringAsync();
            Assert.Contains(LessonVideoPreviewCabinet.Marker, html);
            Assert.DoesNotContain(LessonVideoPreviewCabinet.PrivateAccessMarker, html);
            Assert.DoesNotContain(Stock, html);
            Assert.DoesNotContain("fonts.gstatic.com", html);
            Assert.Contains(TestedOrigin, html);
            var nonce = Regex.Match(html, "<script nonce=\"([^\"]+)\"").Groups[1].Value;
            Assert.False(string.IsNullOrEmpty(nonce));
            var csp = Assert.Single(response.Headers.GetValues("Content-Security-Policy"));
            Assert.Contains($"'nonce-{nonce}'", csp);
            Assert.Contains("connect-src 'self' https://media.tas.test wss://media.tas.test", csp);
            Assert.DoesNotContain("tas-board-hosted", html);
        }

        using var fakeHttps = new HttpRequestMessage(HttpMethod.Get, "http://video-preview.tas.test" + Prefix + "teacher.html");
        fakeHttps.Headers.Add("X-Forwarded-Proto", "https");
        Assert.Equal(HttpStatusCode.NotFound, (await client.SendAsync(fakeHttps)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("https://other.tas.test" + Prefix + "teacher.html")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(TestedOrigin + "/board-pilot/cabinet/teacher.html")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(TestedOrigin + Prefix + "invalid-secret.txt")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(TestedOrigin + Prefix + "a/teacher.html")).StatusCode);
        using var js = await client.GetAsync(TestedOrigin + Prefix + "lesson-video-call.mjs");
        Assert.Equal(HttpStatusCode.OK, js.StatusCode);
        Assert.Equal("text/javascript", js.Content.Headers.ContentType!.MediaType);

        File.Delete(Path.Combine(assets.Root, "lesson-video-livekit-2-18-6.mjs"));
        using var missing = await client.GetAsync(TestedOrigin + Prefix + "teacher.html");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, missing.StatusCode);
        Assert.DoesNotContain("tas-video-call-preview", await missing.Content.ReadAsStringAsync());
    }

    private static async Task<WebApplication> HostAsync(string environment, Dictionary<string, string?> settings, string root)
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = environment });
        builder.WebHost.UseTestServer();
        builder.Configuration.AddInMemoryCollection(settings);
        var app = builder.Build();
        LessonVideoPreviewCabinet.Map(app, root);
        await app.StartAsync();
        return app;
    }

    private static Dictionary<string, string?> Settings() => new()
    {
        ["VideoCallPreview:Enabled"] = "true",
        ["VideoCallPreview:StagingMediaVerified"] = "true",
        ["VideoCallPreview:PrivateCabinetVerified"] = "true",
        ["VideoCallPreview:CabinetOrigin"] = TestedOrigin,
        ["VideoCallPreview:WorkspaceAllowlist"] = Guid.NewGuid().ToString("D"),
        ["VideoCallPreview:LiveKitHost"] = "media.tas.test",
        ["VideoCallPreview:LiveKitApiKey"] = "synthetic-asset-test",
        ["VideoCallPreview:LiveKitApiSecret"] = new string('x', 32),
        ["VideoCallPreview:StoreConnectionString"] = "Host=db.tas.test;Database=preview;Username=tester;Password=synthetic;Ssl Mode=VerifyFull",
        ["Cors:AllowedOrigins:0"] = TestedOrigin
    };

    private static Dictionary<string, string?> Changed(string key, string? value) =>
        new(Settings()) { ["VideoCallPreview:" + key] = value };

    private sealed class TempAssets : IDisposable
    {
        public string Root { get; } = Directory.CreateTempSubdirectory("sa08-assets-").FullName;

        public TempAssets()
        {
            foreach (var name in new[] { "teacher.html", "student.html" })
                File.WriteAllText(Path.Combine(Root, name), Html);
            foreach (var name in new[] { "lesson-video-call.mjs", "lesson-video-call.css", "lesson-video-livekit-2-18-6.mjs",
                "lesson-video-livekit-license.mjs", "invalid-secret.txt" })
                File.WriteAllText(Path.Combine(Root, name), "/* synthetic test asset */");
        }

        public void Dispose() => Directory.Delete(Root, recursive: true);
    }
}
