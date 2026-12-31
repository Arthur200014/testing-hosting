using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Http.Metadata;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task Sa10StudioReviewedKnowledgeInventoryExposesOnlyTeacherAssignmentRoutes()
    {
        using var anonymous=factory.CreateClient();
        var all=factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>();
        static string Path(RouteEndpoint endpoint)=>"/"+endpoint.RoutePattern.RawText!.Trim('/');
        const string prefix="/api/v1/teacher/studio/assignments/{id:guid}/knowledge-review";
        var routes=all.Where(e=>Path(e).Contains("/knowledge-review",StringComparison.Ordinal)).ToArray();
        Assert.Equal(new[]{"GET "+prefix,"GET "+prefix+"/next","PUT "+prefix+"/{itemId:guid}"}.Order(),
            routes.SelectMany(e=>e.Metadata.GetMetadata<IHttpMethodMetadata>()!.HttpMethods.Select(m=>m+" "+Path(e))).Order());
        foreach(var endpoint in routes)
        {
            var method=Assert.Single(endpoint.Metadata.GetMetadata<IHttpMethodMetadata>()!.HttpMethods);
            AssertExactRole(endpoint,"teacher",method);
            Assert.Contains(endpoint.Metadata,m=>m.GetType().FullName=="TestingHosting.Platform.IdentityAccess.RestrictedAccessPilot+CoverageMarker");
            var url=Path(endpoint).Replace("{id:guid}",Guid.NewGuid().ToString("D")).Replace("{itemId:guid}",Guid.NewGuid().ToString("D"));
            using var response=method=="GET"?await anonymous.GetAsync(url):await anonymous.PutAsJsonAsync(url,new{});
            Assert.Equal(HttpStatusCode.Unauthorized,response.StatusCode);
        }
    }
}
