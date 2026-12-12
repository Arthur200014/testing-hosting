using TestingHosting.Platform.Boards;

namespace TestingHosting.Platform.IntegrationTests;

// Deterministic store tests; selected by the existing isolated RT-01 filter.
// No database, host configuration, or real user data is needed here.
public sealed class SignalRBoardRt01RoomStoreTests
{
    private static BoardPrototypeEndpoints.Permit Permit(string workspace,string board,string actor="a")=>
        new(workspace,board,actor,"editor","test",0,long.MaxValue,"jti","member","teacher","session","owner",Guid.Empty);
    private static SignalRBoardPreviewStore.Update Ink(Guid? id=null,int seq=1)=>
        new(id??Guid.NewGuid(),seq,new byte[32],new byte[12]);

    private class ManualClock : TimeProvider
    {
        private long ticks;
        public override long TimestampFrequency=>1000;
        public override long GetTimestamp()=>Interlocked.Read(ref ticks);
        internal void Advance(long ms)=>Interlocked.Add(ref ticks,ms);
        public override ITimer CreateTimer(TimerCallback callback,object? state,TimeSpan dueTime,TimeSpan period)=>new NoTimer();
        private sealed class NoTimer : ITimer
        {
            public bool Change(TimeSpan dueTime,TimeSpan period)=>true;
            public void Dispose(){}
            public ValueTask DisposeAsync()=>ValueTask.CompletedTask;
        }
    }
    private sealed class BlockingClock : ManualClock
    {
        private int target;
        internal readonly TaskCompletionSource Entered=new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal readonly ManualResetEventSlim Release=new();
        internal void BlockThisThread()=>Volatile.Write(ref target,Environment.CurrentManagedThreadId);
        public override long GetTimestamp()
        {
            var id=Environment.CurrentManagedThreadId;
            if(Interlocked.CompareExchange(ref target,0,id)==id)
            {
                Entered.TrySetResult();
                if(!Release.Wait(TimeSpan.FromSeconds(10)))throw new TimeoutException("Test room gate was not released");
            }
            return base.GetTimestamp();
        }
    }

    [Fact]
    public async Task SeparateRoomGatesAndWakeSignals()
    {
        var clock=new BlockingClock();
        using var store=new SignalRBoardPreviewStore(clock);
        var a=Permit("workspace","a");var b=Permit("workspace","b");
        var strokeA=Ink();var strokeB=Ink();
        Assert.False(store.Publish("wa",a,strokeA).Limited);
        Assert.False(store.Publish("wb",b,strokeB).Limited);
        var beforeB=store.Exchange("rb",b,null);
        Assert.Equal(strokeB.StrokeId,Assert.Single(beforeB.Previews).StrokeId);
        // Force A to stop inside its lock. An already admitted B publisher
        // must still complete, without a timing/performance heuristic.
        var stopped=Task.Factory.StartNew(()=>{
            clock.BlockThisThread();
            return store.Publish("wa",a,strokeA with{Sequence=2});
        },CancellationToken.None,TaskCreationOptions.LongRunning,TaskScheduler.Default);
        try
        {
            await clock.Entered.Task.WaitAsync(TimeSpan.FromSeconds(5));
            var other=await Task.Run(()=>store.Publish("wb",b,strokeB with{Sequence=2})).WaitAsync(TimeSpan.FromSeconds(5));
            Assert.False(other.Limited);
            var view=store.Exchange("rb",b,null);
            Assert.Equal(2,Assert.Single(view.Previews).Sequence);
            Assert.Equal(strokeB.StrokeId,view.Previews[0].StrokeId);
            Assert.False(stopped.IsCompleted);
            // The sweep must skip A rather than blocking B.
            await Task.Run(store.SweepExpired).WaitAsync(TimeSpan.FromSeconds(5));
        }
        finally{clock.Release.Set();}
        Assert.False((await stopped).Limited);
        var baseline=store.Exchange("rb",b,null).Revision;
        using var cancel=new CancellationTokenSource();
        var waiter=store.WaitForChangeAsync(b,baseline,cancel.Token);
        Assert.False(waiter.IsCompleted);
        store.Publish("wa",a,strokeA with{Sequence=3});
        Assert.Equal(baseline,store.Exchange("rb",b,null).Revision);
        Assert.False(waiter.IsCompleted);
        store.Publish("wb",b,strokeB with{Sequence=3});
        await waiter.WaitAsync(TimeSpan.FromSeconds(2));
        Assert.True(store.Exchange("rb",b,null).Revision>baseline);
    }

