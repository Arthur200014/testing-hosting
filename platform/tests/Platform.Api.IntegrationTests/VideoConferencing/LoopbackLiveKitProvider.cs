using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IdentityModel.Tokens.Jwt;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.IdentityModel.Tokens;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.IntegrationTests.VideoConferencing;

// Isolated fixture only: never registered in Platform.Api and never used with live credentials.
// Wire contract: LiveKit v1.14.0 RoomService CreateRoom and DeleteRoom (Twirp JSON).
internal sealed class LoopbackLiveKitProvider : IVideoProvider, IScopedVideoJoinProvider, IDisposable
{
    private const string RoomPrefix = "tas-lk-";
    private const string RoomService = "/twirp/livekit.RoomService/";
    private static readonly TimeSpan JoinLifetime = TimeSpan.FromMinutes(2);
    private readonly Uri _origin;
    private readonly string _syntheticKey;
    private readonly SigningCredentials _signing;
    private readonly TimeProvider _clock;
    private readonly HttpClient _http;
    private readonly ConcurrentDictionary<string, byte> _attemptedRooms = new(StringComparer.Ordinal);
    private int _createRoomRequests;

    // Cleanup must be able to remove a room even if creation succeeded at the
    // provider but validation, transport delivery, or persistence then failed.
    internal string[] AttemptedRooms => _attemptedRooms.Keys.ToArray();
    internal int CreateRoomRequestCount => Volatile.Read(ref _createRoomRequests);

