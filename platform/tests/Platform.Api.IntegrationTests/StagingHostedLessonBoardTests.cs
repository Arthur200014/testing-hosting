using System.Net;
using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Npgsql;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StagingHostedLessonBoardTests
{
    private const string Origin = StagingCallStoreOperator.PilotOrigin;
    private const string Video = "/video-pilot/cabinet/";
    private const string Board = "/board-pilot/board/";
    private const string Hub = "/board-pilot/hubs/board";
    private const string LessonRoute = "/board-pilot/api/v1/teacher/board-prototype/lessons/";
    private static readonly string GateSecret = new('a', 64);
    private static readonly Guid Workspace = new("11111111-1234-1234-1234-111111111111");
    private static readonly Guid Outside = new("22222222-1234-1234-1234-222222222222");
    private static readonly Guid Lesson = new("33333333-1234-1234-1234-333333333333");

    [Fact]
    public void BoardAdmissionRequiresExactOnePrivateVideoPilotAndDistinctStore()
    {
        foreach (var (key, value) in new (string, string?)[]
        {
            (StagingHostedLessonBoard.Flag,null),
            ("BoardPrototype:Enabled","false"),
            ("BoardPrototype:HostedPilot","true"),
            ("BoardSignalR:Enabled","true"),
            ("BoardPrototype:StagingWorkspaceId",Outside.ToString()),
            ("VideoCallPreview:Enabled","false"),
            ("VideoCallPreview:WorkspaceAllowlist",$"{Workspace},{Outside}"),
            ("VideoCallPreview:CabinetOrigin","https://unrelated-stand-aaaa.twc1.net"),
            ("StagingPilotGate:Origin","https://unrelated-stand-aaaa.twc1.net"),
            ("StagingDatabaseTls:Host","172.18.11.44"),
            ("StagingDatabaseTls:CertificateSha256",null),
            ("VideoCallPreview:StoreConnectionString",Db("platform_tests","runtime")),
            ("VideoCallPreview:StoreConnectionString",Db("tas_video_pilot","wrong_role"))
        })
        {
            var cfg = Settings();
            cfg[key] = value;
            var builder = Build("Staging", cfg);
            Assert.Null(StagingHostedLessonBoard.Read(builder.Configuration, builder.Environment));
        }
        foreach (var env in new[] {"Development", "Production", "IntegrationTests"})
        {
            var builder = Build(env, Settings());
            Assert.Null(StagingHostedLessonBoard.Read(builder.Configuration, builder.Environment));
        }
        var good = Build("Staging", Settings());
        var stage = Assert.IsType<StagingHostedLessonBoard>(
            StagingHostedLessonBoard.Read(good.Configuration, good.Environment));
        Assert.Equal(Workspace, stage.Workspace);
        Assert.Equal(new Uri(Origin), stage.Origin);
        Assert.Equal("platform_tests", stage.LessonDatabase);
    }

    [Fact]
    public async Task DisabledOrMismatchedBoardPilotLeavesOrdinaryVideoCabinetWithoutMarker()
    {
        using var assets = new Assets();
        foreach (var (key,value) in new[] {(StagingHostedLessonBoard.Flag,"false"),
                 ("BoardPrototype:StagingWorkspaceId", Outside.ToString())})
        {
            var cfg = Settings();
            cfg[key] = value;
            if (value == "false") cfg["BoardPrototype:Enabled"] = "false";
            await using var app = await Host(cfg, assets.Path);
            using var client = app.GetTestClient();
            var cookie = await Gate(client);
            using var cabinet = await Send(client, HttpMethod.Get, Video + "teacher.html", cookie);
            Assert.Equal(HttpStatusCode.OK, cabinet.StatusCode);
            Assert.DoesNotContain("tas-board-hosted", await cabinet.Content.ReadAsStringAsync());
            using var board = await Send(client, HttpMethod.Get, Board, cookie);
            Assert.Equal(HttpStatusCode.NotFound, board.StatusCode);
        }
    }

    [Fact]
    public async Task RoutesArePrivateLessonOnlyAndFailClosedBeforeSchemaReady()
    {
        using var assets = new Assets();
        await using var app = await Host(Settings(), assets.Path);
        using var client = app.GetTestClient();
        var paths = ((IEndpointRouteBuilder)app).DataSources.SelectMany(s => s.Endpoints)
            .OfType<RouteEndpoint>().Select(x => x.RoutePattern.RawText).OfType<string>().ToList();
        Assert.Contains("/board-pilot/api/v1/teacher/board-prototype/lessons/{lessonId:guid}/permit", paths);
        Assert.Contains("/board-pilot/api/v1/student/board-prototype/lessons/{lessonId:guid}/permit", paths);
        Assert.Contains(Hub, paths);
        Assert.DoesNotContain(paths, x => x.StartsWith("/board-pilot/cabinet/", StringComparison.Ordinal));
        Assert.DoesNotContain(paths, x => x.Contains("/board-prototype/classes", StringComparison.Ordinal) ||
            x.Contains("/board-prototype/boards", StringComparison.Ordinal) ||
            x == "/api/v1/board-prototype/access");

        using var ungated = await Send(client, HttpMethod.Get, Board, null);
        Assert.Equal(HttpStatusCode.Forbidden, ungated.StatusCode);
        using var ungatedCabinet = await Send(client, HttpMethod.Get, Video + "student.html", null);
        Assert.Equal(HttpStatusCode.Forbidden, ungatedCabinet.StatusCode);
        Assert.DoesNotContain(LessonVideoPreviewCabinet.PrivateAccessMarker, await ungatedCabinet.Content.ReadAsStringAsync());
        var cookie = await Gate(client);
        using var unavailable = await Send(client, HttpMethod.Get, Board, cookie);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, unavailable.StatusCode);
        using var honestVideo = await Send(client, HttpMethod.Get, Video + "student.html", cookie);
        Assert.Equal(HttpStatusCode.OK, honestVideo.StatusCode);
        var admittedHtml = await honestVideo.Content.ReadAsStringAsync();
        Assert.Contains(LessonVideoPreviewCabinet.PrivateAccessMarker, admittedHtml);
        Assert.DoesNotContain("tas-board-hosted", admittedHtml);
        using var secondCabinet = await Send(client, HttpMethod.Get, "/board-pilot/cabinet/teacher.html", cookie);
        Assert.Equal(HttpStatusCode.NotFound, secondCabinet.StatusCode);
        using var arbitraryAsset = await Send(client, HttpMethod.Get, Board + "unrelated.js", cookie);
        Assert.Equal(HttpStatusCode.NotFound, arbitraryAsset.StatusCode);

        using var anonymous = await Send(client, HttpMethod.Post, LessonRoute + Lesson + "/permit", cookie);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        using var wrongRole = await Send(client, HttpMethod.Post, LessonRoute + Lesson + "/permit", cookie, actor:"student");
        Assert.Equal(HttpStatusCode.Forbidden, wrongRole.StatusCode);
        using var wrongWorkspace = await Send(client, HttpMethod.Post, LessonRoute + Lesson + "/permit", cookie, actor:"outside");
        Assert.Equal(HttpStatusCode.NotFound, wrongWorkspace.StatusCode);
        using var exact = await Send(client, HttpMethod.Post, LessonRoute + Lesson + "/permit", cookie, actor:"teacher");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, exact.StatusCode);
        using var badOrigin = await Send(client, HttpMethod.Post, Hub + "/negotiate", cookie, origin:"https://another.test");
        Assert.Equal(HttpStatusCode.Forbidden, badOrigin.StatusCode);
        using var noReadyHub = await Send(client, HttpMethod.Post, Hub + "/negotiate", cookie, origin:Origin);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, noReadyHub.StatusCode);
    }

    private sealed class LocalTlsAdmissionFactAttribute : FactAttribute
    {
        public LocalTlsAdmissionFactAttribute()
        {
            if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable("TAS_SA08_BOARD_ADMISSION_FIXTURE")))
                Skip = "Requires an explicitly supplied disposable PostgreSQL TLS fixture on loopback.";
        }
    }

    [LocalTlsAdmissionFact]
    public async Task AdmittedEditorMarkerRequiresPinnedTlsSchemaAndSignalRWriter()
    {
        var raw = Environment.GetEnvironmentVariable("TAS_SA08_BOARD_ADMISSION_FIXTURE")
            ?? throw new InvalidOperationException("Run only with the explicit disposable fixture.");
        var connection = new NpgsqlConnectionStringBuilder(raw);
        Assert.Equal("platform_tests", connection.Database);
        Assert.Equal("platform_tests", connection.Username);
        Assert.Equal("127.0.0.1", connection.Host);
        Assert.Equal(SslMode.VerifyFull, connection.SslMode);
        Assert.NotEmpty(connection.RootCertificate!);
        await using var source = NpgsqlDataSource.Create(raw);
        await using var controlDb = await source.OpenConnectionAsync();
        const string schema = StagingHostedLessonBoard.Schema;
        await using var prep = new NpgsqlCommand($"""
            CREATE SCHEMA {schema};
            CREATE TABLE {schema}.board_heads(value int);
            CREATE TABLE {schema}.board_frames(value int);
            CREATE TABLE {schema}.board_checkpoints(value int);
            CREATE TABLE {schema}.board_receipts(value int);
            CREATE TABLE {schema}.board_files(value int);
            CREATE TABLE {schema}.writer_fence(singleton bool PRIMARY KEY,mode text NOT NULL);
            INSERT INTO {schema}.writer_fence VALUES(true,'paused')
            """, controlDb);
        await prep.ExecuteNonQueryAsync();

        try
        {
            using var assets = new Assets();
            await using var app = await Host(Settings(), assets.Path, source);
            using var client = app.GetTestClient();
            var cookie = await Gate(client);
            using var paused = await Send(client, HttpMethod.Get, Video + "teacher.html", cookie);
            Assert.Equal(HttpStatusCode.OK, paused.StatusCode);
            Assert.DoesNotContain("tas-board-hosted", await paused.Content.ReadAsStringAsync());

            await using var ready = new NpgsqlCommand($"UPDATE {schema}.writer_fence SET mode = 'signalr' WHERE singleton", controlDb);
            await ready.ExecuteNonQueryAsync();
            using var cabinet = await Send(client, HttpMethod.Get, Video + "teacher.html", cookie);
            Assert.Equal(HttpStatusCode.OK, cabinet.StatusCode);
            var html = await cabinet.Content.ReadAsStringAsync();
            Assert.Contains("name=\"tas-board-hosted\" content=\"" + Origin + "\"", html);
            Assert.Contains("name=\"tas-board-transport\" content=\"signalr\"", html);
                using var board = await Send(client, HttpMethod.Get, Board, cookie);
            Assert.Equal(HttpStatusCode.OK, board.StatusCode);
            Assert.Contains("frame-ancestors 'self'", Assert.Single(board.Headers.GetValues("Content-Security-Policy")));
            var editorHtml = await board.Content.ReadAsStringAsync();
            Assert.Contains("tas-board-transport", editorHtml);
            Assert.Contains("scope-asset.js", editorHtml);
            using var asset = await Send(client, HttpMethod.Get, Board + "assets/scope-asset.js", cookie);
            Assert.Equal(HttpStatusCode.OK, asset.StatusCode);
        }
        finally
        {
            await using var cleanup = new NpgsqlCommand($"DROP SCHEMA {schema} CASCADE", controlDb);
            await cleanup.ExecuteNonQueryAsync();
        }
    }

    private static async Task<WebApplication> Host(Dictionary<string, string?> settings, string root, NpgsqlDataSource? source = null)
    {
        var builder = Build("Staging", settings);
        builder.WebHost.UseTestServer();
        HostedBoardPilot.Register(builder);
        SignalRBoardPilot.Register(builder, hasPinnedAppDataSource: source is not null);
        if (source is not null) builder.Services.AddSingleton(source);
        builder.Services.AddDbContext<PlatformDbContext>();
        builder.Services.AddSingleton(TimeProvider.System);
        builder.Services.AddAuthentication("fixture").AddScheme<AuthenticationSchemeOptions, Actors>("fixture", _ => {});
        builder.Services.AddAuthorizationBuilder().AddPolicy("teacher", p => p.RequireRole("teacher"))
            .AddPolicy("student", p => p.RequireRole("student"));
        var app = builder.Build();
        StagingPilotGate.Read(app.Environment, app.Configuration)!.Use(app);
        app.UseAuthentication();
        app.UseAuthorization();
        BoardPrototypeEndpoints.Map(app);
        SignalRBoardPilot.Map(app);
        if (app.Services.GetRequiredService<HostedBoardPilot>().Enabled)
            HostedSignalRBoard.MapAssets(app, root);
        LessonVideoPreviewCabinet.Map(app, root);
        await app.StartAsync();
        return app;
    }

    private static WebApplicationBuilder Build(string environment, Dictionary<string, string?> settings)
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = environment });
        builder.Configuration.AddInMemoryCollection(settings);
        return builder;
    }

    private static string Db(string database, string role) =>
        $"Host=10.19.11.17;Database={database};Username={role};Password=synthetic-fixture;Ssl Mode=VerifyFull";

    private static Dictionary<string, string?> Settings() => new()
    {
        ["Cors:AllowedOrigins:0"] = Origin,
        ["StagingPilotGate:Enabled"] = "true",
        ["StagingPilotGate:Origin"] = Origin,
        ["StagingPilotGate:AccessSecret"] = GateSecret,
        ["StagingDatabaseTls:Host"] = "10.19.11.17",
        ["StagingDatabaseTls:CertificateSha256"] = new string('b', 64),
        ["Database:ConnectionString"] = Db("platform_tests", "platform_tests"),
        [StagingHostedLessonBoard.Flag] = "true",
        ["BoardPrototype:Enabled"] = "true",
        ["BoardPrototype:StagingWorkspaceId"] = Workspace.ToString(),
        ["BoardPrototype:SigningKey"] = Key(1),
        ["BoardPrototype:SceneRootKey"] = Key(2),
        ["Jwt:SigningKey"] = Key(3),
        ["VideoCallPreview:Enabled"] = "true",
        ["VideoCallPreview:StagingMediaVerified"] = "true",
        ["VideoCallPreview:PrivateCabinetVerified"] = "true",
        ["VideoCallPreview:CabinetOrigin"] = Origin,
        ["VideoCallPreview:WorkspaceAllowlist"] = Workspace.ToString(),
        ["VideoCallPreview:LiveKitHost"] = "media.example.test",
        ["VideoCallPreview:LiveKitApiKey"] = "synthetic-fixture",
        ["VideoCallPreview:LiveKitApiSecret"] = new string('x', 32),
        ["VideoCallPreview:StoreConnectionString"] = Db("tas_video_pilot", "tas_video_runtime")
    };

    private static string Key(byte n) => Convert.ToBase64String(Enumerable.Repeat(n,32).ToArray());

    private static async Task<string> Gate(HttpClient client)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, Origin + "/pilot-access");
        request.Headers.Add("Origin", Origin);
        request.Content = new FormUrlEncodedContent([new("access", GateSecret)]);
        using var result = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Redirect, result.StatusCode);
        return Assert.Single(result.Headers.GetValues("Set-Cookie")).Split(';')[0];
    }

    private static async Task<HttpResponseMessage> Send(
        HttpClient client, HttpMethod method, string uri, string? cookie, string? actor = null, string? origin = null)
    {
        using var request = new HttpRequestMessage(method, Origin + uri);
        if (cookie is not null) request.Headers.Add("Cookie", cookie);
        if (actor is not null) request.Headers.Add("X-Fixture-Actor", actor);
        if (origin is not null) request.Headers.Add("Origin", origin);
        return await client.SendAsync(request);
    }

    private sealed class Actors(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
        : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            if (!Request.Headers.TryGetValue("X-Fixture-Actor", out var actor)) return Task.FromResult(AuthenticateResult.NoResult());
            var role = actor == "student" ? "student" : "teacher";
            var subject = new ClaimsPrincipal(new ClaimsIdentity([
                new(ClaimTypes.Role, role), new("workspace_id", (actor == "outside" ? Outside : Workspace).ToString())
            ], Scheme.Name));
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(subject, Scheme.Name)));
        }
    }

    private sealed class Assets : IDisposable
    {
        internal readonly string Path = Directory.CreateTempSubdirectory("sa08-board-admission-").FullName;

        public Assets()
        {
            const string shell = """
                <!doctype html><meta charset="utf-8"><script type="module">
                const api = "https://arthur200014-testing-hosting-8c4e.twc1.net";
                import "./lesson-video-call.mjs";
                </script>
                """;
            foreach (var role in new[] {"teacher","student"}) File.WriteAllText(System.IO.Path.Combine(Path, role + ".html"), shell);
            foreach (var asset in new[] {"lesson-video-call.mjs","lesson-video-call.css","lesson-video-livekit-2-18-6.mjs","lesson-video-livekit-license.mjs"})
                File.WriteAllText(System.IO.Path.Combine(Path, asset),"/* fixture */");
            var editor = StagingHostedLessonBoard.EditorRoot(Path);
            Directory.CreateDirectory(System.IO.Path.Combine(editor, "assets"));
            File.WriteAllText(System.IO.Path.Combine(editor, "index.html"), """
                <!doctype html><meta charset="utf-8"><script src="./assets/scope-asset.js" type="module"></script>
                """);
            File.WriteAllText(System.IO.Path.Combine(editor, "assets", "scope-asset.js"), "/* fixture */");
            File.WriteAllText(System.IO.Path.Combine(editor, "unrelated.js"), "/* not admitted */");
        }

        public void Dispose() => Directory.Delete(Path, true);
    }
}
