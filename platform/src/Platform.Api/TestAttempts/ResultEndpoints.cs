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

namespace TestingHosting.Platform.TestAttempts;

internal static class ResultEndpoints
{
    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<TeacherResultsReader>();
        services.AddScoped<TestAttemptService>();
    }

    internal static void MapTeacherResults(WebApplication app)
    {
        app.MapGet("/api/v1/teacher/tests/history", async (
            Guid? membershipId, ClaimsPrincipal principal, TeacherResultsReader results,
            CancellationToken cancellationToken) =>
            Results.Ok(await results.TestsAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), membershipId, cancellationToken)))
            .RequireAuthorization("teacher");

        app.MapGet("/api/v1/teacher/tests/attempts", async (
            Guid? membershipId, ClaimsPrincipal principal, TeacherResultsReader results,
            CancellationToken cancellationToken) =>
            Results.Ok(await results.LiveTestsAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), membershipId, cancellationToken)))
            .RequireAuthorization("teacher");

        app.MapGet("/api/v1/teacher/mocks/results", async (
            Guid? membershipId, ClaimsPrincipal principal, TeacherResultsReader results,
            CancellationToken cancellationToken) =>
            Results.Ok(await results.MocksAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), membershipId, cancellationToken)))
            .RequireAuthorization("teacher");

        app.MapGet("/api/v1/teacher/mocks/tasks", async (
            Guid? membershipId, ClaimsPrincipal principal, TeacherResultsReader results,
            CancellationToken cancellationToken) =>
            Results.Ok(await results.MockTasksAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), membershipId, cancellationToken)))
            .RequireAuthorization("teacher");

        app.MapGet("/api/v1/teacher/mocks/sessions", async (
            Guid? membershipId, ClaimsPrincipal principal, TeacherResultsReader results,
            CancellationToken cancellationToken) =>
            Results.Ok(await results.MockSessionsAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), membershipId, cancellationToken)))
            .RequireAuthorization("teacher");
    }

    internal static void MapStudentAttempt(WebApplication app)
    {
        app.MapPost("/api/v1/test-attempts", async (
            TestAttemptRequest request,
            ClaimsPrincipal principal,
            TestAttemptService attempts,
            CancellationToken cancellationToken) =>
        {
            var result = await attempts.SubmitAsync(principal, request, cancellationToken);
            return result.Status switch
            {
                TestAttemptWriteStatus.Created => Results.Created(
                    $"/api/v1/test-attempts/{result.Response!.AttemptId}", result.Response),
                TestAttemptWriteStatus.Duplicate => Results.Ok(result.Response),
                TestAttemptWriteStatus.Conflict => Results.Problem(
                    statusCode: StatusCodes.Status409Conflict,
                    title: "The event ID is already associated with a different test attempt."),
                TestAttemptWriteStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                TestAttemptWriteStatus.InvalidIdentity => Results.Problem(
                    statusCode: StatusCodes.Status401Unauthorized,
                    title: "The student session is invalid."),
                _ => throw new InvalidOperationException("Unknown test-attempt write result.")
            };
        }).RequireAuthorization("student");
    }
}
