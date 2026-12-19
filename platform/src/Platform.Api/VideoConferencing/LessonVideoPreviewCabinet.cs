using System.Security.Cryptography;
using System.Net;
using Microsoft.AspNetCore.HttpOverrides;
using System.Text.Encodings.Web;
using System.Text.RegularExpressions;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.VideoConferencing;

// Private staging cabinet entry point. Video-only behavior is independent of the board.
// Only the explicitly admitted and ready staging board adds a marker to cabinet HTML.
internal static class LessonVideoPreviewCabinet
{
    internal const string Prefix = "/video-pilot/cabinet";
    internal const string Marker = "<meta name=\"tas-video-call-preview\" content=\"1\">";
    internal const string PrivateAccessMarker = "<meta name=\"tas-video-private-access\" content=\"1\">";
    internal const string ProductionAccessMarker = "<meta name=\"tas-video-production-access\" content=\"1\">";
    private const string Charset = "<meta charset=\"utf-8\">";
    private const string ProductionApi = "https://arthur200014-testing-hosting-8c4e.twc1.net";
    private const string Module = "lesson-video-call.mjs";
    private const string Styles = "lesson-video-call.css";
    private const string Sdk = "lesson-video-livekit-2-18-6.mjs";

    // Explicit current cabinet dependency closure, not a directory listing or
    // wildcard capable of serving tests, arbitrary files, or future uploads.
    private static readonly HashSet<string> Files = new(StringComparer.Ordinal)
    {
        "teacher.html", "student.html", Module, Styles, Sdk, "lesson-video-livekit-license.mjs",
        "board-catalog-ui.mjs", "browser-session.mjs", "cabinet.css", "class-invitation.css",
        "class-materials-ui.mjs", "class-native-homework.mjs", "class-program-ui.mjs", "design-tokens.css",
        "homework-deadline.mjs", "interactive-lesson-broker.mjs", "interactive-library.mjs", "interactive-session-client.mjs",
        "lesson-board-ui.mjs", "lesson-workspace-content.mjs", "lesson-materials-ui.mjs", "lesson-recordings.mjs", "lesson-topics-ui.mjs",
        "material-file.mjs", "meleto-fidelity.css", "pupil-feedback.mjs", "pupil-history.mjs", "sa06-agenda-bundle.mjs",
        "sa06-session-pilot.mjs", "student-cabinet-view.mjs", "student-card.mjs", "student-entry.mjs", "student-live-lessons.mjs",
        "tas-collection.css", "tas-collection.mjs", "tas-experience.css", "tas-experience.mjs", "tas-select.css",
        "tas-select.mjs", "tas-workspace.css", "teacher-account-view.mjs", "teacher-calendar.css", "teacher-calendar.mjs",
        "teacher-class-stats.css", "teacher-class-stats.mjs", "teacher-data.mjs", "teacher-finance.css",
        "teacher-finance.mjs", "teacher-home.css", "teacher-home.mjs", "teacher-homework.css", "teacher-homework.mjs",
        "teacher-library.mjs", "teacher-mutation.mjs", "teacher-quick-invite.mjs", "teacher-report.mjs",
        "teacher-result-journal.mjs", "teacher-students.css", "teacher-students.mjs", "ui-motion.mjs"
    };

    // Normalize only the scheme from an explicitly trusted private hosting peer.
    // No blanket trust, no IP forwarding and no raw header-based authorization.
    internal static void UseProductionTransport(WebApplication app)
    {
        if (!app.Environment.IsProduction() ||
            VideoPreviewOptions.TryRead(app.Environment, app.Configuration) is not { ObservedCabinetOrigin: { } origin })
            return;
        var configured = app.Configuration["VideoCallPreview:ProductionTrustedProxyIpv4"];
        if (!string.IsNullOrEmpty(configured) && StagingDatabaseTls.IsPrivateIpv4(configured) &&
            IPAddress.TryParse(configured, out var peer))
        {
            var options = new ForwardedHeadersOptions
            {
                ForwardedHeaders = ForwardedHeaders.XForwardedProto,
                ForwardLimit = 1
            };
            options.KnownIPNetworks.Clear();
            options.KnownProxies.Clear();
            options.KnownProxies.Add(peer);
            app.UseWhen(context => string.Equals(context.Request.Host.Value, origin.Authority,
                    StringComparison.OrdinalIgnoreCase),
                branch => branch.UseForwardedHeaders(options));
        }
    }

