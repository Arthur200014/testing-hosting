using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace TestingHosting.Platform.VideoConferencing;

// All values originate in a verified room + current roster, never a browser
// provider ID/url/key. The real LiveKit adapter does not provide this capability.
internal sealed record RecordingConsentActor(Guid WorkspaceId,Guid MemberId,Guid UserId,VideoParticipantRole Role);
internal sealed record RecordingConsentRoom(CallLessonScope Scope,Guid CallSessionId,int Generation,string BindingSha256,
    IReadOnlyList<RecordingConsentActor> Participants);
internal sealed record RecordingConsentView(Guid Id,Guid CallSessionId,int Generation,string State,int Revision,
    int RequiredCount,int ConsentedCount,string OwnConsent,DateTimeOffset ConsentUntil,DateTimeOffset RetainUntil,
    DateTimeOffset? RecordingUntil,bool FixtureOnly=true);
internal sealed record RecordingCommand(Guid WorkspaceId,Guid RecordingId,Guid CallSessionId,int Generation,
    string BindingSha256,string RosterSha256,Guid StartOperationId,DateTimeOffset RecordingUntil);
internal sealed record RecordingProviderReceipt(RecordingCommand Command,bool Active);

internal static class RecordingConsentProtocol
{
    internal const string PolicyVersion="recording-consent-v1";
    internal const int MaximumParticipants=32;
    internal const int MaximumWorkspaceSessions=100;
    internal const int MaximumEvents=256;
    internal static readonly TimeSpan ConsentWindow=TimeSpan.FromMinutes(10);
    internal static readonly TimeSpan RecordingWindow=TimeSpan.FromHours(2);
    internal static readonly TimeSpan AuditRetention=TimeSpan.FromDays(30);
    internal static bool Digest(string? value)=>value is {Length:64}&&value.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f');
    internal static bool ValidActor(RecordingConsentActor actor)=>actor.WorkspaceId!=Guid.Empty&&actor.MemberId!=Guid.Empty&&
        actor.UserId!=Guid.Empty&&actor.Role is VideoParticipantRole.Teacher or VideoParticipantRole.Student;
    internal static bool ValidRoom(RecordingConsentRoom room)=>room.CallSessionId!=Guid.Empty&&room.Generation>0&&Digest(room.BindingSha256)&&
        room.Participants.Count is >=2 and <=MaximumParticipants&&room.Participants.All(a=>ValidActor(a)&&a.WorkspaceId==room.Scope.WorkspaceId)&&
        room.Participants.Select(a=>a.MemberId).Distinct().Count()==room.Participants.Count&&
        room.Participants.Count(a=>a.Role==VideoParticipantRole.Teacher)==1&&
        room.Participants.Any(a=>a.Role==VideoParticipantRole.Student);
    internal static string Hash(string value)=>Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
    internal static string Roster(RecordingConsentRoom room)=>Hash(JsonSerializer.Serialize(room.Participants
        .OrderBy(a=>a.MemberId).Select(a=>new {a.MemberId,a.UserId,a.Role})));
    internal static bool Contains(RecordingConsentRoom room,RecordingConsentActor actor)=>room.Participants.Contains(actor);
}

// A production provider would have to prove: exact room/deployment, all opted
// in participants, no already-issued unconsented credentials can enter, and an
// idempotent STOP tombstone that wins a race against a delayed START. There is
// deliberately no production implementation or DI registration. Fixture tests
// may exercise this seam only without actual media, network or storage writes.
internal interface IRecordingFixtureProvider
{
    Task<RecordingProviderReceipt?> StartAsync(RecordingCommand command,CancellationToken ct);
    Task<RecordingProviderReceipt?> StopAsync(RecordingCommand command,CancellationToken ct);
}
