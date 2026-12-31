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
        var expected = new[] { "POST " + prefix + "preview", "POST " + prefix + "source-preview", "POST " + prefix + "skill-source-preview",
            "PUT " + prefix + "{lessonId:guid}/draft", "GET " + prefix + "{lessonId:guid}/draft/{revision:int:min(1)}",
            "GET " + prefix + "{lessonId:guid}/versions/{version:int:min(1)}" };
        var previews = endpoints.Where(e => Path(e).StartsWith(prefix, StringComparison.Ordinal)).ToArray();
        var actual = previews.SelectMany(e => e.Metadata.GetMetadata<IHttpMethodMetadata>()!.HttpMethods.Select(m => m + " " + Path(e)));
        Assert.Equal(expected.Order(), actual.Order());
        foreach (var endpoint in previews)
        {
            var method = Assert.Single(endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()!.HttpMethods);
            AssertExactRole(endpoint, "teacher", method);
            Assert.Contains(endpoint.Metadata, m => m.GetType().FullName ==
                "TestingHosting.Platform.IdentityAccess.RestrictedAccessPilot+CoverageMarker");
            var url = Path(endpoint).Replace("{lessonId:guid}", Guid.NewGuid().ToString("D"))
                .Replace("{revision:int:min(1)}", "1").Replace("{version:int:min(1)}", "1");
            using var response = method switch
            {
                "GET" => await anonymous.GetAsync(url),
                "PUT" => await anonymous.PutAsJsonAsync(url, new { }),
                _ => await anonymous.PostAsJsonAsync(url, new { })
            };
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
        const string genericGame = "/api/v1/student/studio/assignments/{id:guid}/games/{gameType}/{blockId}/progress";
        var genericEndpoints = endpoints.Where(e => Path(e) == genericGame).ToArray();
        Assert.Equal(new[]{"GET", "POST"}, genericEndpoints.SelectMany(e => e.Metadata.GetMetadata<IHttpMethodMetadata>()!.HttpMethods).Order());
        foreach (var endpoint in genericEndpoints)
        {
            var method = Assert.Single(endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()!.HttpMethods);
            AssertExactRole(endpoint, "student", method);
            var url = genericGame.Replace("{id:guid}", Guid.NewGuid().ToString("D")).Replace("{gameType}", "error-detective").Replace("{blockId}", "qa");
            using var denied = method == "GET" ? await anonymous.GetAsync(url) : await anonymous.PostAsJsonAsync(url, new { commands = Array.Empty<object>() });
            Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        }
        const string teacherBank = "/api/v1/teacher/studio/assignments/{id:guid}/bank-assessment";
        const string studentBank = "/api/v1/student/studio/assignments/{id:guid}/bank-assessment";
        var bankEndpoints = endpoints.Where(e => Path(e).StartsWith(teacherBank, StringComparison.Ordinal) ||
            Path(e).StartsWith(studentBank, StringComparison.Ordinal)).ToArray();
        var expectedBank = new[] { "GET " + teacherBank, "PUT " + teacherBank, "POST " + teacherBank + "/cancel", "GET " + studentBank, "POST " + studentBank + "/submit" };
        Assert.Equal(expectedBank.Order(), bankEndpoints.SelectMany(e => e.Metadata.GetMetadata<IHttpMethodMetadata>()!.HttpMethods.Select(m => m + " " + Path(e))).Order());
        foreach (var endpoint in bankEndpoints)
        {
            var teacher = Path(endpoint).StartsWith(teacherBank, StringComparison.Ordinal);
            var method = Assert.Single(endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()!.HttpMethods);
            AssertExactRole(endpoint, teacher ? "teacher" : "student", method);
            if (teacher) Assert.Contains(endpoint.Metadata, m => m.GetType().FullName ==
                "TestingHosting.Platform.IdentityAccess.RestrictedAccessPilot+CoverageMarker");
            var url = Path(endpoint).Replace("{id:guid}", Guid.NewGuid().ToString("D"));
            using var denied = method switch
            {
                "GET" => await anonymous.GetAsync(url),
                "PUT" => await anonymous.PutAsJsonAsync(url, new { }),
                _ => await anonymous.PostAsJsonAsync(url, new { })
            };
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
