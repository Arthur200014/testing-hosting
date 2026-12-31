using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Hosting.Internal;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioLessonActivationTests
{
    [Fact]
    public void Sa10StudioActivationDefaultsOnButNeverBypassesProductionLane()
    {
        var enabled=new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Studio:LessonActivationEnabled"]="true"}).Build();
        var defaults=new ConfigurationBuilder().Build();
        var disabled=new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Studio:LessonActivationEnabled"]="false"}).Build();
        var env=new HostingEnvironment{EnvironmentName=Environments.Production};
        Assert.False(StudioLessonActivationEndpoints.Enabled(env,enabled));
        Assert.False(StudioLessonActivationEndpoints.Enabled(env,defaults));
        env.EnvironmentName="IntegrationTests";
        Assert.True(StudioLessonActivationEndpoints.Enabled(env,defaults));
        Assert.False(StudioLessonActivationEndpoints.Enabled(env,disabled));
        Assert.True(StudioLessonActivationEndpoints.Enabled(env,enabled));
    }

    [Fact]
    public void Sa10StudioProductionCompositionRequiresExactMediaLaneAndWorkspace()
    {
        const string origin="https://arthur200014-testing-hosting-8c4e.twc1.net";
        var workspace=Guid.NewGuid();var env=new HostingEnvironment{EnvironmentName=Environments.Production};
        var values=new Dictionary<string,string?>{
            ["ReactCabinet:TeacherEnabled"]="true",["ReactCabinet:StudentEnabled"]="true",
            ["VideoCallPreview:Enabled"]="true",["VideoCallPreview:ProductionEnabled"]="true",
            ["VideoCallPreview:OrdinaryCloseEnabled"]="true",["VideoCallPreview:ObservedProviderDeploymentId"]=Guid.NewGuid().ToString("D"),
            ["VideoCallPreview:CabinetOrigin"]=origin,["VideoCallPreview:WorkspaceAllowlist"]=workspace.ToString("D"),
            ["VideoCallPreview:LiveKitHost"]="media.tas.test",["VideoCallPreview:LiveKitApiKey"]="fixture",["VideoCallPreview:LiveKitApiSecret"]=new string('x',32),
            ["VideoCallPreview:StoreConnectionString"]="Host=db.tas.test;Database=preview;Username=tester;Password=synthetic;Ssl Mode=VerifyFull",
            ["BoardPrototype:Enabled"]="true",["BoardPrototype:HostedPilot"]="true",["BoardPrototype:HostedOrigin"]=origin,["Cors:AllowedOrigins:0"]=origin};
        IConfiguration Read(Dictionary<string,string?> input)=>new ConfigurationBuilder().AddInMemoryCollection(input).Build();
        Assert.True(StudioLessonActivationEndpoints.ProductionCallEnabled(env,Read(values)));
        Assert.True(StudioLessonActivationEndpoints.WorkspaceEnabled(env,Read(values),workspace));
        Assert.False(StudioLessonActivationEndpoints.WorkspaceEnabled(env,Read(values),Guid.NewGuid()));
        foreach(var key in new[]{"Studio:LessonActivationEnabled","Studio:ScheduledCallCompositionEnabled"})
        {
            Assert.True(StudioLessonActivationEndpoints.ProductionCallEnabled(env,Read(new(values){[key]="true"})),key);
            Assert.False(StudioLessonActivationEndpoints.ProductionCallEnabled(env,Read(new(values){[key]="false"})),key);
            Assert.False(StudioLessonActivationEndpoints.WorkspaceEnabled(env,Read(new(values){[key]="false"}),workspace),key);
        }
        foreach(var key in new[]{"ReactCabinet:TeacherEnabled","ReactCabinet:StudentEnabled","VideoCallPreview:Enabled","VideoCallPreview:ProductionEnabled","VideoCallPreview:OrdinaryCloseEnabled","VideoCallPreview:ObservedProviderDeploymentId","BoardPrototype:HostedPilot","VideoCallPreview:WorkspaceAllowlist","VideoCallPreview:LiveKitApiSecret"})
            Assert.False(StudioLessonActivationEndpoints.ProductionCallEnabled(env,Read(new(values){[key]=null})),key);
        Assert.False(StudioLessonActivationEndpoints.ProductionCallEnabled(env,Read(new(values){["VideoCallPreview:CabinetOrigin"]="https://unrelated.invalid"})));
    }

    [Fact]
    public void Sa10StudioActivationReceiptsAreBoundedAndExact()
    {
        var id=Guid.NewGuid();var actor=Guid.NewGuid();var room=Guid.NewGuid();
        var command=new StudioActivationCommand(id,0,room);
        Assert.True(StudioLessonActivationEndpoints.Valid(command));
        Assert.True(StudioLessonActivationEndpoints.Valid(command with {SessionId=null}));
        Assert.False(StudioLessonActivationEndpoints.Valid(command with {OperationId=Guid.Empty}));
        Assert.False(StudioLessonActivationEndpoints.Valid(command with {SessionId=Guid.Empty}));
        Assert.False(StudioLessonActivationEndpoints.Valid(command with {ExpectedRevision=-1}));
        Assert.False(StudioLessonActivationEndpoints.Valid(command with {ExpectedRevision=10000}));
        var receipt=new StudioActivationReceipt(1,id,room,actor);
        Assert.True(StudioLessonActivationEndpoints.Matches(receipt,command,actor));
        Assert.False(StudioLessonActivationEndpoints.Matches(receipt,command with {SessionId=null},actor));
        Assert.False(StudioLessonActivationEndpoints.Matches(receipt,command with {ExpectedRevision=1},actor));
        Assert.False(StudioLessonActivationEndpoints.Matches(receipt,command,Guid.NewGuid()));
        Assert.False(StudioLessonActivationEndpoints.Matches(receipt,command with {OperationId=Guid.NewGuid()},actor));
    }
}
