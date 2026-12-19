using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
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