    [Fact]
    public async Task ExpiryRetiresRoomWakesWaiterAndRecreationDoesNotReuseRevision()
    {
        var clock=new ManualClock();
        using var store=new SignalRBoardPreviewStore(clock);
        var a=Permit("workspace-a","same");var b=Permit("workspace-b","same");
        var old=Ink();
        store.Publish("a",a,old);
        var initial=store.Exchange("ar",a,null);
        store.Publish("b",b,Ink());
        Assert.Equal((2,3),store.Counts);
        var wake=store.WaitForChangeAsync(a,initial.Revision,CancellationToken.None);
        clock.Advance(1000);
        store.Publish("b",b,Ink());
        clock.Advance(200);
        store.SweepExpired();
        await wake.WaitAsync(TimeSpan.FromSeconds(2));
        Assert.Equal((1,1),store.Counts);
        var fresh=store.Exchange("new-a",a,null);
        Assert.Empty(fresh.Previews);
        Assert.True(fresh.Revision>initial.Revision);
        await store.WaitForChangeAsync(a,initial.Revision,CancellationToken.None).WaitAsync(TimeSpan.FromSeconds(2));
        using var cancel=new CancellationTokenSource();
        var cancelled=store.WaitForChangeAsync(a,fresh.Revision,cancel.Token);
        cancel.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(()=>cancelled);
        store.Remove("new-a");store.Remove("new-a");
        clock.Advance(1200);store.SweepExpired();
        Assert.Equal((0,0),store.Counts);
    }

    [Fact]
    public void DuplicateStaleClearAndRebindStayRoomScoped()
    {
        using var store=new SignalRBoardPreviewStore(new ManualClock());
        var a=Permit("workspace","a");var b=Permit("workspace","b");
        var ink=Ink();
        store.Publish("writer",a,ink with{Sequence=2});
        var initial=store.Exchange("reader",a,null);
        store.Publish("writer",a,ink with{Sequence=2});
        store.Publish("writer",a,ink);
        var same=store.Exchange("reader",a,null);
        Assert.Equal(initial.Revision,same.Revision);
        Assert.Equal(2,Assert.Single(same.Previews).Sequence);
        store.Publish("writer",a,null);
        store.Publish("writer",a,ink with{Sequence=3});
        Assert.Empty(store.Exchange("reader",a,null).Previews);
        var newer=Ink();
        store.Publish("writer",a,newer);
        var source=Assert.Single(store.Exchange("reader",a,null).Previews).SourceId;
        store.Publish("writer",b,Ink());
        Assert.Empty(store.Exchange("reader",a,null).Previews);
        Assert.NotEqual(source,Assert.Single(store.Exchange("other",b,null).Previews).SourceId);
        store.Remove("writer");store.Remove("reader");store.Remove("other");
        Assert.Equal((0,0),store.Counts);
    }

