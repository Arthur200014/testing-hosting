using System.Data;
using System.Reflection;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.Configuration;
using Xunit;

namespace Platform.Api.IntegrationTests;

public sealed class SignalRBoardStorageTests
{
    private const string AppConnection =
        "Host=192.168.100.5;Database=synthetic_lessons;Username=fixture;Password=unused-35eb31dbdc7a3499;SSL Mode=VerifyFull";

    [Fact]
    public async Task StagingBoardStorageBorrowsThePinnedAppDataSourceWithoutRegisteringRoutes()
    {
        var builder = Fixture("Staging");
        // Even old hosted production flags cannot open the Staging board in this change.
        builder.Configuration["BoardPrototype:Enabled"] = "true";
        builder.Configuration["BoardPrototype:HostedPilot"] = "true";
        using var key = RSA.Create(2048);
        var request = new CertificateRequest("CN=private-test", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        using var trust = new StagingDatabaseTls("192.168.100.5", 5432, "private-test",
            request.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddDays(1)));
        await using var pinned = trust.CreateDataSource(AppConnection);
        builder.Services.AddSingleton<NpgsqlDataSource>(pinned);
        builder.Services.AddSingleton(TimeProvider.System);
        SignalRBoardPilot.Register(builder, hasPinnedAppDataSource: true);
        await using var app = builder.Build();

        var services = app.Services;
        Assert.NotNull(services.GetRequiredService<SignalRLegacyBoardReader>());
        Assert.NotNull(services.GetRequiredService<SignalRLegacyBoardWriter>());
        Assert.NotNull(services.GetRequiredService<SignalRBoardJournal>());
        await using var connection = services.GetRequiredService<SignalRBoardStorage>().CreateConnection();
        Assert.Equal(ConnectionState.Closed, connection.State);
        Assert.Equal("synthetic_lessons", connection.Database);
        Assert.Equal(SslMode.VerifyFull, new NpgsqlConnectionStringBuilder(connection.ConnectionString).SslMode);
        // Provider-internal pool identity, only for this no-network test, as in Split40PoolConstructionTests.
        Assert.Same(pinned, typeof(NpgsqlConnection)
            .GetProperty("NpgsqlDataSource", BindingFlags.Instance | BindingFlags.NonPublic)!
            .GetValue(connection));

        Assert.False(HostedSignalRBoard.Enabled(builder.Configuration, builder.Environment));
        SignalRBoardPilot.Map(app);
        Assert.Empty(((IEndpointRouteBuilder)app).DataSources);
    }

    [Fact]
    public async Task StagingWithoutPinnedConfigurationRefusesRawConnections()
    {
        var builder = Fixture("Staging");
        // An arbitrary data source in DI is not a staging trust configuration.
        await using var raw = NpgsqlDataSource.Create(AppConnection);
        builder.Services.AddSingleton(raw);
        SignalRBoardPilot.Register(builder);
        await using var app = builder.Build();
        var storage = app.Services.GetRequiredService<SignalRBoardStorage>();
        Assert.Throws<InvalidOperationException>(storage.CreateConnection);
    }

    [Theory]
    [InlineData("IntegrationTests")]
    [InlineData("Production")]
    public void NonStagingKeepsOrdinaryConnectionSelection(string environment)
    {
        var builder = Fixture(environment);
        using var unused = NpgsqlDataSource.Create("Host=192.168.100.5;Database=synthetic_other");
        using var connection = new SignalRBoardStorage(builder.Configuration, builder.Environment, unused).CreateConnection();
        Assert.Equal(ConnectionState.Closed, connection.State);
        Assert.Equal(new NpgsqlConnectionStringBuilder(AppConnection).ConnectionString,
            new NpgsqlConnectionStringBuilder(connection.ConnectionString).ConnectionString);
    }

    private static WebApplicationBuilder Fixture(string environment)
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = environment });
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Database:ConnectionString"] = AppConnection
        });
        return builder;
    }
}
