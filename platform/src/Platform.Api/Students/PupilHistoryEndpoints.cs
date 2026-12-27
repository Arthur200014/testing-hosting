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

namespace TestingHosting.Platform.Students;

internal static class PupilHistoryEndpoints
{
    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<PupilHistoryReader>();
        services.AddScoped<PupilFeedbackService>();
        PupilReportExport.Register(services);
    }

    internal static void Map(WebApplication app)
    {
        PupilReportExport.Map(app);
        app.MapGet("/api/v1/teacher/students/{membershipId:guid}/feedback", async (Guid membershipId, ClaimsPrincipal principal,
            PupilFeedbackService feedback, CancellationToken ct) =>
            await feedback.ReadAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), membershipId, ct,principal) is { } value
                ? Results.Ok(value) : Results.NotFound()).RequireAuthorization("teacher");
        app.MapPost("/api/v1/teacher/students/{membershipId:guid}/feedback", async (Guid membershipId, SaveFeedbackRequest request,
            ClaimsPrincipal principal, PupilFeedbackService feedback, CancellationToken ct) =>
            NativeWrite(await feedback.SaveAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), membershipId, request, ct,principal)))
            .RequireAuthorization("teacher");
        app.MapGet("/api/v1/teacher/students/{membershipId:guid}/history", async (Guid membershipId, string? source, int? page, bool? results,
            string? month, string? mockId, DateOnly? mockDate, ClaimsPrincipal principal, PupilHistoryReader history, PlatformDbContext db, CancellationToken ct) =>
        {
            if (!new[] { "imported", "tests", "liveTests", "mocks", "mockTasks", "mockSessions" }.Contains(source) ||
                !PupilHistoryReader.TryMonth(month, out var start) || mockId?.Length > 200)
                return Results.BadRequest("Choose a history source and a valid month.");
            if(await db.IsRestrictedTeacherAsync(principal,ct))
            {
                // Test/mock facts have no authoritative class relationship. Never
                // turn pupil visibility into permission for global results.
                if(source!="imported")return Results.Forbid();
                return await TeacherOperationalReads.PupilImportedHistory(principal,db,membershipId,page??0,results??false,start,ct)
                    is {} scopedRows?Results.Ok(scopedRows):Results.NotFound();
            }
            return await history.ReadAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), membershipId, source!,
                page ?? 0, results ?? false, start, ct, mockId, mockDate) is { } rows ? Results.Ok(rows) : Results.NotFound();
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
    }
}
