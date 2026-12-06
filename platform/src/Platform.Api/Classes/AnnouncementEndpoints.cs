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

internal static class AnnouncementEndpoints
{
    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<ClassAnnouncementService>();
    }

    internal static void Map(WebApplication app)
    {
        var announcements = app.MapGroup("/api/v1/teacher/class-announcements/{kind}/{classId:guid}").RequireAuthorization("teacher");
        announcements.MapGet("", async (string kind, Guid classId, ClaimsPrincipal principal, HttpResponse response,
            ClassAnnouncementService service, PlatformDbContext db, CancellationToken ct) =>
        {
            response.Headers.CacheControl = "no-store";
            if(await db.IsRestrictedTeacherAsync(principal,ct)&&!await ClassResourceAccess.CanAccessAssignedAsync(principal,"teacher",kind,classId,db,ct))
                return Results.NotFound();
            return await service.TeacherList(Guid.Parse(principal.FindFirstValue("workspace_id")!), kind, classId, ct) is {} rows
                ? Results.Ok(rows) : Results.NotFound();
        }).WithMetadata(RestrictedAccessPilot.Covered);
        announcements.MapPost("", async (string kind, Guid classId, PublishClassAnnouncement request,
            ClaimsPrincipal principal, ClassAnnouncementService service, PlatformDbContext db,
            Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,CancellationToken ct) =>
        {
            var workspace=Guid.Parse(principal.FindFirstValue("workspace_id")!);
            async Task<IResult> Execute()=>NativeWrite(await service.Publish(workspace,kind,classId,request,ct));
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherOperationalMutations.AssignedClassLocked(principal,db,kind,classId,ct)
                &&await service.IsScopedRequest(workspace,kind,classId,request.RequestId,ct)
                ?await Execute():Results.NotFound(),ct);
        }).WithMetadata(RestrictedAccessPilot.Covered);
        announcements.MapPost("/{id:guid}/withdraw", async (string kind, Guid classId, Guid id,
            ClaimsPrincipal principal, ClassAnnouncementService service, PlatformDbContext db,
            Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,CancellationToken ct) =>
        {
            async Task<IResult> Execute()=>await service.Withdraw(Guid.Parse(principal.FindFirstValue("workspace_id")!),kind,classId,id,ct)
                ?Results.NoContent():Results.NotFound();
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherOperationalMutations.AssignedClassLocked(principal,db,kind,classId,ct)?await Execute():Results.NotFound(),ct);
        }).WithMetadata(RestrictedAccessPilot.Covered);
        app.MapGet("/api/v1/class-announcements", async (ClaimsPrincipal principal, HttpResponse response,
            ClassAnnouncementService service, CancellationToken ct) =>
        {
            response.Headers.CacheControl = "no-store";
            return await service.StudentList(principal, ct) is {} rows ? Results.Ok(rows) : Results.Unauthorized();
        }).RequireAuthorization("student");
    }
}
