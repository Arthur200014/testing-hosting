using Microsoft.AspNetCore.Authorization;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// IntegrationTests-only deny-by-default harness for real resource consumers.
// Uncovered endpoints fail closed rather than silently using workspace-wide
// legacy permissions. This marker is not a production authorization policy.
internal static class RestrictedAccessPilot
{
    internal static readonly object Covered = new CoverageMarker();
    private sealed class CoverageMarker;

    internal static void Use(WebApplication app)
    {
        if(!app.Environment.IsEnvironment("IntegrationTests") ||
            !Guid.TryParse(app.Configuration["TeacherAssignments:RestrictedTestWorkspaceId"],out var target) ||
            target==Guid.Empty) return;
        app.Use(async(http,next)=>{
            var endpoint=http.GetEndpoint();
            if(endpoint is not null &&
                (http.Request.Path.StartsWithSegments("/api/v1/teacher") ||
                    endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>().Any(a=>a.Policy=="teacher")) &&
                http.RequestServices.GetRequiredService<PlatformDbContext>().IsRestrictedPilot(http.User))
            {
                http.Response.Headers.CacheControl="no-store";
                if(endpoint.Metadata.GetMetadata<CoverageMarker>() is null)
                {
                    http.Response.StatusCode=StatusCodes.Status403Forbidden;
                    return;
                }
            }
            await next(http);
        });
    }
}
