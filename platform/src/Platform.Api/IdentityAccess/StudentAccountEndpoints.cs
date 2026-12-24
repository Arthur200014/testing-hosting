using System.Security.Claims;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

internal static class StudentAccountEndpoints
{
    internal static void Map(WebApplication app)
    {
        var routes = app.MapGroup("/api/v1")
            .AddEndpointFilter(async (context, next) =>
            {
                context.HttpContext.Response.Headers.CacheControl = "no-store";
                return await next(context);
            });
        routes.MapPost("/student-sessions/login", Login).RequireRateLimiting("student-sessions");
        routes.MapPost("/student-invitations/preview", Preview).RequireRateLimiting("student-link-preview");
        routes.MapPost("/student-invitations/register", Register).RequireRateLimiting("student-link-register");
        routes.MapPost("/student-invitations/accept", Accept).RequireAuthorization("student").RequireRateLimiting("student-link-accept");
    }

    private static async Task<IResult> Login(StudentLoginRequest request, StudentAccounts accounts,
        PlatformDbContext db, HttpContext http, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var pupil = await accounts.AuthenticateAsync(request, ct);
        if (pupil is null) return Results.Problem(statusCode: 401, title: "Неверный логин или пароль.");
        var session = await accounts.SessionAsync(http, pupil, request.Persistent, ct);
        await tx.CommitAsync(ct);
        return Results.Ok(session);
    }

    private static async Task<IResult> Preview(AcceptClassInvitationRequest request, StudentInvitations links, CancellationToken ct)
    {
        var link = await links.ResolveAsync(request.Code, ct);
        return link is null ? Results.NotFound() : Results.Ok(new
        {
            link.Kind, link.Title, link.TeacherDisplayName, link.ExpiresAt, link.AutoApprove, link.CanRegister, link.Full, personal = link.Pupil is not null
        });
    }

    private static async Task<IResult> Register(StudentSignupRequest request, StudentAccounts accounts,
        StudentInvitations links, PlatformDbContext db, HttpContext http, CancellationToken ct)
    {
        var errors = StudentAccounts.Validate(request);
        if (errors.Count != 0) return Results.ValidationProblem(errors);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var link = await links.ResolveAsync(request.Code, ct);
        if (link is null) return Results.NotFound();
        if (link.Full) return StudentInvitations.Conflict("group_full");
        if (!link.CanRegister) return StudentInvitations.Conflict("sign_in_required");
        var pupil = link.Pupil;
        if (pupil is null)
        {
            var name = request.DisplayName?.Trim();
            if (name is not { Length: >= 1 and <= 80 } || name.Any(char.IsControl))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["displayName"] = ["Укажите имя до 80 символов."] });
            pupil = await accounts.CreateInvitedPupilAsync(link.WorkspaceId, link.ProgramId!.Value, name, ct);
            if (pupil is null) return StudentInvitations.Conflict("changed");
        }

        if (await accounts.AddAsync(pupil, request, ct) is string problem) return StudentInvitations.Conflict(problem);
        var status = await links.JoinAsync(link, pupil, request.Code!, ct);
        if (status is null) return StudentInvitations.Conflict("changed");
        var session = await accounts.SessionAsync(http, pupil, request.Persistent, ct);
        await tx.CommitAsync(ct);
        return Results.Ok(new { session, link.Kind, link.ClassId, status });
    }

    private static async Task<IResult> Accept(AcceptClassInvitationRequest request, StudentInvitations links,
        PlatformDbContext db, ClaimsPrincipal principal, TimeProvider clock, CancellationToken ct)
    {
        var workspace = Guid.Parse(principal.FindFirstValue("workspace_id")!);
        var member = Guid.Parse(principal.FindFirstValue("membership_id")!);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        if (!await HttpWriteAuthorization.LockStudentAsync(principal, db, workspace, clock, ct)) return Results.Unauthorized();
        var pupil = await StudentAccounts.ActiveAsync(db, workspace, member, ct);
        if (pupil is null) return Results.Unauthorized();
        var link = await links.ResolveAsync(request.Code, ct);
        if (link is null) return Results.NotFound();
        if (workspace != link.WorkspaceId || (link.Pupil is not null && link.Pupil.MembershipId != member))
            return StudentInvitations.Conflict("wrong_account");
        var status = await links.JoinAsync(link, pupil, request.Code!, ct);
        if (status is null) return StudentInvitations.Conflict(link.Full ? "group_full" : "changed");
        await tx.CommitAsync(ct);
        return Results.Ok(new { link.Kind, link.ClassId, status });
    }
}
