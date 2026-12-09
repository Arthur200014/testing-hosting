using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;
using TestingHosting.Platform.Students;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    private WebApplicationFactory<Program> SignalRHost() => factory.WithWebHostBuilder(builder =>
        builder.ConfigureAppConfiguration((_, c) => c.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["BoardSignalR:Enabled"] = "true",
            ["BoardSignalR:AdmissionTest"] = "true",
            ["BoardPrototype:Enabled"] = "true",
            ["BoardPrototype:SigningKey"] = Convert.ToBase64String(Enumerable.Repeat((byte)0x79, 32).ToArray()),
            ["BoardPrototype:SceneRootKey"] = Convert.ToBase64String(Enumerable.Repeat((byte)0x7a, 32).ToArray())
        })));

    [Fact]
    public void SignalRBoardRt01Scale1000FixtureSelectsOnlyExplicitTestBudget()
    {
        using var normal=SignalRHost();
        Assert.Equal(512,normal.Services.GetRequiredService<SignalRBoardPreviewStore>().ConnectionLimit);
        using var scaled=normal.WithWebHostBuilder(builder=>builder.ConfigureAppConfiguration((_,c)=>
            c.AddInMemoryCollection(new Dictionary<string,string?>
            {
                ["BoardSignalR:Scale1000Fixture"]="true",
                ["BoardSignalR:PreviewDiagnostics"]="true"
            })));
        Assert.Equal(2048,scaled.Services.GetRequiredService<SignalRBoardPreviewStore>().ConnectionLimit);
    }

    [Fact]
    public async Task SignalRBoardRt01IsOffByDefault()
    {
        using var client = factory.CreateClient();
        Assert.Equal(HttpStatusCode.NotFound,
            (await client.PostAsync("/hubs/board-rt01/negotiate?negotiateVersion=1", null)).StatusCode);
    }

    [Fact]
    public async Task SignalRBoardRt01RealSessionsCommitReplayAndIsolation()
    {
        await ResetAsync(factory);
        var owner = await SeedAsync(factory, "rt01-owner", "rt01-owner@example.invalid", "owner");
        var other = await SeedAsync(factory, "rt01-other", "rt01-other@example.invalid", "owner");
        var pupil = await SeedStudentAsync(factory, owner.WorkspaceId, "RT01 pupil", true);
        var outsider = await SeedStudentAsync(factory, other.WorkspaceId, "RT01 outsider", true);
        await SeedHistoryAsync(factory, owner.WorkspaceId, [pupil]);
        await SeedHistoryAsync(factory, other.WorkspaceId, [outsider]);
        const string pupilCode = "RT01-PUPIL-2026";
        const string outsiderCode = "RT01-OUTSIDER-2026";
        Guid lesson, otherLesson;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var hasher = scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace("rt01-owner", out var ownerSlug));
            Assert.True(hasher.TryNormalizeWorkspace("rt01-other", out var otherSlug));
            Assert.True(hasher.TryNormalizeCode(pupilCode, out var pupilNormalized));
            Assert.True(hasher.TryNormalizeCode(outsiderCode, out var outsiderNormalized));
            (await db.WorkspaceStudentMemberships.SingleAsync(x => x.Id == pupil)).CodeHash =
                hasher.Hash(ownerSlug, pupilNormalized);
            (await db.WorkspaceStudentMemberships.SingleAsync(x => x.Id == outsider)).CodeHash =
                hasher.Hash(otherSlug, outsiderNormalized);
            await db.SaveChangesAsync();
            lesson = await db.Lessons.Where(x => x.WorkspaceId == owner.WorkspaceId).Select(x => x.Id).FirstAsync();
            otherLesson = await db.Lessons.Where(x => x.WorkspaceId == other.WorkspaceId).Select(x => x.Id).FirstAsync();
        }

        using var host = SignalRHost();
        using var client = host.CreateClient();
        async Task<string> TeacherToken()
        {
            var login = await LoginAsync(client, "rt01-owner", "rt01-owner@example.invalid", Password);
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            return (await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        }
        async Task<string> PupilToken(string workspace, string code)
        {
            var login = await client.PostAsJsonAsync("/api/v1/student-sessions", new { workspace, code });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            return (await login.Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken;
        }
        async Task<string> Permit(string jwt, string role, Guid id)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, $"/api/v1/{role}/board-prototype/lessons/{id}/permit");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", jwt);
            using var reply = await client.SendAsync(request);
            Assert.Equal(HttpStatusCode.OK, reply.StatusCode);
            return (await reply.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString()!;
        }

        var teacherJwt = await TeacherToken();
        var studentJwt = await PupilToken("rt01-owner", pupilCode);
        var foreignJwt = await PupilToken("rt01-other", outsiderCode);
        var teacherPermit = await Permit(teacherJwt, "teacher", lesson);
        var studentPermit = await Permit(studentJwt, "student", lesson);
        var foreignPermit = await Permit(foreignJwt, "student", otherLesson);
        using var denied = new HttpRequestMessage(HttpMethod.Post, $"/api/v1/student/board-prototype/lessons/{lesson}/permit");
        denied.Headers.Authorization = new AuthenticationHeaderValue("Bearer", foreignJwt);
        Assert.Equal(HttpStatusCode.NotFound, (await client.SendAsync(denied)).StatusCode);

        using var teacher = await RtConnect(host);
        using var student = await RtConnect(host);
        using var foreign = await RtConnect(host);
        Assert.True((await RtCall(foreign, "Join", "invalid")).TryGetProperty("error", out _));
        var t = (await RtCall(teacher, "Join", teacherPermit)).GetProperty("result");
        var s = (await RtCall(student, "Join", studentPermit)).GetProperty("result");
        Assert.Equal(t.GetProperty("board").GetString(), s.GetProperty("board").GetString());
        Assert.NotEqual(t.GetProperty("workspace").GetString(),
            (await RtCall(foreign, "Join", foreignPermit)).GetProperty("result").GetProperty("workspace").GetString());

        // Real isolated hub, separate transient binding and fresh room policy.
        using var teacherPreview=await RtConnect(host);
        using var studentPreview=await RtConnect(host);
        using var foreignPreview=await RtConnect(host);
        Assert.Equal(1,(await RtCall(teacherPreview,"JoinPreview",teacherPermit)).GetProperty("result").GetProperty("previewVersion").GetInt32());
        Assert.False((await RtCall(studentPreview,"JoinPreview",studentPermit)).TryGetProperty("error",out _));
        Assert.False((await RtCall(foreignPreview,"JoinPreview",foreignPermit)).TryGetProperty("error",out _));
        var stroke=new {strokeId=Guid.NewGuid(),sequence=1,ciphertext=new byte[32],iv=new byte[12]};
        var publish=(await RtCall(teacherPreview,"ExchangePreview",stroke)).GetProperty("result");
        Assert.Empty(publish.GetProperty("previews").EnumerateArray());
        var peer=(await RtCall(studentPreview,"ExchangePreview",new object[]{null!})).GetProperty("result");
        var preview=Assert.Single(peer.GetProperty("previews").EnumerateArray());
        Assert.Equal(stroke.strokeId,preview.GetProperty("strokeId").GetGuid());
        Assert.Equal(stroke.ciphertext,preview.GetProperty("ciphertext").GetBytesFromBase64());
        Assert.Equal(1,peer.GetProperty("participants").GetProperty("teachers").GetInt32());
        Assert.Equal(1,peer.GetProperty("participants").GetProperty("students").GetInt32());
        Assert.Empty((await RtCall(foreignPreview,"ExchangePreview",new object[]{null!})).GetProperty("result").GetProperty("previews").EnumerateArray());
        Assert.True((await RtCall(teacherPreview,"Replay",0)).TryGetProperty("error",out _));
        Assert.Equal(0,(await RtCall(teacher,"Replay",0)).GetProperty("result").GetProperty("head").GetInt32());
        await RtCall(teacherPreview,"ExchangePreview",new object[]{null!});
        Assert.Empty((await RtCall(studentPreview,"ExchangePreview",new object[]{null!})).GetProperty("result").GetProperty("previews").EnumerateArray());
        Assert.True((await RtCall(teacherPreview,"ExchangePreview",new{stroke.strokeId,sequence=2,ciphertext=new byte[8193],stroke.iv})).TryGetProperty("error",out _));

        // Event-driven read and independent write use genuine authenticated
        // sockets. Verify wake after new geometry, unchanged sequence does not
        // advance revision, and a foreign workspace cannot receive the frame.
        using var wakeReader=await RtConnect(host);
        using var wakeWriter=await RtConnect(host);
        Assert.Equal(1,(await RtCall(wakeReader,"JoinPreview",studentPermit)).GetProperty("result").GetProperty("previewWaitVersion").GetInt32());
        Assert.False((await RtCall(wakeWriter,"JoinPreview",teacherPermit)).TryGetProperty("error",out _));
        var baseline=(await RtCall(wakeReader,"WaitPreview",-1L)).GetProperty("result");
        var wakeStroke=new {strokeId=Guid.NewGuid(),sequence=1,ciphertext=new byte[32],iv=new byte[12]};
        var waiting=RtCall(wakeReader,"WaitPreview",baseline.GetProperty("revision").GetInt64());
        Assert.False((await RtCall(wakeWriter,"PublishPreview",wakeStroke)).TryGetProperty("error",out _));
        var observed=(await waiting).GetProperty("result");
        Assert.True(observed.GetProperty("revision").GetInt64()>baseline.GetProperty("revision").GetInt64());
        Assert.Equal(wakeStroke.strokeId,Assert.Single(observed.GetProperty("previews").EnumerateArray()).GetProperty("strokeId").GetGuid());
        Assert.Empty((await RtCall(foreignPreview,"WaitPreview",-1L)).GetProperty("result").GetProperty("previews").EnumerateArray());
        var stableRevision=observed.GetProperty("revision").GetInt64();
        Assert.False((await RtCall(wakeWriter,"PublishPreview",wakeStroke)).TryGetProperty("error",out _));
        var unchanged=(await RtCall(wakeReader,"WaitPreview",stableRevision)).GetProperty("result");
        Assert.Equal(stableRevision,unchanged.GetProperty("revision").GetInt64());
        await RtCall(wakeWriter,"PublishPreview",new object[]{null!});
        Assert.Empty((await RtCall(wakeReader,"WaitPreview",stableRevision)).GetProperty("result").GetProperty("previews").EnumerateArray());
        Assert.True((await RtCall(wakeReader,"WaitPreview",-2L)).TryGetProperty("error",out _));
        Assert.True((await RtCall(wakeWriter,"Replay",0)).TryGetProperty("error",out _));
        Assert.Equal(0,(await RtCall(teacher,"Replay",0)).GetProperty("result").GetProperty("head").GetInt32());

        // SCALE-02: separate real rooms and independent publishers/readers,
        // new connections after disconnect, and no transient durable write.
        using var roomAWriter=await RtConnect(host);
        using var roomBWriter=await RtConnect(host);
        using var roomAReader=await RtConnect(host);
        using var roomBReader=await RtConnect(host);
        var roomJoins=await Task.WhenAll(RtCall(roomAWriter,"JoinPreview",teacherPermit),
            RtCall(roomBWriter,"JoinPreview",foreignPermit),RtCall(roomAReader,"JoinPreview",studentPermit),
            RtCall(roomBReader,"JoinPreview",foreignPermit));
        Assert.All(roomJoins,j=>Assert.False(j.TryGetProperty("error",out _)));
        var inkA=new {strokeId=Guid.NewGuid(),sequence=1,ciphertext=new byte[32],iv=new byte[12]};
        var inkB=new {strokeId=Guid.NewGuid(),sequence=1,ciphertext=new byte[32],iv=new byte[12]};
        var roomPublishes=await Task.WhenAll(RtCall(roomAWriter,"PublishPreview",inkA),RtCall(roomBWriter,"PublishPreview",inkB));
        Assert.All(roomPublishes,p=>Assert.False(p.GetProperty("result").GetProperty("limited").GetBoolean()));
        var roomViews=await Task.WhenAll(RtCall(roomAReader,"WaitPreview",-1L),RtCall(roomBReader,"WaitPreview",-1L));
        Assert.Equal(inkA.strokeId,Assert.Single(roomViews[0].GetProperty("result").GetProperty("previews").EnumerateArray()).GetProperty("strokeId").GetGuid());
        Assert.Equal(inkB.strokeId,Assert.Single(roomViews[1].GetProperty("result").GetProperty("previews").EnumerateArray()).GetProperty("strokeId").GetGuid());
        roomAWriter.Abort();
        // Wait for the old transient state to disappear (disconnect or its
        // bounded TTL). The new connection cannot inherit that stroke.
        var disconnectedDeadline=DateTime.UtcNow.AddSeconds(5);
        while(true)
        {
            var oldView=(await RtCall(roomAReader,"WaitPreview",-1L)).GetProperty("result");
            if(oldView.GetProperty("previews").GetArrayLength()==0)break;
            Assert.True(DateTime.UtcNow<disconnectedDeadline,"Disconnected preview was retained");
            await Task.Delay(150);
        }
        using var reconnected=await RtConnect(host);
        Assert.False((await RtCall(reconnected,"JoinPreview",teacherPermit)).TryGetProperty("error",out _));
        var reconnectInk=new {strokeId=Guid.NewGuid(),sequence=1,ciphertext=new byte[32],iv=new byte[12]};
        Assert.False((await RtCall(reconnected,"PublishPreview",reconnectInk)).GetProperty("result").GetProperty("limited").GetBoolean());
        Assert.Equal(reconnectInk.strokeId,Assert.Single((await RtCall(roomAReader,"WaitPreview",-1L)).GetProperty("result").GetProperty("previews").EnumerateArray()).GetProperty("strokeId").GetGuid());
        // Refresh the independent B frame after the disconnect wait; the
        // old B entry may legitimately have expired under the same TTL.
        var refreshB=new {inkB.strokeId,sequence=2,inkB.ciphertext,inkB.iv};
        Assert.False((await RtCall(roomBWriter,"PublishPreview",refreshB)).GetProperty("result").GetProperty("limited").GetBoolean());
        var bAfter=(await RtCall(roomBReader,"WaitPreview",-1L)).GetProperty("result");
        var bFrame=Assert.Single(bAfter.GetProperty("previews").EnumerateArray());
        Assert.Equal(inkB.strokeId,bFrame.GetProperty("strokeId").GetGuid());
        Assert.Equal(2,bFrame.GetProperty("sequence").GetInt32());
        await Task.WhenAll(RtCall(reconnected,"Leave"),RtCall(roomAReader,"Leave"),RtCall(roomBWriter,"Leave"),RtCall(roomBReader,"Leave"));
        Assert.Equal(0,(await RtCall(teacher,"Replay",0)).GetProperty("result").GetProperty("head").GetInt32());
        Assert.Equal(0,(await RtCall(foreign,"Replay",0)).GetProperty("result").GetProperty("head").GetInt32());

        var op = Guid.NewGuid();
        var data = new { protocolVersion = 1, operationId = op, ciphertext = new byte[32], iv = new byte[12] };
        var ack = (await RtCall(teacher, "Submit", data)).GetProperty("result");
        Assert.Equal(1, ack.GetProperty("revision").GetInt32());
        Assert.Equal(1, (await RtCall(teacher, "Submit", data)).GetProperty("result").GetProperty("revision").GetInt32());
        Assert.True((await RtCall(teacher, "Submit", new { data.protocolVersion, data.operationId, ciphertext = new byte[33], data.iv })).TryGetProperty("error", out _));
        var page = (await RtCall(student, "Replay", 0)).GetProperty("result");
        Assert.Equal(op, page.GetProperty("frames")[0].GetProperty("operationId").GetGuid());
        Assert.Equal(1, page.GetProperty("head").GetInt32());
        Assert.Equal(data.ciphertext, page.GetProperty("frames")[0].GetProperty("ciphertext").GetBytesFromBase64());
        Assert.Equal(data.iv, page.GetProperty("frames")[0].GetProperty("iv").GetBytesFromBase64());
        Assert.True((await RtCall(student, "Replay", 2)).TryGetProperty("error", out _));
        Assert.Equal(0, (await RtCall(foreign, "Replay", 0)).GetProperty("result").GetProperty("head").GetInt32());
        Assert.Equal(2, (await RtCall(student, "Submit", new { data.protocolVersion, operationId = Guid.NewGuid(), data.ciphertext, data.iv }))
            .GetProperty("result").GetProperty("revision").GetInt32());

        // Fresh API host + fresh websocket read the committed journal, not a Hub field.
        using var restarted = SignalRHost();
        using var fresh = await RtConnect(restarted);
        Assert.False((await RtCall(fresh, "Join", teacherPermit)).TryGetProperty("error", out _));
        var recovered = (await RtCall(fresh, "Replay", 0)).GetProperty("result");
        Assert.Equal(2, recovered.GetProperty("frames").GetArrayLength());
        Assert.Equal(new[] { 1, 2 }, recovered.GetProperty("frames").EnumerateArray()
            .Select(f => f.GetProperty("revision").GetInt32()).ToArray());
        var tail = (await RtCall(fresh, "Replay", 1)).GetProperty("result");
        Assert.Single(tail.GetProperty("frames").EnumerateArray());
        Assert.Equal(2, tail.GetProperty("next").GetInt32());
        await RtCall(fresh, "Leave");
        Assert.True((await RtCall(fresh, "Replay", 0)).TryGetProperty("error", out _));

        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var membership = await db.WorkspaceStudentMemberships.FirstAsync(x => x.WorkspaceId == owner.WorkspaceId);
            membership.IsActive = false;
            await db.SaveChangesAsync();
        }
        Assert.True((await RtCall(student, "Replay", 0)).TryGetProperty("error", out _));
        Assert.True((await RtCall(student, "Submit", data)).TryGetProperty("error", out _));
        Assert.True((await RtCall(studentPreview,"ExchangePreview",new object[]{null!})).TryGetProperty("error",out _));
        Assert.True((await RtCall(wakeReader,"WaitPreview",-1L)).TryGetProperty("error",out _));
    }

    [Fact]
    public async Task SignalRBoardRt02LegacyReadAppendReceiptsAndIsolation()
    {
        await ResetAsync(factory);
        var owner = await SeedAsync(factory, "rt02-owner", "rt02-owner@example.invalid", "owner");
        var other = await SeedAsync(factory, "rt02-other", "rt02-other@example.invalid", "owner");
        var pupil = await SeedStudentAsync(factory, owner.WorkspaceId, "RT02 pupil", true);
        var outsider = await SeedStudentAsync(factory, other.WorkspaceId, "RT02 outsider", true);
        await SeedHistoryAsync(factory, owner.WorkspaceId, [pupil]);
        await SeedHistoryAsync(factory, other.WorkspaceId, [outsider]);
        Guid lesson, otherLesson;
        var checkpointBytes = Enumerable.Range(0, 32).Select(x => (byte)x).ToArray();
        var tailBytes = Enumerable.Range(32, 32).Select(x => (byte)x).ToArray();
        var iv = new byte[12];
        var file = Encoding.UTF8.GetBytes("%PDF-1.4\n%%EOF");
        var sha = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(file)).ToLowerInvariant();
        const string fileId = "legacy-file";
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            lesson = await db.Lessons.Where(x => x.WorkspaceId == owner.WorkspaceId).Select(x => x.Id).FirstAsync();
            otherLesson = await db.Lessons.Where(x => x.WorkspaceId == other.WorkspaceId).Select(x => x.Id).FirstAsync();
            // Mirror the legacy Node SQL schema in a disposable, differently named schema.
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
                CREATE TABLE IF NOT EXISTS tas_board_rt02_test.board_checkpoints (
                    workspace text NOT NULL, board text NOT NULL, base integer NOT NULL, actor text NOT NULL,
                    message_id text NOT NULL, ciphertext bytea NOT NULL, iv bytea NOT NULL, file_ids jsonb NOT NULL,
                    PRIMARY KEY(workspace,board), FOREIGN KEY(workspace,board) REFERENCES tas_board_rt02_test.board_heads(workspace,board));
                CREATE TABLE IF NOT EXISTS tas_board_rt02_test.board_receipts (
                    workspace text NOT NULL, board text NOT NULL, kind text NOT NULL, actor text NOT NULL,
                    message_id text NOT NULL, seq integer NOT NULL, digest text NOT NULL,
                    PRIMARY KEY(workspace,board,kind,actor,message_id),
                    FOREIGN KEY(workspace,board) REFERENCES tas_board_rt02_test.board_heads(workspace,board));
                CREATE TABLE IF NOT EXISTS tas_board_rt02_test.board_files (
                    workspace text NOT NULL, board text NOT NULL, id text NOT NULL, actor text NOT NULL,
                    name text NOT NULL, mime_type text NOT NULL, data bytea NOT NULL, sha256 text NOT NULL,
                    size integer NOT NULL, width integer NOT NULL, height integer NOT NULL, pixels bigint NOT NULL,
                    created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace,board,id),
                    FOREIGN KEY(workspace,board) REFERENCES tas_board_rt02_test.board_heads(workspace,board));
                """);
            var workspace = owner.WorkspaceId.ToString("N");
            var board = "lesson-" + lesson.ToString("N");
            var actor = owner.TeacherId.ToString("N");
            var refs = JsonSerializer.Serialize(new[] { fileId });
            // Known Node-compatible digest from IV + "32:" + bytes 0..31 + JSON refs.
            var receiptDigest = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(
                iv.Concat(Encoding.UTF8.GetBytes("32:")).Concat(checkpointBytes).Concat(Encoding.UTF8.GetBytes(refs)).ToArray())).ToLowerInvariant();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO tas_board_rt02_test.board_heads VALUES ({workspace},{board},3,64);
                INSERT INTO tas_board_rt02_test.board_checkpoints VALUES
                    ({workspace},{board},2,{actor},'legacy-checkpoint-2',{checkpointBytes},{iv},CAST({refs} AS jsonb));
                INSERT INTO tas_board_rt02_test.board_frames VALUES
                    ({workspace},{board},3,{actor},'legacy-message-3',{tailBytes},{iv},CAST({refs} AS jsonb));
                INSERT INTO tas_board_rt02_test.board_receipts VALUES
                    ({workspace},{board},'frame',{actor},'legacy-compacted-1',1,{receiptDigest});
                INSERT INTO tas_board_rt02_test.board_files(workspace,board,id,actor,name,mime_type,data,sha256,size,width,height,pixels)
                    VALUES ({workspace},{board},{fileId},{actor},'legacy.pdf','application/pdf',{file},{sha},{file.Length},0,0,0);
                """);
        }
        using var host = SignalRHost();
        using var client = host.CreateClient();
        async Task<string> TeacherPermit(string workspace, string email, Guid id)
        {
            using var login = await LoginAsync(client, workspace, email, Password);
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            var jwt = (await login.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
            using var request = new HttpRequestMessage(HttpMethod.Post, $"/api/v1/teacher/board-prototype/lessons/{id}/permit");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", jwt);
            using var reply = await client.SendAsync(request);
            Assert.Equal(HttpStatusCode.OK, reply.StatusCode);
            return (await reply.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString()!;
        }
        var permit = await TeacherPermit("rt02-owner", "rt02-owner@example.invalid", lesson);
        var otherPermit = await TeacherPermit("rt02-other", "rt02-other@example.invalid", otherLesson);
        using var socket = await RtConnect(host);
        Assert.True((await RtCall(socket, "ReplayLegacy", 0)).TryGetProperty("error", out _));
        Assert.False((await RtCall(socket, "Join", permit)).TryGetProperty("error", out _));
        var page = (await RtCall(socket, "ReplayLegacy", 0)).GetProperty("result");
        Assert.True(page.GetProperty("ok").GetBoolean());
        Assert.Equal(3, page.GetProperty("head").GetInt32());
        Assert.Equal(3, page.GetProperty("next").GetInt32());
        Assert.False(page.GetProperty("more").GetBoolean());
        var checkpoint = page.GetProperty("checkpoint");
        Assert.Equal("checkpoint", checkpoint.GetProperty("kind").GetString());
        Assert.Equal(2, checkpoint.GetProperty("seq").GetInt32());
        Assert.Equal("legacy-checkpoint-2", checkpoint.GetProperty("messageId").GetString());
        Assert.Equal(checkpointBytes, checkpoint.GetProperty("ciphertext").GetBytesFromBase64());
        Assert.Equal(iv, checkpoint.GetProperty("iv").GetBytesFromBase64());
        Assert.Equal(fileId, checkpoint.GetProperty("fileIds")[0].GetString());
        var tail = page.GetProperty("frames")[0];
        Assert.Equal("legacy-message-3", tail.GetProperty("messageId").GetString());
        Assert.Equal(tailBytes, tail.GetProperty("ciphertext").GetBytesFromBase64());
        Assert.Equal(3, tail.GetProperty("seq").GetInt32());
        var attachment = (await RtCall(socket, "GetLegacyFile", fileId)).GetProperty("result").GetProperty("file");
        Assert.Equal(file, attachment.GetProperty("data").GetBytesFromBase64());
        Assert.Equal(sha, attachment.GetProperty("sha256").GetString());
        Assert.Equal("legacy.pdf", attachment.GetProperty("name").GetString());
        Assert.Equal(JsonValueKind.Null, (await RtCall(socket, "ReplayLegacy", 2)).GetProperty("result").GetProperty("checkpoint").ValueKind);
        Assert.True((await RtCall(socket, "ReplayLegacy", 4)).TryGetProperty("error", out _));
        var legacyRetry = new { messageId = "legacy-message-3", ciphertext = tailBytes, iv, fileIds = new[] { fileId } };
        Assert.Equal(3, (await RtCall(socket, "SubmitLegacy", legacyRetry)).GetProperty("result").GetProperty("seq").GetInt32());
        var compactedRetry = new { messageId = "legacy-compacted-1", ciphertext = checkpointBytes, iv, fileIds = new[] { fileId } };
        Assert.Equal(1, (await RtCall(socket, "SubmitLegacy", compactedRetry)).GetProperty("result").GetProperty("seq").GetInt32());
        Assert.True((await RtCall(socket, "SubmitLegacy", new { compactedRetry.messageId, ciphertext = tailBytes, iv, compactedRetry.fileIds })).TryGetProperty("error", out _));
        var newFrame = new { messageId = "new-signalr-frame", ciphertext = tailBytes, iv, fileIds = new[] { fileId, fileId } };
        Assert.Equal(4, (await RtCall(socket, "SubmitLegacy", newFrame)).GetProperty("result").GetProperty("seq").GetInt32());
        Assert.Equal(4, (await RtCall(socket, "SubmitLegacy", newFrame)).GetProperty("result").GetProperty("seq").GetInt32());
        Assert.True((await RtCall(socket, "SubmitLegacy", new { newFrame.messageId, ciphertext = checkpointBytes, iv, newFrame.fileIds })).TryGetProperty("error", out _));
        Assert.True((await RtCall(socket, "SubmitLegacy", new { messageId = "missing-file", ciphertext = tailBytes, iv, fileIds = new[] { "missing" } })).TryGetProperty("error", out _));
        var latest = (await RtCall(socket, "ReplayLegacy", 3)).GetProperty("result");
        Assert.Equal(4, latest.GetProperty("head").GetInt32());
        Assert.Equal("new-signalr-frame", latest.GetProperty("frames")[0].GetProperty("messageId").GetString());
        Assert.Single(latest.GetProperty("frames")[0].GetProperty("fileIds").EnumerateArray());
        using var fileSocket = await RtConnect(host);
        Assert.False((await RtCall(fileSocket, "Join", permit)).TryGetProperty("error", out _));
        var uploaded = new { id = "new-file", name = "new.pdf", mimeType = "application/pdf", data = file };
        var fileAck = (await RtCall(fileSocket, "PutLegacyFile", uploaded)).GetProperty("result").GetProperty("file");
        Assert.Equal(sha, fileAck.GetProperty("sha256").GetString());
        Assert.Equal(fileAck.GetProperty("createdAt").GetString(), (await RtCall(fileSocket, "PutLegacyFile", uploaded))
            .GetProperty("result").GetProperty("file").GetProperty("createdAt").GetString());
        Assert.Equal(file, (await RtCall(fileSocket, "GetLegacyFile", uploaded.id)).GetProperty("result")
            .GetProperty("file").GetProperty("data").GetBytesFromBase64());
        Assert.True((await RtCall(fileSocket, "PutLegacyFile", new { uploaded.id, name = "changed.pdf", uploaded.mimeType, uploaded.data })).TryGetProperty("error", out _));
        Assert.True((await RtCall(fileSocket, "PutLegacyFile", new { id = "bad-pdf", uploaded.name, uploaded.mimeType, data = new byte[32] })).TryGetProperty("error", out _));
        Assert.True((await RtCall(fileSocket, "PutLegacyFile", new { id = "bad-name", name = "../bad.pdf", uploaded.mimeType, uploaded.data })).TryGetProperty("error", out _));
        var png = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=");
        // Use the canonical PNG fixture with a valid CRC and zlib data.
        var pngUpload = new { id = "tiny-png", name = "tiny.png", mimeType = "image/png", data = png };
        var pngAck = (await RtCall(fileSocket, "PutLegacyFile", pngUpload)).GetProperty("result").GetProperty("file");
        Assert.Equal(1, pngAck.GetProperty("width").GetInt32());
        Assert.Equal(1, pngAck.GetProperty("height").GetInt32());
        Assert.True((await RtCall(fileSocket, "PutLegacyFile", new { id = "wrong-mime", pngUpload.name, mimeType = "image/jpeg", pngUpload.data })).TryGetProperty("error", out _));
        Assert.False((await RtCall(fileSocket, "Join", otherPermit)).TryGetProperty("error", out _));
        Assert.True((await RtCall(fileSocket, "GetLegacyFile", uploaded.id)).TryGetProperty("error", out _));
        using var checkpointSocket = await RtConnect(host);
        Assert.False((await RtCall(checkpointSocket, "Join", permit)).TryGetProperty("error", out _));
        var staleCheckpoint = new { @base = 3, messageId = "stale-cp", ciphertext = checkpointBytes, iv, fileIds = new[] { fileId } };
        Assert.False((await RtCall(checkpointSocket, "CheckpointLegacy", staleCheckpoint)).GetProperty("result").GetProperty("accepted").GetBoolean());
        var cp = new { @base = 4, messageId = "new-signalr-checkpoint", ciphertext = checkpointBytes, iv, fileIds = new[] { fileId } };
        Assert.True((await RtCall(checkpointSocket, "CheckpointLegacy", cp)).GetProperty("result").GetProperty("accepted").GetBoolean());
        Assert.True((await RtCall(checkpointSocket, "CheckpointLegacy", cp)).GetProperty("result").GetProperty("accepted").GetBoolean());
        Assert.True((await RtCall(checkpointSocket, "CheckpointLegacy", new { cp.@base, cp.messageId, ciphertext = tailBytes, iv, cp.fileIds })).TryGetProperty("error", out _));
        Assert.Equal(4, (await RtCall(checkpointSocket, "SubmitLegacy", newFrame)).GetProperty("result").GetProperty("seq").GetInt32());
        Assert.Equal(3, (await RtCall(checkpointSocket, "SubmitLegacy", legacyRetry)).GetProperty("result").GetProperty("seq").GetInt32());
        var compacted = (await RtCall(checkpointSocket, "ReplayLegacy", 0)).GetProperty("result");
        Assert.Equal(4, compacted.GetProperty("checkpoint").GetProperty("seq").GetInt32());
        Assert.Empty(compacted.GetProperty("frames").EnumerateArray());
        var newTail = new { messageId = "tail-after-checkpoint", ciphertext = tailBytes, iv, fileIds = new[] { fileId } };
        Assert.Equal(5, (await RtCall(checkpointSocket, "SubmitLegacy", newTail)).GetProperty("result").GetProperty("seq").GetInt32());
        var reopened = (await RtCall(checkpointSocket, "ReplayLegacy", 0)).GetProperty("result");
        Assert.Equal(4, reopened.GetProperty("checkpoint").GetProperty("seq").GetInt32());
        Assert.Equal(5, reopened.GetProperty("frames")[0].GetProperty("seq").GetInt32());
        Assert.False((await RtCall(socket, "Join", otherPermit)).TryGetProperty("error", out _));
        Assert.True((await RtCall(socket, "SubmitLegacy", newFrame)).TryGetProperty("error", out _));
        Assert.Equal(0, (await RtCall(socket, "ReplayLegacy", 0)).GetProperty("result").GetProperty("head").GetInt32());
        Assert.True((await RtCall(socket, "GetLegacyFile", fileId)).TryGetProperty("error", out _));
        await RtCall(socket, "Leave");
        Assert.True((await RtCall(socket, "GetLegacyFile", fileId)).TryGetProperty("error", out _));

        // Short-lived permits are already supported by the isolated fixture.
        // Reproduce expiry on an otherwise valid connected reader, then renew
        // through the normal authenticated endpoint and catch up from cursor 4.
        // Neither the runtime permit lifetime nor access checks are relaxed.
        using var shortHost=host.WithWebHostBuilder(builder=>builder.ConfigureAppConfiguration((_,cfg)=>
            cfg.AddInMemoryCollection(new Dictionary<string,string?>{["BoardPrototype:PermitLifetimeSeconds"]="5"})));
        using var shortClient=shortHost.CreateClient();
        using var shortLogin=await LoginAsync(shortClient,"rt02-owner","rt02-owner@example.invalid",Password);
        Assert.Equal(HttpStatusCode.OK,shortLogin.StatusCode);
        var shortJwt=(await shortLogin.Content.ReadFromJsonAsync<TeacherLoginResponse>())!.AccessToken;
        async Task<(string Token,long ExpiresAt)> IssueRecoveryPermit()
        {
            using var request=new HttpRequestMessage(HttpMethod.Post,$"/api/v1/teacher/board-prototype/lessons/{lesson}/permit");
            request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",shortJwt);
            using var reply=await shortClient.SendAsync(request);
            Assert.Equal(HttpStatusCode.OK,reply.StatusCode);
            var body=await reply.Content.ReadFromJsonAsync<JsonElement>();
            return (body.GetProperty("token").GetString()!,body.GetProperty("expiresAt").GetInt64());
        }
        var original=await IssueRecoveryPermit();
        using var remainingReader=await RtConnect(shortHost);
        using var expiredPreviewReader=await RtConnect(shortHost);
        using var expiredPreviewWriter=await RtConnect(shortHost);
        Assert.False((await RtCall(remainingReader,"Join",original.Token)).TryGetProperty("error",out _));
        Assert.False((await RtCall(expiredPreviewReader,"JoinPreview",original.Token)).TryGetProperty("error",out _));
        Assert.False((await RtCall(expiredPreviewWriter,"JoinPreview",original.Token)).TryGetProperty("error",out _));
        Assert.False((await RtCall(expiredPreviewReader,"WaitPreview",-1L)).TryGetProperty("error",out _));
        var before=await RtCall(remainingReader,"ReplayLegacy",5);
        Assert.Equal(5,before.GetProperty("result").GetProperty("head").GetInt32());
        var waitMs=Math.Max(0,original.ExpiresAt*1000-DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+200);
        Assert.InRange(waitMs,0L,6000L);
        await Task.Delay(TimeSpan.FromMilliseconds(waitMs));
        var expired=await RtCall(remainingReader,"ReplayLegacy",4);
        Assert.Contains("ACCESS_DENIED",expired.GetProperty("error").GetString());
        Assert.False(expired.TryGetProperty("result",out _));
        // All lanes fail closed on an expired binding, with no projection or
        // durable write. These are normal authenticated disposable sessions.
        var expiryInk=new { strokeId=Guid.NewGuid(),sequence=1,ciphertext=new byte[32],iv=new byte[12] };
        foreach(var deniedCall in new[]{
            await RtCall(expiredPreviewReader,"WaitPreview",-1L),
            await RtCall(expiredPreviewWriter,"PublishPreview",expiryInk),
            await RtCall(expiredPreviewWriter,"PublishPreview",new object[]{null!}),
            await RtCall(remainingReader,"SubmitLegacy",new {messageId="expired-submit",ciphertext=tailBytes,iv,fileIds=new[]{fileId}}),
            await RtCall(remainingReader,"GetLegacyFile",fileId),
            await RtCall(remainingReader,"CheckpointLegacy",new {@base=5,messageId="expired-checkpoint",ciphertext=checkpointBytes,iv,fileIds=new[]{fileId}}),
            await RtCall(remainingReader,"PutLegacyFile",new {id="expired-file",name="expired.pdf",mimeType="application/pdf",data=file})})
        {
            Assert.Contains("ACCESS_DENIED",deniedCall.GetProperty("error").GetString());
            Assert.False(deniedCall.TryGetProperty("result",out _));
        }
        var renewed=await IssueRecoveryPermit();
        Assert.True(renewed.ExpiresAt>original.ExpiresAt);
        using var reconnected=await RtConnect(shortHost);
        Assert.False((await RtCall(reconnected,"Join",renewed.Token)).TryGetProperty("error",out _));
        var restored=(await RtCall(reconnected,"ReplayLegacy",4)).GetProperty("result");
        Assert.Equal(5,restored.GetProperty("head").GetInt32());
        Assert.Equal(5,restored.GetProperty("next").GetInt32());
        Assert.False(restored.GetProperty("more").GetBoolean());
        var restoredFrames=restored.GetProperty("frames");
        Assert.Equal(1,restoredFrames.GetArrayLength());
        Assert.Equal(5,restoredFrames[0].GetProperty("seq").GetInt32());
        Assert.Equal(newTail.messageId,restoredFrames[0].GetProperty("messageId").GetString());
        using var renewedPreviewReader=await RtConnect(shortHost);
        using var renewedPreviewWriter=await RtConnect(shortHost);
        Assert.False((await RtCall(renewedPreviewReader,"JoinPreview",renewed.Token)).TryGetProperty("error",out _));
        Assert.False((await RtCall(renewedPreviewWriter,"JoinPreview",renewed.Token)).TryGetProperty("error",out _));
        Assert.False((await RtCall(renewedPreviewWriter,"PublishPreview",expiryInk)).GetProperty("result").GetProperty("limited").GetBoolean());
        Assert.Equal(expiryInk.strokeId,Assert.Single((await RtCall(renewedPreviewReader,"WaitPreview",-1L)).GetProperty("result").GetProperty("previews").EnumerateArray()).GetProperty("strokeId").GetGuid());
        Assert.False((await RtCall(renewedPreviewWriter,"PublishPreview",new object[]{null!})).TryGetProperty("error",out _));
        Assert.Empty((await RtCall(renewedPreviewReader,"WaitPreview",-1L)).GetProperty("result").GetProperty("previews").EnumerateArray());
        // Refreshing one connection must not revive another expired binding.
        Assert.Contains("ACCESS_DENIED",(await RtCall(remainingReader,"ReplayLegacy",4)).GetProperty("error").GetString());
        Assert.Contains("ACCESS_DENIED",(await RtCall(expiredPreviewReader,"WaitPreview",-1L)).GetProperty("error").GetString());
    }

    // Exercise a live student's signed lesson permit through the combined
    // revision/resource query; changes come from the disposable test DB only.
    [Fact]
    public async Task SignalRBoardRt01StudentLessonPermitTracksModeRevisionAndRevocation()
    {
        await ResetAsync(factory);
        var owner=await SeedAsync(factory,"rt01-mode-owner","rt01-mode-owner@example.invalid","owner");
        var pupil=await SeedStudentAsync(factory,owner.WorkspaceId,"Mode pupil",true);
        await SeedHistoryAsync(factory,owner.WorkspaceId,[pupil]);
        const string code="RT01-MODE-PUPIL";
        Guid lesson;
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            var hasher=scope.ServiceProvider.GetRequiredService<IStudentCodeHasher>();
            Assert.True(hasher.TryNormalizeWorkspace("rt01-mode-owner",out var slug));
            Assert.True(hasher.TryNormalizeCode(code,out var normalized));
            (await db.WorkspaceStudentMemberships.SingleAsync(x=>x.Id==pupil)).CodeHash=hasher.Hash(slug,normalized);
            await db.SaveChangesAsync();
            lesson=await db.Lessons.Where(x=>x.WorkspaceId==owner.WorkspaceId).Select(x=>x.Id).FirstAsync();
        }
        using var host=SignalRHost();
        using var client=host.CreateClient();
        using var login=await client.PostAsJsonAsync("/api/v1/student-sessions",new{workspace="rt01-mode-owner",code,persistent=true});
        Assert.Equal(HttpStatusCode.OK,login.StatusCode);
        var jwt=(await login.Content.ReadFromJsonAsync<StudentSessionResponse>())!.AccessToken;
        async Task<string> Permit()
        {
            using var request=new HttpRequestMessage(HttpMethod.Post,$"/api/v1/student/board-prototype/lessons/{lesson}/permit");
            request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",jwt);
            using var reply=await client.SendAsync(request);
            Assert.Equal(HttpStatusCode.OK,reply.StatusCode);
            return (await reply.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString()!;
        }
        async Task AssertAccess(string token,bool allowed)
        {
            using var reply=await client.PostAsJsonAsync("/api/v1/board-prototype/access",new{token});
            Assert.Equal(allowed?HttpStatusCode.NoContent:HttpStatusCode.NotFound,reply.StatusCode);
        }
        var original=await Permit();
        using var reader=await RtConnect(host);
        Assert.False((await RtCall(reader,"JoinPreview",original)).TryGetProperty("error",out _));
        Assert.False((await RtCall(reader,"WaitPreview",-1L)).TryGetProperty("error",out _));
        await AssertAccess(original,true);
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(1,await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."WorkspaceAccessModes" (workspace_id,mode,revision,changed_by,changed_at)
                VALUES ({owner.WorkspaceId},'restricted',1,{owner.MembershipId},now())
                """));
        }
        await AssertAccess(original,false);
        Assert.True((await RtCall(reader,"WaitPreview",-1L)).TryGetProperty("error",out _));
        var restricted=await Permit();
        await AssertAccess(restricted,true);
        Assert.False((await RtCall(reader,"JoinPreview",restricted)).TryGetProperty("error",out _));
        Assert.False((await RtCall(reader,"WaitPreview",-1L)).TryGetProperty("error",out _));
        await using(var scope=factory.Services.CreateAsyncScope())
        {
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(1,await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."WorkspaceAccessModes" SET mode='legacy',revision=2
                WHERE workspace_id={owner.WorkspaceId}
                """));
        }
        await AssertAccess(restricted,false);
        Assert.True((await RtCall(reader,"WaitPreview",-1L)).TryGetProperty("error",out _));
        var current=await Permit();
        await AssertAccess(current,true);
        Assert.False((await RtCall(reader,"JoinPreview",current)).TryGetProperty("error",out _));
        // Force a real preview invocation to wait in the admission lane.
        // The fresh session check must run after, not before, the queue.
        var admission=host.Services.GetRequiredService<SignalRBoardAdmission>();
        Assert.True(admission.Enabled);
        var slots=new List<IDisposable>();
        Task<JsonElement>? queued=null;
        using var queueDeadline=new CancellationTokenSource(TimeSpan.FromSeconds(5));
        try
        {
            for(int i=0;i<SignalRBoardAdmission.PreviewSlots;i++)
                slots.Add((await admission.EnterAsync(true,queueDeadline.Token))!);
            queued=RtCall(reader,"WaitPreview",-1L);
            while(admission.Queued(true)==0)
            {
                Assert.False(queued.IsCompleted,"Queued preview completed before admission");
                await Task.Delay(10,queueDeadline.Token);
            }
            await using var scope=factory.Services.CreateAsyncScope();
            var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();
            Assert.Equal(1,await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."StudentBrowserSessions" SET "RevokedAt"=now()
                WHERE "MembershipId"={pupil} AND "RevokedAt" IS NULL
                """));
        }
        finally{foreach(var slot in slots)slot.Dispose();}
        Assert.True((await queued!.WaitAsync(TimeSpan.FromSeconds(5))).TryGetProperty("error",out _));
        await AssertAccess(current,false);
        Assert.Equal(0,admission.Queued(true));
    }

    private static async Task<WebSocket> RtConnect(WebApplicationFactory<Program> host)
    {
        using var ct = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        var socket = await host.Server.CreateWebSocketClient().ConnectAsync(new Uri("ws://localhost/hubs/board-rt01"), ct.Token);
        await RtSend(socket, new { protocol = "json", version = 1 }, ct.Token);
        var response = await RtRead(socket, ct.Token);
        Assert.False(response.TryGetProperty("error", out _));
        return socket;
    }
    private static async Task<JsonElement> RtCall(WebSocket socket, string target, params object[] arguments)
    {
        using var ct = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        var invocationId = Guid.NewGuid().ToString("N");
        await RtSend(socket, new { type = 1, invocationId, target, arguments }, ct.Token);
        while (true)
        {
            var reply = await RtRead(socket, ct.Token);
            if (reply.TryGetProperty("invocationId", out var id) && id.GetString() == invocationId)
                return reply;
        }
    }
    private static Task RtSend(WebSocket socket, object value, CancellationToken ct) =>
        socket.SendAsync(new ArraySegment<byte>(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(value) + "\u001e")),
            WebSocketMessageType.Text, true, ct);
    private static async Task<JsonElement> RtRead(WebSocket socket, CancellationToken ct)
    {
        // TestServer delivers complete SignalR protocol messages; handle fragmented
        // WebSocket frames. The scenario invokes one operation at a time.
        using var bytes = new MemoryStream();
        var buffer = new byte[8192];
        WebSocketReceiveResult result;
        do
        {
            result = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), ct);
            Assert.Equal(WebSocketMessageType.Text, result.MessageType);
            bytes.Write(buffer, 0, result.Count);
        } while (!result.EndOfMessage);
        var records = Encoding.UTF8.GetString(bytes.ToArray()).Split('\u001e', StringSplitOptions.RemoveEmptyEntries);
        foreach (var record in records)
        {
            using var doc = JsonDocument.Parse(record);
            if (doc.RootElement.TryGetProperty("type", out var type) && type.GetInt32() == 6) continue;
            return doc.RootElement.Clone();
        }
        return JsonSerializer.SerializeToElement(new { type = 6 });
    }
}
