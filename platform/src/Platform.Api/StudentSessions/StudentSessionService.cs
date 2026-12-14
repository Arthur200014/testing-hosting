using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.StudentSessions;

public sealed class StudentSessionService(PlatformDbContext dbContext, IStudentCodeHasher codeHasher)
{
    public async Task<StudentSessionIdentity?> ExchangeAsync(
        string? workspace,
        string? code,
        CancellationToken cancellationToken)
    {
        var workspaceValid = codeHasher.TryNormalizeWorkspace(workspace, out var normalizedWorkspace);
        var codeValid = codeHasher.TryNormalizeCode(code, out var normalizedCode);

        // Invalid input follows the same database lookup and response path as unknown credentials.
        var lookupWorkspace = workspaceValid ? normalizedWorkspace : "invalid-workspace";
        var lookupCode = codeValid ? normalizedCode : "INVALID-CODE";
        var hash = codeHasher.Hash(lookupWorkspace, lookupCode);

        // Compatibility only for unmigrated clients. Once the student has
        // picked a password, the old code can no longer mint a new session.
        // Already-issued sessions keep their original lifetime and revocation.
        var identity = await dbContext.WorkspaceStudentMemberships.FromSqlRaw("""
            SELECT m.* FROM platform."WorkspaceStudentMemberships" m
            WHERE NOT EXISTS (SELECT 1 FROM platform."StudentLogins" l WHERE l."MembershipId"=m."Id")
            """).AsNoTracking()
            .Where(membership =>
                membership.Workspace.Slug == lookupWorkspace &&
                membership.CodeHash == hash &&
                membership.IsActive &&
                membership.Workspace.IsActive &&
                membership.Program.IsActive &&
                membership.Student.IsActive)
            .Select(membership => new StudentSessionIdentity(
                membership.Id,
                membership.StudentId,
                membership.Student.DisplayName,
                membership.Program.Code,
                membership.WorkspaceId, membership.CodeHash))
            .SingleOrDefaultAsync(cancellationToken);

        return workspaceValid && codeValid ? identity : null;
    }
}
