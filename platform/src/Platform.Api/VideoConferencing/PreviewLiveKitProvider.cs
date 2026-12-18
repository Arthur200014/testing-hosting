using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.IdentityModel.Tokens;

namespace TestingHosting.Platform.VideoConferencing;

// Distinct from the loopback test signer. A privileged HTTP origin and the WSS
// client origin both derive from one fixed TLS host supplied by the operator.
internal sealed class PreviewLiveKitProvider : IVideoProvider, IScopedVideoJoinProvider, IObservedVideoRoomProvider, IDisposable
{
    private const string RoomPrefix = "tas-live-preview-";
    private const string ReadinessProbeRoom = "tas-live-preview-readiness-v1";
    private readonly string _apiKey;
    private readonly SigningCredentials _signing;
    private readonly TimeProvider _clock;
    private readonly HttpClient _http;
    private readonly Uri _management;
    private readonly string? _observedBinding;

    internal PreviewLiveKitProvider(VideoPreviewOptions options, TimeProvider clock,
        HttpMessageHandler? testTransport = null, Guid? providerDeploymentId = null)
    {
        if (!VideoPreviewOptions.IsCanonicalHost(options.Host)) throw new ArgumentException("Invalid preview host.");
        if (providerDeploymentId == Guid.Empty) throw new ArgumentException("A provider deployment identity cannot be empty.");
        // A new deployment (even at the same origin) must use a new ID. The default
        // runtime constructor does not opt in and cannot close observed rooms.
        _observedBinding = providerDeploymentId is Guid deployment
            ? "livekit-observed-v1:" + Hash($"{options.Host}:{deployment:N}") : null;
        _apiKey = options.ApiKey;
        _clock = clock;
        _signing = new(new SymmetricSecurityKey(Encoding.ASCII.GetBytes(options.ApiSecret)), SecurityAlgorithms.HmacSha256);
        _management = new Uri($"https://{options.Host}/twirp/livekit.RoomService/");
        ClientOrigin = new Uri($"wss://{options.Host}/");
        _http = new HttpClient(testTransport ?? new SocketsHttpHandler
        {
            AllowAutoRedirect = false, UseProxy = false, UseCookies = false,
            PooledConnectionLifetime = TimeSpan.FromMinutes(2)
        })
        {
            Timeout = TimeSpan.FromSeconds(4), MaxResponseContentBufferSize = 64 * 1024
        };
    }

    public string Key => _observedBinding ?? "livekit-staging-v1";
    public bool HasDurableBinding => _observedBinding is not null;
    public Uri ClientOrigin { get; }
    public VideoProviderCapabilities Capabilities { get; } = new(true, false, false, false);

    public string PlanRoom(CreateVideoRoomRequest request)
    {
        if (request.WorkspaceId == Guid.Empty || request.CallSessionId == Guid.Empty || request.Generation != 1 ||
            string.IsNullOrWhiteSpace(request.IdempotencyKey) || request.IdempotencyKey.Length > 128)
            throw new ArgumentException("Invalid preview room operation.");
        var seed = $"{request.WorkspaceId:N}:{request.IdempotencyKey}";
        return RoomPrefix + Hash(HasDurableBinding ? $"{seed}:{_observedBinding}" : seed);
    }

    public async Task<VideoRoom> CreateRoomAsync(CreateVideoRoomRequest request, CancellationToken ct)
    {
        var name = PlanRoom(request);
        var metadata = HasDurableBinding ? RoomMarker(name) : null;
        object payload = metadata is null
            ? new { name, emptyTimeout = 900, departureTimeout = 300 }
            : new { name, emptyTimeout = 900, departureTimeout = 300, metadata };
        var body = await RoomServiceAsync("CreateRoom", payload, "roomCreate", ct);
        if (!HasName(body, name) || (metadata is not null && !HasMetadata(body, metadata))) throw Unavailable();
        return new VideoRoom(name, _clock.GetUtcNow());
    }

    public Task<bool> ObserveOwnedRoomAsync(string roomId, CancellationToken ct)
    {
        RequireBoundRoom(roomId);
        return FindExactRoomAsync(roomId, ct, RoomMarker(roomId));
    }

    public async Task<bool> TryDeleteOwnedRoomAndObserveAbsenceAsync(string roomId, CancellationToken ct)
    {
        RequireBoundRoom(roomId);
        // An already absent room needs no destructive operation. A present room
        // must carry our marker. This read is not an atomic condition on LiveKit's
        // name-only DeleteRoom; use only in an exclusive deployment/name namespace.
        // The caller must be the sole dispatcher for this reservation.
        if (!await ObserveOwnedRoomAsync(roomId, ct)) return true;
        var receipt = await RoomServiceAsync("DeleteRoom", new { room = roomId }, "roomCreate", ct, acceptTypedMissing: true);
        if (!receipt.TryGetProperty("code", out _) && receipt.EnumerateObject().MoveNext()) throw Unavailable();
        // A success or typed missing receipt alone is not proof of final absence.
        return !await ObserveOwnedRoomAsync(roomId, ct);
    }

