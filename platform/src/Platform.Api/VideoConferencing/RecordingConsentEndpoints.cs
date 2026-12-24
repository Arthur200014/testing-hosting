using Microsoft.AspNetCore.Authorization;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.VideoConferencing;

// Deliberately read-only on the real cabinet. The deployed room adapter has
// no egress, no revocation of already minted join credentials and no atomic
// admission fence; the consent engine may never be enabled by a config toggle.
// This also leaves the existing external recording-link library unchanged.
internal static class RecordingConsentEndpoints
{
    internal static void Map(WebApplication app)
    {
        app.MapGet("/api/v1/teacher/lessons/{lessonId:guid}/recording-capability",Teacher)
            .RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapGet("/api/v1/lessons/{lessonId:guid}/recording-capability",Student)
            .RequireAuthorization("student");
    }
    private static Task<IResult> Teacher(Guid lessonId,HttpContext http,PlatformDbContext db,
        IAuthorizationService authorization,CancellationToken ct)=>Capability(lessonId,http,db,authorization,"teacher",ct);
    private static Task<IResult> Student(Guid lessonId,HttpContext http,PlatformDbContext db,
        IAuthorizationService authorization,CancellationToken ct)=>Capability(lessonId,http,db,authorization,"student",ct);
    private static async Task<IResult> Capability(Guid lessonId,HttpContext http,PlatformDbContext db,
        IAuthorizationService authorization,string role,CancellationToken ct)
    {
        http.Response.Headers.CacheControl="no-store";
        var scope=LessonCallAccessPolicy.TryCreate(db,authorization,http.User,role);
        if(scope is null||await scope.ResolveForObservedStatusAsync(scope.Actor,lessonId,ct) is null)return Results.NotFound();
        return Results.Ok(new{available=false,reason="recording_provider_unavailable",state="unavailable",
            policyVersion=RecordingConsentProtocol.PolicyVersion});
    }
}
