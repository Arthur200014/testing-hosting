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

internal static class CurriculumEndpoints
{
    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<TeacherClassTopicService>();
        services.AddScoped<TeacherLessonTopicService>();
    }

    internal static void Map(WebApplication app)
    {
        // Workspace-bound reusable materials and their class attachments.
        // Class-scoped program topics are independent from the legacy LearningProgram directory.
        app.MapGet("/api/v1/teacher/class-topics", async (
            ClaimsPrincipal principal, TeacherClassTopicService service, PlatformDbContext db, CancellationToken ct) =>
            Results.Ok(await db.IsRestrictedTeacherAsync(principal,ct) ? await TeacherScopedMaterialReads.Topics(principal,db,ct)
                : await service.ListAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), ct))
        ).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapGet("/api/v1/teacher/topic-materials", async (
            ClaimsPrincipal principal, TeacherClassTopicService service, PlatformDbContext db, CancellationToken ct) =>
            Results.Ok(await db.IsRestrictedTeacherAsync(principal,ct) ? await TeacherScopedMaterialReads.TopicLinks(principal,db,ct)
                : await service.MaterialsAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), ct))
        ).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapGet("/api/v1/teacher/topic-tasks", async (
            ClaimsPrincipal principal, TeacherClassTopicService service, PlatformDbContext db, CancellationToken ct) =>
            Results.Ok(await db.IsRestrictedTeacherAsync(principal,ct) ? await TeacherScopedMaterialReads.TopicTasks(principal,db,ct)
                : await service.TasksAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), ct))
        ).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/topic-tasks", async (
            TeacherTopicTaskRequest request, ClaimsPrincipal principal,
            TeacherClassTopicService service, PlatformDbContext db, Microsoft.AspNetCore.Authorization.IAuthorizationService authorization, CancellationToken ct) =>
        {

            async Task<IResult> Execute()
            {
                var result = await service.AttachTaskAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), request, ct);
                return result.Status switch
                {
                    TeacherTopicStatus.Created => Results.Created("/api/v1/teacher/topic-tasks", result.TaskLink),
                    TeacherTopicStatus.Duplicate => Results.Ok(result.TaskLink),
                    TeacherTopicStatus.Invalid => Results.ValidationProblem(result.Errors!),
                    TeacherTopicStatus.NotFound => Results.NotFound(),
                    TeacherTopicStatus.Conflict => Results.Problem(statusCode:409, title:"Task already attached or request conflicts."),
                    _ => throw new InvalidOperationException("Unexpected topic task status.")
                };
            }
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.RunSerializable(principal,db,authorization,async()=>
                await TeacherOperationalMutations.TopicTask(principal,db,request,ct) ? await Execute() : Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/class-topics", async (
            TeacherClassTopicCreateRequest request, ClaimsPrincipal principal,
            TeacherClassTopicService service, PlatformDbContext db, Microsoft.AspNetCore.Authorization.IAuthorizationService authorization, CancellationToken ct) =>
        {

            async Task<IResult> Execute()
            {
                var result = await service.CreateAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), request, ct);
                return result.Status switch
                {
                    TeacherTopicStatus.Created => Results.Created("/api/v1/teacher/class-topics", result.Topic),
                    TeacherTopicStatus.Duplicate => Results.Ok(result.Topic),
                    TeacherTopicStatus.Invalid => Results.ValidationProblem(result.Errors!),
                    TeacherTopicStatus.NotFound => Results.NotFound(),
                    TeacherTopicStatus.Conflict => Results.Problem(statusCode:409, title:"Topic request conflicts."),
                    _ => throw new InvalidOperationException("Unexpected topic create status.")
                };
            }
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.RunSerializable(principal,db,authorization,async()=>
                await TeacherOperationalMutations.TopicCreate(principal,db,request,ct) ? await Execute() : Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/topic-materials", async (
            TeacherTopicMaterialRequest request, ClaimsPrincipal principal,
            TeacherClassTopicService service, PlatformDbContext db, Microsoft.AspNetCore.Authorization.IAuthorizationService authorization, CancellationToken ct) =>
        {

            async Task<IResult> Execute()
            {
                var result = await service.AttachAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), request, ct);
                return result.Status switch
                {
                    TeacherTopicStatus.Created => Results.Created("/api/v1/teacher/topic-materials", result.Material),
                    TeacherTopicStatus.Duplicate => Results.Ok(result.Material),
                    TeacherTopicStatus.Invalid => Results.ValidationProblem(result.Errors!),
                    TeacherTopicStatus.NotFound => Results.NotFound(),
                    TeacherTopicStatus.Conflict => Results.Problem(statusCode:409, title:"Topic material already attached or request conflicts."),
                    _ => throw new InvalidOperationException("Unexpected topic material status.")
                };
            }
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherMaterialMutationScope.TopicAttach(principal,db,request,ct) ? await Execute() : Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/class-topics/completion", async (
            TeacherTopicCompletionRequest request, ClaimsPrincipal principal,
            TeacherClassTopicService service, PlatformDbContext db, Microsoft.AspNetCore.Authorization.IAuthorizationService authorization, CancellationToken ct) =>
        {

            async Task<IResult> Execute()
            {
                var result = await service.CompleteAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), request, ct);
                return result.Status switch
                {
                    TeacherTopicStatus.Updated => Results.Ok(result.Topic),
                    TeacherTopicStatus.Invalid => Results.ValidationProblem(result.Errors!),
                    TeacherTopicStatus.NotFound => Results.NotFound(),
                    TeacherTopicStatus.Conflict => Results.Problem(statusCode:409, title:"Topic status changed. Reload before updating."),
                    _ => throw new InvalidOperationException("Unexpected topic completion status.")
                };
            }
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.RunSerializable(principal,db,authorization,async()=>
                await TeacherOperationalMutations.Topic(principal,db,request.TopicId,ct) ? await Execute() : Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/class-topics/move", async (
            TeacherTopicMoveRequest request, ClaimsPrincipal principal,
            TeacherClassTopicService service, PlatformDbContext db, Microsoft.AspNetCore.Authorization.IAuthorizationService authorization, CancellationToken ct) =>
        {

            async Task<IResult> Execute()
            {
                var result = await service.MoveAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), request, ct);
                return result.Status switch
                {
                    TeacherTopicStatus.Updated => Results.Ok(result.Topic),
                    TeacherTopicStatus.Invalid => Results.ValidationProblem(result.Errors!),
                    TeacherTopicStatus.NotFound => Results.NotFound(),
                    TeacherTopicStatus.Conflict => Results.Problem(statusCode:409, title:"Topics changed. Reload before moving."),
                    _ => throw new InvalidOperationException("Unexpected topic move status.")
                };
            }
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.RunSerializable(principal,db,authorization,async()=>
                await TeacherOperationalMutations.Topic(principal,db,request.TopicId,ct) ? await Execute() : Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapGet("/api/v1/teacher/lesson-topics", async (
            ClaimsPrincipal principal, TeacherLessonTopicService service,PlatformDbContext db,CancellationToken ct) =>
            Results.Ok(await db.IsRestrictedTeacherAsync(principal,ct)?await TeacherScopedMaterialReads.LessonTopics(principal,db,ct)
                :await service.ListAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),ct))
        ).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapPost("/api/v1/teacher/lesson-topics", async (
            TeacherLessonTopicRequest request, ClaimsPrincipal principal,
            TeacherLessonTopicService service,PlatformDbContext db,Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,CancellationToken ct) =>
        {

            async Task<IResult> Execute()
            {
                var result = await service.ReplaceAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), request, ct);
                return result.Status switch {
                    TeacherLessonTopicStatus.Updated => Results.Ok(result.Value),
                    TeacherLessonTopicStatus.Invalid => Results.ValidationProblem(new Dictionary<string,string[]> {
                        ["topics"] = ["Укажите занятие, ревизию и до 50 разных тем."] }),
                    TeacherLessonTopicStatus.NotFound => Results.NotFound(),
                    TeacherLessonTopicStatus.Conflict => Results.Problem(statusCode:409,
                        title:"Темы занятия изменены. Обновите данные перед сохранением."),
                    _ => throw new InvalidOperationException("Unexpected lesson topics status.")
                };
            }
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.RunSerializable(principal,db,authorization,async()=>
                await TeacherOperationalMutations.LessonTopics(principal,db,request,ct) ? await Execute() : Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
    }
}