    public async Task<VideoJoinCredential> CreateJoinCredentialAsync(CreateVideoJoinCredentialRequest request, CancellationToken ct)
    {
        if (!ValidRoom(request.ProviderRoomId) || request.Generation != 1 ||
            request.Role is not (VideoParticipantRole.Teacher or VideoParticipantRole.Student) ||
            request.ParticipantIdentity.Length is < 8 or > 128 ||
            !request.ParticipantIdentity.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_' or ':'))
            throw new InvalidJoinCredentialException();
        if (!await HasRoomAsync(request.ProviderRoomId, ct)) throw Unavailable();

        var now = _clock.GetUtcNow();
        var cap = now.AddSeconds(90);
        var expiry = DateTimeOffset.FromUnixTimeSeconds(
            (request.ExpiresAt < cap ? request.ExpiresAt : cap).ToUnixTimeSeconds());
        if (expiry <= now) throw new InvalidJoinCredentialException();
        var grants = new Dictionary<string, object>
        {
            ["room"] = request.ProviderRoomId, ["roomJoin"] = true,
            ["roomAdmin"] = false, ["roomCreate"] = false, ["roomList"] = false, ["roomRecord"] = false,
            ["ingressAdmin"] = false, ["canPublish"] = true, ["canSubscribe"] = true, ["canPublishData"] = false,
            ["canUpdateOwnMetadata"] = false, ["canPublishSources"] = new[] { "camera", "microphone" }
        };
        return new VideoJoinCredential(Sign(request.ParticipantIdentity, grants, now, expiry), expiry);
    }

    internal async Task<bool> IsReadyAsync(CancellationToken ct) => !await FindExactRoomAsync(ReadinessProbeRoom, ct);

    internal Task<bool> HasRoomAsync(string room, CancellationToken ct) =>
        ValidRoom(room) ? FindExactRoomAsync(room, ct, HasDurableBinding ? RoomMarker(room) : null) : Task.FromResult(false);

    private async Task<bool> FindExactRoomAsync(string room, CancellationToken ct, string? expectedMetadata = null)
    {
        var body = await RoomServiceAsync("ListRooms", new { names = new[] { room } }, "roomList", ct);
        // An empty proto3 repeated field can be omitted by the official Twirp encoder.
        if (!body.TryGetProperty("rooms", out var rooms))
            return !body.EnumerateObject().MoveNext() ? false : throw Unavailable();
        if (rooms.ValueKind != JsonValueKind.Array || rooms.GetArrayLength() > 1) throw Unavailable();
        if (rooms.GetArrayLength() == 0) return false;
        return HasName(rooms[0], room) && (expectedMetadata is null || HasMetadata(rooms[0], expectedMetadata))
            ? true : throw Unavailable();
    }

    private async Task<JsonElement> RoomServiceAsync(string method, object body, string permission, CancellationToken ct,
        bool acceptTypedMissing = false)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(_management, method));
        request.Content = JsonContent.Create(body);
        var now = _clock.GetUtcNow();
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Sign("tas-preview-control",
            new Dictionary<string, object> { [permission] = true }, now, now.AddSeconds(30)));
        try
        {
            using var response = await _http.SendAsync(request, ct);
            var missing = acceptTypedMissing && response.StatusCode == HttpStatusCode.NotFound;
            if ((response.StatusCode != HttpStatusCode.OK && !missing) ||
                response.Content.Headers.ContentType?.MediaType != "application/json") throw Unavailable();
            using var json = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(ct));
            var root = json.RootElement;
            if (root.ValueKind != JsonValueKind.Object) throw Unavailable();
            var hasCode = root.TryGetProperty("code", out var code);
            if (missing ? !hasCode || code.ValueKind != JsonValueKind.String || code.GetString() != "not_found" : hasCode)
                throw Unavailable();
            return root.Clone();
        }
        catch (Exception e) when (e is HttpRequestException or JsonException ||
            (e is OperationCanceledException && !ct.IsCancellationRequested))
        {
            throw Unavailable();
        }
    }

    private string Sign(string subject, Dictionary<string, object> grants, DateTimeOffset issue, DateTimeOffset expiry) =>
        new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(new JwtHeader(_signing), new JwtPayload
        {
            ["iss"] = _apiKey, ["sub"] = subject, ["nbf"] = issue.ToUnixTimeSeconds(),
            ["exp"] = expiry.ToUnixTimeSeconds(), ["video"] = grants
        }));

    private static bool HasName(JsonElement obj, string name) =>
        obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty("name", out var n) && n.ValueKind == JsonValueKind.String &&
        n.GetString() == name && obj.TryGetProperty("sid", out var sid) && sid.ValueKind == JsonValueKind.String &&
        !string.IsNullOrWhiteSpace(sid.GetString());

    private void RequireBoundRoom(string roomId)
    {
        if (!HasDurableBinding || !ValidRoom(roomId))
            throw new VideoProviderCapabilityException("A bound provider room is required for observed operations.");
    }

    private string RoomMarker(string room) => "tas-observed:" + Hash($"{_observedBinding}:{room}");
    private static string Hash(string value) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
    private static bool HasMetadata(JsonElement data, string expected) =>
        data.TryGetProperty("metadata", out var metadata) && metadata.ValueKind == JsonValueKind.String &&
        metadata.GetString() == expected;

    private static bool ValidRoom(string s) => s.Length == RoomPrefix.Length + 64 &&
        s.StartsWith(RoomPrefix, StringComparison.Ordinal) && s.Skip(RoomPrefix.Length).All(Uri.IsHexDigit);
    private static VideoProviderUnavailableException Unavailable() => new("Video preview unavailable.");
    public void Dispose() => _http.Dispose();
}