    [Fact]
    public async Task ConcurrentAdmissionRoomAndGlobalLimitsRemainBounded()
    {
        var clock=new ManualClock();
        using var store=new SignalRBoardPreviewStore(clock);
        var room=Permit("w","full");
        var sameRoom=await Task.WhenAll(Enumerable.Range(0,80).Select(i=>Task.Run(()=>store.Publish("room-"+i,room,Ink()))));
        Assert.Equal(64,sameRoom.Count(x=>!x.Limited));
        Assert.Equal((1,64),store.Counts);
        var otherRooms=await Task.WhenAll(Enumerable.Range(0,480).Select(i=>Task.Run(()=>store.Publish("other-"+i,Permit("w","r-"+i),Ink()))));
        Assert.Equal(448,otherRooms.Count(x=>!x.Limited));
        Assert.Equal(512,store.Counts.Connections);
        Assert.True(store.Counts.Rooms<=512);
        clock.Advance(1200);
        // Race disconnect and expiry of the same entries; neither may release twice.
        await Task.WhenAll(Task.Run(store.SweepExpired),
            Task.Run(()=>{for(var i=0;i<80;i++)store.Remove("room-"+i);}),
            Task.Run(()=>{for(var i=0;i<480;i++)store.Remove("other-"+i);}));
        Assert.Equal((0,0),store.Counts);
        Assert.False(store.Publish("after",room,Ink()).Limited);
        Assert.Equal((1,1),store.Counts);
    }

    [Fact]
    public async Task ConcurrentPruneRemoveAndNewAdmissionsPreserveConnectionAccounting()
    {
        var clock=new ManualClock();
        using var store=new SignalRBoardPreviewStore(clock);
        var a=Permit("w","old");var b=Permit("w","new");
        for(var i=0;i<64;i++)Assert.False(store.Publish("old-"+i,a,Ink()).Limited);
        clock.Advance(1200);
        await Task.WhenAll(Task.Run(store.SweepExpired),
            Task.Run(()=>{for(var i=0;i<64;i++)store.Remove("old-"+i);}),
            Task.Run(()=>{for(var i=0;i<64;i++)Assert.False(store.Publish("new-"+i,b,Ink()).Limited);}));
        Assert.Equal((1,64),store.Counts);
        Assert.True(store.Publish("overflow",b,Ink()).Limited);
        var view=store.Exchange("new-0",b,null);
        Assert.False(view.Participants.Limited);
        Assert.Equal(63,view.Previews.Length);
    }

    [Fact]
    public void Scale1000FixtureBudgetIsBoundedAndExpiryReclaimsEveryEntry()
    {
        var clock=new ManualClock();
        using var store=new SignalRBoardPreviewStore(clock,SignalRBoardPreviewStore.Scale1000ConnectionLimit);
        for(int room=0;room<250;room++)
        for(int lane=0;lane<8;lane++)
            Assert.False(store.Publish($"room-{room}-lane-{lane}",Permit("w","r-"+room),Ink()).Limited);
        Assert.Equal((250,2000),store.Counts);
        var extra=Permit("w","extra");
        for(int i=0;i<48;i++)Assert.False(store.Publish("extra-"+i,extra,Ink()).Limited);
        Assert.Equal((251,2048),store.Counts);
        Assert.True(store.Publish("overflow",Permit("w","overflow"),Ink()).Limited);
        Assert.Equal((251,2048),store.Counts);
        Assert.Equal(2048,store.PeakConnections);
        Assert.InRange(store.PeakRooms,251,512);
        clock.Advance(1200);store.SweepExpired();
        Assert.Equal((0,0),store.Counts);
        Assert.Equal(2048,store.PeakConnections);
        for(int i=0;i<512;i++)Assert.False(store.Publish("many-"+i,Permit("w","many-"+i),Ink()).Limited);
        Assert.True(store.Publish("too-many",Permit("w","too-many"),Ink()).Limited);
        for(int i=0;i<63;i++)Assert.False(store.Publish("same-"+i,Permit("w","many-0"),Ink()).Limited);
        Assert.True(store.Publish("same-overflow",Permit("w","many-0"),Ink()).Limited);
        Assert.Equal((512,575),store.Counts);
        clock.Advance(1200);store.SweepExpired();
        Assert.Equal((0,0),store.Counts);
    }

