using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IdentityAccess;

internal static class TeacherProfileEndpoints
{
    public sealed record ProfileRow(string Email, string Workspace, string Role, string? DisplayName);
    public sealed record UpdateRequest(string? DisplayName);
    public sealed record PasswordRequest(string? CurrentPassword, string? NewPassword);

    public static void Map(WebApplication app)
    {
        var profile = app.MapGroup("/api/v1/teacher/profile").RequireAuthorization("teacher");
        TeacherWorkspaceSettingsEndpoints.Map(profile);
        TeacherReminderEndpoints.Map(app);
        profile.MapGet("", async (ClaimsPrincipal principal, PlatformDbContext db, HttpContext http, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            var row = await Current(db, principal).SingleOrDefaultAsync(ct);
            return row is null ? Results.NotFound() : Results.Ok(row);
        }).WithMetadata(RestrictedAccessPilot.Covered);

        profile.MapPost("/password", async (PasswordRequest input, ClaimsPrincipal principal,
            TeacherSessionService sessions, BrowserSessions browserSessions, HttpContext http, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            if (input.CurrentPassword is not { Length: > 0 and <= 1024 } current)
                return Results.ValidationProblem(new Dictionary<string, string[]>
                    { ["currentPassword"] = ["Введите текущий пароль."] });
            if (input.NewPassword is not { Length: >= 16 and <= 1024 } next)
                return Results.ValidationProblem(new Dictionary<string, string[]>
                    { ["newPassword"] = ["Новый пароль должен содержать от 16 до 1024 символов."] });
            if (current == next)
                return Results.ValidationProblem(new Dictionary<string, string[]>
                    { ["newPassword"] = ["Новый пароль должен отличаться от текущего."] });

            if (!await sessions.ChangePasswordAsync(principal, current, next, ct))
                return Results.ValidationProblem(new Dictionary<string, string[]>
                    { ["currentPassword"] = ["Текущий пароль неверен или сессия завершилась."] });
            browserSessions.Clear(http,"teacher");
            return Results.NoContent();
        }).RequireRateLimiting("teacher-password-change").WithMetadata(RestrictedAccessPilot.Covered);

        profile.MapPatch("", async (UpdateRequest input, ClaimsPrincipal principal, PlatformDbContext db, IAuthorizationService authorization, HttpContext http, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            var name = input.DisplayName?.Trim() ?? "";
            if (name.Length is < 1 or > 120 || name.Any(char.IsControl))
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["displayName"] = ["Введите имя длиной от 1 до 120 символов."] });

            async Task<IResult> SaveOwnProfile()
            {
                var row = await Current(db, principal).SingleOrDefaultAsync(ct);
                if (row is null) return Results.NotFound();
                var teacher = Guid.Parse(principal.FindFirstValue("sub")!);
                await db.Database.ExecuteSqlInterpolatedAsync($"""
                    INSERT INTO platform."TeacherProfiles" ("TeacherUserId","DisplayName") VALUES ({teacher},{name})
                    ON CONFLICT ("TeacherUserId") DO UPDATE SET "DisplayName"=EXCLUDED."DisplayName"
                    """, ct);
                return Results.Ok(row with { DisplayName = name });
            }
            return await db.IsRestrictedTeacherAsync(principal,ct)
                ? await TeacherOperationalMutations.Run(principal, db, authorization, SaveOwnProfile, ct)
                : await SaveOwnProfile();
        }).WithMetadata(RestrictedAccessPilot.Covered);
    }

    private static IQueryable<ProfileRow> Current(PlatformDbContext db, ClaimsPrincipal principal)
    {
        var id = Guid.Parse(principal.FindFirstValue("sub")!);
        var membership = Guid.Parse(principal.FindFirstValue("membership_id")!);
        var workspace = Guid.Parse(principal.FindFirstValue("workspace_id")!);
        return db.Database.SqlQuery<ProfileRow>($"""
            SELECT t."Email", w."Slug" AS "Workspace", m."Role", p."DisplayName"
            FROM platform."WorkspaceMemberships" m
            JOIN platform."TeacherUsers" t ON t."Id"=m."TeacherUserId" AND t."IsActive"
            JOIN platform."Workspaces" w ON w."Id"=m."WorkspaceId" AND w."IsActive"
            LEFT JOIN platform."TeacherProfiles" p ON p."TeacherUserId"=t."Id"
            WHERE t."Id"={id} AND m."Id"={membership} AND w."Id"={workspace} AND m."IsActive"
            """);
    }
}
