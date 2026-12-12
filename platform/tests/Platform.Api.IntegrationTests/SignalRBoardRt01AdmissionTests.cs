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

    [Theory]
    [InlineData("same",0,true)]
    [InlineData("same",12,true)]
    [InlineData("missing",12,false)]
    [InlineData("foreign-token",12,false)]
    [InlineData("other-connection",12,false)]
    [InlineData("stale",11,false)]
    [InlineData("snapshot",-1,false)]
    [InlineData("limited",12,false)]
    [InlineData("rebound",12,false)]
    [InlineData("consumed",12,false)]
    public async Task OnlyAnIssuedSingleUseCursorJoinsThirdClass(string kind,long after,bool ahead)
    {
        using var g=new SignalRBoardAdmission(1,1,6,fairPreview:true);
        using var stop=new CancellationTokenSource(TimeSpan.FromSeconds(4));var ct=stop.Token;
        var items=new Dictionary<object,object?>();
        if(kind!="missing")g.RememberCursor(items,"A",after==0?0:12,kind=="limited");
        if(kind=="rebound")SignalRBoardAdmission.ForgetCursor(items);
        if(kind=="consumed"){using var first=await g.EnterWaitAsync(items,"A",12,ct);}
        using var active=await g.EnterAsync(true,ct);
        var ordinary=g.EnterAsync(true,ct).AsTask();
        var waiter=g.EnterWaitAsync(kind=="other-connection"?new Dictionary<object,object?>():items,kind=="foreign-token"?"B":"A",after,ct).AsTask();
        Assert.Equal(2,g.Queued(true));
        active!.Dispose();
        using var firstDone=await (ahead?waiter:ordinary).WaitAsync(ct);
        Assert.False((ahead?ordinary:waiter).IsCompleted);
        firstDone!.Dispose();using var second=await (ahead?ordinary:waiter).WaitAsync(ct);
        Assert.Equal(0,g.Queued(true));
    }

    [Fact]
    public async Task ThreeClassesKeepTheSameTotalBudgetAndServiceWriterAndSnapshots()
    {
        using var g=new SignalRBoardAdmission(1,1,3,fairPreview:true);
        using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(4));var ct=timeout.Token;
        ValueTask<IDisposable?> Cursor(CancellationToken c){
            var items=new Dictionary<object,object?>();g.RememberCursor(items,"A",23,false);
            return g.EnterWaitAsync(items,"A",23,c);
        }
        using var active=await Cursor(ct);
        var cursor=Cursor(ct).AsTask();
        using var cancel=new CancellationTokenSource();
        var writer=g.EnterAsync(true,cancel.Token,true).AsTask();
        var snapshot=g.EnterAsync(true,ct).AsTask();
        Assert.Equal(3,g.Queued(true));
        var rejected=await Assert.ThrowsAsync<HubException>(()=>Cursor(ct).AsTask());
        Assert.Equal("BOARD_BUSY",rejected.Message);
        cancel.Cancel();await Assert.ThrowsAnyAsync<OperationCanceledException>(()=>writer);
        writer=g.EnterAsync(true,ct,true).AsTask();
        active!.Dispose();
        using var s=await snapshot.WaitAsync(ct);
        Assert.False(writer.IsCompleted);Assert.False(cursor.IsCompleted);
        s!.Dispose();using var w=await writer.WaitAsync(ct);Assert.False(cursor.IsCompleted);
        w!.Dispose();using var last=await cursor.WaitAsync(ct);
        Assert.Equal(0,g.Queued(true));
    }
}
