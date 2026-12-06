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

namespace TestingHosting.Platform.Subscriptions;

internal static class SubscriptionEndpoints
{
    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<TeacherSubscriptionService>();
    }

    internal static void Map(WebApplication app)
    {
        app.MapGet("/api/v1/teacher/subscriptions", async (
            ClaimsPrincipal principal, TeacherHistoryReader history, CancellationToken cancellationToken) =>
            Results.Ok(await history.ListSubscriptionsAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), cancellationToken)))
            .RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered)
            .AddEndpointFilter((ctx,next)=>TestingHosting.Platform.Billing.TeacherFinanceShadowEndpoints.GuardReal(ctx,next));

        app.MapPost("/api/v1/teacher/subscriptions/{membershipId:guid}", async (
            Guid membershipId, TeacherSubscriptionWriteRequest request, ClaimsPrincipal principal,
            TeacherSubscriptionService subscriptions, CancellationToken cancellationToken) =>
        {
            var result = await subscriptions.SaveAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), membershipId, request, cancellationToken);
            return result.Status switch
            {
                TeacherSubscriptionWriteStatus.Created => Results.Created(
                    $"/api/v1/teacher/subscriptions/{membershipId}", result.Response),
                TeacherSubscriptionWriteStatus.Updated or TeacherSubscriptionWriteStatus.Duplicate => Results.Ok(result.Response),
                TeacherSubscriptionWriteStatus.Conflict => Results.Problem(statusCode: 409,
                    title: "The subscription changed; reload it before saving."),
                TeacherSubscriptionWriteStatus.NotFound => Results.NotFound(),
                TeacherSubscriptionWriteStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                _ => throw new InvalidOperationException("Unknown teacher subscription write result.")
            };
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered)
            .AddEndpointFilter((ctx,next)=>TestingHosting.Platform.Billing.TeacherFinanceShadowEndpoints.GuardReal(ctx,next));
    }
}
