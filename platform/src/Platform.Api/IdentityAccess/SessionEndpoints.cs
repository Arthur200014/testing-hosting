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

namespace TestingHosting.Platform.IdentityAccess;

internal static class SessionEndpoints
{
    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<StudentSessionService>();
        services.AddScoped<StudentInvitations>();
        services.AddScoped<StudentAccounts>();
        services.AddScoped<IPasswordHasher<StudentAccounts.Account>, PasswordHasher<StudentAccounts.Account>>();
        services.AddScoped<TeacherSessionService>();
        services.AddScoped<TeacherOwnerRegistration>();
        services.AddScoped<TeacherSignup>();
        services.AddScoped<BrowserSessions>();
    }

    internal static void MapSignIn(WebApplication app)
    {
        StudentAccountEndpoints.Map(app);
        app.MapPost("/api/v1/student-sessions", async (
            StudentSessionRequest request,
            StudentSessionService sessions,
            StudentTokenIssuer tokenIssuer, BrowserSessions browserSessions, HttpContext http,
            CancellationToken cancellationToken) =>
        {
            var identity = await sessions.ExchangeAsync(request.Workspace, request.Code, cancellationToken);
            Guid? browserSessionId = null;
            if (identity is not null && request.Persistent) browserSessionId = await browserSessions.WriteStudentAsync(http, identity, cancellationToken);
            return identity is null
                ? Results.Json(new { title = "Invalid student credentials.", status = 401 }, statusCode: 401,
                    contentType: "application/problem+json")
                : Results.Ok(tokenIssuer.Issue(identity, browserSessionId));
        }).RequireRateLimiting("student-sessions");

        app.MapPost("/api/v1/teacher-sessions", async (
            TeacherLoginRequest request, TeacherSessionService sessions, BrowserSessions browserSessions, HttpContext http, CancellationToken cancellationToken) =>
        {
            var login = await sessions.LoginAsync(request, cancellationToken);
            if (request.Persistent && login?.Session is {} saved) browserSessions.WriteTeacher(http, saved);
            return login is null
                ? Results.Json(new { title = "Invalid teacher credentials.", status = 401 }, statusCode: 401,
                    contentType: "application/problem+json")
                : login.Session is { } session ? Results.Ok(session) : Results.Ok(new { login.Workspaces });
        }).RequireRateLimiting("teacher-sessions");

        foreach (var role in new[] { "teacher", "student" })
        {
            app.MapGet("/api/v1/" + role + "-sessions/current", async (HttpContext http, BrowserSessions browserSessions, CancellationToken ct) =>
            {
                http.Response.Headers.CacheControl = "no-store";
                object? session = role == "teacher" ? await browserSessions.RestoreTeacherAsync(http, ct) : await browserSessions.RestoreStudentAsync(http, ct);
                if (session is null) { browserSessions.Clear(http, role); return Results.NoContent(); }
                return Results.Ok(session);
            });
        }
        app.MapPost("/api/v1/student-sessions/logout", async (HttpContext http, BrowserSessions browserSessions, IConfiguration configuration, CancellationToken ct) =>
        {
            if (!BrowserSessions.IsSameOriginMutation(http, configuration))
                return Results.StatusCode(StatusCodes.Status403Forbidden);
            await browserSessions.RevokeStudentAsync(http, ct);
            browserSessions.Clear(http, "student");
            return Results.NoContent();
        });

        app.MapPost("/api/v1/teacher-signups", (TeacherSignupRequest request, TeacherSignup signup,
            CancellationToken cancellationToken) => signup.RegisterAsync(request, cancellationToken))
            .RequireRateLimiting("teacher-signups");

        app.MapPost("/api/v1/teacher-registrations", async (
            TeacherOwnerRegistrationRequest request, TeacherOwnerRegistration registration,
            CancellationToken cancellationToken) =>
        {
            var result = await registration.RegisterAsync(request, cancellationToken);
            return result.Status switch
            {
                TeacherOwnerRegistrationStatus.Created => Results.Created("/api/v1/teacher-sessions", new { created = true }),
                TeacherOwnerRegistrationStatus.Unavailable => Results.Problem(statusCode: 503,
                    title: "Owner registration is not configured."),
                TeacherOwnerRegistrationStatus.InvalidCode => Results.Problem(statusCode: 401,
                    title: "Invalid registration code or workspace."),
                TeacherOwnerRegistrationStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                TeacherOwnerRegistrationStatus.Conflict => Results.Problem(statusCode: 409,
                    title: "This workspace already has an owner or cannot be claimed."),
                _ => throw new InvalidOperationException("Unknown owner registration result.")
            };
        }).RequireRateLimiting("teacher-sessions");

        app.MapGet("/api/v1/teacher/me", async (ClaimsPrincipal principal, PlatformDbContext db, HttpResponse response, CancellationToken ct) =>
        {
            response.Headers.CacheControl = "no-store";
            var restricted = await db.IsRestrictedTeacherAsync(principal,ct);
            var financeRead = !restricted || await TestingHosting.Platform.Billing.TeacherFinanceShadowEndpoints.Allowed(principal, db, false, ct);
            var financeWrite = !restricted || await TestingHosting.Platform.Billing.TeacherFinanceShadowEndpoints.Allowed(principal, db, true, ct);
            return Results.Ok(new
            {
                TeacherId = principal.FindFirstValue(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub),
                WorkspaceId = principal.FindFirstValue("workspace_id"),
                MembershipId = principal.FindFirstValue("membership_id"),
                WorkspaceRole = principal.FindFirstValue("workspace_role"),
                RestrictedPilot = restricted, FinanceRead = financeRead, FinanceWrite = financeWrite
            });
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
    }

    internal static void MapTeacherLogout(WebApplication app)
    {
        app.MapPost("/api/v1/teacher-sessions/logout", async (
            ClaimsPrincipal principal, TeacherSessionService sessions, BrowserSessions browserSessions, HttpContext http, CancellationToken cancellationToken) =>
        {
            browserSessions.Clear(http, "teacher");
            await sessions.RevokeCurrentAsync(principal, cancellationToken);
            return Results.NoContent();
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
    }
}
