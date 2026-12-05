using Microsoft.AspNetCore.Authorization;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

// Deny by default for restricted workspace teachers. Coverage is explicit;
// a route without a reviewed scoped implementation cannot fall back to legacy.
internal static class RestrictedAccessPilot
{
    internal static readonly object Covered = new CoverageMarker();
    private sealed class CoverageMarker;

    internal static void Use(WebApplication app)
    {
        app.Use(async(http,next)=>{
            var endpoint=http.GetEndpoint();
            if(endpoint is not null &&
                (http.Request.Path.StartsWithSegments("/api/v1/teacher") ||
                    endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>().Any(a=>a.Policy=="teacher")) &&
                await http.RequestServices.GetRequiredService<PlatformDbContext>().IsRestrictedTeacherAsync(http.User,http.RequestAborted))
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