    internal static void Map(WebApplication app, string? localTestAssets = null)
    {
        var lane = VideoPreviewOptions.TryRead(app.Environment, app.Configuration);
        var origin = ReadOrigin(app.Environment, app.Configuration);
        // The existing ordinary board cabinet serves the production UI.
        if (!app.Environment.IsStaging() || origin is null || lane is null) return;
        var root = localTestAssets ?? Path.Combine(AppContext.BaseDirectory, "board-cabinet");
        var authority = origin.GetLeftPart(UriPartial.Authority);
        var stage = app.Services.GetService<HostedBoardPilot>()?.Staging;

        app.MapGet(Prefix + "/{asset}", async (string asset, HttpContext http, CancellationToken ct) =>
        {
            // Require endpoint TLS (or trusted proxy TLS normalization by the
            // hosting operator), and never trust raw X-Forwarded-* headers here.
            var privateAccess = origin.Host.EndsWith(".twc1.net", StringComparison.Ordinal);
            if (privateAccess && !http.Items.ContainsKey(StagingPilotGate.Admitted)) return Results.NotFound();
            if (!http.Request.IsHttps || !string.Equals(http.Request.Host.Value, origin.Authority,
                    StringComparison.OrdinalIgnoreCase) || !Files.Contains(asset))
                return Results.NotFound();
            if (!PathFor(root, asset, out var path)) return Results.NotFound();

            http.Response.Headers.CacheControl = "private, no-store";
            http.Response.Headers["X-Content-Type-Options"] = "nosniff";
            http.Response.Headers["X-Frame-Options"] = "DENY";
            http.Response.Headers["Referrer-Policy"] = "no-referrer";
            if (asset.EndsWith(".mjs", StringComparison.Ordinal))
                return Results.File(path, "text/javascript; charset=utf-8");
            if (asset.EndsWith(".css", StringComparison.Ordinal))
                return Results.File(path, "text/css; charset=utf-8");

            // The shell cannot advertise a video lane whose matched UI or pinned
            // same-origin SDK did not make it into this exact build.
            if (!PathFor(root, Module, out _) || !PathFor(root, Styles, out _) ||
                !PathFor(root, Sdk, out _) || !PathFor(root, "lesson-video-livekit-license.mjs", out _))
                return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);

            var html = await File.ReadAllTextAsync(path, ct);
            var boardReady = stage is not null && stage.Origin == origin &&
                StagingHostedLessonBoard.HasEditorBuild(root) && await stage.IsReadyAsync(http);
            if (!TryBuildHtml(html, authority, privateAccess, boardReady, out var rendered, out var nonce))
                return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);

            http.Response.Headers["Content-Security-Policy"] =
                $"default-src 'self'; script-src 'self' 'nonce-{nonce}'; style-src 'self' 'unsafe-inline'; " +
                $"connect-src 'self' https://{lane.Host} wss://{lane.Host}; " +
                "img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; worker-src 'self' blob:; " +
                "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
            return Results.Content(rendered, "text/html; charset=utf-8");
        }).RequireHost(origin.Authority);
    }

    internal static Uri? ReadOrigin(IHostEnvironment env, IConfiguration config)
    {
        if (env.IsProduction())
        {
            if (!string.Equals(config["VideoCallPreview:Enabled"], "true", StringComparison.OrdinalIgnoreCase) ||
                !string.Equals(config["VideoCallPreview:ProductionEnabled"], "true", StringComparison.OrdinalIgnoreCase) ||
                !config.GetValue<bool>("BoardPrototype:Enabled") ||
                !config.GetValue<bool>("BoardPrototype:HostedPilot")) return null;
            // Bind to the exact already configured ordinary HTTPS cabinet,
            // not a staging origin and never a request-supplied host.
            try
            {
                return config["BoardPrototype:HostedOrigin"] == ProductionApi &&
                    config["VideoCallPreview:CabinetOrigin"] == ProductionApi &&
                    StartupConfiguration.GetAllowedOrigins(config).Contains(ProductionApi, StringComparer.OrdinalIgnoreCase)
                    ? new Uri(ProductionApi) : null;
            }
            catch (InvalidOperationException) { return null; }
        }
        if (!env.IsStaging() ||
            !string.Equals(config["VideoCallPreview:PrivateCabinetVerified"], "true", StringComparison.OrdinalIgnoreCase))
            return null;
        var raw = config["VideoCallPreview:CabinetOrigin"];
        if (!Uri.TryCreate(raw, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps ||
            raw != uri.GetLeftPart(UriPartial.Authority) || !uri.IsDefaultPort || uri.UserInfo.Length != 0 ||
            !VideoPreviewOptions.IsCanonicalHost(uri.Host) || uri.Host.EndsWith(".github.io", StringComparison.Ordinal))
            return null;
        if (uri.Host.EndsWith(".twc1.net", StringComparison.Ordinal))
        {
            var gate = StagingPilotGate.Read(env, config);
            if (gate is null || gate.Origin != uri) return null;
        }
        else if (!uri.Host.StartsWith("video-preview.", StringComparison.Ordinal)) return null;
        var allowed = StartupConfiguration.GetAllowedOrigins(config);
        return allowed.Length == 1 && string.Equals(allowed[0], raw, StringComparison.Ordinal) ? uri : null;
    }

    private static bool PathFor(string root, string asset, out string path)
    {
        path = Path.Combine(root, asset); // Callers pass only exact names in Files.
        var file = new FileInfo(path);
        return file.Exists && file.LinkTarget is null && file.Length is > 0 and < 4_194_304;
    }

    private static bool TryBuildHtml(string html, string authority, bool privateAccess, bool boardReady, out string rendered, out string nonce)
    {
        rendered = nonce = string.Empty;
        var charset = html.IndexOf(Charset, StringComparison.Ordinal);
        if (charset < 0 || html.IndexOf(Charset, charset + Charset.Length, StringComparison.Ordinal) >= 0 ||
            Regex.IsMatch(html, """<meta\s+[^>]*\bname\s*=\s*['"](?:tas-video-call-preview|tas-video-private-access|tas-board-hosted|tas-board-transport)['"]""", RegexOptions.IgnoreCase) ||
            !html.Contains(ProductionApi, StringComparison.Ordinal) ||
            !html.Contains(Module, StringComparison.Ordinal))
            return false;

        nonce = Convert.ToBase64String(RandomNumberGenerator.GetBytes(18));
        var scriptNonce = nonce;
        var boardMarker = boardReady ? "<meta name=\"tas-board-hosted\" content=\"" +
            HtmlEncoder.Default.Encode(authority) + "\"><meta name=\"tas-board-transport\" content=\"signalr\">" : "";
        rendered = Regex.Replace(html.Replace(ProductionApi, authority, StringComparison.Ordinal)
                .Replace(Charset, Charset + Marker + (privateAccess ? PrivateAccessMarker : "") + boardMarker, StringComparison.Ordinal),
            "<script(?=[\\s>])", m => m.Value + " nonce=\"" + scriptNonce + "\"", RegexOptions.IgnoreCase);
        // Fonts can fall back to the packaged CSS font stack; do not preconnect
        // sending preview navigation metadata to external font services.
        rendered = Regex.Replace(rendered, """(?im)^\s*<link\b[^>]*\bhref="https://fonts\.(?:googleapis|gstatic)\.com[^"]*"[^>]*>\s*$""", "");
        return !rendered.Contains(ProductionApi, StringComparison.Ordinal);
    }
}
