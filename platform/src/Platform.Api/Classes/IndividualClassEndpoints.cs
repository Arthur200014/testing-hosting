using System.Security.Claims;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Classes;

internal static class IndividualClassEndpoints
{
    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<TeacherClassService>();
        services.AddScoped<TeacherClassInvitationService>();
    }

    internal static void Map(WebApplication app)
    {
        app.MapGet("/api/v1/teacher/classes", async (
            ClaimsPrincipal principal, TeacherClassService classes, PlatformDbContext db, CancellationToken cancellationToken) =>
        {
            var workspaceId = Guid.Parse(principal.FindFirstValue("workspace_id")!);
            return Results.Ok(await db.IsRestrictedTeacherAsync(principal,cancellationToken) ? await TeacherOperationalReads.Classes(principal,db,cancellationToken) : await classes.ListAsync(workspaceId, cancellationToken));
        }).RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/classes", async (
            TeacherCreateClassRequest request, ClaimsPrincipal principal,
            TeacherClassService classes, CancellationToken cancellationToken) =>
        {
            var result = await classes.CreateAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), request, cancellationToken);
            return result.Status switch
            {
                TeacherCreateClassStatus.Created => Results.Created(
                    $"/api/v1/teacher/classes/{result.Response!.Id}", result.Response),
                TeacherCreateClassStatus.Duplicate => Results.Ok(result.Response),
                TeacherCreateClassStatus.Conflict => Results.Problem(statusCode: 409,
                    title: "The request ID is already associated with a different class."),
                TeacherCreateClassStatus.MembershipNotFound => Results.NotFound(),
                TeacherCreateClassStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                _ => throw new InvalidOperationException("Unknown teacher class create result.")
            };
        }).RequireAuthorization("teacher");


        app.MapPatch("/api/v1/teacher/classes/{classId:guid}", async (
            Guid classId, TeacherUpdateClassRequest request, ClaimsPrincipal principal,
            TeacherClassService classes, CancellationToken cancellationToken) =>
        {
            var outcome = await classes.UpdateAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), classId, request, cancellationToken);
            return outcome.Status switch
            {
                TeacherClassMutationStatus.Updated or TeacherClassMutationStatus.Unchanged => Results.Ok(outcome.Response),
                TeacherClassMutationStatus.NotFound => Results.NotFound(),
                TeacherClassMutationStatus.Conflict => Results.Problem(statusCode: 409,
                    title: "Class changed or is archived. Refresh and retry."),
                TeacherClassMutationStatus.InvalidRequest => Results.ValidationProblem(outcome.Errors!),
                _ => throw new InvalidOperationException("Unexpected class edit result.")
            };
        }).RequireAuthorization("teacher");

        app.MapPost("/api/v1/teacher/classes/{classId:guid}/archive", async (
            Guid classId, TeacherClassRevisionRequest request, ClaimsPrincipal principal,
            TeacherClassService classes, CancellationToken cancellationToken) =>
        {
            var outcome = await classes.SetArchivedAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), classId, request, true, cancellationToken);
            return outcome.Status switch
            {
                TeacherClassMutationStatus.Updated or TeacherClassMutationStatus.Unchanged => Results.Ok(outcome.Response),
                TeacherClassMutationStatus.NotFound => Results.NotFound(),
                TeacherClassMutationStatus.Conflict => Results.Problem(statusCode: 409,
                    title: "Class changed. Refresh and retry."),
                TeacherClassMutationStatus.InvalidRequest => Results.ValidationProblem(outcome.Errors!),
                _ => throw new InvalidOperationException("Unexpected class archive result.")
            };
        }).RequireAuthorization("teacher");

        app.MapPost("/api/v1/teacher/classes/{classId:guid}/restore", async (
            Guid classId, TeacherClassRevisionRequest request, ClaimsPrincipal principal,
            TeacherClassService classes, CancellationToken cancellationToken) =>
        {
            var outcome = await classes.SetArchivedAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), classId, request, false, cancellationToken);
            return outcome.Status switch
            {
                TeacherClassMutationStatus.Updated or TeacherClassMutationStatus.Unchanged => Results.Ok(outcome.Response),
                TeacherClassMutationStatus.NotFound => Results.NotFound(),
                TeacherClassMutationStatus.Conflict => Results.Problem(statusCode: 409,
                    title: "Class changed. Refresh and retry."),
                TeacherClassMutationStatus.InvalidRequest => Results.ValidationProblem(outcome.Errors!),
                _ => throw new InvalidOperationException("Unexpected class restore result.")
            };
        }).RequireAuthorization("teacher");


        app.MapPost("/api/v1/teacher/classes/{classId:guid}/invitation", async (
            Guid classId, TeacherInvitationRequest request, ClaimsPrincipal principal,
            TeacherClassInvitationService invitations, StudentInvitations links, HttpContext http, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            if (request.MembershipId.HasValue || !request.QuickLink && request.ProgramId.HasValue) return Results.BadRequest();
            if (request.QuickLink)
                return await links.IssueAsync(principal, classId, false, request, ct);
            var result = await invitations.IssueAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), classId, request.ExpectedRevision, ct);
            return result.Status switch
            {
                ClassInviteStatus.Created => Results.Ok(result.Response),
                ClassInviteStatus.NotFound => Results.NotFound(),
                ClassInviteStatus.Conflict => Results.Problem(statusCode: 409, title: "Class changed or archived."),
                ClassInviteStatus.Invalid => Results.ValidationProblem(new Dictionary<string, string[]> { ["expectedRevision"] = ["Invalid revision."] }),
                _ => throw new InvalidOperationException("Unexpected invitation issue result.")
            };
        }).RequireAuthorization("teacher");

        app.MapPost("/api/v1/teacher/classes/{classId:guid}/invitation/revoke", async (
            Guid classId, TeacherClassRevisionRequest request, ClaimsPrincipal principal,
            TeacherClassInvitationService invitations, CancellationToken ct) =>
        {
            var result = await invitations.RevokeAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), classId, request.ExpectedRevision, ct);
            return result.Status switch
            {
                ClassInviteStatus.Updated => Results.Ok(result.Response),
                ClassInviteStatus.NotFound => Results.NotFound(),
                ClassInviteStatus.Conflict => Results.Problem(statusCode: 409, title: "Class changed or invitation unavailable."),
                ClassInviteStatus.Invalid => Results.ValidationProblem(new Dictionary<string, string[]> { ["expectedRevision"] = ["Invalid revision."] }),
                _ => throw new InvalidOperationException("Unexpected invitation revoke result.")
            };
        }).RequireAuthorization("teacher");

        app.MapPost("/api/v1/student/classes/invitations/accept", async (
            AcceptClassInvitationRequest request, ClaimsPrincipal principal,
            TeacherClassInvitationService invitations, CancellationToken ct) =>
        {
            var result = await invitations.AcceptAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!),
                Guid.Parse(principal.FindFirstValue("membership_id")!),
                Guid.Parse(principal.FindFirstValue(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)!),
                request.Code, ct);
            return result.Status switch
            {
                ClassInviteStatus.Updated => Results.Ok(result.Response),
                ClassInviteStatus.NotFound => Results.NotFound(),
                ClassInviteStatus.Invalid => Results.ValidationProblem(new Dictionary<string, string[]> { ["code"] = ["Code must contain 64 hexadecimal characters."] }),
                ClassInviteStatus.Conflict => Results.Problem(statusCode: 409, title: "Invitation expired or unavailable."),
                _ => throw new InvalidOperationException("Unexpected invitation accept result.")
            };
        }).RequireAuthorization("student").AddEndpointFilter(HttpWriteAuthorization.GuardStudentMutation);
    }
}
