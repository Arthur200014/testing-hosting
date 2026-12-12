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

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task FairPreviewSharesOneBudgetAndServicesBothClasses(bool firstPublish)
    {
        using var gate=new SignalRBoardAdmission(2,1,2,fairPreview:true);
        using var deadline=new CancellationTokenSource(TimeSpan.FromSeconds(5));
        using var a=await gate.EnterAsync(true,deadline.Token,firstPublish);
        using var b=await gate.EnterAsync(true,deadline.Token,firstPublish);
        // Both places were usable by the same class. The next one must wait.
        using var cancel=new CancellationTokenSource();
        var same=gate.EnterAsync(true,cancel.Token,firstPublish).AsTask();
        var other=gate.EnterAsync(true,deadline.Token,!firstPublish).AsTask();
        Assert.Equal(2,gate.Queued(true));
        Assert.False(other.IsCompleted);
        using var durable=await gate.EnterAsync(false,deadline.Token);
        var busy=await Assert.ThrowsAsync<HubException>(()=>gate.EnterAsync(true,deadline.Token,!firstPublish).AsTask());
        Assert.Equal("BOARD_BUSY",busy.Message);
        cancel.Cancel();await Assert.ThrowsAnyAsync<OperationCanceledException>(()=>same);
        Assert.Equal(1,gate.Queued(true));
        var last=gate.EnterAsync(true,deadline.Token,firstPublish).AsTask();
        a!.Dispose();a.Dispose();
        using var progress=await other.WaitAsync(deadline.Token);Assert.False(last.IsCompleted);
        // Cancel specifically while inside the shared FIFO as well.
        using var cancelShared=new CancellationTokenSource();
        var atShared=gate.EnterAsync(true,cancelShared.Token,!firstPublish).AsTask();
        Assert.False(atShared.IsCompleted);cancelShared.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(()=>atShared);
        b!.Dispose();using var previous=await last.WaitAsync(deadline.Token);
        Assert.Equal(0,gate.Queued(true));
        progress!.Dispose();previous!.Dispose();
        using var again=await gate.EnterAsync(true,deadline.Token,!firstPublish);
        using var also=await gate.EnterAsync(true,deadline.Token,!firstPublish);
    }
}
