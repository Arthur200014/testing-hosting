using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;

namespace TestingHosting.Platform.IdentityAccess;

public sealed class BrowserSessions(PlatformDbContext db, JwtOptions options, TimeProvider clock,
    TeacherTokenIssuer teachers, StudentTokenIssuer students, IWebHostEnvironment environment, IConfiguration configuration)
{
    public const int LifetimeDays = 14;
    private const string AudienceSuffix = ":browser-session:v1";
    private static string Name(string role) => "tas_" + role + "_session";
    private CookieOptions Cookie(string role, HttpContext http) => new()
    {
        HttpOnly = true, Secure = environment.IsProduction() || http.Request.IsHttps, SameSite = SameSiteMode.Strict,
        Path = "/api/v1/" + role + "-sessions", Expires = clock.GetUtcNow().AddDays(LifetimeDays)
    };
    // Cookie-only mutations are not protected by bearer auth or CORS. SameSite=Strict
    // still sends cookies from sibling origins of the same site. Require browser origin
    // evidence and reject conflicting/malformed headers before revoking or clearing.
    internal static bool IsSameOriginMutation(HttpContext http, IConfiguration configuration)
    {
        var request = http.Request;
        var hasFetchSite = request.Headers.TryGetValue("Sec-Fetch-Site", out var fetchSite);
        if (hasFetchSite && (fetchSite.Count != 1 ||
            !string.Equals(fetchSite[0], "same-origin", StringComparison.Ordinal)))
            return false;

        if (!request.Headers.TryGetValue("Origin", out var origin))
            return hasFetchSite;

        if (origin.Count != 1 || !Uri.TryCreate(origin[0], UriKind.Absolute, out var uri) ||
            uri.Scheme is not ("http" or "https") || !string.IsNullOrEmpty(uri.UserInfo) ||
            !string.Equals(origin[0], uri.GetLeftPart(UriPartial.Authority), StringComparison.OrdinalIgnoreCase))
            return false;

        if (!string.Equals(uri.Authority, request.Host.Value, StringComparison.OrdinalIgnoreCase))
            return false;

        if (string.Equals(uri.Scheme, request.Scheme, StringComparison.OrdinalIgnoreCase))
            return true;

        // Timeweb terminates TLS ahead of the app. Accept the external HTTPS origin
        // only when explicitly configured and the actual Host matches exactly.
        // Never derive this exception from client-controlled X-Forwarded-* headers.
        return string.Equals(request.Scheme, "http", StringComparison.OrdinalIgnoreCase) &&
            uri.Scheme == "https" &&
            StartupConfiguration.GetAllowedOrigins(configuration).Contains(origin[0]!, StringComparer.OrdinalIgnoreCase);
    }

    public void Clear(HttpContext http, string role) => http.Response.Cookies.Delete(Name(role), Cookie(role, http));

    private void Write(HttpContext http, string role, IEnumerable<Claim> claims)
    {
        var jwt = new JwtSecurityToken(options.Issuer, options.Audience + AudienceSuffix, claims,
            clock.GetUtcNow().UtcDateTime, clock.GetUtcNow().AddDays(LifetimeDays).UtcDateTime,
            new SigningCredentials(new SymmetricSecurityKey(Convert.FromBase64String(options.SigningKey)), SecurityAlgorithms.HmacSha256));
        http.Response.Cookies.Append(Name(role), new JwtSecurityTokenHandler().WriteToken(jwt), Cookie(role, http));
    }
    public void WriteTeacher(HttpContext http, TeacherLoginResponse session)
    {
        Write(http, "teacher", new[] {
            new Claim("role", "teacher"), new Claim("session_id", new JwtSecurityTokenHandler().ReadJwtToken(session.AccessToken).Id),
            new Claim("membership_id", new JwtSecurityTokenHandler().ReadJwtToken(session.AccessToken).Claims.Single(c => c.Type == "membership_id").Value),
            new Claim("workspace_role", session.WorkspaceRole)
        });
    }
    public async Task<Guid?> WriteStudentAsync(HttpContext http, StudentSessionIdentity identity, CancellationToken ct)
    {
        var hash = identity.CodeHashSnapshot;
        if (hash is null) return null;
        var session = Guid.NewGuid();
        var expires = clock.GetUtcNow().AddDays(LifetimeDays);
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."StudentBrowserSessions" ("Id", "MembershipId", "ExpiresAt")
            VALUES ({session}, {identity.MembershipId}, {expires})
            """, ct);
        Write(http, "student", new[] { new Claim("role", "student"), new Claim("session_id", session.ToString()), new Claim("membership_id", identity.MembershipId.ToString()),
            new Claim("credential_stamp", StudentTokenIssuer.CredentialStamp(hash)) });
        return session;
    }
    private ClaimsPrincipal? Read(HttpContext http, string role)
    {
        if (!http.Request.Cookies.TryGetValue(Name(role), out var cookie)) return null;
        try
        {
            var handler = new JwtSecurityTokenHandler { MapInboundClaims = false };
            var principal = handler.ValidateToken(cookie, new TokenValidationParameters {
                ValidateIssuer = true, ValidIssuer = options.Issuer,
                ValidateAudience = true, ValidAudience = options.Audience + AudienceSuffix,
                ValidateIssuerSigningKey = true, IssuerSigningKey = new SymmetricSecurityKey(Convert.FromBase64String(options.SigningKey)),
                ValidAlgorithms = [SecurityAlgorithms.HmacSha256], ValidateLifetime = true,
                LifetimeValidator = (start, end, _, _) => end.HasValue && end.Value > clock.GetUtcNow().UtcDateTime &&
                    (!start.HasValue || start.Value <= clock.GetUtcNow().UtcDateTime), ClockSkew = TimeSpan.Zero
            }, out _);
            return principal.FindFirstValue("role") == role ? principal : null;
        }
        catch (Exception e) when (e is SecurityTokenException or ArgumentException) { return null; }
    }
    public async Task<TeacherLoginResponse?> RestoreTeacherAsync(HttpContext http, CancellationToken ct)
    {
        var principal = Read(http, "teacher");
        if (principal is null || !Guid.TryParse(principal.FindFirstValue("session_id"), out var id) ||
            !Guid.TryParse(principal.FindFirstValue("membership_id"), out var membership)) return null;
        var role = principal.FindFirstValue("workspace_role");
        var session = await db.TeacherSessions.AsNoTracking().Include(x => x.Membership).ThenInclude(x => x.Workspace)
            .Where(x => x.Id == id && x.MembershipId == membership && x.RevokedAt == null && x.ExpiresAt > clock.GetUtcNow() &&
                x.Membership.IsActive && x.Membership.Workspace.IsActive && x.Membership.TeacherUser.IsActive &&
                x.Membership.Role == role && (role == "teacher" || role == "owner")).SingleOrDefaultAsync(ct);
        if (session is null) return null;
        var restricted = role == "teacher" && await db.IsRestrictedWorkspaceAsync(session.Membership.WorkspaceId, ct);
        var restored = teachers.Issue(session, session.Membership, restricted);
        return !restricted && Sa06CabinetPilot.Allows(configuration, "teacher", session.Membership.WorkspaceId, membership)
            ? restored with { Sa06HomeworkPilot = true }
            : restored;
    }
    public async Task<StudentSessionResponse?> RestoreStudentAsync(HttpContext http, CancellationToken ct)
    {
        var principal = Read(http, "student");
        if (principal is null || !Guid.TryParse(principal.FindFirstValue("membership_id"), out var id)) return null;
        if (!Guid.TryParse(principal.FindFirstValue("session_id"), out var session)) return null;
        var now = clock.GetUtcNow();
        var active = await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS (SELECT 1 FROM platform."StudentBrowserSessions" WHERE "Id"={session}
                AND "MembershipId"={id} AND "RevokedAt" IS NULL AND "ExpiresAt">{now}) AS "Value"
            """).SingleAsync(ct);
        if (!active) return null;
        var row = await db.WorkspaceStudentMemberships.AsNoTracking().Where(x => x.Id == id && x.IsActive &&
            x.Workspace.IsActive && x.Program.IsActive && x.Student.IsActive)
            .Select(x => new {x.CodeHash, Identity = new StudentSessionIdentity(x.Id, x.StudentId, x.Student.DisplayName, x.Program.Code, x.WorkspaceId, x.CodeHash)})
            .SingleOrDefaultAsync(ct);
        if (row is null || principal.FindFirstValue("credential_stamp") != StudentTokenIssuer.CredentialStamp(row.CodeHash))
            return null;
        var restored = students.Issue(row.Identity, session);
        return Sa06CabinetPilot.Allows(configuration, "student", row.Identity.WorkspaceId, row.Identity.MembershipId)
            ? restored with { Sa06WorksPilot = true }
            : restored;
    }
    public async Task RevokeStudentAsync(HttpContext http, CancellationToken ct)
    {
        var principal = Read(http, "student");
        if (!Guid.TryParse(principal?.FindFirstValue("session_id"), out var session) ||
            !Guid.TryParse(principal?.FindFirstValue("membership_id"), out var membership)) return;
        var now = clock.GetUtcNow();
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."StudentBrowserSessions" SET "RevokedAt"={now}
            WHERE "Id"={session} AND "MembershipId"={membership} AND "RevokedAt" IS NULL
            """, ct);
    }

}
