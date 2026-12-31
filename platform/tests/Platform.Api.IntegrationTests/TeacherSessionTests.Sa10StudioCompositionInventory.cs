using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    // Exact new Studio preview and formative game interfaces. The generic
    // RestrictedEndpointInventory checks covered teacher declarations and
    // anonymous denials; it intentionally skips student-only handlers, and
    // broad covered counts do not prove these specific routes exist.
    [Fact]
    public async Task Sa10StudioCompositionInventoryRequiresExactTeacherAndMazeStudentPolicies()
    {
        using var anonymous = factory.CreateClient();
        var endpoints = factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>().ToArray();
        const string prefix = "/api/v1/teacher/studio/compositions/";
        static string Path(RouteEndpoint endpoint) => "/" + endpoint.RoutePattern.RawText!.Trim('/');
        var expected = new[] { prefix + "preview", prefix + "source-preview", prefix + "skill-source-preview" };
        var previews = endpoints.Where(e => Path(e).StartsWith(prefix, StringComparison.Ordinal)).ToArray();
        Assert.Equal(expected.Order(), previews.Select(Path).Order());
        foreach (var endpoint in previews)
        {
            AssertExactRole(endpoint, "teacher");
            Assert.Contains(endpoint.Metadata, m => m.GetType().FullName ==
                "TestingHosting.Platform.IdentityAccess.RestrictedAccessPilot+CoverageMarker");
            using var response = await anonymous.PostAsJsonAsync(Path(endpoint), new { });
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        }
        const string maze = "/api/v1/student/studio/assignments/{id:guid}/maze/{blockId}";
        var mazeEndpoints = endpoints.Where(e => Path(e).StartsWith(maze, StringComparison.Ordinal)).ToArray();
        var expectedMaze = new[] { "POST " + maze, "GET " + maze + "/progress", "POST " + maze + "/progress" };
        var actualMaze = mazeEndpoints.SelectMany(e => e.Metadata.GetMetadata<IHttpMethodMetadata>()!.HttpMethods.Select(m => m + " " + Path(e)));
        Assert.Equal(expectedMaze.Order(), actualMaze.Order());
        foreach (var endpoint in mazeEndpoints)
        {
            var method = Assert.Single(endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()!.HttpMethods);
            AssertExactRole(endpoint, "student", method);
            var url = Path(endpoint).Replace("{id:guid}", Guid.NewGuid().ToString("D")).Replace("{blockId}", "qa");
            using var denied = method == "GET" ? await anonymous.GetAsync(url) : await anonymous.PostAsJsonAsync(url, new { commands = Array.Empty<object>() });
            Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        }
    }

    private static void AssertExactRole(RouteEndpoint endpoint, string role, string method = "POST")
    {
        Assert.Null(endpoint.Metadata.GetMetadata<IAllowAnonymous>());
        Assert.Equal(new[] { role }, endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>().Select(x => x.Policy).ToArray());
        Assert.Equal(new[] { method }, endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()!.HttpMethods);
    }
}
