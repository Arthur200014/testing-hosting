using System.Text.Json.Serialization;

namespace TestingHosting.Platform.StudentSessions;

public sealed record StudentSessionRequest(string? Workspace, string? Code, bool Persistent = false);

public sealed record StudentSessionStudent(Guid Id, string DisplayName, string ProgramId, Guid WorkspaceId);

public sealed record StudentSessionResponse(
    string AccessToken,
    string TokenType,
    DateTimeOffset ExpiresAt,
    StudentSessionStudent Student)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public bool? Sa06WorksPilot { get; init; }
}

public sealed record StudentSessionIdentity(
    Guid MembershipId,
    Guid StudentId,
    string DisplayName,
    string ProgramId,
    Guid WorkspaceId, byte[]? CodeHashSnapshot = null);