    public LoopbackLiveKitProvider(
        Uri origin,
        string syntheticKey,
        string syntheticSecret,
        TimeProvider? clock = null,
        HttpMessageHandler? testHandler = null)
    {
        ArgumentNullException.ThrowIfNull(origin);
        if (!origin.IsAbsoluteUri || origin.Scheme != Uri.UriSchemeHttp ||
            origin.Host != "127.0.0.1" || origin.IsDefaultPort || origin.Port == 0 ||
            origin.UserInfo.Length != 0 || origin.PathAndQuery != "/" || origin.Fragment.Length != 0)
        {
            throw new ArgumentException("Expected an explicit IPv4 loopback fixture origin.", nameof(origin));
        }

        if (string.IsNullOrWhiteSpace(syntheticKey) || string.IsNullOrWhiteSpace(syntheticSecret) ||
            Encoding.UTF8.GetByteCount(syntheticSecret) < 32)
        {
            throw new ArgumentException("Synthetic fixture signing material must use at least 32 bytes.");
        }

        _origin = origin;
        _syntheticKey = syntheticKey;
        _signing = new SigningCredentials(
            new SymmetricSecurityKey(Encoding.UTF8.GetBytes(syntheticSecret)), SecurityAlgorithms.HmacSha256);
        _clock = clock ?? TimeProvider.System;
        _http = new HttpClient(testHandler ?? new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            UseCookies = false,
            UseProxy = false
        })
        {
            Timeout = TimeSpan.FromSeconds(5),
            MaxResponseContentBufferSize = 64 * 1024
        };
    }

    public string Key => "livekit-loopback-fixture";

    // Raw DeleteRoom is implemented for fixture cleanup. That is not the stronger
    // policy contract that the room cannot admit an already issued credential.
    public VideoProviderCapabilities Capabilities { get; } = new(
        SupportsScopedJoinCredentials: true,
        SupportsParticipantRevocation: false,
        SupportsRoomTermination: false,
        SupportsHealthChecks: false);

    public async Task<VideoRoom> CreateRoomAsync(
        CreateVideoRoomRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (request.WorkspaceId == Guid.Empty || request.CallSessionId == Guid.Empty || request.Generation < 1 ||
            string.IsNullOrWhiteSpace(request.IdempotencyKey) || request.IdempotencyKey.Length > 128)
        {
            throw new ArgumentException("A valid fixture room operation is required.", nameof(request));
        }

        // Stable room name for the same workspace and idempotency key. A repeat
        // does not generate another name; provider-side reconciliation after a
        // room was removed is not a feature of this unwired fixture.
        var roomName = RoomPrefix + Convert.ToHexStringLower(SHA256.HashData(
            Encoding.UTF8.GetBytes($"{request.WorkspaceId:N}:{request.IdempotencyKey}")));

        _attemptedRooms.TryAdd(roomName, 0);
        Interlocked.Increment(ref _createRoomRequests);
        using var response = await PostRoomServiceAsync("CreateRoom", new { name = roomName }, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            throw new VideoProviderUnavailableException("LiveKit fixture did not create the room.");
        }

        using var result = await ReadJsonAsync(response, cancellationToken);
        var body = result.RootElement;
        if (body.ValueKind != JsonValueKind.Object || !StringEqualsProperty(body, "name", roomName) ||
            !body.TryGetProperty("sid", out var sid) || sid.ValueKind != JsonValueKind.String ||
            string.IsNullOrWhiteSpace(sid.GetString()) || !TryReadCreationTime(body, out var createdAt))
        {
            throw new VideoProviderUnavailableException("LiveKit fixture returned an invalid room.");
        }

        // LiveKit's RoomService and JWT grants both address rooms by name, not SID.
        return new VideoRoom(roomName, createdAt);
    }

    public Task<VideoJoinCredential> CreateJoinCredentialAsync(
        CreateVideoJoinCredentialRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        cancellationToken.ThrowIfCancellationRequested();
        ValidateRoomName(request.ProviderRoomId);
        if (!IsOpaqueFixtureIdentity(request.ParticipantIdentity) || request.Generation < 1 ||
            request.Role is not (VideoParticipantRole.Teacher or VideoParticipantRole.Student))
        {
            throw new ArgumentException("A valid opaque fixture participant and role are required.", nameof(request));
        }

        var now = _clock.GetUtcNow();
        var maximum = now + JoinLifetime;
        var expiresAt = DateTimeOffset.FromUnixTimeSeconds(
            (request.ExpiresAt < maximum ? request.ExpiresAt : maximum).ToUnixTimeSeconds());
        if (expiresAt <= now)
        {
            throw new InvalidJoinCredentialException();
        }

        // Neither the teacher nor pupil needs provider-control privileges in
        // the browser. Teaching-role authorization stays in the TAS server.
        var grants = new Dictionary<string, object>
        {
            ["room"] = request.ProviderRoomId,
            ["roomJoin"] = true,
            ["roomAdmin"] = false,
            ["roomCreate"] = false,
            ["roomList"] = false,
            ["roomRecord"] = false,
            ["ingressAdmin"] = false,
            ["canPublish"] = true,
            ["canSubscribe"] = true,
            ["canPublishData"] = false,
            ["canUpdateOwnMetadata"] = false,
            ["canPublishSources"] = new[] { "camera", "microphone" }
        };

        return Task.FromResult(new VideoJoinCredential(
            Sign(request.ParticipantIdentity, grants, now, expiresAt), expiresAt));
    }

    // Idempotent fixture cleanup on an unambiguously absent room. A generic 404
    // (e.g. wrong API path) is not evidence that the room ended.
    public async Task DeleteRoomForFixtureAsync(string providerRoomId, CancellationToken cancellationToken)
    {
        ValidateRoomName(providerRoomId);
        using var response = await PostRoomServiceAsync("DeleteRoom", new { room = providerRoomId }, cancellationToken);
        if (!response.IsSuccessStatusCode && response.StatusCode != HttpStatusCode.NotFound)
        {
            throw new VideoProviderUnavailableException("LiveKit fixture did not confirm room deletion.");
        }

        using var result = await ReadJsonAsync(response, cancellationToken);
        var body = result.RootElement;
        if (body.ValueKind == JsonValueKind.Object &&
            (response.StatusCode == HttpStatusCode.OK && !body.EnumerateObject().MoveNext() ||
             response.StatusCode == HttpStatusCode.NotFound && StringEqualsProperty(body, "code", "not_found")))
        {
            return;
        }

        throw new VideoProviderUnavailableException("LiveKit fixture did not confirm room deletion.");
    }

    private async Task<HttpResponseMessage> PostRoomServiceAsync<T>(
        string method,
        T payload,
        CancellationToken cancellationToken)
    {
        var now = _clock.GetUtcNow();
        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(_origin, RoomService + method))
        {
            Content = JsonContent.Create(payload)
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Sign(
            "tas-isolated-control",
            new Dictionary<string, object> { ["roomCreate"] = true },
            now,
            now + TimeSpan.FromSeconds(30)));

        try
        {
            return await _http.SendAsync(request, cancellationToken);
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            throw new VideoProviderUnavailableException("LiveKit fixture request timed out.");
        }
        catch (HttpRequestException)
        {
            // An untrusted response, proxy, or handler could echo a bearer or
            // transport detail. Never include the raw exception or HTTP body.
            throw new VideoProviderUnavailableException("LiveKit fixture request failed.");
        }
    }

    private string Sign(
        string subject, Dictionary<string, object> grants, DateTimeOffset notBefore, DateTimeOffset expiresAt)
    {
        var payload = new JwtPayload
        {
            ["iss"] = _syntheticKey,
            ["sub"] = subject,
            ["nbf"] = notBefore.ToUnixTimeSeconds(),
            ["exp"] = expiresAt.ToUnixTimeSeconds(),
            ["video"] = grants
        };
        return new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(new JwtHeader(_signing), payload));
    }

    private static bool StringEqualsProperty(JsonElement obj, string property, string expected) =>
        obj.TryGetProperty(property, out var value) && value.ValueKind == JsonValueKind.String &&
        string.Equals(value.GetString(), expected, StringComparison.Ordinal);

    private static bool TryReadCreationTime(JsonElement obj, out DateTimeOffset result)
    {
        result = default;
        if (!obj.TryGetProperty("creationTime", out var value) &&
            !obj.TryGetProperty("creation_time", out value))
        {
            return false;
        }

        long seconds;
        if (!(value.ValueKind == JsonValueKind.Number && value.TryGetInt64(out seconds) ||
              value.ValueKind == JsonValueKind.String && long.TryParse(
                  value.GetString(), NumberStyles.None, CultureInfo.InvariantCulture, out seconds)))
        {
            return false;
        }
        if (seconds <= 0 || seconds > DateTimeOffset.MaxValue.ToUnixTimeSeconds())
        {
            return false;
        }
        result = DateTimeOffset.FromUnixTimeSeconds(seconds);
        return true;
    }

    private static async Task<JsonDocument> ReadJsonAsync(
        HttpResponseMessage response, CancellationToken cancellationToken)
    {
        try
        {
            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            return await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
        }
        catch (JsonException)
        {
            throw new VideoProviderUnavailableException("LiveKit fixture returned invalid JSON.");
        }
    }

    private static void ValidateRoomName(string roomName)
    {
        if (roomName is null || roomName.Length != RoomPrefix.Length + 64 ||
            !roomName.StartsWith(RoomPrefix, StringComparison.Ordinal) ||
            !IsLowerHex(roomName.AsSpan(RoomPrefix.Length)))
        {
            throw new ArgumentException("Expected a fixture room name.", nameof(roomName));
        }
    }

    private static bool IsOpaqueFixtureIdentity(string identity) =>
        identity is not null && identity.Length == 69 && identity.StartsWith("tas:", StringComparison.Ordinal) &&
        identity[36] == ':' && IsLowerHex(identity.AsSpan(4, 32)) && IsLowerHex(identity.AsSpan(37, 32));

    private static bool IsLowerHex(ReadOnlySpan<char> value)
    {
        foreach (var character in value)
        {
            if (character is not (>= '0' and <= '9' or >= 'a' and <= 'f'))
            {
                return false;
            }
        }
        return true;
    }

    public void Dispose() => _http.Dispose();
}
