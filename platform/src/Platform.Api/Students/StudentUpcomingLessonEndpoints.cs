using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Students;

/// <summary>A bounded, read-only view of scheduled lessons for the learner cabinet.
/// Does not depend on video-provider availability or grant media/board access.</summary>
internal static class StudentUpcomingLessonEndpoints
{
    internal static void Map(WebApplication app)
    {
        app.MapGet("/api/v1/student/lessons", async (HttpContext http, ClaimsPrincipal principal,
            PlatformDbContext db, TimeProvider clock, IAuthorizationService authorization, CancellationToken ct) =>
        {
            http.Response.Headers.CacheControl = "private, no-store";
            http.Response.Headers["Referrer-Policy"] = "no-referrer";
            // The common student policy checks current browser session, credential stamp and
            // membership. This new cabinet-only read must not admit unbound compatibility JWTs.
            if (!StudentCabinetReadIdentity.TryCreate(principal, out var identity))
                return Results.Forbid();

            var now = clock.GetUtcNow();
            var from = now;
            var to = now.AddDays(14);
            var query = http.Request.Query;
            if (query.Keys.Any(key => key is not ("from" or "to")) ||
                (query.Count != 0 &&
                    (!LessonReadRange.TryParse(query["from"], query["to"], out from, out to) ||
                     to - from > TimeSpan.FromDays(31))))
                return Results.ValidationProblem(new Dictionary<string, string[]>
                {
                    ["range"] = ["Supply exactly one 'from' and 'to' ISO-8601 timestamp with an explicit UTC offset; from < to, maximum 31 days."]
                });

            var page = await StudentUpcomingLessonReader.ReadAsync(db, principal, identity, from, to, now, ct);
            // Fail closed if the bound session/credential or active workspace,
            // membership, student or program was revoked while the read was in
            // progress. The same policy makes one fresh SQL authorization query.
            if (!(await authorization.AuthorizeAsync(principal, null, "student")).Succeeded)
                return Results.Forbid();
            return Results.Ok(page);
        }).RequireAuthorization("student");
    }
}
