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

namespace TestingHosting.Platform.Homework;

internal static class HomeworkEndpoints
{
    private static IResult StructuredWrite((int Status, object? Value) result) => result.Value is null
        ? Results.StatusCode(result.Status) : Results.Json(result.Value,statusCode:result.Status);
    private static async Task<IResult?> TryAssignStructured(AssignNativeTaskRequest request,ClaimsPrincipal p,
        NativeHomeworkService service,PlatformDbContext db,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        var workspace=TeacherOperationalMutations.Workspace(p);
        if(!await db.NativeHomeworkTasks.AsNoTracking().AnyAsync(t=>t.WorkspaceId==workspace&&t.Id==request.TaskId&&t.StructuredSpec!=null,ct))return null;
        if(request.RequestId==Guid.Empty||request.RubricVersion.HasValue||request.MembershipIds is not {Length:>=1 and <=100} members||
            members.Any(x=>x==Guid.Empty)||members.Distinct().Count()!=members.Length)
            return StructuredWrite((400,new{code="structured_assignment_invalid"}));
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        if(!await NativeHomeworkRubricStore.BeginTeacherWrite(db,p,authorization,clock,ct))return Results.Forbid();
        await NativeHomeworkRubricStore.LockNativeRequest(db,workspace,request.RequestId,ct);
        if(await NativeHomeworkRubricStore.VisibleTask(db,p,request.TaskId,ct) is null||
            !await NativeHomeworkRubricStore.LockContext(db,p,request.IndividualClassId,request.GroupClassId,request.LessonId,members,clock,ct))
            return Results.NotFound();
        // Recheck request ownership on a replay as well as a fresh assignment.
        var scope=new TeacherEducationalScope(p,db);
        if(await db.NativeHomeworkAssignments.AsNoTracking().AnyAsync(a=>a.WorkspaceId==workspace&&
            a.RequestId==request.RequestId&&!scope.NativeHomework().Any(x=>x.Id==a.Id),ct))return Results.NotFound();
        var result=await service.AssignAsync(workspace,request,ct);
        if(result.Status is 200 or 201)await tx.CommitAsync(ct);
        return StructuredWrite(result);
    }

    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<TeacherHomeworkReader>();
        services.AddScoped<TeacherHomeworkCatalogService>();
        services.AddScoped<TeacherHomeworkAssignmentService>();
        services.AddScoped<HomeworkService>();
        services.AddScoped<NativeHomeworkService>();
    }

    internal static void MapCatalogRead(WebApplication app)
    {
        app.MapGet("/api/v1/teacher/homework/catalog", async (
            ClaimsPrincipal principal, TeacherHomeworkReader homework, CancellationToken cancellationToken) =>
            Results.Ok(await homework.CatalogAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), cancellationToken)))
            .RequireAuthorization("teacher");
    }

    internal static void MapNativeReadAndCreate(WebApplication app)
    {
        app.MapGet("/api/v1/teacher/homework/native/tasks", async (ClaimsPrincipal principal,
            NativeHomeworkService homework, PlatformDbContext db, CancellationToken ct) =>
            Results.Ok(await db.IsRestrictedTeacherAsync(principal,ct) ? await TeacherOperationalReads.Tasks(principal,db,ct) : await homework.TasksAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), ct,principal)))
            .RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapPost("/api/v1/teacher/homework/native/tasks", async (CreateNativeTaskRequest request,
            ClaimsPrincipal principal, NativeHomeworkService homework, PlatformDbContext db,
            Microsoft.AspNetCore.Authorization.IAuthorizationService authorization, CancellationToken ct) =>
        {
            if(request.Items is not null||request.Policy is not null||request.SupersedesTaskId.HasValue)
                return await TeacherOperationalMutations.Run(principal,db,authorization,
                    async()=>StructuredWrite(await homework.CreateOwnedAsync(principal,request,ct)),ct);
            if(!await db.IsRestrictedTeacherAsync(principal,ct))
            {
                if(principal.FindFirstValue("workspace_role")=="teacher")
                    return await TeacherOperationalMutations.Run(principal,db,authorization,
                        async()=>NativeWrite(await homework.CreateLegacyOwnedAsync(principal,request,ct)),ct);
                return NativeWrite(await homework.CreateAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),request,ct));
            }
            return await TeacherOperationalMutations.Run(principal,db,authorization,
                async()=>NativeWrite(await homework.CreateOwnedAsync(principal,request,ct)),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapGet("/api/v1/teacher/homework/native/assignments", async (ClaimsPrincipal principal,
            NativeHomeworkService homework, PlatformDbContext db, CancellationToken ct) =>
            Results.Ok(await db.IsRestrictedTeacherAsync(principal,ct) ? await TeacherOperationalReads.NativeAssignments(principal,db,ct) : await homework.TeacherAssignmentsAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), ct,structuredPrincipal:principal)))
            .RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
    }

    internal static void MapTeacherAndNative(WebApplication app)
    {
        NativeHomeworkReviewEndpoints.Map(app);
        NativeHomeworkAttachmentEndpoints.Map(app);
        app.MapGet("/api/v1/homework/native/assignments/{id:guid}/work",async(Guid id,ClaimsPrincipal p,HttpContext http,NativeHomeworkService service,IAuthorizationService auth,CancellationToken ct)=>
        {
            http.Response.Headers.CacheControl="private, no-store";
            var result=await service.StructuredRead(p,id,false,ct);
            if(result.Status==200&&!(await auth.AuthorizeAsync(p,"student")).Succeeded)return Results.Unauthorized();
            return StructuredWrite(result);
        }).RequireAuthorization("student");
        app.MapPost("/api/v1/homework/native/assignments/{id:guid}/start",async(Guid id,StructuredHomeworkStart request,ClaimsPrincipal p,NativeHomeworkService service,CancellationToken ct)=>
            StructuredWrite(await service.StructuredStart(p,id,request,ct))).RequireAuthorization("student")
            .WithMetadata(new Microsoft.AspNetCore.Mvc.RequestSizeLimitAttribute(1024));
        app.MapPut("/api/v1/homework/native/assignments/{id:guid}/draft",async(Guid id,StructuredHomeworkDraft request,ClaimsPrincipal p,NativeHomeworkService service,CancellationToken ct)=>
            StructuredWrite(await service.StructuredSaveDraft(p,id,request,ct))).RequireAuthorization("student")
            .WithMetadata(new Microsoft.AspNetCore.Mvc.RequestSizeLimitAttribute(262144));
        app.MapPost("/api/v1/homework/native/assignments/{id:guid}/submit",async(Guid id,StructuredHomeworkSubmit request,ClaimsPrincipal p,NativeHomeworkService service,CancellationToken ct)=>
            StructuredWrite(await service.StructuredFinish(p,id,request,ct))).RequireAuthorization("student")
            .WithMetadata(new Microsoft.AspNetCore.Mvc.RequestSizeLimitAttribute(2048));
        app.MapGet("/api/v1/teacher/homework/native/assignments/{id:guid}/work",async(Guid id,ClaimsPrincipal p,NativeHomeworkService service,IAuthorizationService auth,CancellationToken ct)=>
        {
            var result=await service.StructuredRead(p,id,true,ct);
            if(result.Status==200&&!(await auth.AuthorizeAsync(p,"teacher")).Succeeded)return Results.Forbid();
            return StructuredWrite(result);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapPost("/api/v1/teacher/homework/native/assignments/{id:guid}/review-item",async(Guid id,StructuredHomeworkReview request,ClaimsPrincipal p,NativeHomeworkService service,IAuthorizationService auth,CancellationToken ct)=>
            StructuredWrite(await service.StructuredTeacherReview(p,id,request,auth,ct))).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered)
            .WithMetadata(new Microsoft.AspNetCore.Mvc.RequestSizeLimitAttribute(262144));
        app.MapPost("/api/v1/teacher/homework/native/assignments/{id:guid}/reopen",async(Guid id,StructuredHomeworkStart request,ClaimsPrincipal p,NativeHomeworkService service,IAuthorizationService auth,CancellationToken ct)=>
            StructuredWrite(await service.StructuredTeacherReopen(p,id,request,auth,ct))).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered)
            .WithMetadata(new Microsoft.AspNetCore.Mvc.RequestSizeLimitAttribute(1024));
        app.MapGet("/api/v1/teacher/students/{membershipId:guid}/homework", async (Guid membershipId, int? page, bool? results,
            string? month, Guid? classId, string? classKind, ClaimsPrincipal principal, NativeHomeworkService homework, PlatformDbContext db, CancellationToken ct) =>
        {
            if (!PupilHistoryReader.TryMonth(month, out var start) || (classId.HasValue && classKind is not ("group" or "individual")) ||
                (!classId.HasValue && !string.IsNullOrEmpty(classKind))) return Results.BadRequest("Choose a valid month and class.");
            if(await db.IsRestrictedTeacherAsync(principal,ct))
                return await TeacherOperationalReads.PupilHomework(principal,db,membershipId,page??0,results??false,start,classId,classKind,ct)
                    is {} scopedRows?Results.Ok(scopedRows):Results.NotFound();
            return await homework.PupilAssignmentsAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), membershipId,
                page ?? 0, results ?? false, ct, start, classId, classKind,principal) is { } rows ? Results.Ok(rows) : Results.NotFound();
        })
            .RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapGet("/api/v1/teacher/groups/{groupId:guid}/homework", async (Guid groupId, ClaimsPrincipal principal,
            NativeHomeworkService homework,PlatformDbContext db,CancellationToken ct) =>
        {
            if(await db.IsRestrictedTeacherAsync(principal,ct))
            {
                if(!await ClassResourceAccess.CanAccessAssignedAsync(principal,"teacher","group",groupId,db,ct))return Results.NotFound();
                return Results.Ok(await TeacherOperationalReads.NativeAssignments(principal,db,ct,group:groupId));
            }
            return await homework.GroupAssignmentsAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),groupId,ct,principal) is {} rows
                ? Results.Ok(rows):Results.NotFound();
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapGet("/api/v1/teacher/classes/{classId:guid}/homework", async (Guid classId, ClaimsPrincipal principal,
            NativeHomeworkService homework,PlatformDbContext db,CancellationToken ct) =>
        {
            if(await db.IsRestrictedTeacherAsync(principal,ct))
            {
                if(!await ClassResourceAccess.CanAccessAssignedAsync(principal,"teacher","individual",classId,db,ct))return Results.NotFound();
                return Results.Ok(await TeacherOperationalReads.NativeAssignments(principal,db,ct,individual:classId));
            }
            return await homework.ClassAssignmentsAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),classId,ct,principal) is {} rows
                ? Results.Ok(rows):Results.NotFound();
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapGet("/api/v1/teacher/lessons/{lessonId:guid}/homework", async (Guid lessonId, ClaimsPrincipal principal,
            NativeHomeworkService homework,PlatformDbContext db,CancellationToken ct) =>
        {
            if(await db.IsRestrictedTeacherAsync(principal,ct))
            {
                if(!await new TeacherEducationalScope(principal,db).Lessons().AnyAsync(l=>l.Id==lessonId,ct))return Results.NotFound();
                return Results.Ok(await TeacherOperationalReads.NativeAssignments(principal,db,ct,lesson:lessonId));
            }
            return await homework.LessonAssignmentsAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),lessonId,ct,principal) is {} rows
                ? Results.Ok(rows):Results.NotFound();
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapPost("/api/v1/teacher/homework/native/context-assignments",async(AssignNativeTaskRequest request,ClaimsPrincipal principal,
            NativeHomeworkService homework,PlatformDbContext db,Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)=>
        {
            if(request.GroupClassId is null && request.IndividualClassId is null)return NativeWrite((400,"Class context is required."));
            if(await TryAssignStructured(request,principal,homework,db,authorization,clock,ct) is {} structured)return structured;
            if(request.RubricVersion.HasValue)return await NativeHomeworkReviewEndpoints.AssignPinned(request,principal,homework,db,authorization,clock,ct);
            async Task<IResult> Execute()=>NativeWrite(await homework.AssignAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),request,ct));
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherOperationalMutations.Assignment(principal,db,request,ct)?await Execute():Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapPost("/api/v1/teacher/homework/native/group-assignments",async(AssignNativeTaskRequest request,ClaimsPrincipal principal,
            NativeHomeworkService service,PlatformDbContext db,Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)=>
        {
            if(request.GroupClassId is null)return NativeWrite((400,"Class context is required."));
            if(await TryAssignStructured(request,principal,service,db,authorization,clock,ct) is {} structured)return structured;
            if(request.RubricVersion.HasValue)return await NativeHomeworkReviewEndpoints.AssignPinned(request,principal,service,db,authorization,clock,ct);
            async Task<IResult> Execute()=>NativeWrite(await service.AssignAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),request,ct));
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherOperationalMutations.Assignment(principal,db,request,ct)?await Execute():Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/homework/native/assignments",async(AssignNativeTaskRequest request,ClaimsPrincipal principal,
            NativeHomeworkService homework,PlatformDbContext db,Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)=>
        {
            if(await TryAssignStructured(request,principal,homework,db,authorization,clock,ct) is {} structured)return structured;
            if(request.RubricVersion.HasValue)return await NativeHomeworkReviewEndpoints.AssignPinned(request,principal,homework,db,authorization,clock,ct);
            async Task<IResult> Execute()=>NativeWrite(await homework.AssignAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!),request,ct));
            if(!await db.IsRestrictedTeacherAsync(principal,ct))return await Execute();
            return await TeacherOperationalMutations.Run(principal,db,authorization,async()=>
                await TeacherOperationalMutations.Assignment(principal,db,request,ct)?await Execute():Results.NotFound(),ct);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapPost("/api/v1/teacher/homework/native/grades", async (GradeNativeAnswerRequest request,
            ClaimsPrincipal principal, NativeHomeworkService homework, PlatformDbContext db, Microsoft.AspNetCore.Authorization.IAuthorizationService authorization,CancellationToken ct) =>
            NativeWrite(request.EvaluationId.HasValue||request.Decision is not null
                ? await homework.GradeReviewedAsync(principal,request,authorization,ct)
                : await db.IsRestrictedTeacherAsync(principal,ct) ? await homework.GradeAssignedAsync(principal,request,authorization,ct)
                : await homework.GradeAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), request, ct)))
            .RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
        app.MapGet("/api/v1/homework/native/assignments", async (ClaimsPrincipal principal,HttpContext http,
            NativeHomeworkService homework,IAuthorizationService auth,CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl="private, no-store";
            var items=await homework.StudentAssignmentsAsync(principal,ct);
            return items is not null&&(await auth.AuthorizeAsync(principal,"student")).Succeeded?
                Results.Ok(items):Results.Unauthorized();
        }).RequireAuthorization("student");
        app.MapPost("/api/v1/homework/native/submissions", async (SubmitNativeAnswerRequest request,
            ClaimsPrincipal principal, NativeHomeworkService homework, CancellationToken ct) =>
            NativeWrite(await homework.SubmitAsync(principal, request, ct)))
            .RequireAuthorization("student");

        app.MapPost("/api/v1/teacher/homework/catalog", async (
            TeacherCreateHomeworkCatalogRequest request, ClaimsPrincipal principal,
            TeacherHomeworkCatalogService catalog, CancellationToken cancellationToken) =>
        {
            var result = await catalog.CreateAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), request, cancellationToken);
            return result.Status switch
            {
                TeacherCreateHomeworkCatalogStatus.Created => Results.Created(
                    $"/api/v1/teacher/homework/catalog/{result.Response!.Id}", result.Response),
                TeacherCreateHomeworkCatalogStatus.Duplicate => Results.Ok(result.Response),
                TeacherCreateHomeworkCatalogStatus.Conflict => Results.Problem(statusCode: 409,
                    title: "The request ID is already associated with another catalog item."),
                TeacherCreateHomeworkCatalogStatus.NotFound => Results.NotFound(),
                TeacherCreateHomeworkCatalogStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                _ => throw new InvalidOperationException("Unknown catalog create result.")
            };
        }).RequireAuthorization("teacher");

        app.MapGet("/api/v1/teacher/homework/assignments", async (
            Guid? membershipId, ClaimsPrincipal principal, TeacherHomeworkReader homework, PlatformDbContext db,
            CancellationToken cancellationToken) =>
            Results.Ok(await db.IsRestrictedTeacherAsync(principal,cancellationToken) ? await TeacherOperationalReads.Imported(principal,db,membershipId,cancellationToken) : await homework.AssignmentsAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), membershipId, cancellationToken)))
            .RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/homework/assignments", async (
            TeacherAssignHomeworkRequest request, ClaimsPrincipal principal,
            TeacherHomeworkAssignmentService homework, CancellationToken cancellationToken) =>
        {
            var result = await homework.AssignAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), request, cancellationToken);
            return result.Status switch
            {
                TeacherAssignHomeworkStatus.Created => Results.Created(
                    "/api/v1/teacher/homework/assignments", result.Response),
                TeacherAssignHomeworkStatus.Duplicate => Results.Ok(result.Response),
                TeacherAssignHomeworkStatus.Conflict => Results.Problem(statusCode: 409,
                    title: "The request ID is already associated with different assignments."),
                TeacherAssignHomeworkStatus.NotFound => Results.NotFound(),
                TeacherAssignHomeworkStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                _ => throw new InvalidOperationException("Unknown teacher homework assignment result.")
            };
        }).RequireAuthorization("teacher");

        app.MapGet("/api/v1/teacher/homework/submissions", async (
            Guid? membershipId, ClaimsPrincipal principal, TeacherHomeworkReader homework, PlatformDbContext db,
            CancellationToken cancellationToken) =>
            Results.Ok(await db.IsRestrictedTeacherAsync(principal,cancellationToken) ? await TeacherOperationalReads.Submissions(principal,db,membershipId,cancellationToken) : await homework.SubmissionsAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), membershipId, cancellationToken)))
            .RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
    }

    internal static void MapStudentLegacy(WebApplication app)
    {
        app.MapGet("/api/v1/homework-assignments", async (
            ClaimsPrincipal principal,
            HomeworkService homework,
            CancellationToken cancellationToken) =>
        {
            var assignments = await homework.ListAssignmentsAsync(principal, cancellationToken);
            return assignments is null
                ? Results.Problem(statusCode: StatusCodes.Status401Unauthorized, title: "The student session is invalid.")
                : Results.Ok(assignments);
        }).RequireAuthorization("student");

        app.MapPost("/api/v1/homework-submissions", async (
            HomeworkSubmissionRequest request,
            ClaimsPrincipal principal,
            HomeworkService homework,
            CancellationToken cancellationToken) =>
        {
            var result = await homework.SubmitAsync(principal, request, cancellationToken);
            return result.Status switch
            {
                HomeworkSubmissionWriteStatus.Created => Results.Created(
                    $"/api/v1/homework-submissions/{result.Response!.SubmissionId}", result.Response),
                HomeworkSubmissionWriteStatus.Duplicate => Results.Ok(result.Response),
                HomeworkSubmissionWriteStatus.Conflict => Results.Problem(
                    statusCode: StatusCodes.Status409Conflict,
                    title: "The event ID is already associated with a different homework submission."),
                HomeworkSubmissionWriteStatus.AssignmentNotFound => Results.Problem(
                    statusCode: StatusCodes.Status404NotFound,
                    title: "No matching homework assignment was found for this student."),
                HomeworkSubmissionWriteStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                HomeworkSubmissionWriteStatus.InvalidIdentity => Results.Problem(
                    statusCode: StatusCodes.Status401Unauthorized,
                    title: "The student session is invalid."),
                _ => throw new InvalidOperationException("Unknown homework write result.")
            };
        }).RequireAuthorization("student");
    }
}
