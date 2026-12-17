using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.IdentityModel.Tokens;
using TestingHosting.Platform.VideoConferencing;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests.VideoConferencing;

public sealed class LoopbackLiveKitProviderTests
{
    private static readonly Uri Origin = new("http://127.0.0.1:17880/");
    private const string Key = "isolated-fixture-key";
    private const string Secret = "nonproduction-synthetic-fixture-key-material";
    private const string Participant = "tas:10000000000040008000000000000001:20000000000040008000000000000001";
    private static readonly DateTimeOffset Now = DateTimeOffset.FromUnixTimeSeconds(1_800_000_000);
    private static readonly Guid WorkspaceId = Guid.Parse("10000000-0000-4000-8000-000000000001");
    private static readonly Guid CallId = Guid.Parse("30000000-0000-4000-8000-000000000001");

    [Fact]
    public async Task CreateUsesStableRoomNameAndServerOnlyManagementGrant()
    {
        var requests = new List<string>();
        var fake = new Handler(async request =>
        {
            using var requestBody = JsonDocument.Parse(await request.Content!.ReadAsStringAsync());
            var name = requestBody.RootElement.GetProperty("name").GetString()!;
            requests.Add(name);
            Assert.Equal(HttpMethod.Post, request.Method);
            Assert.Equal("/twirp/livekit.RoomService/CreateRoom", request.RequestUri!.AbsolutePath);
            Assert.Equal("application/json", request.Content.Headers.ContentType!.MediaType);
            Assert.Equal("Bearer", request.Headers.Authorization!.Scheme);
            using var claims = ValidatedPayload(request.Headers.Authorization.Parameter!);
            var grant = claims.RootElement.GetProperty("video");
            Assert.True(grant.GetProperty("roomCreate").GetBoolean());
            Assert.False(grant.TryGetProperty("roomJoin", out _));
            Assert.Equal(Now.AddSeconds(30).ToUnixTimeSeconds(), claims.RootElement.GetProperty("exp").GetInt64());
            Assert.False(requestBody.RootElement.TryGetProperty("egress", out _));
            return Json(HttpStatusCode.OK, JsonSerializer.Serialize(new
            {
                name, sid = "RM_synthetic", creationTime = Now.ToUnixTimeSeconds().ToString()
            }));
        });

        using var provider = NewProvider(fake);
        var operation = new CreateVideoRoomRequest(CallId, WorkspaceId, 1, "same-opaque-key");
        var first = await provider.CreateRoomAsync(operation, CancellationToken.None);
        var retry = await provider.CreateRoomAsync(operation, CancellationToken.None);
        var differentWorkspace = await provider.CreateRoomAsync(
            operation with { WorkspaceId = Guid.NewGuid() }, CancellationToken.None);

        Assert.Equal(first, retry);
        Assert.Equal(Now, first.CreatedAt);
        Assert.Equal(requests[0], requests[1]);
        Assert.NotEqual(requests[0], requests[2]);
        Assert.Equal(differentWorkspace.ProviderRoomId, requests[2]);
    }

    [Theory]
    [InlineData(VideoParticipantRole.Teacher, 30, 30)]
    [InlineData(VideoParticipantRole.Student, 600, 120)]
    public async Task JoinUsesSignedRoomAndOnlyBrowserMediaGrants(
        VideoParticipantRole role, int requestedSeconds, int issuedSeconds)
    {
        using var provider = NewProvider(new Handler(_ => throw new InvalidOperationException("No HTTP for signing.")));
        var roomName = "tas-lk-" + new string('a', 64);
        var credential = await provider.CreateJoinCredentialAsync(
            new CreateVideoJoinCredentialRequest(roomName, Participant, role, 1, Now.AddSeconds(requestedSeconds)),
            CancellationToken.None);

        using var claims = ValidatedPayload(credential.Token);
        var payload = claims.RootElement;
        var grant = payload.GetProperty("video");
        Assert.Equal(roomName, grant.GetProperty("room").GetString());
        Assert.Equal(Participant, payload.GetProperty("sub").GetString());
        Assert.Equal(Now.ToUnixTimeSeconds(), payload.GetProperty("nbf").GetInt64());
        Assert.Equal(Now.AddSeconds(issuedSeconds), credential.ExpiresAt);
        Assert.Equal(credential.ExpiresAt.ToUnixTimeSeconds(), payload.GetProperty("exp").GetInt64());
        Assert.True(grant.GetProperty("roomJoin").GetBoolean());
        Assert.True(grant.GetProperty("canPublish").GetBoolean());
        Assert.True(grant.GetProperty("canSubscribe").GetBoolean());
        Assert.Equal(new[] { "camera", "microphone" },
            grant.GetProperty("canPublishSources").EnumerateArray().Select(e => e.GetString()).ToArray());
        foreach (var denied in new[] { "roomCreate", "roomList", "roomAdmin", "roomRecord", "ingressAdmin",
                     "canPublishData", "canUpdateOwnMetadata" })
        {
            Assert.False(grant.GetProperty(denied).GetBoolean());
        }
        Assert.False(credential.ToString().Contains(credential.Token, StringComparison.Ordinal));
        Assert.False(provider.Capabilities.SupportsParticipantRevocation);
        Assert.False(provider.Capabilities.SupportsRoomTermination);
    }

