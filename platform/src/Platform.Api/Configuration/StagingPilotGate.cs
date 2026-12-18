using System.Net;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.HttpOverrides;

namespace TestingHosting.Platform.Configuration;

// An explicit, staging-only gate for the shared Timeweb development stand.
// This is an extra perimeter, not a substitute for TAS bearer authorization.
internal sealed class StagingPilotGate
{
    internal const string AccessPath = "/pilot-access";
    internal const string CookieName = "__Host-tas-pilot";
    internal static readonly object Admitted = new();
    private readonly string _password;
    private readonly string _session = RandomNumberGenerator.GetHexString(64);
    internal Uri Origin { get; }
    private readonly IPAddress? _proxy;
    private int _schemeDiagnostic;

    private StagingPilotGate(Uri origin, string password, IPAddress? proxy)
    { Origin = origin; _password = password; _proxy = proxy; }

    internal static StagingPilotGate? Read(IHostEnvironment env, IConfiguration config)
    {
        var section = config.GetSection("StagingPilotGate");
        if (!section.Exists()) return null;
        if (!env.IsStaging() || !section.GetValue<bool>("Enabled"))
            throw new InvalidOperationException("The private pilot gate is only available in explicit Staging.");
        var raw = section["Origin"];
        var password = section["AccessSecret"];
        if (!Uri.TryCreate(raw, UriKind.Absolute, out var uri) || uri.Scheme != "https" ||
            raw != uri.GetLeftPart(UriPartial.Authority) || !uri.IsDefaultPort || uri.UserInfo.Length != 0 ||
            !VideoConferencing.VideoPreviewOptions.IsCanonicalHost(uri.Host) ||
            !uri.Host.EndsWith(".twc1.net", StringComparison.Ordinal) ||
            !uri.Host.Split('.')[0].Contains("-stand-", StringComparison.Ordinal) ||
            password is not { Length: 64 } || !password.All(Uri.IsHexDigit))
            throw new InvalidOperationException("Invalid private pilot origin or access secret.");
        var allowed = StartupConfiguration.GetAllowedOrigins(config);
        if (allowed.Length != 1 || allowed[0] != raw)
            throw new InvalidOperationException("The pilot gate needs exactly its own CORS origin.");
        IPAddress? proxy = null;
        var proxyValue = section["TrustedProxyIpv4"];
        if (!string.IsNullOrEmpty(proxyValue) &&
            (!StagingDatabaseTls.IsPrivateIpv4(proxyValue) || !IPAddress.TryParse(proxyValue, out proxy)))
            throw new InvalidOperationException("The pilot proxy must be a single explicitly trusted private IPv4.");
        return new(uri, password, proxy);
    }

    internal void Use(WebApplication app)
    {
        if (_proxy is not null)
        {
            var options = new ForwardedHeadersOptions
            {
                ForwardedHeaders = ForwardedHeaders.XForwardedProto,
                ForwardLimit = 1
            };
            options.KnownIPNetworks.Clear();
            options.KnownProxies.Clear();
            options.KnownProxies.Add(_proxy);
            app.UseForwardedHeaders(options);
        }

        app.Use(async (http, next) =>
        {
            if ((HttpMethods.IsGet(http.Request.Method) || HttpMethods.IsHead(http.Request.Method)) &&
                http.Request.Path.Value is "/health/live" or "/health/ready" or "/health/migrations" or "/health/version")
            {
                await next(http);
                return;
            }

            http.Response.Headers.CacheControl = "private, no-store";
            http.Response.Headers["X-Content-Type-Options"] = "nosniff";
            http.Response.Headers["Referrer-Policy"] = "no-referrer";
            if (!http.Request.IsHttps || !string.Equals(http.Request.Host.Value, Origin.Authority, StringComparison.OrdinalIgnoreCase))
            {
                // Only report the direct private peer once; never trust/log incoming forwarding values.
                if (!http.Request.IsHttps && http.Request.Host.Value == Origin.Authority &&
                    http.Connection.RemoteIpAddress is { } peer &&
                    StagingDatabaseTls.IsPrivateIpv4(peer.IsIPv4MappedToIPv6 ? peer.MapToIPv4().ToString() : peer.ToString()) &&
                    Interlocked.Exchange(ref _schemeDiagnostic, 1) == 0)
                    app.Logger.LogWarning("Pilot HTTPS normalization required for direct private peer {ProxyAddress}", peer);
                http.Response.StatusCode = 404;
                return;
            }

            if (http.Request.Path == AccessPath)
            {
                http.Response.Headers["X-Frame-Options"] = "DENY";
                http.Response.Headers["Content-Security-Policy"] = "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
                if (HttpMethods.IsGet(http.Request.Method))
                {
                    if (Authorized(http)) await WriteLinks(http);
                    else
                    {
                        // A normal form POST needs its same-origin Origin header; no referrer is sent cross-origin.
                        http.Response.Headers["Referrer-Policy"] = "same-origin";
                        http.Response.ContentType = "text/html; charset=utf-8";
                        await http.Response.WriteAsync("""
                            <!doctype html><html lang="ru"><meta charset="utf-8"><title>Тестовый стенд TAS</title>
                            <h1>Тестовый стенд TAS</h1><form action="/pilot-access" method="post">
                            <label>Пароль доступа <input name="access" type="password" maxlength="64" required autocomplete="off"></label>
                            <button type="submit">Войти</button></form></html>
                            """);
                    }
                    return;
                }
                if (!HttpMethods.IsPost(http.Request.Method) ||
                    http.Request.Headers.Origin.ToString() != Origin.GetLeftPart(UriPartial.Authority) ||
                    http.Request.ContentLength is not (>= 1 and <= 256) ||
                    http.Request.ContentType != "application/x-www-form-urlencoded")
                {
                    http.Response.StatusCode = 400;
                    return;
                }
                var form = await http.Request.ReadFormAsync(http.RequestAborted);
                if (form.Count != 1 || form["access"].Count != 1 || !Matches(form["access"].ToString(), _password))
                {
                    http.Response.StatusCode = 403;
                    return;
                }
                http.Response.Cookies.Append(CookieName, _session, new CookieOptions
                {
                    Secure = true, HttpOnly = true, SameSite = SameSiteMode.Strict, Path = "/",
                    IsEssential = true
                });
                http.Response.Redirect(AccessPath);
                return;
            }

            if (!Authorized(http))
            {
                http.Response.StatusCode = 403;
                return;
            }
            http.Items[Admitted] = true;
            await next(http);
        });
    }

    private bool Authorized(HttpContext http) =>
        http.Request.Cookies.TryGetValue(CookieName, out var token) && Matches(token, _session);

    private static bool Matches(string? value, string expected) =>
        value is not null && value.Length == expected.Length && CryptographicOperations.FixedTimeEquals(
            Encoding.UTF8.GetBytes(value), Encoding.UTF8.GetBytes(expected));

    private static Task WriteLinks(HttpContext http)
    {
        http.Response.ContentType = "text/html; charset=utf-8";
        return http.Response.WriteAsync("""
            <!doctype html><html lang="ru"><meta charset="utf-8"><title>Тестовый стенд TAS</title>
            <h1>Тестовый стенд TAS</h1><p><a href="/video-pilot/cabinet/teacher.html">Учитель</a></p>
            <p><a href="/video-pilot/cabinet/student.html">Ученик</a></p></html>
            """);
    }
}
