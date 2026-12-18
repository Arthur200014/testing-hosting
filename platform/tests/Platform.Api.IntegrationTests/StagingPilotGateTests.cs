using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.VideoConferencing;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StagingPilotGateTests
{
    private const string Origin = "https://synthetic-stand-test.twc1.net";
    private static readonly string Secret = new('A', 64);
    private static Dictionary<string, string?> Settings() => new()
    {
        ["StagingPilotGate:Enabled"] = "true",
        ["StagingPilotGate:Origin"] = Origin,
        ["StagingPilotGate:AccessSecret"] = Secret,
        ["Cors:AllowedOrigins:0"] = Origin,
        ["VideoCallPreview:PrivateCabinetVerified"] = "true",
        ["VideoCallPreview:CabinetOrigin"] = Origin
    };

    [Fact]
    public async Task DeniesUnauthenticatedAndSpoofedRequestsAndPreservesBearerAuthorization()
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = "Staging" });
        builder.WebHost.UseTestServer();
        builder.Configuration.AddInMemoryCollection(Settings());
        var gate = StagingPilotGate.Read(builder.Environment, builder.Configuration)!;
        Assert.Equal(Origin, LessonVideoPreviewCabinet.ReadOrigin(builder.Environment, builder.Configuration)!.GetLeftPart(UriPartial.Authority));
        await using var app = builder.Build();
        gate.Use(app);
        app.MapGet("/health/ready", () => "Healthy");
        app.MapGet("/api/secret", (HttpContext http) => http.Request.Headers.Authorization.ToString());
        await app.StartAsync();
        using var client = app.GetTestClient();
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync(Origin + "/health/ready")).StatusCode);
        using var protectedResponse = await client.GetAsync(Origin + "/api/secret");
        Assert.Equal(HttpStatusCode.Forbidden, protectedResponse.StatusCode);
        Assert.Equal("no-referrer", Assert.Single(protectedResponse.Headers.GetValues("Referrer-Policy")));
        using var loginPage = await client.GetAsync(Origin + StagingPilotGate.AccessPath);
        Assert.Equal(HttpStatusCode.OK, loginPage.StatusCode);
        Assert.Equal("same-origin", Assert.Single(loginPage.Headers.GetValues("Referrer-Policy")));

        using var fake = new HttpRequestMessage(HttpMethod.Get, Origin.Replace("https:", "http:") + StagingPilotGate.AccessPath);
        fake.Headers.Add("X-Forwarded-Proto", "https");
        Assert.Equal(HttpStatusCode.NotFound, (await client.SendAsync(fake)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("https://other-stand-test.twc1.net" + StagingPilotGate.AccessPath)).StatusCode);

        async Task<HttpResponseMessage> Login(string secret, string? origin)
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, Origin + StagingPilotGate.AccessPath);
            req.Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["access"] = secret });
            if (origin is not null) req.Headers.Add("Origin", origin);
            return await client.SendAsync(req);
        }

        Assert.Equal(HttpStatusCode.BadRequest, (await Login(Secret, "https://other.test")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Login(Secret, "null")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await Login(new string('B', 64), Origin)).StatusCode);
        using var good = await Login(Secret, Origin);
        Assert.Equal(HttpStatusCode.Redirect, good.StatusCode);
        var cookie = Assert.Single(good.Headers.GetValues("Set-Cookie"));
        Assert.Contains("secure", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("httponly", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain(Secret, cookie);
        using var request = new HttpRequestMessage(HttpMethod.Get, Origin + "/api/secret");
        request.Headers.Add("Cookie", cookie.Split(';')[0]);
        request.Headers.Add("Authorization", "Bearer synthetic");
        using var passed = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.OK, passed.StatusCode);
        Assert.Equal("no-referrer", Assert.Single(passed.Headers.GetValues("Referrer-Policy")));
        Assert.Equal("Bearer synthetic", await passed.Content.ReadAsStringAsync());
    }

    [Fact]
    public void RejectsProductionAndPublicAliasWithoutGate()
    {
        var prod = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = "Production" });
        prod.Configuration.AddInMemoryCollection(Settings());
        Assert.Throws<InvalidOperationException>(() => StagingPilotGate.Read(prod.Environment, prod.Configuration));
        var staging = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = "Staging" });
        var settings = Settings();
        foreach (var key in settings.Keys.Where(k => k.StartsWith("StagingPilotGate:")).ToArray()) settings.Remove(key);
        staging.Configuration.AddInMemoryCollection(settings);
        Assert.Null(LessonVideoPreviewCabinet.ReadOrigin(staging.Environment, staging.Configuration));
    }
}
