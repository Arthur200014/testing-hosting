using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Npgsql;
using TestingHosting.Platform.VideoConferencing;
using Xunit;

namespace Platform.Api.IntegrationTests;

public sealed class StagingCallStoreOperatorTests
{
    private const string OtherStand = "https://other-stand-test.twc1.net";

    [Theory]
    [InlineData("Production", StagingCallStoreOperator.PilotOrigin, StagingCallStoreOperator.PilotOrigin)]
    [InlineData("Staging", OtherStand, OtherStand)]
    [InlineData("Staging", StagingCallStoreOperator.PilotOrigin, OtherStand)]
    public async Task RefusesAnyOtherStandBeforeCredentialsOrNetworking(string environment, string gateOrigin, string cabinetOrigin)
    {
        var builder = Fixture(environment, gateOrigin, cabinetOrigin);
        var rejected = await Assert.ThrowsAsync<StagingCallStoreOperator.Rejected>(
            () => StagingCallStoreOperator.RunAsync(builder, StagingCallStoreOperator.ProvisionCommand));
        Assert.Equal("SA08_STORE_WRONG_STAND", rejected.Message);
    }

    [Theory]
    [InlineData(StagingCallStoreOperator.ProvisionCommand)]
    [InlineData(StagingCallStoreOperator.VerifyCommand)]
    [InlineData(StagingCallStoreOperator.CheckSetupCommand)]
    public async Task RefusesMissingPinnedTlsBeforeCredentialsOrNetworking(string command)
    {
        var builder = Fixture("Staging", StagingCallStoreOperator.PilotOrigin, StagingCallStoreOperator.PilotOrigin);
        var rejected = await Assert.ThrowsAsync<StagingCallStoreOperator.Rejected>(
            () => StagingCallStoreOperator.RunAsync(builder, command));
        Assert.Equal("SA08_STORE_PIN_REQUIRED", rejected.Message);
    }

    [Theory]
    [InlineData(StagingCallStoreOperator.ProvisionCommand)]
    [InlineData(StagingCallStoreOperator.CheckSetupCommand)]
    public async Task RefusesUsingTheOrdinaryApplicationDatabaseAsCallStore(string command)
    {
        var builder = Fixture("Staging", StagingCallStoreOperator.PilotOrigin, StagingCallStoreOperator.PilotOrigin);
        builder.Configuration["Database:ConnectionString"] = "Host=192.168.50.1;Database=tas_video_pilot;Username=fixture;Password=71f08c998c004b70";
        var rejected = await Assert.ThrowsAsync<StagingCallStoreOperator.Rejected>(
            () => StagingCallStoreOperator.RunAsync(builder, command));
        Assert.Equal("SA08_STORE_SAME_DATABASE", rejected.Message);
    }

    [Theory]
    [InlineData(StagingCallStoreOperator.CheckConfiguredSetupCommand)]
    [InlineData(StagingCallStoreOperator.ProvisionConfiguredCommand)]
    public async Task ConfiguredSetupRejectsOtherAppLoginBeforeNetworking(string command)
    {
        var builder = Fixture("Staging", StagingCallStoreOperator.PilotOrigin, StagingCallStoreOperator.PilotOrigin);
        var rejected = await Assert.ThrowsAsync<StagingCallStoreOperator.Rejected>(
            () => StagingCallStoreOperator.RunAsync(builder, command));
        Assert.Equal("SA08_STORE_CONFIGURED_LOGIN_NOT_GEN_USER", rejected.Message);
    }

    [Theory]
    [InlineData(StagingCallStoreOperator.CheckConfiguredSetupCommand)]
    [InlineData(StagingCallStoreOperator.ProvisionConfiguredCommand)]
    public async Task ConfiguredManagedLoginStillNeedsExactStagingAndPinnedTls(string command)
    {
        var origin = StagingCallStoreOperator.PilotOrigin;
        foreach (var (environment, gateOrigin, status) in new[]
        {
            ("Production", origin, "SA08_STORE_WRONG_STAND"),
            ("Staging", OtherStand, "SA08_STORE_WRONG_STAND"),
            ("Staging", origin, "SA08_STORE_PIN_REQUIRED")
        })
        {
            var builder = Fixture(environment, gateOrigin, gateOrigin);
            builder.Configuration["Database:ConnectionString"] =
                "Host=192.168.50.1;Database=ordinary;Username=gen_user;Password=71f08c998c004b70;SSL Mode=VerifyFull";
            var rejected = await Assert.ThrowsAsync<StagingCallStoreOperator.Rejected>(
                () => StagingCallStoreOperator.RunAsync(builder, command));
            Assert.Equal(status, rejected.Message);
        }
    }

    [Fact]
    public void RebuildsOnlyTheCallDatabaseConnectionAndDoesNotMutateAppConfig()
    {
        var app = new NpgsqlConnectionStringBuilder("Host=192.168.50.1;Port=5434;Database=ordinary;Username=gen_user;" +
            "Password=71f08c998c004b70;SSL Mode=VerifyFull;Search Path=ordinary;Application Name=another-app;Include Error Detail=true");
        var original = app.ConnectionString;
        var setup = StagingCallStoreOperator.ConfiguredSetupConnection(app);
        Assert.Equal(original, app.ConnectionString);
        Assert.Equal(app.Host, setup.Host);
        Assert.Equal(app.Port, setup.Port);
        Assert.Equal("tas_video_pilot", setup.Database);
        Assert.Equal("gen_user", setup.Username);
        var samePassword = string.Equals(app.Password, setup.Password, StringComparison.Ordinal);
        Assert.True(samePassword);
        Assert.Equal(SslMode.VerifyFull, setup.SslMode);
        Assert.False(setup.Pooling);
        Assert.False(setup.IncludeErrorDetail);
        Assert.Null(setup.SearchPath);
        Assert.Null(setup.ApplicationName);
    }

    private static WebApplicationBuilder Fixture(string environment, string gateOrigin, string cabinetOrigin)
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = environment });
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["StagingPilotGate:Enabled"] = "true",
            ["StagingPilotGate:Origin"] = gateOrigin,
            ["StagingPilotGate:AccessSecret"] = new string('a', 64),
            ["VideoCallPreview:CabinetOrigin"] = cabinetOrigin,
            ["Cors:AllowedOrigins:0"] = gateOrigin,
            ["Database:ConnectionString"] = "Host=192.168.50.1;Database=ordinary;Username=fixture;Password=71f08c998c004b70"
        });
        return builder;
    }
}
