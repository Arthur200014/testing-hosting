using System.Security.Claims;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Classes;

internal static class GroupEndpoints
{
    internal static void Register(IServiceCollection services)
    {
        services.AddScoped<TeacherGroupService>();
    }

    internal static void Map(WebApplication app)
    {
        app.MapGet("/api/v1/teacher/groups", async (
            ClaimsPrincipal principal, TeacherGroupService groups, PlatformDbContext db, CancellationToken ct) =>
            Results.Ok(await db.IsRestrictedTeacherAsync(principal,ct) ? await TeacherOperationalReads.Groups(principal,db,ct) : await groups.ListAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), ct)))
            .RequireAuthorization("teacher").WithMetadata(RestrictedAccessPilot.Covered);

        app.MapPost("/api/v1/teacher/groups", async (
            TeacherCreateGroupRequest request, ClaimsPrincipal principal, TeacherGroupService groups, CancellationToken ct) =>
        {
            var outcome = await groups.CreateAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), request, ct);
            return outcome.Status switch
            {
                TeacherGroupStatus.Created => Results.Created($"/api/v1/teacher/groups/{outcome.Response!.Id}", outcome.Response),
                TeacherGroupStatus.Unchanged => Results.Ok(outcome.Response),
                TeacherGroupStatus.NotFound => Results.NotFound(),
                TeacherGroupStatus.Conflict => Results.Problem(statusCode: 409, title: "Request ID already used for another group."),
                TeacherGroupStatus.InvalidRequest => Results.ValidationProblem(outcome.Errors!),
                _ => throw new InvalidOperationException("Unexpected group create result.")
            };
        }).RequireAuthorization("teacher");

        app.MapPatch("/api/v1/teacher/groups/{groupId:guid}", async (
            Guid groupId, TeacherUpdateGroupRequest request, ClaimsPrincipal principal,
            TeacherGroupService groups, CancellationToken ct) =>
        {
            var result = await groups.UpdateAsync(Guid.Parse(principal.FindFirstValue("workspace_id")!), groupId, request, ct);
            return result.Status switch
            {
                TeacherGroupStatus.Updated or TeacherGroupStatus.Unchanged => Results.Ok(result.Response),
                TeacherGroupStatus.NotFound => Results.NotFound(),
                TeacherGroupStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                TeacherGroupStatus.Conflict => Results.Problem(statusCode: 409, title: "Group changed or archived."),
                _ => throw new InvalidOperationException("Unexpected group update result.")
            };
        }).RequireAuthorization("teacher");

        app.MapPost("/api/v1/teacher/groups/{groupId:guid}/archive", async (
            Guid groupId, TeacherClassRevisionRequest request, ClaimsPrincipal principal,
            TeacherGroupService groups, CancellationToken ct) =>
        {
            var result = await groups.ArchiveAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), groupId, request, true, ct);
            return result.Status switch
            {
                TeacherGroupStatus.Updated or TeacherGroupStatus.Unchanged => Results.Ok(result.Response),
                TeacherGroupStatus.NotFound => Results.NotFound(),
                TeacherGroupStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                TeacherGroupStatus.Conflict => Results.Problem(statusCode: 409, title: "Group changed."),
                _ => throw new InvalidOperationException("Unexpected group archive result.")
            };
        }).RequireAuthorization("teacher");

        app.MapPost("/api/v1/teacher/groups/{groupId:guid}/restore", async (
            Guid groupId, TeacherClassRevisionRequest request, ClaimsPrincipal principal,
            TeacherGroupService groups, CancellationToken ct) =>
        {
            var result = await groups.ArchiveAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), groupId, request, false, ct);
            return result.Status switch
            {
                TeacherGroupStatus.Updated or TeacherGroupStatus.Unchanged => Results.Ok(result.Response),
                TeacherGroupStatus.NotFound => Results.NotFound(),
                TeacherGroupStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                TeacherGroupStatus.Conflict => Results.Problem(statusCode: 409, title: "Group changed."),
                _ => throw new InvalidOperationException("Unexpected group restore result.")
            };
        }).RequireAuthorization("teacher");

        app.MapPost("/api/v1/teacher/groups/{groupId:guid}/invitation", async (
            Guid groupId, TeacherInvitationRequest request, ClaimsPrincipal principal,
            TeacherGroupService groups, StudentInvitations links, HttpContext http, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            if (request.MembershipId.HasValue)
                return await links.MemberAsync(principal, groupId, request, false, ct);
            if (request.QuickLink)
                return await links.IssueAsync(principal, groupId, true, request, ct);
            var result = await groups.InviteAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), groupId, new(request.ExpectedRevision), false, ct);
            return result.Status switch
            {
                TeacherGroupStatus.Updated => Results.Ok(result.Response),
                TeacherGroupStatus.NotFound => Results.NotFound(),
                TeacherGroupStatus.InvalidRequest => Results.ValidationProblem(new Dictionary<string,string[]> {
                    ["expectedRevision"] = ["Positive revision required."] }),
                TeacherGroupStatus.Conflict => Results.Problem(statusCode: 409, title: "Group changed or archived."),
                _ => throw new InvalidOperationException("Unexpected group invite result.")
            };
        }).RequireAuthorization("teacher");

        app.MapPost("/api/v1/teacher/groups/{groupId:guid}/invitation/revoke", async (
            Guid groupId, TeacherInvitationRequest request, ClaimsPrincipal principal,
            TeacherGroupService groups, StudentInvitations links, CancellationToken ct) =>
        {
            if (request.MembershipId.HasValue)
                return await links.MemberAsync(principal, groupId, request, true, ct);
            var result = await groups.InviteAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), groupId, new(request.ExpectedRevision), true, ct);
            return result.Status switch
            {
                TeacherGroupStatus.Updated => Results.Ok(result.Response),
                TeacherGroupStatus.NotFound => Results.NotFound(),
                TeacherGroupStatus.InvalidRequest => Results.ValidationProblem(new Dictionary<string,string[]> {
                    ["expectedRevision"] = ["Positive revision required."] }),
                TeacherGroupStatus.Conflict => Results.Problem(statusCode: 409, title: "Group changed or invitation unavailable."),
                _ => throw new InvalidOperationException("Unexpected group invite revoke result.")
            };
        }).RequireAuthorization("teacher");

        app.MapPost("/api/v1/teacher/groups/{groupId:guid}/members/{membershipId:guid}/approve", async (
            Guid groupId, Guid membershipId, TeacherClassRevisionRequest request, ClaimsPrincipal principal,
            TeacherGroupService groups, CancellationToken ct) =>
        {
            var result = await groups.ApproveAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!), groupId, membershipId, request, ct);
            return result.Status switch
            {
                TeacherGroupStatus.Updated or TeacherGroupStatus.Unchanged => Results.Ok(result.Response),
                TeacherGroupStatus.NotFound => Results.NotFound(),
                TeacherGroupStatus.InvalidRequest => Results.ValidationProblem(result.Errors!),
                TeacherGroupStatus.Conflict => Results.Problem(statusCode: 409, title: "Group changed or archived."),
                _ => throw new InvalidOperationException("Unexpected group approval result.")
            };
        }).RequireAuthorization("teacher");

        app.MapPost("/api/v1/student/groups/invitations/accept", async (
            AcceptClassInvitationRequest request, ClaimsPrincipal principal,
            TeacherGroupService groups, CancellationToken ct) =>
        {
            var result = await groups.JoinAsync(
                Guid.Parse(principal.FindFirstValue("workspace_id")!),
                Guid.Parse(principal.FindFirstValue("membership_id")!),
                Guid.Parse(principal.FindFirstValue(System.IdentityModel.Tokens.Jwt.JwtRegisteredClaimNames.Sub)!),
                request.Code, ct);
            return result.Status switch
            {
                TeacherGroupStatus.Updated or TeacherGroupStatus.Unchanged => Results.Ok(result.Response),
                TeacherGroupStatus.NotFound => Results.NotFound(),
                TeacherGroupStatus.InvalidRequest => Results.ValidationProblem(new Dictionary<string,string[]> {
                    ["code"] = ["Code must contain 64 hexadecimal characters."] }),
                TeacherGroupStatus.Conflict => Results.Problem(statusCode: 409, title: "Group full, archived or invitation unavailable."),
                _ => throw new InvalidOperationException("Unexpected group invitation accept result.")
            };
        }).RequireAuthorization("student").AddEndpointFilter(HttpWriteAuthorization.GuardStudentMutation);
    }
}
