using System.Collections.Concurrent;
using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Npgsql;
using TestingHosting.Platform.Observability;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class ApiFailureDiagnosticsTests
{
    [Fact]
    public async Task CorrelatesThrownAndExplicitFailuresWithoutDisclosingDetails()
    {
        using var provider = new CaptureProvider();
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Services.AddRouting();
        builder.Logging.ClearProviders().AddProvider(provider);
        await using var app = builder.Build();
        app.UseRouting();
        app.UseMiddleware<RequestTelemetry>();
        app.Use(ApiFailureDiagnostics.ObserveAsync);
        app.UseExceptionHandler(handler => handler.Run(ApiFailureDiagnostics.HandleAsync));
        app.MapGet("/failure/{id}", (HttpContext _) => Task.FromException(
            new InvalidOperationException("private-message", new TimeoutException("private-db-message"))));
        app.MapGet("/explicit", (HttpContext context) =>
        {
            context.Response.StatusCode = 503;
            return Task.CompletedTask;
        });
        app.MapGet("/status/{code:int}", (HttpContext context) =>
        {
            context.Response.StatusCode = int.Parse((string)context.Request.RouteValues["code"]!);
            return Task.CompletedTask;
        });
        await app.StartAsync();
        using var client = app.GetTestClient();
        using var failed = await client.GetAsync("/failure/private-resource?secret=private-query");
        var requestId = Assert.Single(failed.Headers.GetValues(RequestTelemetry.HeaderName));
        Assert.Matches("^[0-9a-f]{32}$", requestId);
        Assert.Equal(HttpStatusCode.InternalServerError, failed.StatusCode);
        var trace = Assert.Single(failed.Headers.GetValues(ApiFailureDiagnostics.TraceHeader));
        Assert.Matches("^[0-9a-f]{32}$", trace);
        var responseBody = await failed.Content.ReadAsStringAsync();
        Assert.DoesNotContain("private", responseBody);
        using var problem = JsonDocument.Parse(responseBody);
        Assert.Equal(500, problem.RootElement.GetProperty("status").GetInt32());
        var first = Assert.Single(provider.Events);
        Assert.DoesNotContain("private", first);
        using var parsed = JsonDocument.Parse(first[(ApiFailureDiagnostics.Marker.Length + 1)..]);
        var failure = parsed.RootElement;
        Assert.Equal(trace, failure.GetProperty("traceId").GetString());
        Assert.Equal(requestId, failure.GetProperty("requestId").GetString());
        Assert.Equal("/failure/{id}", failure.GetProperty("route").GetString());
        Assert.Equal("exception", failure.GetProperty("kind").GetString());
        Assert.Equal("System.InvalidOperationException", failure.GetProperty("exceptions")[0].GetProperty("type").GetString());
        Assert.Equal("System.TimeoutException", failure.GetProperty("exceptions")[1].GetProperty("type").GetString());

        using var explicitFailure = await client.GetAsync("/explicit");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, explicitFailure.StatusCode);
        var secondTrace = Assert.Single(explicitFailure.Headers.GetValues(ApiFailureDiagnostics.TraceHeader));
        Assert.NotEqual(trace, secondTrace);
        var entries = provider.Events.ToArray();
        Assert.Equal(2, entries.Length);
        using var explicitEvidence = JsonDocument.Parse(entries[1][(ApiFailureDiagnostics.Marker.Length + 1)..]);
        Assert.Equal(secondTrace, explicitEvidence.RootElement.GetProperty("traceId").GetString());
        Assert.Equal("status-only", explicitEvidence.RootElement.GetProperty("kind").GetString());
        Assert.Equal(0, explicitEvidence.RootElement.GetProperty("exceptions").GetArrayLength());

        foreach (var code in new[] { 200, 401, 403, 404, 429 })
        {
            using var response = await client.GetAsync("/status/" + code);
            Assert.Equal(code, (int)response.StatusCode);
            Assert.False(response.Headers.Contains(ApiFailureDiagnostics.TraceHeader));
        }
        Assert.Equal(2, provider.Events.Count);
    }

    [Fact]
    public async Task CorrelatesDatabaseExceptionTypeAndSqlStateWithHttpCompletion()
    {
        using var provider = new CaptureProvider();
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Services.AddRouting();
        builder.Logging.ClearProviders().AddProvider(provider);
        await using var app = builder.Build();
        app.UseRouting();
        app.UseMiddleware<RequestTelemetry>();
        app.Use(ApiFailureDiagnostics.ObserveAsync);
        app.UseExceptionHandler(handler => handler.Run(ApiFailureDiagnostics.HandleAsync));
        // Controlled failure in a private TestServer endpoint; not a claim
        // that this SQLSTATE caused the historical permit failures.
        app.MapPost("/test-permit/{id}", (HttpContext context) => ThrowDatabaseFailure(context));
        await app.StartAsync();
        using var client = app.GetTestClient();
        using var request = new HttpRequestMessage(HttpMethod.Post, "/test-permit/private-id");
        request.Headers.Add(RequestTelemetry.HeaderName, "private-untrusted-id");
        using var response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        var requestId = Assert.Single(response.Headers.GetValues(RequestTelemetry.HeaderName));
        var traceId = Assert.Single(response.Headers.GetValues(ApiFailureDiagnostics.TraceHeader));
        Assert.Matches("^[0-9a-f]{32}$", requestId);
        Assert.Matches("^[0-9a-f]{32}$", traceId);
        var entry = Assert.Single(provider.Events);
        Assert.DoesNotContain("private", entry);
        Assert.DoesNotContain("private", await response.Content.ReadAsStringAsync());
        using var parsed = JsonDocument.Parse(entry[(ApiFailureDiagnostics.Marker.Length + 1)..]);
        var failure = parsed.RootElement;
        Assert.Equal(requestId, failure.GetProperty("requestId").GetString());
        Assert.Equal(traceId, failure.GetProperty("traceId").GetString());
        Assert.Equal("/test-permit/{id}", failure.GetProperty("route").GetString());
        var db = failure.GetProperty("exceptions")[0];
        Assert.Equal("Npgsql.PostgresException", db.GetProperty("type").GetString());
        Assert.Equal("40001", db.GetProperty("sqlState").GetString());
        Assert.Contains(db.GetProperty("frames").EnumerateArray(),
            frame => frame.GetString()!.Contains(nameof(ThrowDatabaseFailure), StringComparison.Ordinal));
        var http = Assert.Single(provider.HttpEvents);
        Assert.Contains("TAS HTTP " + requestId + " POST /test-permit/{id} 500 ", http);
        Assert.DoesNotContain("private", http);
    }

    private static Task ThrowDatabaseFailure(HttpContext context) =>
        throw new PostgresException("private-db-message", "ERROR", "ERROR", "40001");

    private sealed class CaptureProvider : ILoggerProvider
    {
        public ConcurrentQueue<string> Events { get; } = new();
        public ConcurrentQueue<string> HttpEvents { get; } = new();
        public ILogger CreateLogger(string categoryName) => new CaptureLogger(categoryName, Events, HttpEvents);
        public void Dispose() { }
        private sealed class CaptureLogger(string category, ConcurrentQueue<string> events, ConcurrentQueue<string> httpEvents) : ILogger
        {
            public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
            public bool IsEnabled(LogLevel logLevel) => category == ApiFailureDiagnostics.Category || category == typeof(RequestTelemetry).FullName;
            public void Log<TState>(LogLevel logLevel, EventId eventId, TState state,
                Exception? exception, Func<TState, Exception?, string> formatter)
            {
                if (category == ApiFailureDiagnostics.Category) events.Enqueue(formatter(state, exception));
                else if (category == typeof(RequestTelemetry).FullName && eventId.Id == 3001) httpEvents.Enqueue(formatter(state, exception));
            }
        }
    }
}
