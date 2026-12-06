using System.Security.Claims;
using System.Text.Json;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using TestingHosting.Platform.IdentityAccess;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Homework;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;
using TestingHosting.Platform.Subscriptions;
using TestingHosting.Platform.TestAttempts;
using static TestingHosting.Platform.Configuration.EndpointResults;

namespace TestingHosting.Platform.Classes;

internal static class RepresentativeEndpoints
{
    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<ClassRepresentativeService>();
    }

    internal static void Map(WebApplication app)
    {
        // Representative and pupil invitation administration is intentionally owner-only in the restricted pilot.
        // A class educational grant does not authorize creation of new persistent identities.
        var representatives = app.MapGroup("/api/v1/teacher/class-representatives/{kind}/{classId:guid}").RequireAuthorization("teacher");
        representatives.MapGet("", async (string kind, Guid classId, ClaimsPrincipal principal, HttpResponse response,
            ClassRepresentativeService service, CancellationToken ct) =>
        {
            response.Headers.CacheControl = "no-store";
            return await service.List(Guid.Parse(principal.FindFirstValue("workspace_id")!), kind, classId, ct) is {} rows
                ? Results.Ok(rows) : Results.NotFound();
        });
        representatives.MapPost("", async (string kind, Guid classId, IssueRepresentativeRequest request,
            ClaimsPrincipal principal, ClassRepresentativeService service, CancellationToken ct) =>
            NativeWrite(await service.Issue(Guid.Parse(principal.FindFirstValue("workspace_id")!), kind, classId, request, ct)));
        representatives.MapPost("/{id:guid}/revoke", async (string kind, Guid classId, Guid id,
            ClaimsPrincipal principal, ClassRepresentativeService service, CancellationToken ct) =>
            await service.Revoke(Guid.Parse(principal.FindFirstValue("workspace_id")!), kind, classId, id, ct)
                ? Results.NoContent() : Results.NotFound());

        static string? RepresentativeKey(HttpRequest request)
        {
            var authorization = request.Headers.Authorization.ToString();
            return authorization.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) ? authorization[7..] : null;
        }
        app.MapPost("/api/v1/representative/accept", async (AcceptRepresentativeRequest request,
            ClassRepresentativeService service, CancellationToken ct) =>
            await service.Accept(request, ct) ? Results.NoContent() : Results.NotFound())
            .RequireRateLimiting("representative-acceptance");
        app.MapGet("/api/v1/representative/session", async (HttpRequest request, HttpResponse response,
            ClassRepresentativeService service, CancellationToken ct) =>
        {
            response.Headers.CacheControl = "no-store";
            return await service.Read(RepresentativeKey(request), ct) is {} cabinet
                ? Results.Ok(cabinet) : Results.Unauthorized();
        });
        app.MapPost("/api/v1/representative/logout", async (HttpRequest request, ClassRepresentativeService service, CancellationToken ct) =>
        {
            await service.Logout(RepresentativeKey(request), ct);
            return Results.NoContent();
        });
    }
}
