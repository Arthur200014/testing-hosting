using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.IntegrationTests.VideoConferencing;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Sa08CallHttpFact]
    public Task VideoCallsUseRealAuthenticationsAndExactLessonInTheFixtureOnly() =>
        VerifyCallHttpAsync(useChromium: false);

    [Sa08CallChromiumFact]
    public Task VideoCallsUseTwoChromiumContextsInTheFixtureOnly() =>
        VerifyCallHttpAsync(useChromium: true);

    [Sa08CallHttpFact]
    public Task VideoCallsUseLiveKitProtocolAdapterThroughAuthenticatedFixtureOnly() =>
        VerifyCallHttpAsync(useChromium: false, useLiveKitProtocol: true);

    private async Task VerifyCallHttpAsync(
        bool useChromium, bool useLiveKitProtocol = false,
        LoopbackLiveKitProvider? realAdapter = null, int realPort = 0)
    {
        var testDatabase = Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING");
        var callDatabase = Environment.GetEnvironmentVariable("TAS_SA08_ISOLATED_POSTGRES");
        var connection = new NpgsqlConnectionStringBuilder(testDatabase);
        // ResetAsync runs migrations and truncates synthetic tables. Never run
        // this fixture on anything but the same opt-in disposable local DB.
        Assert.Equal("127.0.0.1", connection.Host);
        Assert.StartsWith("tas_sa08_disposable", connection.Database, StringComparison.Ordinal);
        Assert.True(string.Equals(connection.ConnectionString, new NpgsqlConnectionStringBuilder(callDatabase).ConnectionString,
            StringComparison.Ordinal), "The two disposable database connection settings must match.");

        await ResetAsync(factory);
        await using var dataSource = NpgsqlDataSource.Create(connection.ConnectionString);
        var provider = useLiveKitProtocol || realAdapter is not null ? null : new FakeVideoProvider(TimeProvider.System);
        var mockLiveKit = useLiveKitProtocol ? new FixtureLiveKitTransport() : null;
        using var loopbackAdapter = mockLiveKit is null ? null : new LoopbackLiveKitProvider(
            new Uri("http://127.0.0.1:17880/"), "isolated-tas-synthetic",
            Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32)), testHandler: mockLiveKit);
        IVideoProvider roomProvider = (IVideoProvider?)realAdapter ?? (IVideoProvider?)loopbackAdapter ?? provider!;
        IScopedVideoJoinProvider joinProvider = (IScopedVideoJoinProvider?)realAdapter ?? (IScopedVideoJoinProvider?)loopbackAdapter ?? provider!;
        var store = new PostgresCallSessionStore(dataSource);
        using var fixture = factory.WithWebHostBuilder(builder => builder
            .ConfigureAppConfiguration((_, c) => c.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["BoardPrototype:Enabled"] = "true",
                ["BoardPrototype:SigningKey"] = Convert.ToBase64String(Enumerable.Repeat((byte)0x79, 32).ToArray()),
                ["BoardPrototype:SceneRootKey"] = Convert.ToBase64String(Enumerable.Repeat((byte)0x6b, 32).ToArray())
            }))
            .ConfigureServices(s => s.AddSingleton<IStartupFilter>(new CallHttpFixture(store, roomProvider, joinProvider))));
        fixture.UseKestrel(k => k.Listen(IPAddress.Loopback, 0));
        using var owner = fixture.CreateClient();
        using var student = fixture.CreateClient();
        using var wrongPupil = fixture.CreateClient();
        using var wrongTeacher = fixture.CreateClient();
        using var anonymous = fixture.CreateClient();
        using var normal = factory.CreateClient();

        var (workspace, _) = await QuickTeacher(owner, "sa08-call-north");
        await QuickTeacher(wrongTeacher, "sa08-call-south");
        using var groupResponse = await owner.PostAsJsonAsync("/api/v1/teacher/groups",
            new TeacherCreateGroupRequest(Guid.NewGuid(), "SA08 synthetic class", Capacity: 4, AutoApproveInvites: true));
        Assert.Equal(HttpStatusCode.Created, groupResponse.StatusCode);
        var group = (await groupResponse.Content.ReadFromJsonAsync<TeacherGroupClassView>())!;
        var classId = group.Id;
        var invitation = await QuickIssue(owner, $"/api/v1/teacher/groups/{classId}/invitation");
        async Task<Guid> RegisterAndLogin(HttpClient client, string label, string login)
        {
            using var registration = await client.PostAsJsonAsync(Quick + "register",
                new StudentSignupRequest(invitation, label, login, Password, true));
            Assert.Equal(HttpStatusCode.OK, registration.StatusCode);
            Assert.Equal("approved", (await registration.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("status").GetString());
            using var response = await client.PostAsJsonAsync(LoginPath, new StudentLoginRequest(login, Password, true));
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var active = (await response.Content.ReadFromJsonAsync<StudentSessionResponse>())!;
            var jwt = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().ReadJwtToken(active.AccessToken);
            Assert.Contains(jwt.Claims, claim => claim.Type == "credential_stamp" && claim.Value.Length == 64);
            Assert.Contains(jwt.Claims, claim => claim.Type == "jti" && Guid.TryParse(claim.Value, out _));
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", active.AccessToken);
            return Guid.Parse(Assert.Single(jwt.Claims, claim => claim.Type == "membership_id").Value);
        }

        var pupil = await RegisterAndLogin(student, "SA08 pupil", "sa08-pupil");
        var outsider = await RegisterAndLogin(wrongPupil, "SA08 same class, other lesson", "sa08-outsider");
        await SeedHistoryAsync(factory, workspace, [pupil]);
        Guid lessonId;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var lesson = await db.Lessons.SingleAsync(x => x.WorkspaceId == workspace);
            lessonId = lesson.Id;
            lesson.GroupClassId = classId;
            await db.SaveChangesAsync();
            Assert.Equal(2, await db.TeacherGroupEnrollments.CountAsync(x => x.GroupClassId == classId && x.IsApproved));
        }

        normal.DefaultRequestHeaders.Authorization = owner.DefaultRequestHeaders.Authorization;

        string create = $"{CallHttpFixture.Prefix}/teacher/lessons/{lessonId}/sessions";
        var creation = new { idempotencyKey = "sa08-http-call" };
        Assert.Equal(HttpStatusCode.NotFound, (await normal.PostAsJsonAsync(create, creation)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.PostAsJsonAsync(create, creation)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await student.PostAsJsonAsync(create, creation)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await wrongTeacher.PostAsJsonAsync(create, creation)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync(create,
            new { creation.idempotencyKey, workspaceId = Guid.NewGuid(), classId = Guid.NewGuid() })).StatusCode);
        Assert.Equal(0, provider?.CreatedRequests.Count ?? mockLiveKit?.CreateCalls ?? realAdapter!.CreateRoomRequestCount);

        async Task<JsonElement> Board(HttpClient actor, string role)
        {
            var permitPath = $"/api/v1/{role}/board-prototype/lessons/{lessonId}/permit";
            using var response = await actor.PostAsync(permitPath, null);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return await response.Content.ReadFromJsonAsync<JsonElement>();
        }
        var boardBefore = await Board(owner, "teacher");
        var pupilBoardBefore = await Board(student, "student");
        Assert.Equal(boardBefore.GetProperty("board").GetString(), pupilBoardBefore.GetProperty("board").GetString());
        Assert.Equal(boardBefore.GetProperty("sceneKey").GetString(), pupilBoardBefore.GetProperty("sceneKey").GetString());

        using var created = await owner.PostAsJsonAsync(create, creation);
        Assert.Equal(HttpStatusCode.OK, created.StatusCode);
        var session = await created.Content.ReadFromJsonAsync<JsonElement>();
        var id = session.GetProperty("id").GetGuid();
        Assert.Equal(boardBefore.GetProperty("board").GetString(), session.GetProperty("lessonBoardRoomKey").GetString());
        using var repeat = await owner.PostAsJsonAsync(create, creation);
        Assert.Equal(HttpStatusCode.OK, repeat.StatusCode);
        Assert.Equal(id, (await repeat.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid());
        Assert.Equal(1, provider?.CreatedRequests.Count ?? mockLiveKit?.CreateCalls ?? realAdapter!.CreateRoomRequestCount);

        string Teacher(string operation) => $"{CallHttpFixture.Prefix}/teacher/sessions/{id}/{operation}";
        string Student(string operation) => $"{CallHttpFixture.Prefix}/student/sessions/{id}/{operation}";
        var generation = new { expectedGeneration = 1 };
        Assert.Equal(HttpStatusCode.NotFound, (await wrongPupil.PostAsJsonAsync(Student("join"), generation)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await wrongTeacher.PostAsJsonAsync(Teacher("join"), generation)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict,
            (await student.PostAsJsonAsync(Student("join"), new { expectedGeneration = 2 })).StatusCode);
        if (provider is not null)
        {
            Assert.Empty(provider.JoinRequests);
        }
        else
        {
            Assert.Null(await store.FindParticipantAsync(workspace, id, outsider, 1, CancellationToken.None));
        }

        async Task<string> Join(HttpClient client, string path)
        {
            using var response = await client.PostAsJsonAsync(path, generation);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.True(response.Headers.CacheControl?.NoStore);
            return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString()!;
        }
        var teacherCredential = await Join(owner, Teacher("join"));
        var pupilCredential = await Join(student, Student("join"));
        var persisted = await store.FindAsync(workspace, id, CancellationToken.None);
        Assert.NotNull(persisted);
        Assert.Equal(new CallLessonScope(workspace, CallClassKind.Group, classId, lessonId), persisted.Scope);

        var remove = Teacher($"participants/{pupil}/revoke");
        if (provider is not null)
        {
            var teacherIdentity = provider.JoinRequests[0].ParticipantIdentity;
            var pupilIdentity = provider.JoinRequests[1].ParticipantIdentity;
            Assert.True(provider.CanUseCredential(pupilCredential, persisted.ProviderRoomId, pupilIdentity, 1));
            Assert.Equal(HttpStatusCode.Forbidden, (await student.PostAsJsonAsync(remove, generation)).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await owner.PostAsJsonAsync(Teacher($"participants/{outsider}/revoke"), generation)).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, (await owner.PostAsJsonAsync(remove, generation)).StatusCode);
            Assert.False(provider.CanUseCredential(pupilCredential, persisted.ProviderRoomId, pupilIdentity, 1));
            Assert.True(provider.CanUseCredential(teacherCredential, persisted.ProviderRoomId, teacherIdentity, 1));
            Assert.Equal(HttpStatusCode.NotFound, (await student.PostAsJsonAsync(Student("join"), generation)).StatusCode);
            Assert.Single(provider.RemovedParticipants);
            using var ended = await owner.PostAsJsonAsync(Teacher("end"), generation);
            Assert.Equal(HttpStatusCode.OK, ended.StatusCode);
            Assert.Equal(id, (await ended.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid());
            Assert.False(provider.CanUseCredential(teacherCredential, persisted.ProviderRoomId, teacherIdentity, 1));
            Assert.Equal(HttpStatusCode.Conflict, (await owner.PostAsJsonAsync(Teacher("join"), generation)).StatusCode);
            Assert.Single(provider.EndedRooms);
        }
        else
        {
            var room = realAdapter is null ? Assert.IsType<string>(mockLiveKit!.RoomName) : Assert.Single(realAdapter.AttemptedRooms);
            Assert.Equal(room, persisted.ProviderRoomId);
            var teacherBearer = owner.DefaultRequestHeaders.Authorization!.Parameter!;
            var teacherJwt = new System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler().ReadJwtToken(teacherBearer);
            var teacher = Guid.Parse(Assert.Single(teacherJwt.Claims, c => c.Type == "membership_id").Value);
            VerifyFixtureCredential(teacherCredential, id, teacher, room);
            VerifyFixtureCredential(pupilCredential, id, pupil, room);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, (await owner.PostAsJsonAsync(remove, generation)).StatusCode);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, (await owner.PostAsJsonAsync(Teacher("end"), generation)).StatusCode);
            var afterUnsupported = await store.FindAsync(workspace, id, CancellationToken.None);
            Assert.NotNull(afterUnsupported);
            Assert.Equal(CallSessionState.Active, afterUnsupported.State);
            var pupilRow = await store.FindParticipantAsync(workspace, id, pupil, 1, CancellationToken.None);
            Assert.NotNull(pupilRow);
            Assert.Null(pupilRow.RemovedAt);
            Assert.False(await store.IsParticipantRevokedAsync(workspace, id, pupil, CancellationToken.None));
            if (realAdapter is not null)
            {
                await VerifyRealLiveKitBrowserAsync(realPort, teacherCredential, pupilCredential,
                    $"tas:{id:N}:{teacher:N}", $"tas:{id:N}:{pupil:N}");
            }
            else
            {
                Assert.Equal(1, mockLiveKit!.CreateCalls);
            }
        }

        var boardAfter = await Board(owner, "teacher");
        var pupilBoardAfter = await Board(student, "student");
        Assert.Equal(boardBefore.GetProperty("board").GetString(), boardAfter.GetProperty("board").GetString());
        Assert.Equal(boardBefore.GetProperty("sceneKey").GetString(), boardAfter.GetProperty("sceneKey").GetString());
        Assert.Equal(pupilBoardBefore.GetProperty("board").GetString(), pupilBoardAfter.GetProperty("board").GetString());
        Assert.Equal(pupilBoardBefore.GetProperty("sceneKey").GetString(), pupilBoardAfter.GetProperty("sceneKey").GetString());
        if (useChromium)
        {
            await VerifyCallInChromiumAsync(owner, student, lessonId, pupil);
        }
    }

    private static void VerifyFixtureCredential(string credential, Guid call, Guid member, string room)
    {
        var segments = credential.Split('.');
        Assert.Equal(3, segments.Length);
        using var json = JsonDocument.Parse(Microsoft.IdentityModel.Tokens.Base64UrlEncoder.DecodeBytes(segments[1]));
        var claims = json.RootElement;
        var grants = claims.GetProperty("video");
        Assert.Equal($"tas:{call:N}:{member:N}", claims.GetProperty("sub").GetString());
        Assert.Equal(room, grants.GetProperty("room").GetString());
        Assert.True(grants.GetProperty("roomJoin").GetBoolean());
        Assert.False(grants.GetProperty("roomCreate").GetBoolean());
        Assert.False(grants.GetProperty("roomAdmin").GetBoolean());
        Assert.InRange(claims.GetProperty("exp").GetInt64() - claims.GetProperty("nbf").GetInt64(), 1, 120);
    }

    private sealed class FixtureLiveKitTransport : HttpMessageHandler
    {
        public int CreateCalls;
        public string? RoomName;

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Assert.Equal(HttpMethod.Post, request.Method);
            Assert.Equal("/twirp/livekit.RoomService/CreateRoom", request.RequestUri!.AbsolutePath);
            Interlocked.Increment(ref CreateCalls);
            using var body = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(cancellationToken));
            RoomName = body.RootElement.GetProperty("name").GetString();
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(new
                {
                    name = RoomName,
                    sid = "RM_synthetic",
                    creationTime = DateTimeOffset.UtcNow.ToUnixTimeSeconds()
                })
            };
        }
    }

    private static async Task VerifyCallInChromiumAsync(HttpClient teacher, HttpClient student, Guid lesson, Guid member)
    {
        var entry = Path.Combine(AppContext.BaseDirectory, "VideoConferencing", "sa08-call-browser-check.mjs");
        var node = Environment.GetEnvironmentVariable("TAS_SA08_NODE") ??
            throw new InvalidOperationException("Set TAS_SA08_NODE before running the browser fixture.");
        var start = new ProcessStartInfo(node)
        {
            UseShellExecute = false, RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
        };
        start.ArgumentList.Add(entry);
        using var process = Process.Start(start) ?? throw new InvalidOperationException("Could not start Chromium fixture.");
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        try
        {
            var output = process.StandardOutput.ReadToEndAsync(timeout.Token);
            var errors = process.StandardError.ReadToEndAsync(timeout.Token);
            var payload = JsonSerializer.Serialize(new
            {
                origin = teacher.BaseAddress!.AbsoluteUri, lesson, studentMemberId = member,
                teacherBearer = teacher.DefaultRequestHeaders.Authorization!.Parameter,
                studentBearer = student.DefaultRequestHeaders.Authorization!.Parameter
            });
            await process.StandardInput.WriteAsync(payload.AsMemory(), timeout.Token);
            process.StandardInput.Close();
            await process.WaitForExitAsync(timeout.Token);
            Assert.True(process.ExitCode == 0, await errors);
            using var report = JsonDocument.Parse(await output);
            Assert.Equal("PASS", report.RootElement.GetProperty("result").GetString());
            Assert.Equal(2, report.RootElement.GetProperty("contexts").GetInt32());
            Assert.False(string.IsNullOrWhiteSpace(report.RootElement.GetProperty("browser").GetString()));
        }
        finally
        {
            if (!process.HasExited)
            {
                process.Kill(entireProcessTree: true);
            }
        }
    }

    private sealed class Sa08CallChromiumFactAttribute : FactAttribute
    {
        public Sa08CallChromiumFactAttribute()
        {
            string[] required = ["TAS_SA08_ISOLATED_POSTGRES", "TAS_SA08_NODE",
                "TAS_SA08_PLAYWRIGHT_MODULE", "TAS_SA08_CHROMIUM"];
            if (required.Any(key => string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(key))))
            {
                Skip = "Requires the isolated call fixture and explicitly selected Node, Playwright and Chromium.";
            }
        }
    }

    private sealed class Sa08CallHttpFactAttribute : FactAttribute
    {
        public Sa08CallHttpFactAttribute()
        {
            if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("TAS_SA08_ISOLATED_POSTGRES")))
            {
                Skip = "Requires the explicitly provisioned disposable SA-08 loopback database.";
            }
        }
    }
}
