using System.Collections.Concurrent;
using System.Diagnostics.Metrics;
using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.Routing.Patterns;
using Microsoft.Extensions.Logging;
using TestingHosting.Platform.Observability;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class RequestTelemetryTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task RequestTelemetryUsesServerIdsAndPreservesRealHttpResponses()
    {
        using var sink = new Capture();
        using var host = factory.WithWebHostBuilder(b => b.ConfigureLogging(l =>
            l.AddProvider(sink).AddFilter<Capture>("TestingHosting.Platform.Observability.RequestTelemetry", LogLevel.Information)));
        using var client = host.CreateClient();
        async Task<string> Probe(string path, HttpStatusCode expected)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, path);
            request.Headers.Add(RequestTelemetry.HeaderName, "client-controlled-secret");
            using var response = await client.SendAsync(request);
            Assert.Equal(expected, response.StatusCode);
            if (path.StartsWith("/health/live")) Assert.Equal("Healthy", await response.Content.ReadAsStringAsync());
            var id = Assert.Single(response.Headers.GetValues(RequestTelemetry.HeaderName));
            Assert.Matches("^[0-9a-f]{32}$", id);
            return id;
        }
        var ids = await Task.WhenAll(
            Probe("/health/live?token=synthetic-query-secret", HttpStatusCode.OK),
            Probe("/api/v1/teacher/students", HttpStatusCode.Unauthorized),
            Probe("/synthetic-private-path?code=synthetic-query-secret", HttpStatusCode.NotFound));
        Assert.Equal(ids.Length, ids.Distinct().Count());
        // TestServer may complete the HTTP response just before finally logs.
        for (var attempt=0;attempt<100 && ids.Any(id=>!sink.Lines.Any(line=>line.Contains(id)));attempt++)
            await Task.Delay(20);
        foreach(var id in ids) Assert.Single(sink.Lines, line=>line.Contains(id));
        Assert.Contains(sink.Lines, line=>line.Contains(ids[0]) && line.Contains("/health/live") && line.Contains(" 200 "));
        Assert.Contains(sink.Lines, line=>line.Contains(ids[1]) && line.Contains("/api/v1/teacher/students") && line.Contains(" 401 "));
        Assert.Contains(sink.Lines, line=>line.Contains(ids[2]) && line.Contains("unmatched") && line.Contains(" 404 "));
        Assert.All(sink.Lines, line=>{
            Assert.DoesNotContain("client-controlled-secret",line);
            Assert.DoesNotContain("synthetic-query-secret",line);
            Assert.DoesNotContain("synthetic-private-path",line);
        });
    }

    [Fact]
    public async Task RequestTelemetryRecordsTemplateStatusAndDurationWithoutSensitiveMetricTags()
    {
        using var sink = new Capture();
        using var listener = new MeterListener();
        var observed = new ConcurrentQueue<(string Name, double Value, KeyValuePair<string,object?>[] Tags)>();
        listener.InstrumentPublished = (instrument, current) =>
        {
            if(instrument.Meter.Name=="TAS.Http") current.EnableMeasurementEvents(instrument);
        };
        listener.SetMeasurementEventCallback<long>((i,v,t,_)=>observed.Enqueue((i.Name,v,t.ToArray())));
        listener.SetMeasurementEventCallback<double>((i,v,t,_)=>observed.Enqueue((i.Name,v,t.ToArray())));
        listener.Start();
        var ctx = new DefaultHttpContext();
        ctx.Request.Method="PATCH";
        ctx.Request.Path="/private/secret-student-id";
        ctx.Request.QueryString=new QueryString("?token=secret-token");
        ctx.Request.Headers.Authorization="Bearer secret-authorization";
        ctx.SetEndpoint(new RouteEndpoint(_=>Task.CompletedTask,RoutePatternFactory.Parse("/private/{id}"),0,
            EndpointMetadataCollection.Empty,"private"));
        using var lf=LoggerFactory.Create(b=>b.AddProvider(sink));
        var middleware=new RequestTelemetry(_=>throw new InvalidOperationException("secret-exception"),lf.CreateLogger<RequestTelemetry>());
        await Assert.ThrowsAsync<InvalidOperationException>(()=>middleware.InvokeAsync(ctx));
        var line=Assert.Single(sink.Lines);
        Assert.Contains("/private/{id} 500",line);
        Assert.Contains("aborted",line);
        Assert.DoesNotContain("secret-",line);
        var own=observed.Where(m=>m.Tags.Any(t=>t.Key=="http.route" && Equals(t.Value,"/private/{id}"))).ToArray();
        Assert.Equal(2,own.Length);
        Assert.Contains(own,m=>m.Name=="tas.http.requests" && m.Value==1);
        Assert.Contains(own,m=>m.Name=="tas.http.duration" && m.Value>=0);
        Assert.All(own,m=>{
            Assert.Equal(4,m.Tags.Length);
            Assert.Contains(m.Tags,t=>t.Key=="http.response.status_code" && Equals(t.Value,500));
            Assert.DoesNotContain(m.Tags,t=>t.Value?.ToString()?.Contains("secret-")==true || Equals(t.Value,ctx.TraceIdentifier));
        });
    }

    private sealed class Capture : ILoggerProvider
    {
        public ConcurrentQueue<string> Lines {get;}=new();
        public ILogger CreateLogger(string categoryName)=>new Sink(this,categoryName);
        public void Dispose(){}
        private sealed class Sink(Capture parent,string category):ILogger
        {
            public IDisposable? BeginScope<TState>(TState state) where TState:notnull=>null;
            public bool IsEnabled(LogLevel level)=>category==typeof(RequestTelemetry).FullName;
            public void Log<TState>(LogLevel level,EventId id,TState state,Exception? exception,Func<TState,Exception?,string> formatter)
            {
                if(IsEnabled(level)&&id.Id==3001)parent.Lines.Enqueue(formatter(state,exception));
            }
        }
    }
}
