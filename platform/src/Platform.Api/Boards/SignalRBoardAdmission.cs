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
    internal async ValueTask<IDisposable?> EnterAsync(bool previewLane,CancellationToken ct,bool publish=false)
    {
        ct.ThrowIfCancellationRequested();
        var limiter=previewLane?preview:durable;
        if(limiter is null)return null;
        if(previewLane&&fair is not null)return await fair.EnterAsync(limiter,publish,ct);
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
    // The total outstanding bound covers both class queues AND the shared one.
    private sealed class FairPreview(int slots,int queueLimit):IDisposable
    {
        private readonly ConcurrencyLimiter outstanding=Create(checked(slots+queueLimit),0);
        private readonly ConcurrencyLimiter readers=Create(slots,queueLimit);
        private readonly ConcurrencyLimiter writers=Create(slots,queueLimit);
        internal long Waiting=>(readers.GetStatistics()?.CurrentQueuedCount??0)+(writers.GetStatistics()?.CurrentQueuedCount??0);

        internal async ValueTask<IDisposable> EnterAsync(ConcurrencyLimiter shared,bool publish,CancellationToken ct)
        {
            var budget=outstanding.AttemptAcquire();
            if(!budget.IsAcquired){budget.Dispose();throw new HubException("BOARD_BUSY");}
            RateLimitLease? lane=null;
            try
            {
                lane=await Take(publish?writers:readers,ct);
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
        public void Dispose(){readers.Dispose();writers.Dispose();outstanding.Dispose();}
    }

    public void Dispose(){fair?.Dispose();preview?.Dispose();durable?.Dispose();}
}