    [Fact]
    public async Task DeleteIsExplicitAndTreatsOnlyTwirpNotFoundAsAlreadyAbsent()
    {
        var count = 0;
        var roomName = "tas-lk-" + new string('a', 64);
        using var provider = NewProvider(new Handler(async request =>
        {
            count++;
            Assert.Equal(HttpMethod.Post, request.Method);
            Assert.Equal("/twirp/livekit.RoomService/DeleteRoom", request.RequestUri!.AbsolutePath);
            using var body = JsonDocument.Parse(await request.Content!.ReadAsStringAsync());
            Assert.Equal(roomName, body.RootElement.GetProperty("room").GetString());
            using var claims = ValidatedPayload(request.Headers.Authorization!.Parameter!);
            Assert.True(claims.RootElement.GetProperty("video").GetProperty("roomCreate").GetBoolean());
            return count switch
            {
                1 => Json(HttpStatusCode.OK, "{}"),
                2 => Json(HttpStatusCode.NotFound, """{"code":"not_found","msg":"room not found"}"""),
                _ => Json(HttpStatusCode.NotFound, """{"code":"bad_route"}""")
            };
        }));
        await provider.DeleteRoomForFixtureAsync(roomName, CancellationToken.None);
        await provider.DeleteRoomForFixtureAsync(roomName, CancellationToken.None);
        await Assert.ThrowsAsync<VideoProviderUnavailableException>(
            () => provider.DeleteRoomForFixtureAsync(roomName, CancellationToken.None));
        Assert.Equal(3, count);
    }

    [Fact]
    public async Task FailureDoesNotEchoProviderBodyOrTransportException()
    {
        const string UntrustedBody = "opaque-provider-response-body";
        const string UntrustedException = "opaque-provider-transport-detail";
        var operation = new CreateVideoRoomRequest(CallId, WorkspaceId, 1, "key");
        using var refused = NewProvider(new Handler(
            _ => Task.FromResult(Json(HttpStatusCode.BadGateway, UntrustedBody))));
        var failed = await Assert.ThrowsAsync<VideoProviderUnavailableException>(
            () => refused.CreateRoomAsync(operation, CancellationToken.None));
        Assert.False(failed.ToString().Contains(UntrustedBody, StringComparison.Ordinal));

        using var offline = NewProvider(new Handler(_ => throw new HttpRequestException(UntrustedException)));
        failed = await Assert.ThrowsAsync<VideoProviderUnavailableException>(
            () => offline.CreateRoomAsync(operation, CancellationToken.None));
        Assert.False(failed.ToString().Contains(UntrustedException, StringComparison.Ordinal));
        Assert.Null(failed.InnerException);
    }

    [Theory]
    [InlineData("""{"name":"other","sid":"RM_synthetic","creation_time":"1800000000"}""")]
    [InlineData("""not-json""")]
    public async Task CreateRejectsWrongOrMalformedProviderReply(string reply)
    {
        using var provider = NewProvider(new Handler(_ => Task.FromResult(Json(HttpStatusCode.OK, reply))));
        await Assert.ThrowsAsync<VideoProviderUnavailableException>(() => provider.CreateRoomAsync(
            new CreateVideoRoomRequest(CallId, WorkspaceId, 1, "key"), CancellationToken.None));
    }

    [Theory]
    [InlineData("https://example.invalid:17880/")]
    [InlineData("http://localhost:17880/")]
    [InlineData("http://127.0.0.1:0/")]
    [InlineData("http://127.0.0.1:17880/other")]
    [InlineData("http://127.0.0.1:17880/?other")]
    public void RefusesNonFixtureOrigins(string origin)
    {
        Assert.Throws<ArgumentException>(() => new LoopbackLiveKitProvider(new Uri(origin), Key, Secret));
    }

    [Fact]
    public async Task JoinRejectsExpiredCredentialRequestWithoutSendingAnything()
    {
        using var provider = NewProvider(new Handler(_ => throw new InvalidOperationException("Must not send.")));
        var request = new CreateVideoJoinCredentialRequest("tas-lk-" + new string('a', 64),
            Participant, VideoParticipantRole.Student, 1, Now);
        await Assert.ThrowsAsync<InvalidJoinCredentialException>(
            () => provider.CreateJoinCredentialAsync(request, CancellationToken.None));
    }

    private static LoopbackLiveKitProvider NewProvider(Handler handler) =>
        new(Origin, Key, Secret, new FixedClock(), handler);

    private static HttpResponseMessage Json(HttpStatusCode status, string body) =>
        new(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };

    private static JsonDocument ValidatedPayload(string jwt)
    {
        var parts = jwt.Split('.');
        Assert.Equal(3, parts.Length);
        using var header = JsonDocument.Parse(Base64UrlEncoder.DecodeBytes(parts[0]));
        Assert.Equal("HS256", header.RootElement.GetProperty("alg").GetString());
        var expected = HMACSHA256.HashData(Encoding.UTF8.GetBytes(Secret),
            Encoding.ASCII.GetBytes(parts[0] + "." + parts[1]));
        Assert.True(CryptographicOperations.FixedTimeEquals(expected, Base64UrlEncoder.DecodeBytes(parts[2])));
        var payload = JsonDocument.Parse(Base64UrlEncoder.DecodeBytes(parts[1]));
        Assert.Equal(Key, payload.RootElement.GetProperty("iss").GetString());
        return payload;
    }

    private sealed class FixedClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class Handler(Func<HttpRequestMessage, Task<HttpResponseMessage>> send) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request, CancellationToken cancellationToken) => send(request);
    }
}
