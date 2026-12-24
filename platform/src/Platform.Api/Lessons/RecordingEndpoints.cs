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

internal static class RecordingEndpoints
{
    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<LessonRecordingService>();
    }

    internal static void MapTeacherList(WebApplication app)
    {
        app.MapGet("/api/v1/teacher/recordings",async(ClaimsPrincipal principal,HttpResponse response,LessonRecordingService recordings,PlatformDbContext db,CancellationToken ct)=> {
            response.Headers.CacheControl="no-store";return Results.Ok(await db.IsRestrictedTeacherAsync(principal,ct) ? await TeacherScopedMaterialReads.Recordings(principal,db,ct)
                : await recordings.TeacherListAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),ct));
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
    }

    internal static void MapRemaining(WebApplication app)
    {
        TestingHosting.Platform.VideoConferencing.RecordingConsentEndpoints.Map(app);
        app.MapPost("/api/v1/teacher/recordings",async(RecordingWriteRequest request,ClaimsPrincipal principal,LessonRecordingService recordings,PlatformDbContext db,
            Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,CancellationToken ct)=>
        {
            async Task<IResult> Execute()=>NativeWrite(await recordings.WriteAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),null,request,ct));
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherOperationalMutations.Recording(principal,db,null,request,ct)?await Execute():Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapPost("/api/v1/teacher/recordings/{id:guid}/edit",async(Guid id,RecordingWriteRequest request,ClaimsPrincipal principal,LessonRecordingService recordings,PlatformDbContext db,
            Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,CancellationToken ct)=>
        {
            async Task<IResult> Execute()=>NativeWrite(await recordings.WriteAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),id,request,ct));
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherOperationalMutations.Recording(principal,db,id,request,ct)?await Execute():Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapGet("/api/v1/teacher/recordings/{id:guid}/source",async(Guid id,ClaimsPrincipal principal,HttpResponse response,LessonRecordingService recordings,PlatformDbContext db,CancellationToken ct)=> {
            response.Headers.CacheControl="no-store";
            var source=await db.IsRestrictedTeacherAsync(principal,ct) ? await TeacherScopedMaterialReads.RecordingSource(principal,db,id,ct)
                : await recordings.TeacherSourceAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),id,ct);
            return source is {} url?Results.Ok(new{url}):Results.NotFound();
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapGet("/api/v1/recordings",async(ClaimsPrincipal principal,HttpResponse response,LessonRecordingService recordings,CancellationToken ct)=> {
            response.Headers.CacheControl="no-store";return await recordings.StudentListAsync(principal,ct) is {} rows?Results.Ok(rows):Results.Unauthorized();
        }).RequireAuthorization("student");
        app.MapGet("/api/v1/recordings/{id:guid}/source",async(Guid id,ClaimsPrincipal principal,HttpResponse response,LessonRecordingService recordings,CancellationToken ct)=> {
            response.Headers.CacheControl="no-store";return await recordings.StudentSourceAsync(principal,id,ct) is {} url?Results.Ok(new{url}):Results.NotFound();
        }).RequireAuthorization("student");
    }
}
