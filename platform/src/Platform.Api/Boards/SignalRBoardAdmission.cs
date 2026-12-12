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

    public SignalRBoardAdmission(IConfiguration config,IWebHostEnvironment environment)
    {
        if(!config.GetValue<bool>(TestFlag))return;
        SignalRBoardPilot.ValidateTestDatabase(config,environment);
        if(!config.GetValue<bool>(SignalRBoardPilot.Flag))
            throw new InvalidOperationException("Board admission experiment requires isolated SignalR mode.");
        preview=Create(PreviewSlots,QueueLimit);
        durable=Create(DurableSlots,QueueLimit);
    }

    internal SignalRBoardAdmission(int previewSlots,int durableSlots,int queueLimit)
    {
        preview=Create(previewSlots,queueLimit);
        durable=Create(durableSlots,queueLimit);
    }

    private static ConcurrencyLimiter Create(int slots,int queueLimit)=>new(new ConcurrencyLimiterOptions{
        PermitLimit=slots,QueueLimit=queueLimit,QueueProcessingOrder=QueueProcessingOrder.OldestFirst
    });

    internal bool Enabled=>preview is not null;
    internal long Queued(bool previewLane)=>(previewLane?preview:durable)?.GetStatistics()?.CurrentQueuedCount??0;
    internal async ValueTask<IDisposable?> EnterAsync(bool previewLane,CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        var limiter=previewLane?preview:durable;
        if(limiter is null)return null;
        var lease=await limiter.AcquireAsync(1,ct);
        if(lease.IsAcquired)return lease;
        lease.Dispose();
        throw new HubException("BOARD_BUSY");
    }

    public void Dispose(){preview?.Dispose();durable?.Dispose();}
}
