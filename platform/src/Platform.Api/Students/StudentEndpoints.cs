using System.Security.Claims;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Students;

internal static class StudentEndpoints
{
    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<TeacherStudentDirectory>();
        services.AddScoped<TeacherStudentCreator>();
        services.AddScoped<TeacherStudentArchiver>();
        services.AddScoped<TeacherStudentEditor>();
    }

    internal static void MapDirectory(WebApplication app)
    {
        app.MapGet("/api/v1/teacher/students", async (
            ClaimsPrincipal principal, TeacherStudentDirectory directory, PlatformDbContext db,HttpRequest request,HttpResponse response,CancellationToken cancellationToken) =>
        {
            var workspaceId = Guid.Parse(principal.FindFirstValue("workspace_id")!);
            var restricted=await db.IsRestrictedTeacherAsync(principal,cancellationToken);
            if(request.Query.ContainsKey("summary"))
            {
                if(request.Query["summary"].Count!=1||request.Query["summary"][0]!="dashboard")
                    return Results.ValidationProblem(new Dictionary<string,string[]> { ["summary"]=["Invalid summary."] });
                response.Headers.CacheControl="no-store";
                return Results.Ok(restricted?await TeacherOperationalReads.DashboardPupils(principal,db,cancellationToken)
                    :await directory.DashboardNamesAsync(workspaceId,cancellationToken));
            }
            return Results.Ok(restricted?await TeacherOperationalReads.Pupils(principal,db,cancellationToken):await directory.ListAsync(workspaceId,cancellationToken));
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);
    }

    internal static void MapLifecycle(WebApplication app)
    {
        app.MapPost("/api/v1/teacher/students", async (
            TeacherCreateStudentRequest request, ClaimsPrincipal principal,
            TeacherStudentCreator students, CancellationToken cancellationToken) =>
        {
            var result = await students.CreateAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), request, cancellationToken);
            return result.Status switch
            {
                TeacherCreateStudentStatus.Created => Results.Created(
                    $"/api/v1/teacher/students/{result.Response!.MembershipId}", result.Response),
                TeacherCreateStudentStatus.Duplicate => Results.Ok(result.Response),
                TeacherCreateStudentStatus.Conflict => Results.Problem(statusCode: 409,
                    title: "The request ID is already associated with a different student."),
                TeacherCreateStudentStatus.ProgramNotFound => Results.NotFound(),
                TeacherCreateStudentStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                _ => throw new InvalidOperationException("Unknown teacher student create result.")
            };
        }).RequireAuthorization("teacher");

        app.MapGet("/api/v1/teacher/students/{membershipId:guid}", async (
            Guid membershipId, ClaimsPrincipal principal, TeacherStudentDirectory directory, PlatformDbContext db,
            CancellationToken cancellationToken) =>
        {
            var workspaceId = Guid.Parse(principal.FindFirstValue("workspace_id")!);
            var student = await db.IsRestrictedTeacherAsync(principal,cancellationToken) ? await TeacherOperationalReads.Pupil(principal,db,membershipId,cancellationToken) : await directory.GetAsync(workspaceId, membershipId, cancellationToken);
            return student is null ? Results.NotFound() : Results.Ok(student);
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/students/{membershipId:guid}/edit", async (
            Guid membershipId, TeacherEditStudentRequest request, ClaimsPrincipal principal,
            TeacherStudentEditor students, CancellationToken cancellationToken) =>
        {
            var result = await students.EditAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), membershipId, request, cancellationToken);
            return result.Status switch
            {
                TeacherEditStudentStatus.Updated or TeacherEditStudentStatus.Unchanged =>
                    Results.Ok(result.Response),
                TeacherEditStudentStatus.Conflict => Results.Problem(statusCode: 409,
                    title: "Student details changed since they were loaded, or the name is shared. Reload before editing."),
                TeacherEditStudentStatus.NotFound => Results.NotFound(),
                TeacherEditStudentStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                _ => throw new InvalidOperationException("Unknown teacher edit result.")
            };
        }).RequireAuthorization("teacher");

        app.MapPost("/api/v1/teacher/students/{membershipId:guid}/archive", async (
            Guid membershipId, ClaimsPrincipal principal, TeacherStudentArchiver students,
            CancellationToken cancellationToken) =>
        {
            var result = await students.ArchiveAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), membershipId, cancellationToken);
            return result.Status == TeacherArchiveStudentStatus.NotFound
                ? Results.NotFound()
                : Results.Ok(result.Response);
        }).RequireAuthorization("teacher");
    }
}
