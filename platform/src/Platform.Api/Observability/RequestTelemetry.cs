using System.Diagnostics;
using System.Diagnostics.Metrics;
using Microsoft.AspNetCore.Routing;

namespace TestingHosting.Platform.Observability;

/// <summary>Server-generated correlation and low-cardinality HTTP telemetry.
/// Never records raw paths, query strings, bodies, headers, identities or exceptions.</summary>
public sealed class RequestTelemetry(RequestDelegate next, ILogger<RequestTelemetry> logger)
{
    public const string HeaderName = "X-Request-Id";
    private static readonly Meter Meter = new("TAS.Http", "1.0");
    private static readonly Counter<long> Requests = Meter.CreateCounter<long>("tas.http.requests");
    private static readonly Histogram<double> Duration = Meter.CreateHistogram<double>("tas.http.duration", "ms");

    public async Task InvokeAsync(HttpContext context)
    {
        var id = Guid.NewGuid().ToString("N");
        // Never trust a client-provided correlation value or reflect it.
        context.TraceIdentifier = id;
        context.Response.OnStarting(() =>
        {
            context.Response.Headers[HeaderName] = id;
            return Task.CompletedTask;
        });
        var method = context.Request.Method switch
        {
            "GET" or "POST" or "PUT" or "PATCH" or "DELETE" or "HEAD" or "OPTIONS" => context.Request.Method,
            _ => "OTHER"
        };
        var route = Route(context);
        var started = Stopwatch.GetTimestamp();
        var failed = false;
        try
        {
            await next(context);
        }
        catch
        {
            failed = true;
            throw;
        }
        finally
        {
            // Preserve the selected route if the exception handler cleared it.
            route ??= Route(context);
            route ??= "unmatched";
            var status = failed && !context.Response.HasStarted ? 500 : context.Response.StatusCode;
            var outcome = failed ? "aborted" : "completed";
            var elapsed = Stopwatch.GetElapsedTime(started).TotalMilliseconds;
            var tags = new TagList
            {
                { "http.request.method", method },
                { "http.route", route },
                { "http.response.status_code", status },
                { "tas.outcome", outcome }
            };
            Requests.Add(1, tags);
            Duration.Record(elapsed, tags);
            // The correlation ID is logged, never a metric label.
            logger.Log(status >= 500 || failed ? LogLevel.Warning : LogLevel.Information,
                new EventId(3001, "TASRequestCompleted"),
                "TAS HTTP {RequestId} {Method} {Route} {StatusCode} {ElapsedMs:F1}ms {Outcome}",
                id, method, route, status, elapsed, outcome);
        }
    }

    private static string? Route(HttpContext context) =>
        (context.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText;
}
