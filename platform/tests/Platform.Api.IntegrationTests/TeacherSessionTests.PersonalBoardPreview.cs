using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    [Fact]
    public async Task BoardPrototypePersonalPreviewUsesDurableRevisionAndPrivateTeacherScope()
    {
        await ResetAsync(factory);
        var owner = await SeedAsync(factory, "thumb-owner", "thumb-owner@example.invalid", "owner");
        var other = await SeedAsync(factory, "thumb-other", "thumb-other@example.invalid", "owner");
        var pupil = await SeedStudentAsync(factory, owner.WorkspaceId, "Preview fixture pupil", true);
        var classId = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var member = await db.WorkspaceStudentMemberships.SingleAsync(x => x.Id == pupil);
            db.TeacherClasses.Add(new TeacherClass {
                Id = classId, WorkspaceId = owner.WorkspaceId, StudentMembershipId = pupil,
                StudentId = member.StudentId, Title = "Not a personal board", RequestId = Guid.NewGuid()
            });
            db.WorkspaceMemberships.Add(new WorkspaceMembership {
                Id = Guid.NewGuid(), WorkspaceId = owner.WorkspaceId,
                TeacherUserId = other.TeacherId, Role = "teacher"
            });
            await db.SaveChangesAsync();
            // Disposable locally named schema; identical head and append rows,
            // no fixture writes to a hosted journal or working-school data.
            await db.Database.ExecuteSqlRawAsync("""
                CREATE SCHEMA IF NOT EXISTS tas_board_rt02_test;
                CREATE TABLE IF NOT EXISTS tas_board_rt02_test.writer_fence (
                    singleton boolean PRIMARY KEY CHECK(singleton), mode text NOT NULL CHECK(mode IN ('socketio','signalr','paused')));
                INSERT INTO tas_board_rt02_test.writer_fence VALUES(true,'signalr') ON CONFLICT(singleton) DO UPDATE SET mode='signalr';
                CREATE TABLE IF NOT EXISTS tas_board_rt02_test.board_heads (
                    workspace text NOT NULL, board text NOT NULL, revision integer NOT NULL,
                    bytes bigint NOT NULL, PRIMARY KEY(workspace,board));
                CREATE TABLE IF NOT EXISTS tas_board_rt02_test.board_frames (
                    workspace text NOT NULL, board text NOT NULL, seq integer NOT NULL, actor text NOT NULL,
                    message_id text NOT NULL, ciphertext bytea NOT NULL, iv bytea NOT NULL, file_ids jsonb NOT NULL,
                    PRIMARY KEY(workspace,board,seq), UNIQUE(workspace,board,actor,message_id),
                    FOREIGN KEY(workspace,board) REFERENCES tas_board_rt02_test.board_heads(workspace,board));
                CREATE TABLE IF NOT EXISTS tas_board_rt02_test.board_receipts (
                    workspace text NOT NULL, board text NOT NULL, kind text NOT NULL, actor text NOT NULL,
                    message_id text NOT NULL, seq integer NOT NULL, digest text NOT NULL,
                    PRIMARY KEY(workspace,board,kind,actor,message_id),
                    FOREIGN KEY(workspace,board) REFERENCES tas_board_rt02_test.board_heads(workspace,board));
                """);
        }

        using var enabled = BoardHost("IntegrationTests", "");
        using var client = enabled.CreateClient();
        const string catalog = "/api/v1/teacher/board-prototype/boards";
        var boardId = Guid.NewGuid();
        var legacyId = Guid.NewGuid();
        var linkedId = Guid.NewGuid();
        string BoardPath(Guid id) => catalog + "/" + id;
        string PreviewPath(Guid id) => BoardPath(id) + "/preview";
        var prefix = PreviewPath(boardId);
        using var unauthenticated = await client.GetAsync(prefix);
        Assert.Equal(HttpStatusCode.Unauthorized, unauthenticated.StatusCode);

        async Task<string> SignIn(string slug, string email)
        {
            using var login = await LoginAsync(client, slug, email, Password);
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            return (await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        }
        void Select(string accessToken) => client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", accessToken);
        var token = await SignIn("thumb-owner", "thumb-owner@example.invalid");
        Select(token);
        using var created = await client.PutAsJsonAsync(BoardPath(boardId), new { title = "Personal board" });
        Assert.Equal(HttpStatusCode.OK, created.StatusCode);
        var initial = await created.Content.ReadFromJsonAsync<JsonElement>();
        foreach (var field in new[] { "individualClassId", "groupClassId", "lessonId" })
            Assert.Equal(JsonValueKind.Null, initial.GetProperty(field).ValueKind);
        Assert.False(initial.GetProperty("hasPreview").GetBoolean());
        using var repeat = await client.PutAsJsonAsync(BoardPath(boardId), new { title = "Personal board" });
        Assert.Equal(HttpStatusCode.OK, repeat.StatusCode);
        Assert.Equal(initial.GetProperty("updatedAt").GetDateTimeOffset(),
            (await repeat.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("updatedAt").GetDateTimeOffset());
        Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync(BoardPath(legacyId), new { title = "Prior board" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync(BoardPath(linkedId),
            new { title = "Class material", individualClassId = classId })).StatusCode);

        async Task<JsonElement> Personal(Guid id)
        {
            var all = await client.GetFromJsonAsync<JsonElement[]>(catalog + "?personal=true");
            Assert.DoesNotContain(all!, x => x.GetProperty("id").GetGuid() == linkedId);
            return Assert.Single(all!, x => x.GetProperty("id").GetGuid() == id);
        }

        var jpeg = Convert.FromBase64String("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAcFBQYFBAcGBgYIBwcICxILCwoKCxYPEA0SGhYbGhkWGRgcICgiHB4mHhgZIzAkJiorLS4tGyIyNTEsNSgsLSz/2wBDAQcICAsJCxULCxUsHRkdLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCz/wAARCAAKABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAgX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCSAa0//9k=");
        async Task<HttpStatusCode> Publish(Guid id, int revision, byte[]? body = null, string mime = "image/jpeg")
        {
            using var content = new ByteArrayContent(body ?? jpeg);
            content.Headers.ContentType = new MediaTypeHeaderValue(mime);
            using var response = await client.PutAsync(PreviewPath(id) + "?revision=" + revision, content);
            return response.StatusCode;
        }
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(prefix)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, await Publish(boardId, 1));
        Assert.Equal(HttpStatusCode.BadRequest, await Publish(boardId, 0));
        Assert.Equal(HttpStatusCode.BadRequest, await Publish(boardId, 1, "<svg/>"u8.ToArray()));
        Assert.Equal(HttpStatusCode.BadRequest, await Publish(boardId, 1, mime: "image/png"));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, await Publish(boardId, 1, new byte[49153]));
        Assert.Equal(HttpStatusCode.NotFound, await Publish(linkedId, 1));
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(PreviewPath(linkedId))).StatusCode);

        var oldDate = (await Personal(legacyId)).GetProperty("updatedAt").GetDateTimeOffset();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var w = owner.WorkspaceId.ToString("N");
            var room = "board-" + legacyId.ToString("N");
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO tas_board_rt02_test.board_heads(workspace,board,revision,bytes) VALUES({w},{room},3,72)
                """);
        }
        Assert.Equal(HttpStatusCode.NoContent, await Publish(legacyId, 3));
        Assert.True((await Personal(legacyId)).GetProperty("hasPreview").GetBoolean());
        Assert.Equal(oldDate, (await Personal(legacyId)).GetProperty("updatedAt").GetDateTimeOffset());

        using var open = await client.PostAsync(BoardPath(boardId) + "/permit", null);
        Assert.Equal(HttpStatusCode.OK, open.StatusCode);
        var opened = await open.Content.ReadFromJsonAsync<JsonElement>();
        var permit = BoardPrototypeEndpoints.ReadPermit(Enumerable.Repeat((byte)0x79, 32).ToArray(),
            opened.GetProperty("token").GetString(), DateTimeOffset.UtcNow.ToUnixTimeSeconds());
        Assert.NotNull(permit);
        var writer = enabled.Services.GetRequiredService<SignalRLegacyBoardWriter>();
        var firstFrame = new SignalRLegacyBoardWriter.Submission("test-first-change", new byte[32], new byte[12], []);
        var ack = await writer.Append(permit, firstFrame, CancellationToken.None);
        Assert.Equal(1, ack.Seq);
        var sceneDate = (await Personal(boardId)).GetProperty("updatedAt").GetDateTimeOffset();
        Assert.True(sceneDate > initial.GetProperty("updatedAt").GetDateTimeOffset());
        Assert.Equal(HttpStatusCode.NoContent, await Publish(boardId, 1));
        Assert.True((await Personal(boardId)).GetProperty("hasPreview").GetBoolean());
        Assert.Equal(sceneDate, (await Personal(boardId)).GetProperty("updatedAt").GetDateTimeOffset());
        using var preview = await client.GetAsync(prefix);
        Assert.Equal(HttpStatusCode.OK, preview.StatusCode);
        Assert.Equal("image/jpeg", preview.Content.Headers.ContentType!.MediaType);
        Assert.True(preview.Headers.CacheControl!.NoStore && preview.Headers.CacheControl.Private);
        Assert.Equal(jpeg, await preview.Content.ReadAsByteArrayAsync());
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var stored = await db.Database.SqlQuery<byte[]>($"""
                SELECT "PreviewImage" AS "Value" FROM platform."IndependentBoards" WHERE "Id"={boardId}
                """).SingleAsync();
            Assert.Equal(jpeg.Length + 28, stored.Length);
            Assert.False(stored.AsSpan().StartsWith(jpeg.AsSpan(0, 12)));
        }
        Assert.Equal(1, (await writer.Append(permit, firstFrame, CancellationToken.None)).Seq);
        Assert.Equal(sceneDate, (await Personal(boardId)).GetProperty("updatedAt").GetDateTimeOffset());
        Assert.Equal(2, (await writer.Append(permit, firstFrame with { MessageId = "test-second-change" }, CancellationToken.None)).Seq);
        Assert.False((await Personal(boardId)).GetProperty("hasPreview").GetBoolean());
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(prefix)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, await Publish(boardId, 1));
        Assert.Equal(HttpStatusCode.NoContent, await Publish(boardId, 2));

        Select(await SignIn("thumb-other", "thumb-other@example.invalid"));
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(prefix)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, await Publish(boardId, 2));
        Select(await SignIn("thumb-owner", "thumb-other@example.invalid"));
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(prefix)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, await Publish(boardId, 2));
        Assert.Empty((await client.GetFromJsonAsync<JsonElement[]>(catalog + "?personal=true"))!);
        Select(token);

        Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync(BoardPath(boardId), new { title = "Renamed" })).StatusCode);
        Assert.True((await Personal(boardId)).GetProperty("hasPreview").GetBoolean());
        Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync(BoardPath(boardId),
            new { title = "Now linked", individualClassId = classId })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(prefix)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, await Publish(boardId, 2));
        Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync(BoardPath(boardId),
            new { title = "Personal again" })).StatusCode);
        Assert.False((await Personal(boardId)).GetProperty("hasPreview").GetBoolean());
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(prefix)).StatusCode);
    }
}
