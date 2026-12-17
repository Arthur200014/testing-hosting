using System;
using System.IdentityModel.Tokens.Jwt;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using TestingHosting.Platform.VideoConferencing;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests.VideoConferencing;

public sealed partial class VideoProviderContractTests
{
    [Fact]
    public async Task IsolatedLiveKitBoundaryChecksRealScopeBeforeSigningAndReusesActiveCall()
    {
        using var h = CreateLiveKitBoundary();
        var request = NewRequest("livekit-boundary-authorized");
        await Assert.ThrowsAsync<CallAccessDeniedException>(() => h.Coordinator.CreateAsync(Student(), request));
        Assert.Equal(0, h.Transport.Count);

        var call = await h.Coordinator.CreateAsync(Teacher(), request);
        Assert.Equal(call, await h.Coordinator.CreateAsync(Teacher(), request));
        Assert.Equal(1, h.Transport.Count);
        Assert.Equal(h.Provider.Key, call.ProviderKey);

        var join = new JoinCallSessionRequest(call.Id, call.Generation);
        var foreign = Student() with { WorkspaceId = SouthWorkspace };
        var notAssigned = Student() with { MemberId = Guid.NewGuid() };
        await Assert.ThrowsAsync<CallSessionNotFoundException>(() => h.Coordinator.JoinAsync(foreign, join));
        await Assert.ThrowsAsync<CallAccessDeniedException>(() => h.Coordinator.JoinAsync(notAssigned, join));
        Assert.Equal(0, h.Signer.Count);
        Assert.Null(await h.Store.FindParticipantAsync(NorthWorkspace, call.Id, notAssigned.MemberId,
            call.Generation, CancellationToken.None));

        var credential = await h.Coordinator.JoinAsync(Student(), join);
        var issued = new JwtSecurityTokenHandler().ReadJwtToken(credential.Token);
        Assert.Equal($"tas:{call.Id:N}:{StudentMember:N}", issued.Subject);
        using var claims = JsonDocument.Parse(issued.Claims.Single(c => c.Type == "video").Value);
        Assert.Equal(call.ProviderRoomId, claims.RootElement.GetProperty("room").GetString());
        Assert.False(claims.RootElement.GetProperty("roomAdmin").GetBoolean());
        Assert.False(claims.RootElement.GetProperty("roomRecord").GetBoolean());
        Assert.True(credential.ExpiresAt > h.Clock.GetUtcNow());
        Assert.True(credential.ExpiresAt <= h.Clock.GetUtcNow().AddMinutes(2));
        Assert.Equal(credential.ExpiresAt, (await h.Store.FindParticipantAsync(NorthWorkspace, call.Id,
            StudentMember, call.Generation, CancellationToken.None))?.CredentialExpiresAt);
        Assert.Equal(1, h.Signer.Count);
        Assert.Equal(1, h.Transport.Count); // credential signing did not start a room or send to an HTTP peer
    }

    [Fact]
    public async Task IsolatedLiveKitBoundaryDoesNotClaimRemoteRevocationOrHardTermination()
    {
        using var h = CreateLiveKitBoundary();
        var call = await h.Coordinator.CreateAsync(Teacher(), NewRequest("livekit-boundary-capability"));
        var join = new JoinCallSessionRequest(call.Id, call.Generation);
        await h.Coordinator.JoinAsync(Student(), join);
        await Assert.ThrowsAsync<VideoProviderCapabilityException>(() => h.Coordinator.RevokeParticipantAsync(
            Teacher(), new RevokeCallParticipantRequest(call.Id, call.Generation, StudentMember)));
        await Assert.ThrowsAsync<VideoProviderCapabilityException>(() => h.Coordinator.EndAsync(
            Teacher(), new EndCallSessionRequest(call.Id, call.Generation)));
        await Assert.ThrowsAsync<VideoProviderCapabilityException>(() => h.Coordinator.StartNewGenerationAsync(
            Teacher(), new StartNewCallGenerationRequest(call.Id, call.Generation)));

        Assert.Equal(call, await h.Store.FindAsync(NorthWorkspace, call.Id, CancellationToken.None));
        Assert.False(await h.Store.IsParticipantRevokedAsync(NorthWorkspace, call.Id, StudentMember, CancellationToken.None));
        Assert.Equal(1, h.Transport.Count);
        Assert.Equal(1, h.Signer.Count);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task IsolatedLiveKitBoundaryNeverActivatesOnAmbiguousFailureOrCancellation(bool cancel)
    {
        using var h = CreateLiveKitBoundary();
        using var cancellation = new CancellationTokenSource();
        var request = NewRequest("livekit-boundary-indeterminate");
        h.Transport.Reply = (_, token) =>
        {
            if (cancel)
            {
                cancellation.Cancel();
                token.ThrowIfCancellationRequested();
            }
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.ServiceUnavailable));
        };

