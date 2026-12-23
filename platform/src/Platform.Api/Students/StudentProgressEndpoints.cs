using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;

namespace TestingHosting.Platform.Students;

internal static class StudentProgressEndpoints
{
    internal static void Register(IServiceCollection services) => services.AddScoped<StudentProgressReader>();

    internal static void Map(WebApplication app)
    {
        app.MapGet("/api/v1/student/progress", async (
            string? from, string? to, ClaimsPrincipal principal, HttpContext http,
            StudentProgressReader reader, IAuthorizationService authorization, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            http.Response.Headers["Referrer-Policy"] = "no-referrer";
            if (!StudentCabinetReadIdentity.TryCreate(principal, out var identity))
                return Results.Unauthorized();
            // The import contains calendar dates, not fabricated timestamps. A
            // single Moscow-calendar half-open window works for every source.
            if (!DateOnly.TryParseExact(from, "yyyy-MM-dd", CultureInfo.InvariantCulture,
                    DateTimeStyles.None, out var begin) ||
                !DateOnly.TryParseExact(to, "yyyy-MM-dd", CultureInfo.InvariantCulture,
                    DateTimeStyles.None, out var end) ||
                begin.Year < 2000 || end.Year > 9998 ||
                end.DayNumber - begin.DayNumber is <= 0 or > 180)
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["range"] = ["Use from and to in YYYY-MM-DD format; the exclusive end must be 1–180 days after the start (Moscow calendar)."]
                });
            var value = await reader.ReadAsync(identity, begin, end, ct);
            // The bound session may have been revoked during a multi-source read.
            if (value is null || !(await authorization.AuthorizeAsync(principal, "student")).Succeeded)
                return Results.Unauthorized();
            return Results.Ok(value);
        }).RequireAuthorization("student");
    }
}
