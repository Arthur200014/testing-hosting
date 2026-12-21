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

internal static class MaterialEndpoints
{
    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<TeacherMaterialService>();
        services.AddScoped<TeacherFileService>();
        services.AddScoped<TeacherMaterialManagement>();
        services.AddScoped<TeacherLibraryFolderService>();
        services.AddScoped<TeacherLessonMaterialService>();
    }

    internal static void MapAttachments(WebApplication app)
    {
        app.MapGet("/api/v1/teacher/materials", async (
            ClaimsPrincipal principal, TeacherMaterialService materials, PlatformDbContext db, HttpRequest request, HttpResponse response, CancellationToken ct) =>
        {
            var restricted=await db.IsRestrictedTeacherAsync(principal,ct);
            if(!request.Query.ContainsKey("pageSize")&&!request.Query.ContainsKey("cursor")&&!request.Query.ContainsKey("catalog")&&!request.Query.ContainsKey("mixed"))
                return Results.Ok(restricted ? await TeacherScopedMaterialReads.Library(principal,db,ct)
                    : await materials.LibraryAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),ct));
            if(request.Query.ContainsKey("mixed"))
            {
                if(request.Query["mixed"].Count!=1||request.Query["mixed"][0]!="true"||
                    request.Query["catalog"].Count!=1||request.Query["catalog"][0]!="true"||
                    !MaterialCatalogFilter.TryParse(request.Query["folder"],request.Query["kind"],out var mixedFilter)||
                    mixedFilter.Folder!=""||mixedFilter.Kind!="all"||
                    !MixedLibraryRead.TryParse(request.Query["pageSize"],request.Query["cursor"],out var mixed))
                    return Results.ValidationProblem(new Dictionary<string,string[]> { ["catalog"]=["Invalid mixed catalog cursor or filter."] });
                response.Headers.CacheControl="no-store";
                return Results.Ok(await mixed.ReadAsync(principal,db,materials,restricted,ct));
            }
            if(!MaterialReadPage.TryParse(request.Query["pageSize"],request.Query["cursor"],out var page))
                return Results.ValidationProblem(new Dictionary<string,string[]> { ["page"]=["Use pageSize 1–100 and an optional cursor from a previous page."] });
            if(request.Query.ContainsKey("catalog"))
            {
                if(request.Query["catalog"].Count!=1||request.Query["catalog"][0]!="true"||
                    !MaterialCatalogFilter.TryParse(request.Query["folder"],request.Query["kind"],out var filter))
                    return Results.ValidationProblem(new Dictionary<string,string[]> { ["catalog"]=["Invalid material catalog filter."] });
                response.Headers.CacheControl="no-store";
                return Results.Ok(restricted ? await TeacherScopedMaterialReads.Catalog(principal,db,page,filter,ct)
                    : await materials.CatalogAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),page,filter,ct));
            }
            var rows=restricted ? await TeacherScopedMaterialReads.Library(principal,db,ct,page)
                : await materials.LibraryPageAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),page,ct);
            response.Headers.CacheControl="no-store";
            return Results.Ok(page.Result(rows));
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapGet("/api/v1/teacher/lesson-materials", async (
            ClaimsPrincipal principal, TeacherLessonMaterialService materials, PlatformDbContext db, CancellationToken ct) =>
            Results.Ok(await db.IsRestrictedTeacherAsync(principal,ct) ? await TeacherScopedMaterialReads.LessonLinks(principal,db,ct)
                : await materials.ListAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), ct))
        ).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/lesson-materials", async (
            TeacherLessonMaterialWriteRequest request, ClaimsPrincipal principal,
            TeacherLessonMaterialService materials, PlatformDbContext db, Microsoft.AspNetCore.Authorization.IAuthorizationService authorization, CancellationToken ct) =>
        {

            async Task<IResult> Execute()
            {
                var result = await materials.AttachAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), request, ct);
                return result.Status switch
                {
                    TeacherLessonMaterialStatus.Created => Results.Created("/api/v1/teacher/lesson-materials", result.Response),
                    TeacherLessonMaterialStatus.Duplicate => Results.Ok(result.Response),
                    TeacherLessonMaterialStatus.Invalid => Results.ValidationProblem(result.Errors!),
                    TeacherLessonMaterialStatus.NotFound => Results.NotFound(),
                    TeacherLessonMaterialStatus.Conflict => Results.Problem(
                        statusCode: 409, title: "Material already attached or request ID conflicts."),
                    _ => throw new InvalidOperationException("Unexpected lesson material link status.")
                };
            }
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherMaterialMutationScope.LessonAttach(principal,db,request,ct) ? await Execute() : Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapGet("/api/v1/teacher/class-materials", async (
            ClaimsPrincipal principal, TeacherMaterialService materials, PlatformDbContext db, CancellationToken ct) =>
            Results.Ok(await db.IsRestrictedTeacherAsync(principal,ct) ? await TeacherScopedMaterialReads.ClassLinks(principal,db,ct)
                : await materials.LinksAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), ct))
        ).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/class-materials", async (
            TeacherClassMaterialWriteRequest request, ClaimsPrincipal principal,
            TeacherMaterialService materials, PlatformDbContext db, Microsoft.AspNetCore.Authorization.IAuthorizationService authorization, CancellationToken ct) =>
        {

            async Task<IResult> Execute()
            {
                var result = await db.IsRestrictedTeacherAsync(principal,ct)?await materials.CreateOwnedLinkAsync(principal,request,ct)
                    :await materials.CreateAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),request,ct);
                return result.Status switch
                {
                    TeacherClassMaterialStatus.Created => Results.Created(
                        "/api/v1/teacher/class-materials", result.Response),
                    TeacherClassMaterialStatus.Duplicate => Results.Ok(result.Response),
                    TeacherClassMaterialStatus.Invalid => Results.ValidationProblem(result.Errors!),
                    TeacherClassMaterialStatus.NotFound => Results.NotFound(),
                    TeacherClassMaterialStatus.Conflict => Results.Problem(
                        statusCode: 409, title: "Material is already attached or request ID conflicts."),
                    _ => throw new InvalidOperationException("Unexpected class material write result.")
                };
            }
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherMaterialMutationScope.ClassAttach(principal,db,request,ct) ? await Execute() : Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
    }

    internal static void MapFolders(WebApplication app)
    {
        app.MapGet("/api/v1/teacher/library-folders",async(ClaimsPrincipal principal,TeacherLibraryFolderService folders,PlatformDbContext db,CancellationToken ct)=>
            Results.Ok(await db.IsRestrictedTeacherAsync(principal,ct)?await TeacherScopedMaterialReads.Folders(principal,db,ct)
                :await folders.ListAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),ct)))
            .RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapPost("/api/v1/teacher/library-folders",async(CreateLibraryFolderRequest request,ClaimsPrincipal principal,TeacherLibraryFolderService folders,PlatformDbContext db,
            Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,CancellationToken ct)=>
        {
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return NativeWrite(await folders.WriteAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),null,request.RequestId,0,request.Title,ct));
            return await TeacherOperationalMutations.Run(principal,db,authorization,
                async()=>NativeWrite(await folders.WriteOwnedAsync(principal,null,request.RequestId,0,request.Title,ct)),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapPost("/api/v1/teacher/library-folders/{id:guid}/rename",async(Guid id,RenameLibraryFolderRequest request,ClaimsPrincipal principal,TeacherLibraryFolderService folders,PlatformDbContext db,
            Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,CancellationToken ct)=>
        {
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return NativeWrite(await folders.WriteAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),id,request.RequestId,request.ExpectedRevision,request.Title,ct));
            return await TeacherOperationalMutations.Run(principal,db,authorization,
                async()=>NativeWrite(await folders.WriteOwnedAsync(principal,id,request.RequestId,request.ExpectedRevision,request.Title,ct)),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapPost("/api/v1/teacher/materials/{id:guid}/move",async(Guid id,MoveMaterialRequest request,ClaimsPrincipal principal,TeacherMaterialManagement materials,PlatformDbContext db,
            Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,CancellationToken ct)=>
        {
            async Task<IResult> Execute()=>NativeWrite(await materials.MoveAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),id,request,ct));
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherLibraryOwnership.ManageMaterial(principal,db,id,request.RequestId,"move",request.FolderId,ct)?await Execute():Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
    }

    internal static void MapFilesAndManagement(WebApplication app)
    {
        app.MapPost("/api/v1/teacher/materials/{id:guid}/rename",async(Guid id,RenameMaterialRequest request,ClaimsPrincipal principal,TeacherMaterialManagement materials,PlatformDbContext db,
            Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,CancellationToken ct)=>
        {
            async Task<IResult> Execute()=>NativeWrite(await materials.RenameAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),id,request,ct));
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherLibraryOwnership.ManageMaterial(principal,db,id,request.RequestId,"rename",null,ct)?await Execute():Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapPost("/api/v1/teacher/materials/{id:guid}/unlink",async(Guid id,UnlinkMaterialRequest request,ClaimsPrincipal principal,TeacherMaterialManagement materials,PlatformDbContext db,
            Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,CancellationToken ct)=>
        {
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return NativeWrite(await materials.UnlinkAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),id,request,ct));
            return await TeacherOperationalMutations.Run(principal,db,authorization,
                async()=>NativeWrite(await TeacherMaterialMutationScope.Unlink(principal,db,materials,id,request,ct)),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapPost("/api/v1/teacher/materials/{id:guid}/delete",async(Guid id,DeleteMaterialRequest request,ClaimsPrincipal principal,TeacherMaterialManagement materials,PlatformDbContext db,
            Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,CancellationToken ct)=>
        {
            async Task<IResult> Execute()=>NativeWrite(await materials.DeleteAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),id,request,ct));
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherLibraryOwnership.ManageMaterial(principal,db,id,request.RequestId,"delete",null,ct)?await Execute():Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        // Authorization is carried in headers; file IDs are never public download URLs.
        static IResult FileResult(HttpResponse response, FileDownload? file)
        {
            response.Headers.CacheControl="no-store";response.Headers["X-Content-Type-Options"]="nosniff";
            return file is null ? Results.NotFound() : Results.File(file.Bytes,file.ContentType,file.FileName);
        }
        static async Task<IResult> DownloadResult(HttpResponse response, Func<Task<FileDownload?>> get)
        {
            try { return FileResult(response, await get()); }
            catch (PrimaryMaterialUnavailableException)
            {
                response.Headers.CacheControl="no-store";
                response.Headers["X-Content-Type-Options"]="nosniff";
                return Results.Problem(statusCode:503,title:"Хранилище материалов пока недоступно.");
            }
        }
        app.MapPost("/api/v1/teacher/files/{requestId:guid}", async (Guid requestId,string? fileName,string? title,
            HttpRequest request,ClaimsPrincipal principal,TeacherFileService files,PlatformDbContext db,
            Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,CancellationToken ct) =>
        {
            var workspace = TeacherOperationalMutations.Workspace(principal);
            var result=files.PrimarySelected(workspace) || await db.IsRestrictedTeacherAsync(principal,ct)
                ?await files.UploadOwnedAsync(principal,requestId,fileName,title,request.Body,request.ContentLength,authorization,ct)
                :await files.UploadAsync(workspace,requestId,fileName,title,request.Body,request.ContentLength,ct);
            return result.Status is 200 or 201 ? Results.Json(result.Value,statusCode:result.Status) : Results.Problem(statusCode:result.Status,title:result.Value?.ToString());
        }).RequireAuthorization("teacher").RequireRateLimiting("file-uploads").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapGet("/api/v1/teacher/files/{id:guid}/content",async(Guid id,HttpResponse response,ClaimsPrincipal principal,
            TeacherFileService files,PlatformDbContext db,Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,CancellationToken ct)=>
            await DownloadResult(response,async()=>await files.TeacherDownloadAuthorizedAsync(
                principal,authorization,id,await db.IsRestrictedTeacherAsync(principal,ct),ct)))
            .RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapGet("/api/v1/files",async(HttpResponse response,ClaimsPrincipal principal,TeacherFileService files,CancellationToken ct)=>
        {
            response.Headers.CacheControl="no-store";
            return await files.StudentFilesAsync(principal,ct) is {} rows ? Results.Ok(rows) : Results.Unauthorized();
        }).RequireAuthorization("student");
        app.MapGet("/api/v1/files/{id:guid}/content",async(Guid id,HttpResponse response,ClaimsPrincipal principal,
            TeacherFileService files,Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,CancellationToken ct)=>
            await DownloadResult(response,()=>files.StudentDownloadAsync(principal,id,ct,authorization))).RequireAuthorization("student");
    }
}
