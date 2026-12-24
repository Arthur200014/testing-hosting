using System.Security.Cryptography;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IdentityAccess;

internal sealed record StudentSignupRequest(string? Code, string? DisplayName, string? Login, string? Password, bool Persistent = false);
internal sealed record StudentLoginRequest(string? Login, string? Password, bool Persistent = false);

internal sealed class StudentAccounts(PlatformDbContext db, TimeProvider clock, IPasswordHasher<StudentAccounts.Account> passwords,
    BrowserSessions browser, StudentTokenIssuer tokens)
{
    internal sealed record Account(Guid WorkspaceId, Guid MembershipId, string PasswordHash);

    private static readonly Account Dummy = new(Guid.Empty, Guid.Empty, "");
    private static readonly string DummyHash = new PasswordHasher<Account>().HashPassword(Dummy, Guid.NewGuid().ToString());

    private static string? Normalize(string? login)
    {
        var value = login?.Trim();
        if (value is not { Length: >= 3 and <= 64 } || !char.IsAsciiLetterOrDigit(value[0]) ||
            value.Any(c => !char.IsAsciiLetterOrDigit(c) && c is not ('.' or '-' or '_'))) return null;
        return value.ToLowerInvariant();
    }

    internal static Dictionary<string, string[]> Validate(StudentSignupRequest request)
    {
        var errors = new Dictionary<string, string[]>();
        if (Normalize(request.Login) is null)
            errors["login"] = ["Логин: от 3 до 64 латинских букв, цифр, точек, дефисов или подчёркиваний. Начните с буквы или цифры."];
        if (request.Password is not { Length: >= 12 and <= 128 } || string.IsNullOrWhiteSpace(request.Password))
            errors["password"] = ["Пароль должен содержать от 12 до 128 символов."];
        return errors;
    }

    // Work on a single workspace membership, not on all records carrying a
    // similar name. Hold the same active identity through the session write.
    internal static Task<StudentSessionIdentity?> ActiveAsync(PlatformDbContext context, Guid workspace, Guid id, CancellationToken ct) =>
        context.Database.SqlQuery<StudentSessionIdentity>($"""
            SELECT m."Id" AS "MembershipId",m."StudentId",s."DisplayName",p."Code" AS "ProgramId",
                   m."WorkspaceId",m."CodeHash" AS "CodeHashSnapshot"
            FROM platform."WorkspaceStudentMemberships" m
            JOIN platform."Students" s ON s."Id"=m."StudentId" AND s."IsActive"
            JOIN platform."Workspaces" w ON w."Id"=m."WorkspaceId" AND w."IsActive"
            JOIN platform."Programs" p ON p."WorkspaceId"=w."Id" AND p."Id"=m."ProgramId" AND p."IsActive"
            WHERE m."Id"={id} AND m."WorkspaceId"={workspace} AND m."IsActive"
            FOR SHARE OF m,s,w,p
            """).SingleOrDefaultAsync(ct);

    internal async Task<StudentSessionIdentity?> AuthenticateAsync(StudentLoginRequest input, CancellationToken ct)
    {
        var login = Normalize(input.Login);
        var account = login is null ? null : await db.Database.SqlQuery<Account>($"""
            SELECT "WorkspaceId","MembershipId","PasswordHash" FROM platform."StudentLogins"
            WHERE "Login"={login} FOR SHARE
            """).SingleOrDefaultAsync(ct);
        var valid = input.Password is { Length: >= 12 and <= 128 };
        var check = passwords.VerifyHashedPassword(account ?? Dummy, account?.PasswordHash ?? DummyHash,
            valid ? input.Password! : "");
        if (!valid || account is null || check == PasswordVerificationResult.Failed) return null;
        return await ActiveAsync(db, account.WorkspaceId, account.MembershipId, ct);
    }

    internal async Task<StudentSessionIdentity?> CreateInvitedPupilAsync(Guid workspace, Guid program, string name, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        var pupil = new WorkspaceStudentMembership
        {
            Id = Guid.NewGuid(), WorkspaceId = workspace, ProgramId = program, CreatedAt = now,
            Student = new Student { Id = Guid.NewGuid(), DisplayName = name, CreatedAt = now },
            // No reusable legacy secret is issued for a password-only pupil.
            CodeHash = RandomNumberGenerator.GetBytes(32)
        };
        db.WorkspaceStudentMemberships.Add(pupil);
        await db.SaveChangesAsync(ct);
        return await ActiveAsync(db, workspace, pupil.Id, ct);
    }

    internal async Task<string?> AddAsync(StudentSessionIdentity pupil, StudentSignupRequest request, CancellationToken ct)
    {
        var login = Normalize(request.Login)!;
        var hash = passwords.HashPassword(new(pupil.WorkspaceId, pupil.MembershipId, ""), request.Password!);
        // Never update credentials on conflict, even across two different class
        // invitations for the same pupil. The surrounding transaction also rolls
        // back newly created pupil rows and any enrollment if a race is lost.
        var inserted = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."StudentLogins" ("MembershipId","WorkspaceId","StudentId","Login","PasswordHash","CreatedAt")
            VALUES ({pupil.MembershipId},{pupil.WorkspaceId},{pupil.StudentId},{login},{hash},{clock.GetUtcNow()})
            ON CONFLICT DO NOTHING
            """, ct);
        if (inserted == 1) return null;
        var exists = await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS (SELECT 1 FROM platform."StudentLogins" WHERE "MembershipId"={pupil.MembershipId}) AS "Value"
            """).SingleAsync(ct);
        return exists ? "sign_in_required" : "login_taken";
    }

    internal async Task<StudentSessionResponse> SessionAsync(HttpContext http, StudentSessionIdentity identity, bool persistent,
        CancellationToken ct)
    {
        var browserId = persistent ? await browser.WriteStudentAsync(http, identity, ct) : null;
        return tokens.Issue(identity, browserId);
    }
}
