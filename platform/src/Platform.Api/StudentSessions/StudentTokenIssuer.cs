using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using Microsoft.IdentityModel.Tokens;
using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.StudentSessions;

public sealed class StudentTokenIssuer(JwtOptions options, TimeProvider timeProvider)
{
    internal static string CredentialStamp(byte[] hash) => Convert.ToHexString(SHA256.HashData(hash));

    public StudentSessionResponse Issue(StudentSessionIdentity identity, Guid? browserSessionId = null)
    {
        var now = timeProvider.GetUtcNow();
        var expiresAt = now.AddMinutes(options.LifetimeMinutes);
        var claims = new List<Claim>
        {
            new Claim(JwtRegisteredClaimNames.Sub, identity.StudentId.ToString()),
            new Claim("workspace_id", identity.WorkspaceId.ToString()),
            new Claim("membership_id", identity.MembershipId.ToString()),
            new Claim(ClaimTypes.Role, "student"),
            new Claim("role", "student")
        };

        // Only persistent browser tokens are bound to an existing revocable row.
        // Old/direct nonpersistent clients retain their original short-lived contract.
        if (browserSessionId is Guid id)
        {
            if (id == Guid.Empty || identity.CodeHashSnapshot is not byte[] hash)
                throw new InvalidOperationException("Persistent student credential is missing.");
            claims.Add(new Claim(JwtRegisteredClaimNames.Jti, id.ToString()));
            claims.Add(new Claim("credential_stamp", CredentialStamp(hash)));
        }

        var credentials = new SigningCredentials(
            new SymmetricSecurityKey(Convert.FromBase64String(options.SigningKey)),
            SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(
            issuer: options.Issuer,
            audience: options.Audience,
            claims: claims,
            notBefore: now.UtcDateTime,
            expires: expiresAt.UtcDateTime,
            signingCredentials: credentials);

        return new StudentSessionResponse(
            new JwtSecurityTokenHandler().WriteToken(token),
            "Bearer",
            expiresAt,
            new StudentSessionStudent(identity.StudentId, identity.DisplayName, identity.ProgramId, identity.WorkspaceId));
    }
}
