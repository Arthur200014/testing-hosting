using System.Threading.RateLimiting;
using Microsoft.AspNetCore.SignalR;

namespace TestingHosting.Platform.Boards;

// Candidate admission policy on the disposable integration fixture only.
// Separate bounded lanes prevent durable work from consuming all preview slots.
// No authorization decision is retained, no permit lifetime is changed, and
// no slot is held while a preview reader awaits a room revision.
internal sealed class SignalRBoardAdmission : IDisposable
{
    internal const string TestFlag="BoardSignalR:AdmissionTest";
    internal const int PreviewSlots=16;
    internal const int DurableSlots=8;
    private const int QueueLimit=1024;
    private readonly ConcurrencyLimiter? preview;
    private readonly ConcurrencyLimiter? durable;
    private readonly FairPreview? fair;

    public SignalRBoardAdmission(IConfiguration config,IWebHostEnvironment environment)
    {
        if(!config.GetValue<bool>(TestFlag))return;
        SignalRBoardPilot.ValidateTestDatabase(config,environment);
        if(!config.GetValue<bool>(SignalRBoardPilot.Flag))
            throw new InvalidOperationException("Board admission experiment requires isolated SignalR mode.");
        preview=Create(PreviewSlots,QueueLimit);
        durable=Create(DurableSlots,QueueLimit);
        if(config.GetValue<bool>(SignalRBoardPreviewStore.Scale1000FixtureFlag))
            fair=new FairPreview(PreviewSlots,QueueLimit);
    }

    internal SignalRBoardAdmission(int previewSlots,int durableSlots,int queueLimit,bool fairPreview=false)
    {
        preview=Create(previewSlots,queueLimit);
        durable=Create(durableSlots,queueLimit);
        if(fairPreview)fair=new FairPreview(previewSlots,queueLimit);
    }

    private static ConcurrencyLimiter Create(int slots,int queueLimit)=>new(new ConcurrencyLimiterOptions{
        PermitLimit=slots,QueueLimit=queueLimit,QueueProcessingOrder=QueueProcessingOrder.OldestFirst
    });

    internal bool Enabled=>preview is not null;
    internal long Queued(bool previewLane)=>((previewLane?preview:durable)?.GetStatistics()?.CurrentQueuedCount??0)
        +(previewLane?(fair?.Waiting??0):0);
    // Server-issued, single-use continuation; never accepts a claimed cursor alone.
    // Per-connection Hub items are serialized (MaximumParallelInvocationsPerClient=1).
    private static readonly object CursorKey=new();
    private sealed record CursorTicket(string Token,long Revision);
    internal static void ForgetCursor(IDictionary<object,object?> items)=>items.Remove(CursorKey);
    internal void RememberCursor(IDictionary<object,object?> items,string? token,long revision,bool limited)
    {
        if(fair is null)return;
        if(limited||token is null){ForgetCursor(items);return;}
        items[CursorKey]=new CursorTicket(token,revision);
    }
    internal ValueTask<IDisposable?> EnterWaitAsync(IDictionary<object,object?> items,string? token,long after,CancellationToken ct)
    {
        if(!Enabled)return ValueTask.FromResult<IDisposable?>(null);
        if(fair is null)return EnterAsync(true,ct);
        var issued=items.TryGetValue(CursorKey,out var value)?value as CursorTicket:null;
        ForgetCursor(items);
        var continuation=after>=0&&issued is not null&&issued.Revision==after&&issued.Token==token;
        return EnterCore(true,ct,false,continuation);
    }
    internal ValueTask<IDisposable?> EnterAsync(bool previewLane,CancellationToken ct,bool publish=false)
        =>EnterCore(previewLane,ct,publish,false);
    private async ValueTask<IDisposable?> EnterCore(bool previewLane,CancellationToken ct,bool publish,bool continuation)
    {
        ct.ThrowIfCancellationRequested();
        var limiter=previewLane?preview:durable;
        if(limiter is null)return null;
        if(previewLane&&fair is not null)return await fair.EnterAsync(limiter,publish,continuation,ct);
        return await Take(limiter,ct);
    }

    private static async ValueTask<RateLimitLease> Take(ConcurrencyLimiter limiter,CancellationToken ct)
    {
        var lease=await limiter.AcquireAsync(1,ct);
        if(lease.IsAcquired)return lease;
        lease.Dispose();
        throw new HubException("BOARD_BUSY");
    }

    // Each class can use all shared permits when alone. Under contention it
    // may present no more than one window of operations to the shared FIFO.
    // The total outstanding bound covers all class queues AND the shared one.
    private sealed class FairPreview(int slots,int queueLimit):IDisposable
    {
        private readonly ConcurrencyLimiter outstanding=Create(checked(slots+queueLimit),0);
        private readonly ConcurrencyLimiter readers=Create(slots,queueLimit);
        private readonly ConcurrencyLimiter writers=Create(slots,queueLimit);
        private readonly ConcurrencyLimiter continuations=Create(slots,queueLimit);
        internal long Waiting=>(readers.GetStatistics()?.CurrentQueuedCount??0)+(writers.GetStatistics()?.CurrentQueuedCount??0)+(continuations.GetStatistics()?.CurrentQueuedCount??0);

        internal async ValueTask<IDisposable> EnterAsync(ConcurrencyLimiter shared,bool publish,bool continuation,CancellationToken ct)
        {
            var budget=outstanding.AttemptAcquire();
            if(!budget.IsAcquired){budget.Dispose();throw new HubException("BOARD_BUSY");}
            RateLimitLease? lane=null;
            try
            {
                lane=await Take(publish?writers:continuation?continuations:readers,ct);
                var slot=await Take(shared,ct);
                return new Combined(slot,lane,budget);
            }
            catch{lane?.Dispose();budget.Dispose();throw;}
        }

        private sealed class Combined(RateLimitLease slot,RateLimitLease lane,RateLimitLease budget):IDisposable
        {
            private int released;
            public void Dispose()
            {
                if(Interlocked.Exchange(ref released,1)!=0)return;
                slot.Dispose();lane.Dispose();budget.Dispose();
            }
        }
        public void Dispose(){readers.Dispose();writers.Dispose();continuations.Dispose();outstanding.Dispose();}
    }

    public void Dispose(){fair?.Dispose();preview?.Dispose();durable?.Dispose();}
}
