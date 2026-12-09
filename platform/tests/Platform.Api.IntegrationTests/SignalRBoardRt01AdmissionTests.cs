using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.Boards;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class SignalRBoardRt01AdmissionTests
{
    [Fact]
    public async Task BoundedQueuesCancelAndKeepDurableLaneIndependent()
    {
        using var gate=new SignalRBoardAdmission(1,1,1);
        using var deadline=new CancellationTokenSource(TimeSpan.FromSeconds(5));
        using var preview=await gate.EnterAsync(true,deadline.Token);
        using var queuedCancellation=new CancellationTokenSource();
        var queued=gate.EnterAsync(true,queuedCancellation.Token).AsTask();
        Assert.False(queued.IsCompleted);
        Assert.Equal(1,gate.Queued(true));
        using var durable=await gate.EnterAsync(false,deadline.Token);
        var rejected=await Assert.ThrowsAsync<HubException>(()=>gate.EnterAsync(true,deadline.Token).AsTask());
        Assert.Equal("BOARD_BUSY",rejected.Message);
        queuedCancellation.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(()=>queued);
        Assert.Equal(0,gate.Queued(true));
        var next=gate.EnterAsync(true,deadline.Token).AsTask();
        Assert.False(next.IsCompleted);
        preview!.Dispose();
        using var admitted=await next.WaitAsync(deadline.Token);
        Assert.NotNull(admitted);
        Assert.Equal(0,gate.Queued(true));
    }

    [Fact]
    public async Task OldestWaiterIsAdmittedAndCancellationDoesNotLeakCapacity()
    {
        using var gate=new SignalRBoardAdmission(1,1,2);
        using var deadline=new CancellationTokenSource(TimeSpan.FromSeconds(5));
        using var first=await gate.EnterAsync(true,deadline.Token);
        var second=gate.EnterAsync(true,deadline.Token).AsTask();
        var third=gate.EnterAsync(true,deadline.Token).AsTask();
        Assert.Equal(2,gate.Queued(true));
        first!.Dispose();
        using(var admitted=await second.WaitAsync(deadline.Token))
        {
            Assert.NotNull(admitted);Assert.False(third.IsCompleted);
        }
        using var last=await third.WaitAsync(deadline.Token);
        Assert.NotNull(last);Assert.Equal(0,gate.Queued(true));
    }
}
