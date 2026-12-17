using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Npgsql;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Sa08CallHttpFact]
    public async Task VideoPreviewScopesRealBearerSessionsAndDurableDiscoveryBeforeGrant()
    {
        var connection = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING"));
        Assert.Equal("127.0.0.1", connection.Host);
        Assert.StartsWith("tas_sa08_disposable", connection.Database, StringComparison.Ordinal);
        Assert.Equal(connection.ConnectionString,
            new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TAS_SA08_ISOLATED_POSTGRES")).ConnectionString);

        await ResetAsync(factory);
        var allowed = new HashSet<Guid>();
        await using var source = NpgsqlDataSource.Create(connection.ConnectionString);
        Assert.True(await PostgresCallSessionStore.IsPreviewReadyAsync(source, CancellationToken.None));
        var wire = new PreviewWire();
        using var provider = new PreviewLiveKitProvider(new VideoPreviewOptions
        {
            Workspaces = allowed, Host = "media.tests.invalid", ApiKey = "synthetic-preview-only",
            ApiSecret = new string('x', 32), StoreConnectionString = ""
        }, TimeProvider.System, wire);
        var lane = new PreviewLane(allowed, source, provider);
        using var staged = factory.WithWebHostBuilder(host => host.ConfigureServices(
            services => services.AddSingleton<ILessonVideoPreviewLane>(lane)));

        using var owner = staged.CreateClient();
        using var pupil = staged.CreateClient();
        using var outsider = staged.CreateClient();
        using var foreign = staged.CreateClient();
        using var anonymous = staged.CreateClient();
        using var off = factory.CreateClient();
        Assert.Null(factory.Services.GetService<ILessonVideoPreviewLane>());
        var (north, _) = await QuickTeacher(owner, "preview-north");
        var (south, _) = await QuickTeacher(foreign, "preview-south");
        allowed.Add(north); allowed.Add(south); // Cross-workspace rejects even between two allowlisted workspaces.
        off.DefaultRequestHeaders.Authorization = owner.DefaultRequestHeaders.Authorization;
        using var group = await owner.PostAsJsonAsync("/api/v1/teacher/groups",
            new TeacherCreateGroupRequest(Guid.NewGuid(), "Video preview synthetic class", Capacity: 4, AutoApproveInvites: true));
        Assert.Equal(HttpStatusCode.Created, group.StatusCode);
        var classId = (await group.Content.ReadFromJsonAsync<TeacherGroupClassView>())!.Id;
        var invite = await QuickIssue(owner, $"/api/v1/teacher/groups/{classId}/invitation");
        async Task<Guid> Register(HttpClient client, string label)
        {
            using var joined = await client.PostAsJsonAsync(Quick + "register",
                new StudentSignupRequest(invite, label, label, Password, true));
            Assert.Equal(HttpStatusCode.OK, joined.StatusCode);
            using var signed = await client.PostAsJsonAsync(LoginPath, new StudentLoginRequest(label, Password, true));
            Assert.Equal(HttpStatusCode.OK, signed.StatusCode);
            var login = (await signed.Content.ReadFromJsonAsync<StudentSessionResponse>())!;
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", login.AccessToken);
            return Guid.Parse(new JwtSecurityTokenHandler().ReadJwtToken(login.AccessToken).Claims.Single(c => c.Type == "membership_id").Value);
        }

        var member = await Register(pupil, "preview-pupil");
        await Register(outsider, "preview-outsider");
        await SeedHistoryAsync(factory, north, [member]);
        Guid lessonId;
        var secondId = Guid.NewGuid();
        await using (var dbScope = factory.Services.CreateAsyncScope())
        {
            var db = dbScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var lesson = await db.Lessons.SingleAsync(l => l.WorkspaceId == north);
            lessonId = lesson.Id;
            lesson.GroupClassId = classId;
            var second = new Lesson
            {
                Id = secondId, WorkspaceId = north, LegacyLessonId = "synthetic-second-preview",
                GroupClassId = classId, LessonAt = lesson.LessonAt.AddDays(1), CreatedAt = lesson.CreatedAt
            };
            var firstPupil = await db.LessonParticipants.SingleAsync(p => p.LessonId == lessonId);
            second.Participants.Add(new LessonParticipant
            {
                Id = Guid.NewGuid(), LessonId = secondId, WorkspaceId = north, MembershipId = member,
                StudentId = firstPupil.StudentId, ProgramId = firstPupil.ProgramId, DurationMinutes = 60, AttendanceStatus = "Present",
                CreatedAt = lesson.CreatedAt
            });
            db.Lessons.Add(second);
            await db.SaveChangesAsync();
        }

        var teacherPath = $"/api/v1/teacher/lessons/{lessonId}/video-call";
        var studentPath = $"/api/v1/student/lessons/{lessonId}/video-call";
        async Task<JsonElement> Discovery(HttpClient client, string path)
        {
            using var signaled = await client.GetAsync(path);
            Assert.Equal(HttpStatusCode.OK, signaled.StatusCode);
            Assert.True(signaled.Headers.CacheControl?.NoStore);
            return await signaled.Content.ReadFromJsonAsync<JsonElement>();
        }
        Assert.False((await Discovery(off, teacherPath)).GetProperty("available").GetBoolean());
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await off.PostAsync(teacherPath, null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync(teacherPath)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await pupil.PostAsync(teacherPath, null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await outsider.GetAsync(studentPath)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await foreign.GetAsync(teacherPath)).StatusCode);
        Assert.Equal(0, wire.Calls);
        lane.StorageEnabled = false;
        Assert.False((await Discovery(owner, teacherPath)).GetProperty("available").GetBoolean());
        Assert.Equal(0, wire.Calls);
        lane.StorageEnabled = true;
        wire.ProviderReady = false;
        Assert.False((await Discovery(owner, teacherPath)).GetProperty("available").GetBoolean());
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await owner.PostAsync(teacherPath, null)).StatusCode);
        Assert.Equal(0, wire.Creates);
        wire.ProviderReady = true;
        Assert.True((await Discovery(owner, teacherPath)).GetProperty("canStart").GetBoolean());
        Assert.False((await Discovery(pupil, studentPath)).GetProperty("canStart").GetBoolean());

        using var started = await owner.PostAsync(teacherPath, null);
        Assert.Equal(HttpStatusCode.OK, started.StatusCode);
        var state = await started.Content.ReadFromJsonAsync<JsonElement>();
        var id = state.GetProperty("id").GetGuid();
        Assert.Equal(1, state.GetProperty("generation").GetInt32());
        Assert.Equal(2, state.EnumerateObject().Count());
        using var repeated = await owner.PostAsync(teacherPath, null);
        Assert.Equal(id, (await repeated.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid());
        Assert.Equal(1, wire.Creates);
        var pupilState = await Discovery(pupil, studentPath);
        Assert.Equal(id, pupilState.GetProperty("session").GetProperty("id").GetGuid());
        Assert.Equal(3, pupilState.EnumerateObject().Count());
        var forJoin = new { sessionId = id, expectedGeneration = 1 };
        Assert.Equal(HttpStatusCode.NotFound, (await pupil.PostAsJsonAsync(
            $"/api/v1/student/lessons/{secondId}/video-call/join", forJoin)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await pupil.PostAsJsonAsync(studentPath + "/join",
            new { sessionId = id, expectedGeneration = 2 })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await pupil.PostAsJsonAsync(studentPath + "/join",
            new { sessionId = Guid.NewGuid(), expectedGeneration = 1 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await pupil.PostAsJsonAsync(studentPath + "/join",
            new { forJoin.sessionId, forJoin.expectedGeneration, provider = "fake" })).StatusCode);

        var subjects = new HashSet<string>();
        foreach (var (actor, path) in new[] { (owner, teacherPath), (pupil, studentPath) })
        {
            using var joined = await actor.PostAsJsonAsync(path + "/join", forJoin);
            Assert.Equal(HttpStatusCode.OK, joined.StatusCode);
            Assert.True(joined.Headers.CacheControl?.Private);
            Assert.True(joined.Headers.CacheControl?.NoStore);
            var grant = await joined.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal("wss://media.tests.invalid/", grant.GetProperty("url").GetString());
            Assert.Equal(3, grant.EnumerateObject().Count());
            var token = new JwtSecurityTokenHandler().ReadJwtToken(grant.GetProperty("token").GetString());
            Assert.True(subjects.Add(token.Subject));
            Assert.InRange(token.ValidTo - DateTime.UtcNow, TimeSpan.Zero, TimeSpan.FromSeconds(90));
            using var video = JsonDocument.Parse(token.Claims.Single(c => c.Type == "video").Value);
            Assert.True(video.RootElement.GetProperty("roomJoin").GetBoolean());
            Assert.False(video.RootElement.GetProperty("roomAdmin").GetBoolean());
            Assert.False(video.RootElement.GetProperty("roomCreate").GetBoolean());
            Assert.False(video.RootElement.GetProperty("canPublishData").GetBoolean());
            Assert.Equal(wire.Room, video.RootElement.GetProperty("room").GetString());
        }

        allowed.Remove(north);
        var callsBeforeRemoval = wire.Calls;
        Assert.False((await Discovery(pupil, studentPath)).GetProperty("available").GetBoolean());
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await pupil.PostAsJsonAsync(studentPath + "/join", forJoin)).StatusCode);
        Assert.Equal(callsBeforeRemoval, wire.Calls);
        allowed.Add(north);

        wire.Room = null;
        Assert.False((await Discovery(pupil, studentPath)).GetProperty("available").GetBoolean());
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await pupil.PostAsJsonAsync(studentPath + "/join", forJoin)).StatusCode);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await owner.PostAsync(teacherPath, null)).StatusCode);
        Assert.Equal(1, wire.Creates); // An expired provider room is not recreated under the old credential.
        await using (var dbScope = factory.Services.CreateAsyncScope())
        {
            var db = dbScope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var lesson = await db.Lessons.SingleAsync(l => l.Id == lessonId);
            lesson.CompletedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
        }
        Assert.Equal(HttpStatusCode.NotFound, (await owner.GetAsync(teacherPath)).StatusCode);
    }

    [Fact]
    public void VideoPreviewConfigurationRequiresStagingExplicitAttestationAndTrustedTls()
    {
        const string prefix = "VideoCallPreview:";
        var sample = new Dictionary<string, string?>
        {
            [prefix + "Enabled"] = "true",
            [prefix + "StagingMediaVerified"] = "true",
            [prefix + "WorkspaceAllowlist"] = Guid.NewGuid().ToString("D"),
            [prefix + "LiveKitHost"] = "media.tests.invalid",
            [prefix + "LiveKitApiKey"] = "synthetic-preview-key",
            [prefix + "LiveKitApiSecret"] = new string('x', 32),
            [prefix + "StoreConnectionString"] = "Host=db.tests.invalid;Database=preview;Username=tester;Password=synthetic;Ssl Mode=VerifyFull"
        };
        var staging = new PreviewTestEnvironment { EnvironmentName = "Staging" };
        VideoPreviewOptions? Read(IHostEnvironment env, Dictionary<string, string?> settings) =>
            VideoPreviewOptions.TryRead(env, new ConfigurationBuilder().AddInMemoryCollection(settings).Build());

        Assert.Null(Read(new PreviewTestEnvironment { EnvironmentName = "Production" }, sample));
        Assert.Null(Read(staging, new(sample) { [prefix + "Enabled"] = "false" }));
        Assert.Null(Read(staging, new(sample) { [prefix + "StagingMediaVerified"] = null }));
        Assert.Null(Read(staging, new(sample) { [prefix + "WorkspaceAllowlist"] = "*" }));
        Assert.Null(Read(staging, new(sample) { [prefix + "LiveKitHost"] = "http://127.0.0.1:7880/" }));
        Assert.Null(Read(staging, new(sample) { [prefix + "LiveKitHost"] = "media.tests.invalid/path" }));
        Assert.Null(Read(staging, new(sample) { [prefix + "StoreConnectionString"] =
            sample[prefix + "StoreConnectionString"]!.Replace("VerifyFull", "Prefer", StringComparison.Ordinal) }));
        var admitted = Assert.IsType<VideoPreviewOptions>(Read(staging, sample));
        Assert.Equal("media.tests.invalid", admitted.Host);
        Assert.Single(admitted.Workspaces);
        var pg = new NpgsqlConnectionStringBuilder(admitted.StoreConnectionString);
        Assert.Equal(8, pg.MaxPoolSize);
        Assert.False(pg.IncludeErrorDetail);
        Assert.DoesNotContain("synthetic", admitted.ToString(), StringComparison.Ordinal);
    }

    private sealed class PreviewTestEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = "IntegrationTests";
        public string ApplicationName { get; set; } = "SA08";
        public string ContentRootPath { get; set; } = "";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private sealed class PreviewLane(HashSet<Guid> allowed, NpgsqlDataSource source, PreviewLiveKitProvider provider)
        : ILessonVideoPreviewLane
    {
        public bool StorageEnabled = true;
        public bool Allows(Guid workspace) => allowed.Contains(workspace);
        public Uri ClientOrigin => provider.ClientOrigin;
        public IPreviewCallStore Store { get; } = new PostgresCallSessionStore(source);
        public IVideoProvider Provider => provider;
        public IScopedVideoJoinProvider JoinProvider => provider;
        public Task<bool> IsStoreReadyAsync(CancellationToken ct) => StorageEnabled
            ? PostgresCallSessionStore.IsPreviewReadyAsync(source, ct) : Task.FromResult(false);
        public Task<bool> IsProviderReadyAsync(CancellationToken ct) => provider.IsReadyAsync(ct);
        public Task<bool> HasRoomAsync(string room, CancellationToken ct) => provider.HasRoomAsync(room, ct);
    }

    private sealed class PreviewWire : HttpMessageHandler
    {
        public int Calls;
        public int Creates;
        public string? Room;
        public bool ProviderReady = true;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Interlocked.Increment(ref Calls);
            Assert.Equal(HttpMethod.Post, request.Method);
            Assert.Equal("https://media.tests.invalid", request.RequestUri!.GetLeftPart(UriPartial.Authority));
            Assert.Equal("Bearer", request.Headers.Authorization?.Scheme);
            var management = new JwtSecurityTokenHandler().ReadJwtToken(request.Headers.Authorization!.Parameter);
            using var grants = JsonDocument.Parse(management.Claims.Single(c => c.Type == "video").Value);
            Assert.Single(grants.RootElement.EnumerateObject());
            var body = await request.Content!.ReadFromJsonAsync<JsonElement>(ct);
            if (!ProviderReady) return new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);
            if (request.RequestUri.AbsolutePath == "/twirp/livekit.RoomService/CreateRoom")
            {
                Assert.True(grants.RootElement.GetProperty("roomCreate").GetBoolean());
                Interlocked.Increment(ref Creates);
                Room = body.GetProperty("name").GetString();
                return Json(new { name = Room, sid = "RM_synthetic" });
            }

            Assert.Equal("/twirp/livekit.RoomService/ListRooms", request.RequestUri.AbsolutePath);
            Assert.True(grants.RootElement.GetProperty("roomList").GetBoolean());
            var names = body.GetProperty("names");
            Assert.Single(names.EnumerateArray());
            return Room is not null && names[0].GetString() == Room
                ? Json(new { rooms = new[] { new { name = Room, sid = "RM_synthetic" } } })
                : Json(new { });
        }

        private static HttpResponseMessage Json(object value) => new(HttpStatusCode.OK) { Content = JsonContent.Create(value) };
    }
}
