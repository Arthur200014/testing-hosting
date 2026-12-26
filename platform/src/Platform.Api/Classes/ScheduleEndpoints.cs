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

internal static class ScheduleEndpoints
{
    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<TeacherScheduleRuleService>();
        services.AddScoped<TeacherPeriodPreviewService>();
        services.AddScoped<TeacherPeriodPlanService>();
        services.AddScoped<TeacherScheduleApplyService>();
    }

    internal static void Map(WebApplication app)
    {
        app.MapPost("/api/v1/teacher/schedule-rules/apply", async (
            TeacherScheduleApplyRequest request, ClaimsPrincipal principal, TeacherScheduleApplyService schedule,
            PlatformDbContext db, IAuthorizationService authorization, CancellationToken ct) =>
        {
            var restricted=await db.IsRestrictedTeacherAsync(principal,ct);
            async Task<IResult> Execute()
            {
                var result=await schedule.ApplyAsync(TeacherOperationalMutations.Workspace(principal),request,restricted?principal:null,ct);
                return result.Status==200?Results.Ok(result.Response):Results.Problem(statusCode:result.Status,
                    title:result.Message??"Класс недоступен.",extensions:result.Code is null?null:new Dictionary<string,object?>{{"code",result.Code}});
            }
            if(!restricted)return await Execute();
            return await TeacherOperationalMutations.RunSerializable(principal,db,authorization,Execute,ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/schedule-rules/period-plan", async (
            TeacherPeriodPlanRequest request, ClaimsPrincipal principal,
            TeacherPeriodPlanService planner, TeacherPeriodPreviewService preview, PlatformDbContext db,
            Microsoft.AspNetCore.Authorization.IAuthorizationService authorization, CancellationToken ct) =>
        {
            async Task<IResult> Execute()
            {
                var result = await planner.SaveAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), request, ct);
                return result.Status == 200 ? Results.Ok(result.Response) : Results.Problem(statusCode: result.Status,
                    title: "Период изменился, содержит конфликт или класс недоступен. Обновите предпросмотр.");
            }
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.RunSerializable(principal,db,authorization,async()=>
                await TeacherOperationalMutations.SchedulePlan(principal,db,request,preview,ct) ? await Execute() : Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/schedule-rules/period-preview", async (
            TeacherPeriodPreviewRequest request, ClaimsPrincipal principal,
            TeacherPeriodPreviewService preview, PlatformDbContext db, CancellationToken ct) =>
        {
            if(await db.IsRestrictedTeacherAsync(principal,ct)&&!await ClassResourceAccess.CanAccessAssignedAsync(principal,"teacher",request.ClassKind??"",request.ClassId,db,ct)) return Results.NotFound();
            var result = await preview.PreviewAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), request, ct);
            if(await db.IsRestrictedTeacherAsync(principal,ct)&&!await TeacherOperationalMutations.SchedulePreviewVisible(principal,db,result,ct))
                return Results.NotFound();
            return result.NotFound ? Results.NotFound()
                : result.Errors is not null ? Results.ValidationProblem(result.Errors)
                : Results.Ok(result.Candidates);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapGet("/api/v1/teacher/schedule-rules", async (
            ClaimsPrincipal principal, TeacherScheduleRuleService schedule, PlatformDbContext db, CancellationToken ct) =>
            Results.Ok(await db.IsRestrictedTeacherAsync(principal,ct) ? await TeacherOperationalReads.Rules(principal,db,ct) : await schedule.ListAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), ct))
        ).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/schedule-rules", async (
            TeacherScheduleRuleCreateRequest request, ClaimsPrincipal principal,
            TeacherScheduleRuleService schedule, PlatformDbContext db, Microsoft.AspNetCore.Authorization.IAuthorizationService authorization, CancellationToken ct) =>
        {

            async Task<IResult> Execute()
            {
                var result = await schedule.CreateAsync(
                    Guid.Parse(principal.FindFirstValue("workspace_id")!), request, ct);
                return result.Status switch
                {
                    TeacherScheduleRuleStatus.Created => Results.Created(
                        $"/api/v1/teacher/schedule-rules/{result.Response!.Id}", result.Response),
                    TeacherScheduleRuleStatus.Unchanged => Results.Ok(result.Response),
                    TeacherScheduleRuleStatus.NotFound => Results.NotFound(),
                    TeacherScheduleRuleStatus.Invalid => Results.ValidationProblem(result.Errors!),
                    TeacherScheduleRuleStatus.Conflict => Results.Problem(statusCode: 409,
                        title: "Schedule overlaps another active class slot, the zone differs, or request ID is reused."),
                    _ => throw new InvalidOperationException("Unexpected schedule create status.")
                };
            }
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.RunSerializable(principal,db,authorization,async()=>
                await TeacherOperationalMutations.ScheduleCreate(principal,db,request,ct) ? await Execute() : Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPatch("/api/v1/teacher/schedule-rules/{ruleId:guid}", async (
            Guid ruleId, TeacherScheduleRuleUpdateRequest request, ClaimsPrincipal principal,
            TeacherScheduleRuleService schedule, PlatformDbContext db, Microsoft.AspNetCore.Authorization.IAuthorizationService authorization, CancellationToken ct) =>
        {

            async Task<IResult> Execute()
            {
                var result = await schedule.UpdateAsync(
                    Guid.Parse(principal.FindFirstValue("workspace_id")!), ruleId, request, ct);
                return result.Status switch
                {
                    TeacherScheduleRuleStatus.Updated or TeacherScheduleRuleStatus.Unchanged => Results.Ok(result.Response),
                    TeacherScheduleRuleStatus.NotFound => Results.NotFound(),
                    TeacherScheduleRuleStatus.Invalid => Results.ValidationProblem(result.Errors!),
                    TeacherScheduleRuleStatus.Conflict => Results.Problem(statusCode: 409,
                        title: "Schedule changed, is archived, or overlaps another active slot."),
                    _ => throw new InvalidOperationException("Unexpected schedule update status.")
                };
            }
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.RunSerializable(principal,db,authorization,async()=>
                await TeacherOperationalMutations.ScheduleExisting(principal,db,ruleId,ct) ? await Execute() : Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/schedule-rules/{ruleId:guid}/disable", async (
            Guid ruleId, TeacherClassRevisionRequest request, ClaimsPrincipal principal,
            TeacherScheduleRuleService schedule, PlatformDbContext db, Microsoft.AspNetCore.Authorization.IAuthorizationService authorization, CancellationToken ct) =>
        {

            async Task<IResult> Execute()
            {
                var result = await schedule.DisableAsync(
                    Guid.Parse(principal.FindFirstValue("workspace_id")!), ruleId,
                    request.ExpectedRevision, ct);
                return result.Status switch
                {
                    TeacherScheduleRuleStatus.Updated or TeacherScheduleRuleStatus.Unchanged => Results.Ok(result.Response),
                    TeacherScheduleRuleStatus.NotFound => Results.NotFound(),
                    TeacherScheduleRuleStatus.Invalid => Results.ValidationProblem(result.Errors!),
                    TeacherScheduleRuleStatus.Conflict => Results.Problem(statusCode: 409,
                        title: "Schedule changed. Refresh and retry."),
                    _ => throw new InvalidOperationException("Unexpected schedule disable status.")
                };
            }
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.RunSerializable(principal,db,authorization,async()=>
                await TeacherOperationalMutations.ScheduleExisting(principal,db,ruleId,ct) ? await Execute() : Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
    }
}
