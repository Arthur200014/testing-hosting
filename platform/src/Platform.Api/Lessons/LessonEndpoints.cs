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

namespace TestingHosting.Platform.Lessons;

internal static class LessonEndpoints
{
    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<TeacherLessonService>();
        services.AddScoped<TeacherLessonCorrectionService>();
        services.AddScoped<TeacherLessonHomeworkService>();
        services.AddScoped<TeacherHistoryReader>();
    }

    internal static void Map(WebApplication app)
    {
        app.MapGet("/api/v1/teacher/lessons", async (
            ClaimsPrincipal principal, TeacherHistoryReader history, PlatformDbContext db, HttpRequest request,
            CancellationToken cancellationToken) =>
        {
            // Existing callers without a range keep the exact history contract.
            DateTimeOffset? from = null, to = null;
            if (request.Query.ContainsKey("from") || request.Query.ContainsKey("to"))
            {
                if (!LessonReadRange.TryParse(request.Query["from"], request.Query["to"], out var start, out var end))
                    return Results.ValidationProblem(new Dictionary<string, string[]> {
                        ["range"] = ["Supply one ISO-8601 timestamp with an explicit UTC offset for each of from/to; from < to, maximum 93 days."] });
                from = start; to = end;
            }
            return Results.Ok(await db.IsRestrictedTeacherAsync(principal,cancellationToken)
                ? await TeacherOperationalReads.Lessons(principal,db,cancellationToken,from,to)
                : await history.ListLessonsAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),
                    cancellationToken,from:from,to:to));
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/lessons/{lessonId:guid}/participants/{membershipId:guid}/result", async (
            Guid lessonId, Guid membershipId, TeacherLessonFeedbackRequest request, ClaimsPrincipal principal,
            TeacherLessonCorrectionService lessons,PlatformDbContext db,Microsoft.AspNetCore.Authorization.IAuthorizationService authorization, CancellationToken ct) =>
        {
            async Task<IResult> Execute()
            {        var result = await lessons.FeedbackAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), lessonId, membershipId, request, ct);
                return result.Status switch
                {
                    TeacherLessonCorrectionStatus.Updated or TeacherLessonCorrectionStatus.Unchanged => Results.Ok(result.Response),
                    TeacherLessonCorrectionStatus.NotFound => Results.NotFound(),
                    TeacherLessonCorrectionStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                    _ => Results.Problem(statusCode: 409, title: "Результаты изменились. Обновите занятие и повторите изменение.")
                };
            }
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherOperationalMutations.ExistingLesson(principal,db,lessonId,ct) ? await Execute() : Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/lessons/{lessonId:guid}/correct", async (
            Guid lessonId, TeacherLessonCorrectionRequest request, ClaimsPrincipal principal,
            TeacherLessonCorrectionService lessons,PlatformDbContext db,Microsoft.AspNetCore.Authorization.IAuthorizationService authorization, CancellationToken cancellationToken) =>
        {
            async Task<IResult> Execute()
            {        var result = await lessons.CorrectAsync(
                    Guid.Parse(principal.FindFirstValue("workspace_id")!), lessonId, request, cancellationToken);
                return result.Status switch
                {
                    TeacherLessonCorrectionStatus.Updated or TeacherLessonCorrectionStatus.Unchanged =>
                        Results.Ok(result.Response),
                    TeacherLessonCorrectionStatus.Conflict => Results.Problem(statusCode: 409,
                        title: "The lesson has changed. Reload before correcting it."),
                    TeacherLessonCorrectionStatus.NotFound => Results.NotFound(),
                    TeacherLessonCorrectionStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                    _ => throw new InvalidOperationException("Unknown lesson correction result.")
                };
            }
            if(!await db.IsRestrictedTeacherAsync(principal,cancellationToken))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherOperationalMutations.ExistingLesson(principal,db,lessonId,cancellationToken) ? await Execute() : Results.NotFound(),cancellationToken);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/lessons", async (
            TeacherLessonWriteRequest request, ClaimsPrincipal principal, TeacherLessonService lessons,PlatformDbContext db,Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,
            CancellationToken cancellationToken) =>
        {
            async Task<IResult> Execute()
            {        var workspaceId = Guid.Parse(principal.FindFirstValue("workspace_id")!);
                var result = await lessons.SaveAsync(workspaceId, request, cancellationToken);
                return result.Status switch
                {
                    TeacherLessonWriteStatus.Created => Results.Created(
                        $"/api/v1/teacher/lessons/{result.Response!.LessonId}", result.Response),
                    TeacherLessonWriteStatus.Duplicate => Results.Ok(result.Response),
                    TeacherLessonWriteStatus.Conflict => Results.Problem(statusCode: 409,
                        title: "The request ID is already associated with a different lesson."),
                    TeacherLessonWriteStatus.MembershipNotFound => Results.NotFound(),
                    TeacherLessonWriteStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                    _ => throw new InvalidOperationException("Unknown teacher lesson write result.")
                };
            }
            if(!await db.IsRestrictedTeacherAsync(principal,cancellationToken))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherOperationalMutations.NewLesson(principal,db,request,cancellationToken) ? await Execute() : Results.NotFound(),cancellationToken);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/lessons-with-homework", async (
            TeacherLessonHomeworkRequest request, ClaimsPrincipal principal,
            TeacherLessonHomeworkService lessons, PlatformDbContext db, Microsoft.AspNetCore.Authorization.IAuthorizationService authorization, CancellationToken cancellationToken) =>
        {
            async Task<IResult> Execute(bool restricted)
            {
            var result = restricted ? await lessons.SaveAssignedAsync(principal,request,cancellationToken)
                : await lessons.SaveAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), request, cancellationToken);
            return result.Status switch
            {
                TeacherLessonHomeworkStatus.Created => Results.Created(
                    $"/api/v1/teacher/lessons/{result.Response!.Lesson.LessonId}", result.Response),
                TeacherLessonHomeworkStatus.Duplicate => Results.Ok(result.Response),
                TeacherLessonHomeworkStatus.Conflict => Results.Problem(statusCode: 409,
                    title: "The request conflicts with a saved lesson or pending homework assignment."),
                TeacherLessonHomeworkStatus.NotFound => Results.NotFound(),
                TeacherLessonHomeworkStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                _ => throw new InvalidOperationException("Unknown combined lesson write result.")
            };
            }
            if(!await db.IsRestrictedTeacherAsync(principal,cancellationToken))return await Execute(false);
            return await TeacherOperationalMutations.Run(principal,db,authorization,()=>Execute(true),cancellationToken);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
    }
}