        if (cancel)
        {
            await Assert.ThrowsAnyAsync<OperationCanceledException>(
                () => h.Coordinator.CreateAsync(Teacher(), request, cancellation.Token));
        }
        else
        {
            await Assert.ThrowsAsync<VideoProviderUnavailableException>(() => h.Coordinator.CreateAsync(Teacher(), request));
        }

        var reserved = h.Store.FindByIdempotencyKey(NorthWorkspace, request.IdempotencyKey);
        Assert.NotNull(reserved);
        Assert.Equal(CallSessionState.Failed, reserved.State);
        Assert.Empty(reserved.ProviderRoomId);
        await Assert.ThrowsAsync<CallSessionConflictException>(() => h.Coordinator.JoinAsync(
            Teacher(), new JoinCallSessionRequest(reserved.Id, reserved.Generation)));
        await Assert.ThrowsAsync<CallSessionConflictException>(() => h.Coordinator.CreateAsync(Teacher(), request));
        Assert.Equal(1, h.Transport.Count);
        Assert.Equal(0, h.Signer.Count);
    }

    private static LiveKitBoundaryHarness CreateLiveKitBoundary()
    {
        var clock = new FixedTimeProvider(new DateTimeOffset(2026, 12, 17, 0, 0, 0, TimeSpan.Zero));
        var transport = new LiveKitBoundaryTransport();
        var provider = new LoopbackLiveKitProvider(new Uri("http://127.0.0.1:18088/"), "boundary-synthetic",
            new string('b', 32), clock, transport);
        var signer = new CountingLiveKitSigner(provider);
        var baseline = CreateHarness();
        var coordinator = new CallSessionCoordinator(provider, signer, baseline.Store, baseline.Policy, clock);
        return new LiveKitBoundaryHarness(clock, transport, provider, signer, baseline.Store, coordinator);
    }

    private sealed record LiveKitBoundaryHarness(
        TimeProvider Clock,
        LiveKitBoundaryTransport Transport,
        LoopbackLiveKitProvider Provider,
        CountingLiveKitSigner Signer,
        InMemoryCallSessionStore Store,
        CallSessionCoordinator Coordinator) : IDisposable
    {
        public void Dispose() => Provider.Dispose();
    }

    private sealed class CountingLiveKitSigner(LoopbackLiveKitProvider provider) : IScopedVideoJoinProvider
    {
        public int Count { get; private set; }

        public Task<VideoJoinCredential> CreateJoinCredentialAsync(
            CreateVideoJoinCredentialRequest request, CancellationToken cancellationToken)
        {
            Count++;
            return provider.CreateJoinCredentialAsync(request, cancellationToken);
        }
    }

    private sealed class LiveKitBoundaryTransport : HttpMessageHandler
    {
        public int Count { get; private set; }

        public Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>>? Reply { get; set; }

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Count++;
            if (Reply is { } reply)
            {
                return await reply(request, cancellationToken);
            }

            // Successful fixture reply only; no socket, real vendor, or reusable credential.
            var body = await request.Content!.ReadFromJsonAsync<JsonElement>(cancellationToken);
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new
                {
                    name = body.GetProperty("name").GetString(),
                    sid = "RM_synthetic_boundary",
                    creationTime = 1797465600
                })
            };
        }
    }
}
