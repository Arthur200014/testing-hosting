using System.Net;
using System.Text.Encodings.Web;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR;
using Npgsql;
using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.Boards;

// SignalR is the only hosted transport. The HTTP contract test uses the same hosted routes
// and built assets against an identically named schema in the disposable DB.
// The contract test cannot connect to a production database or leave loopback.
internal static class HostedSignalRBoard
{
    internal const string Path = "/board-pilot/hubs/board";
    internal const string Flag = "BoardSignalR:HostedEnabled";
    internal const string TestFlag = "BoardSignalR:HostedContractTest";

    internal static bool IsContractTest(IConfiguration config, IWebHostEnvironment env) =>
        env.IsEnvironment("IntegrationTests") && config.GetValue<bool>(TestFlag);

    internal static bool Enabled(IConfiguration config, IWebHostEnvironment env) =>
        IsContractTest(config, env) || (env.IsProduction() &&
            config.GetValue<bool>("BoardPrototype:Enabled") && config.GetValue<bool>("BoardPrototype:HostedPilot"));

    internal static string Schema(IConfiguration config, IWebHostEnvironment env)
    {
        if (IsContractTest(config, env))
        {
            SignalRBoardPilot.ValidateTestDatabase(config, env);
            return "tas_board_pilot";
        }
        return env.IsProduction() && Enabled(config, env) ? "tas_board_pilot" : "tas_board_rt02_test";
    }

    internal static Uri Origin(IConfiguration config, IWebHostEnvironment env)
    {
        if (IsContractTest(config, env))
        {
            SignalRBoardPilot.ValidateTestDatabase(config, env);
            if (config[ "BoardPrototype:HostedOrigin" ] != "http://127.0.0.1:18081")
                throw new InvalidOperationException("Hosted contract requires the isolated loopback origin.");
            return new Uri("http://127.0.0.1:18081");
        }
        if (!env.IsProduction() ||
            !config.GetValue<bool>("BoardPrototype:Enabled") || !config.GetValue<bool>("BoardPrototype:HostedPilot"))
            throw new InvalidOperationException("Hosted SignalR requires explicit production board configuration.");
        var value = config["BoardPrototype:HostedOrigin"];
        if (!Uri.TryCreate(value, UriKind.Absolute, out var url) || url.Scheme != "https" ||
            url.GetLeftPart(UriPartial.Authority) != value || !url.IsDefaultPort || url.UserInfo.Length != 0 ||
            !Regex.IsMatch(url.Host, @"\A[A-Za-z0-9.-]+\z") ||
            !StartupConfiguration.GetAllowedOrigins(config).Contains(value, StringComparer.OrdinalIgnoreCase))
            throw new InvalidOperationException("Hosted SignalR requires an explicit allowed HTTPS origin.");
        return url;
    }

    internal static void MapHub(WebApplication app)
    {
        var origin = Origin(app.Configuration, app.Environment);
        var authority = origin.GetLeftPart(UriPartial.Authority);
        app.Use(async (context, next) =>
        {
            if (context.Request.Path.StartsWithSegments(Path) &&
                (!context.Request.Headers.TryGetValue("Origin", out var value) || value.Count != 1 ||
                 !string.Equals(value.ToString(), authority, StringComparison.Ordinal)))
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                return;
            }
            await next(context);
        });
        app.MapHub<SignalRBoardHub>(Path, options => options.Transports = HttpTransportType.WebSockets)
            .RequireHost(origin.Authority);
    }

    // Same whitelisted assets and headers as the current Node hosted cabinet.
    // No directory listing, arbitrary path, node_modules or credential files.
    internal static void MapAssets(WebApplication app)
    {
        var origin = Origin(app.Configuration, app.Environment);
        var authority = origin.GetLeftPart(UriPartial.Authority);
        var marker = IsContractTest(app.Configuration, app.Environment) ? "signalr-test" : "signalr";
        var root = System.IO.Path.Combine(AppContext.BaseDirectory, "board-cabinet");
        var editor = System.IO.Path.Combine(root, "board-prototype", "editor", "dist");
        IResult Serve(HttpContext http, string? asset, bool cabinet)
        {
            var name = cabinet ? asset : string.IsNullOrEmpty(asset) ? "index.html" : asset;
            if (name is null || (cabinet
                ? !Regex.IsMatch(name, @"\A(?:teacher\.html|student\.html|[a-z0-9-]+\.(?:mjs|css))\z")
                : !Regex.IsMatch(name, @"\A(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_.-]+\z")) ||
                name.Split('/').Any(x => x is "." or "..")) return Results.NotFound();
            var extension = System.IO.Path.GetExtension(name);
            var contentType = extension switch
            {
                ".html" => "text/html; charset=utf-8", ".mjs" or ".js" => "text/javascript",
                ".css" => "text/css", ".woff2" => "font/woff2", ".txt" => "text/plain; charset=utf-8",
                _ => null
            };
            if (contentType is null) return Results.NotFound();
            var directory = cabinet ? root : editor;
            var full = System.IO.Path.GetFullPath(System.IO.Path.Combine(directory, name));
            if (!full.StartsWith(directory + System.IO.Path.DirectorySeparatorChar, StringComparison.Ordinal) ||
                !File.Exists(full)) return Results.NotFound();
            http.Response.Headers.CacheControl = "no-store";
            http.Response.Headers["X-Content-Type-Options"] = "nosniff";
            http.Response.Headers["Referrer-Policy"] = "no-referrer";
            http.Response.Headers["X-Frame-Options"] = "SAMEORIGIN";
            if (extension != ".html") return Results.File(full, contentType);
            var html = File.ReadAllText(full);
            if (cabinet)
            {
                const string published = "https://arthur200014-testing-hosting-8c4e.twc1.net";
                if (!html.Contains(published, StringComparison.Ordinal)) return Results.StatusCode(503);
                html = html.Replace(published, authority, StringComparison.Ordinal)
                    .Replace("href=\"./\"", "href=\"https://arthur200014.github.io/testing-hosting/platform/\"", StringComparison.Ordinal);
            }
            const string charset = "<meta charset=\"utf-8\">";
            if (!html.Contains(charset, StringComparison.OrdinalIgnoreCase)) return Results.StatusCode(503);
            html = Regex.Replace(html, Regex.Escape(charset), _ =>
                charset + "<meta name=\"tas-board-hosted\" content=\"" + HtmlEncoder.Default.Encode(authority) +
                "\"><meta name=\"tas-board-transport\" content=\"" + marker + "\">", RegexOptions.IgnoreCase);
            if (cabinet && app.Configuration.GetValue<bool>("InteractiveLessons:Enabled"))
                html = html.Replace(charset, charset + "<meta name=\"tas-interactives\" content=\"1\">", StringComparison.OrdinalIgnoreCase);
            return Results.Content(html, contentType);
        }
        app.MapGet("/board-pilot/cabinet/{**asset}", (HttpContext http, string? asset) => Serve(http, asset, true))
            .RequireHost(origin.Authority);
        app.MapGet("/board-pilot/board/{**asset}", (HttpContext http, string? asset) => Serve(http, asset, false))
            .RequireHost(origin.Authority);
    }
}
