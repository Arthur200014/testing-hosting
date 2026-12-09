using System.Collections.Concurrent;
using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using TestingHosting.Platform.Observability;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class ApiFailureDiagnosticsTests
{
    [Fact]
    public async Task CorrelatesThrownAndExplicitFailuresWithoutDisclosingDetails()
    {
        using var provider = new CaptureProvider();
        using var server = new TestServer(new WebHostBuilder()
            .ConfigureServices(services =>
            {
                services.AddRouting();
                services.AddLogging(logging => logging.ClearProviders().AddProvider(provider));
            })
            .Configure(app =>
            {
                app.UseRouting();
                app.Use(ApiFailureDiagnostics.ObserveAsync);
                app.UseExceptionHandler(handler => handler.Run(ApiFailureDiagnostics.HandleAsync));
                app.UseEndpoints(endpoints =>
                {
                    endpoints.MapGet("/failure/{id}", (HttpContext _) => Task.FromException(
                        new InvalidOperationException("private-message", new TimeoutException("private-db-message"))));
                    endpoints.MapGet("/explicit", (HttpContext context) =>
                    {
                        context.Response.StatusCode = 503;
                        return Task.CompletedTask;
                    });
                    endpoints.MapGet("/status/{code:int}", (HttpContext context) =>
                    {
                        context.Response.StatusCode = int.Parse((string)context.Request.RouteValues["code"]!);
                        return Task.CompletedTask;
                    });
                });
            }));
        using var client = server.CreateClient();
        using var failed = await client.GetAsync("/failure/private-resource?secret=private-query");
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

    private sealed class CaptureProvider : ILoggerProvider
    {
        public ConcurrentQueue<string> Events { get; } = new();
        public ILogger CreateLogger(string categoryName) => new CaptureLogger(categoryName, Events);
        public void Dispose() { }
        private sealed class CaptureLogger(string category, ConcurrentQueue<string> events) : ILogger
        {
            public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
            public bool IsEnabled(LogLevel logLevel) => category == ApiFailureDiagnostics.Category;
            public void Log<TState>(LogLevel logLevel, EventId eventId, TState state,
                Exception? exception, Func<TState, Exception?, string> formatter)
            {
                if (IsEnabled(logLevel)) events.Enqueue(formatter(state, exception));
            }
        }
    }
}