    [Fact]
    public async Task RealTimerReclaimsInactiveRoomWithoutRequestTraffic()
    {
        using var store=new SignalRBoardPreviewStore(TimeProvider.System);
        store.Publish("inactive",Permit("w","inactive"),Ink());
        Assert.Equal((1,1),store.Counts);
        var deadline=DateTime.UtcNow.AddSeconds(5);
        while(store.Counts.Rooms!=0&&DateTime.UtcNow<deadline)await Task.Delay(50);
        Assert.Equal((0,0),store.Counts);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task HeldStrokeRefreshUnderReadBacklog(bool fair)
    {
        const int slots=SignalRBoardAdmission.PreviewSlots;
        using var guard=new CancellationTokenSource(TimeSpan.FromSeconds(10));
        using var admission=new SignalRBoardAdmission(slots,8,1024,fair);
        var clock=new ManualClock();
        using var store=new SignalRBoardPreviewStore(clock);
        var permit=Permit("w","owned");var ink=Ink();
        var held=new List<IDisposable>();
        var requests=new List<Task<IDisposable?>>();
        try
        {
            using(await admission.EnterAsync(true,guard.Token,publish:true))
                Assert.False(store.Publish("author",permit,ink).Limited);
            // 16 concurrent authorized reads hold their admission across their
            // checks; 16 more arrive before the (already sent) heartbeat.
            for(int i=0;i<slots;i++)held.Add((await admission.EnterAsync(true,guard.Token))!);
            for(int i=0;i<slots;i++)requests.Add(admission.EnterAsync(true,guard.Token).AsTask());
            clock.Advance(150);
            var refresh=admission.EnterAsync(true,guard.Token,publish:true).AsTask();
            requests.Add(refresh);
            Assert.Equal(slots+1,admission.Queued(true));
            Assert.False(refresh.IsCompleted);
            // Exactly one vacancy for BOTH policies. No timing assumptions
            // about Task continuations or actual processor scheduling.
            clock.Advance(650);held[0].Dispose();
            var admitted=await Task.WhenAny(requests).WaitAsync(guard.Token);
            Assert.NotNull(await admitted);
            if(refresh.IsCompletedSuccessfully)
            {
                Assert.False(store.Publish("author",permit,ink).Limited); // t=800
            }
            // Two already admitted, in-flight peer reads now finish their
            // checks and perform the actual store lookups at t=1199 / 1201.
            clock.Advance(399);
            var before=Assert.Single(store.Exchange("peer1",permit,null).Previews);
            Assert.Equal(ink.StrokeId,before.StrokeId);Assert.Equal(1,before.Sequence);
            clock.Advance(2);
            var frames=store.Exchange("peer2",permit,null).Previews;
            if(fair)
            {
                var same=Assert.Single(frames);
                Assert.Equal(before.SourceId,same.SourceId);Assert.Equal(1,same.Sequence);
                Assert.Same(refresh,admitted);
            }
            else{Assert.Empty(frames);Assert.Same(requests[0],admitted);}

            // Drain the same work in both arms. With FIFO the refresh reaches
            // Apply at 1210, after eviction, so the restored source is new.
            clock.Advance(9);
            foreach(var lease in held)lease.Dispose();
            foreach(var task in requests.Where(t=>t!=refresh))(await task.WaitAsync(guard.Token))!.Dispose();
            using(await refresh.WaitAsync(guard.Token))
                if(!fair)Assert.False(store.Publish("author",permit,ink).Limited);
            var restored=Assert.Single(store.Exchange("peer2",permit,null).Previews);
            Assert.Equal(fair,before.SourceId==restored.SourceId);
            Assert.Equal(ink.StrokeId,restored.StrokeId);
            Assert.False(store.Publish("author",permit,null).Limited);
            Assert.False(store.Publish("author",permit,ink).Limited);
            Assert.Empty(store.Exchange("peer2",permit,null).Previews);
            clock.Advance(1200);store.SweepExpired();
            Assert.Equal((0,0),store.Counts);Assert.Equal(0,admission.Queued(true));
        }
        finally
        {
            guard.Cancel();
            foreach(var lease in held)lease.Dispose();
            foreach(var task in requests)try{(await task)?.Dispose();}catch(OperationCanceledException){}
        }
    }
}
