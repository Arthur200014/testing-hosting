using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Hosting.Internal;
using TestingHosting.Platform.Studio;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class StudioLessonActivationTests
{
    [Fact]
    public void Sa10StudioActivationGateNeverEnablesProduction()
    {
        var enabled=new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Studio:LessonActivationEnabled"]="true"}).Build();
        var disabled=new ConfigurationBuilder().Build();
        var env=new HostingEnvironment{EnvironmentName=Environments.Production};
        Assert.False(StudioLessonActivationEndpoints.Enabled(env,enabled));
        env.EnvironmentName="IntegrationTests";
        Assert.False(StudioLessonActivationEndpoints.Enabled(env,disabled));
        Assert.True(StudioLessonActivationEndpoints.Enabled(env,enabled));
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
