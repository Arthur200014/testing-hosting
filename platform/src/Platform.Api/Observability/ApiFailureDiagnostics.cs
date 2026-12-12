using System.Diagnostics;
using System.Text.Json;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Routing;
using Npgsql;

namespace TestingHosting.Platform.Observability;

// The ASP.NET Core error boundary owns failure evidence. Neither the client
// nor a tail of unrelated log lines has to reconstruct the original error.
internal static class ApiFailureDiagnostics
{
    internal const string TraceHeader = "X-TAS-Trace-Id";
    internal const string Category = "TestingHosting.Platform.Observability.ApiFailure";
    internal const string Marker = "TAS_API_FAILURE";

    // Call before UseExceptionHandler. Explicit 5xx responses that did not
    // throw must also be identifiable; the exception path is recorded once.
    internal static async Task ObserveAsync(HttpContext context, Func<Task> next)
    {
        context.Response.OnStarting(() =>
        {
            if (context.Response.StatusCode >= 500 &&
                !context.Response.Headers.ContainsKey(TraceHeader))
                Record(context, context.GetEndpoint(), null);
            return Task.CompletedTask;
        });
        await next();
    }

    internal static async Task HandleAsync(HttpContext context)
    {
        var feature = context.Features.Get<IExceptionHandlerFeature>();
        context.Response.StatusCode = StatusCodes.Status500InternalServerError;
        context.Response.ContentType = "application/problem+json";
        Record(context, feature?.Endpoint, feature?.Error);
        // Keep the existing public error contract. No implementation details
        // or exception message are returned to the caller.
        await context.Response.WriteAsJsonAsync(new { title = "An unexpected error occurred.", status = 500 });
    }

    private static void Record(HttpContext context, Endpoint? endpoint, Exception? error)
    {
        var traceId = Activity.Current?.TraceId.ToHexString()
            ?? ActivityTraceId.CreateRandom().ToHexString();
        context.Response.Headers[TraceHeader] = traceId;
        var chain = new List<object>();
        for (var current = error; current is not null && chain.Count < 8; current = current.InnerException)
        {
            var sqlState = current is PostgresException pg &&
                pg.SqlState.Length == 5 && pg.SqlState.All(c => char.IsAsciiLetterUpper(c) || char.IsAsciiDigit(c))
                ? pg.SqlState : null;
            var frames = (new StackTrace(current, false).GetFrames() ?? [])
                .Select(frame => frame.GetMethod())
                .Where(method => method?.DeclaringType?.FullName?.StartsWith("TestingHosting.Platform.", StringComparison.Ordinal) == true)
                .Select(method => method!.DeclaringType!.FullName + "." + method.Name)
                .Take(8).ToArray();
            chain.Add(new { type = current.GetType().FullName, sqlState, frames });
        }
        // Only a static route template, never the actual URL, route values,
        // headers, request body, exception message or SQL parameter values.
        var evidence = JsonSerializer.Serialize(new
        {
            schema = 1,
            at = DateTimeOffset.UtcNow,
            traceId,
            // Join with the existing server-generated RequestTelemetry
            // completion event. Do not copy any inbound correlation header.
            requestId = Guid.TryParseExact(context.TraceIdentifier, "N", out var requestId)
                ? requestId.ToString("N") : null,
            status = context.Response.StatusCode,
            route = (endpoint as RouteEndpoint)?.RoutePattern.RawText,
            kind = error is null ? "status-only" : "exception",
            aborted = context.RequestAborted.IsCancellationRequested,
            exceptions = chain
        });
        context.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger(Category)
            .LogError("{Marker} {Evidence}", Marker, evidence);
    }
}
