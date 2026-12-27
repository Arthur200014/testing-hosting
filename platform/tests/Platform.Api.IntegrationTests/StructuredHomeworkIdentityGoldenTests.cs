using System.Security.Claims;
using TestingHosting.Platform.Students;
using Xunit;

namespace Platform.Api.IntegrationTests;

public sealed class StructuredHomeworkIdentityGoldenTests
{
    [Fact]
    public void Structured_work_identity_requires_real_bound_claim_shape()
    {
        var workspace=Guid.NewGuid();var member=Guid.NewGuid();var student=Guid.NewGuid();
        var legacy=new ClaimsIdentity(new[]{
            new Claim("role","student"),new Claim("workspace_id",workspace.ToString()),
            new Claim("membership_id",member.ToString()),new Claim("sub",student.ToString())
        },"synthetic");
        Assert.False(StudentCabinetReadIdentity.TryCreate(new ClaimsPrincipal(legacy),out _));
        legacy.AddClaim(new Claim("jti",Guid.NewGuid().ToString()));
        Assert.False(StudentCabinetReadIdentity.TryCreate(new ClaimsPrincipal(legacy),out _));
        legacy.AddClaim(new Claim("credential_stamp",new string('a',64)));
        Assert.True(StudentCabinetReadIdentity.TryCreate(new ClaimsPrincipal(legacy),out var bound));
        Assert.Equal(workspace,bound.WorkspaceId);
        Assert.Equal(member,bound.MembershipId);
        Assert.Equal(student,bound.StudentId);
        // This only verifies claim shape. Auth policy and transaction-local
        // session locks verify authenticity, expiry and current credential.
    }
}
