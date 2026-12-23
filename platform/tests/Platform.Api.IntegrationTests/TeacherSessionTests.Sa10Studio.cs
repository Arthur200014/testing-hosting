using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    private const string StudioLessons = "/api/v1/teacher/studio/lessons";

    [Fact]
    public async Task Sa10StudioDraftPublishVersionsAndPermissionsThroughHttp()
    {
        var connection = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TEST_DATABASE_CONNECTION_STRING")
            ?? throw new InvalidOperationException("The disposable Studio test database is required."));
        var loopback = connection.Host is "127.0.0.1" or "localhost" or "::1";
        var composeFixture = connection.Host == "test-db" && connection.Database == "platform_tests" &&
            connection.Username == "platform_tests";
        if ((!loopback || connection.Database?.Contains("test", StringComparison.OrdinalIgnoreCase) != true) && !composeFixture)
            throw new InvalidOperationException("Studio test requires the isolated loopback or Compose fixture database.");
        using var lifetime = new CancellationTokenSource(TimeSpan.FromSeconds(90));
        var ct = lifetime.Token;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            await db.Database.MigrateAsync(ct);
            Assert.Empty(await db.Database.GetPendingMigrationsAsync(ct));
        }
        var suffix = Guid.NewGuid().ToString("N")[..10];
        var north = "studio-north-" + suffix;
        var south = "studio-south-" + suffix;
        var northEmail = north + "@example.invalid";
        var southEmail = south + "@example.invalid";
        var n = await SeedAsync(factory, north, northEmail, "owner");
        var s = await SeedAsync(factory, south, southEmail, "owner");
        var teacherMembership = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            db.WorkspaceMemberships.Add(new WorkspaceMembership
            {
                Id = teacherMembership, WorkspaceId = n.WorkspaceId, TeacherUserId = s.TeacherId, Role = "teacher"
            });
            await db.SaveChangesAsync(ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({n.WorkspaceId},'restricted',1,{n.MembershipId},now())
                """, ct);
        }
        using var owner = factory.CreateClient();
        using var foreign = factory.CreateClient();
        using var restricted = factory.CreateClient();
        using var anonymous = factory.CreateClient();
        using var student = factory.CreateClient();
        await SignIn(owner, north, northEmail);
        await SignIn(foreign, south, southEmail);
        var scoped = await SignIn(restricted, north, southEmail);
        Assert.True(scoped.RestrictedPilot);
        student.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",
            ForgeToken(Guid.NewGuid(), Guid.NewGuid(), n.WorkspaceId, Guid.NewGuid(), "student"));

        var id = Guid.NewGuid();
        var ownPath = $"{StudioLessons}/{id:D}";
        var content = Lesson("Первая версия", 4);
        using (var none = await anonymous.GetAsync(ownPath + "/versions/1", ct))
            Assert.Equal(HttpStatusCode.Unauthorized, none.StatusCode);
        using (var denied = await student.GetAsync(ownPath + "/versions/1", ct))
            Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        using (var invalid = await owner.PutAsJsonAsync(ownPath + "/draft", new
            {
                expectedRevision = 0, workspaceId = s.WorkspaceId, document = content
            }, ct))
            Assert.Equal("invalid_request", (await Json(invalid, HttpStatusCode.BadRequest)).GetProperty("code").GetString());
        using (var invalid = await owner.PutAsJsonAsync(ownPath + "/draft", new
            {
                expectedRevision = 0, document = Lesson("<script>unsafe</script>", 4)
            }, ct))
            Assert.Equal("invalid_document", (await Json(invalid, HttpStatusCode.BadRequest)).GetProperty("code").GetString());
        using (var oversized = new StringContent("{\"x\":\"" + new string('a', 80_000) + "\"}", Encoding.UTF8, "application/json"))
        using (var rejected = await owner.PutAsync(ownPath + "/draft", oversized, ct))
            Assert.Equal(HttpStatusCode.RequestEntityTooLarge, rejected.StatusCode);
        using (var missing = await owner.GetAsync(ownPath, ct))
            Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);

        using (var saved = await Save(owner, ownPath, 0, content))
        {
            var created = await Json(saved, HttpStatusCode.Created);
            Assert.Equal(id, created.GetProperty("id").GetGuid());
            Assert.Equal(1, created.GetProperty("draftRevision").GetInt32());
            Assert.Equal(JsonValueKind.Null, created.GetProperty("latestVersion").ValueKind);
            Assert.True(saved.Headers.CacheControl?.NoStore == true);
        }
        using (var same = await Save(owner, ownPath, 0, content))
            Assert.Equal(1, (await Json(same, HttpStatusCode.OK)).GetProperty("draftRevision").GetInt32());
        using (var hidden = await foreign.GetAsync(ownPath, ct))
            Assert.Equal(HttpStatusCode.NotFound, hidden.StatusCode);
        using (var hidden = await restricted.GetAsync(ownPath, ct))
            Assert.Equal(HttpStatusCode.NotFound, hidden.StatusCode);
        using (var invalid = await Save(restricted, ownPath, 0, content))
            Assert.Equal(HttpStatusCode.NotFound, invalid.StatusCode);
        using (var cannotPublish = await Publish(restricted, ownPath, 1))
            Assert.Equal(HttpStatusCode.NotFound, cannotPublish.StatusCode);
        using (var list = await restricted.GetAsync(StudioLessons, ct))
            Assert.Empty((await Json(list, HttpStatusCode.OK)).EnumerateArray());

        var privatePath = $"{StudioLessons}/{Guid.NewGuid():D}";
        using (var scopedDraft = await Save(restricted, privatePath, 0, content))
            Assert.Equal(HttpStatusCode.Created, scopedDraft.StatusCode);
        using (var visibleToOwner = await owner.GetAsync(privatePath, ct))
            Assert.Equal(HttpStatusCode.OK, visibleToOwner.StatusCode);
        using (var list = await restricted.GetAsync(StudioLessons, ct))
            Assert.Single((await Json(list, HttpStatusCode.OK)).EnumerateArray());

        var both = await Task.WhenAll(Publish(owner, ownPath, 1), Publish(owner, ownPath, 1));
        foreach (var response in both)
        {
            using (response)
            {
                var published = await Json(response, HttpStatusCode.OK);
                Assert.Equal(1, published.GetProperty("version").GetInt32());
                Assert.Equal(1, published.GetProperty("sourceDraftRevision").GetInt32());
            }
        }
        using (var updated = await Save(owner, ownPath, 1, Lesson("Черновик два", 10)))
            Assert.Equal(2, (await Json(updated, HttpStatusCode.OK)).GetProperty("draftRevision").GetInt32());
        using (var stale = await Save(owner, ownPath, 1, Lesson("Конфликт", 2)))
        {
            var error = await Json(stale, HttpStatusCode.Conflict);
            Assert.Equal("revision_conflict", error.GetProperty("code").GetString());
            Assert.Equal(2, error.GetProperty("currentRevision").GetInt32());
        }
        using (var replay = await Publish(owner, ownPath, 1))
            Assert.Equal(1, (await Json(replay, HttpStatusCode.OK)).GetProperty("version").GetInt32());
        using (var next = await Publish(owner, ownPath, 2))
            Assert.Equal(2, (await Json(next, HttpStatusCode.OK)).GetProperty("version").GetInt32());
        using (var prior = await owner.GetAsync(ownPath + "/versions/1", ct))
        {
            var old = (await Json(prior, HttpStatusCode.OK)).GetProperty("document");
            Assert.Equal("Первая версия", old.GetProperty("title").GetString());
            Assert.Equal(4, old.GetProperty("pages")[0].GetProperty("blocks")[1]
                .GetProperty("rubric").GetProperty("correctAnswer").GetInt32());
        }
        using (var foreignVersion = await foreign.GetAsync(ownPath + "/versions/1", ct))
            Assert.Equal(HttpStatusCode.NotFound, foreignVersion.StatusCode);
        using (var otherVersion = await restricted.GetAsync(ownPath + "/versions/1", ct))
            Assert.Equal(HttpStatusCode.NotFound, otherVersion.StatusCode);
        using (var versionNotFound = await owner.GetAsync(ownPath + "/versions/3", ct))
            Assert.Equal(HttpStatusCode.NotFound, versionNotFound.StatusCode);

        using (var preflight = new HttpRequestMessage(HttpMethod.Options, ownPath + "/draft"))
        {
            preflight.Headers.Add("Origin", "https://tests.invalid");
            preflight.Headers.Add("Access-Control-Request-Method", "PUT");
            preflight.Headers.Add("Access-Control-Request-Headers", "content-type, authorization");
            using var response = await anonymous.SendAsync(preflight, ct);
            Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
            Assert.Contains("PUT", string.Join(',', response.Headers.GetValues("Access-Control-Allow-Methods")));
        }
        using (var revoked = await restricted.PostAsync("/api/v1/teacher-sessions/logout", null, ct))
            Assert.True(revoked.IsSuccessStatusCode);
        using (var revokedSave = await Save(restricted, privatePath, 1, Lesson("Revoked", 42)))
            Assert.Contains(revokedSave.StatusCode, new[] { HttpStatusCode.Unauthorized, HttpStatusCode.Forbidden });

        async Task<TeacherLoginResponse> SignIn(HttpClient client, string slug, string email)
        {
            using var response = await LoginAsync(client, slug, email, Password);
            response.EnsureSuccessStatusCode();
            var session = Assert.IsType<TeacherLoginResponse>(await response.Content.ReadFromJsonAsync<TeacherLoginResponse>(ct));
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.AccessToken);
            return session;
        }
        Task<HttpResponseMessage> Save(HttpClient client, string path, int revision, JsonElement document) =>
            client.PutAsJsonAsync(path + "/draft", new { expectedRevision = revision, document }, ct);
        Task<HttpResponseMessage> Publish(HttpClient client, string path, int revision) =>
            client.PostAsJsonAsync(path + "/publish", new { expectedRevision = revision }, ct);
        async Task<JsonElement> Json(HttpResponseMessage response, HttpStatusCode expected)
        {
            Assert.Equal(expected, response.StatusCode);
            return await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        }
    }

    private static JsonElement Lesson(string title, int answer) => JsonSerializer.SerializeToElement(new
    {
        schemaVersion = 1,
        title,
        pages = new[] { new { id = "page-a", blocks = new object[]
        {
            new { id = "intro", type = "theory", version = 1, config = new { text = "Сложение" } },
            new { id = "check", type = "numeric-question", version = 1,
                config = new { prompt = "Чему равно 2 + 2?" }, rubric = new { correctAnswer = answer, tolerance = 0 } }
        } } }
    });
}
