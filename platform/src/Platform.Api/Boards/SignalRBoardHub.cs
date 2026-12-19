using System.Security.Cryptography;
using System.Diagnostics;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Boards;

// No client-selected room, actor or role. No group payload broadcasts: replay
// is pulled after fresh authorization, including after a revocation/reconnect.
internal sealed class SignalRBoardHub(
    IConfiguration config, IWebHostEnvironment environment, PlatformDbContext db, IAuthorizationService authorization,
    TimeProvider clock, SignalRBoardJournal journal, SignalRLegacyBoardReader legacy, SignalRLegacyBoardWriter writer,
    SignalRBoardPreviewStore previews, SignalRScaleDbMetrics scaleDbMetrics, SignalRBoardAdmission admission,
    StaticBoardRoomRouting routing, HostedBoardPilot pilot) : Hub
{
    private const string PermitKey = "rt01-permit";
    private const string RateKey = "rt01-rate";
    private const string PreviewPermitKey = "preview-permit";
    private bool MeasurePreview => environment.IsEnvironment("IntegrationTests") && config.GetValue<bool>(SignalRBoardPilot.PreviewDiagnosticsFlag);
    private SignalRBoardPreviewStore.PreviewTiming CompleteTiming(SignalRBoardPreviewStore.PreviewTiming timing,long entered,double authorizationMs,double waitMs) =>
        timing with { EnteredAt=entered,CompletedAt=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),AuthorizationMs=authorizationMs,WaitMs=waitMs,
            Gen0=GC.CollectionCount(0),Gen1=GC.CollectionCount(1),Gen2=GC.CollectionCount(2),ManagedBytes=GC.GetTotalMemory(false),ThreadPoolPending=ThreadPool.PendingWorkItemCount,
            PreviewConnectionLimit=previews.ConnectionLimit,PreviewPeakConnections=previews.PeakConnections,PreviewPeakRooms=previews.PeakRooms };
    private sealed class Budget { public long Window; public int Count; }
    public sealed record Joined(int ProtocolVersion, string Workspace, string Board, string Role, int PreviewVersion = 1, int PreviewWaitVersion = 1,
        [property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] string? RouteOwner = null,
        [property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] string? RouteRevision = null,
        [property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] long? RouteGeneration = null);
    public sealed record Submission(int ProtocolVersion, Guid OperationId, byte[] Ciphertext, byte[] Iv);

    private void Limit()
    {
        var now = clock.GetUtcNow().ToUnixTimeSeconds();
        if (!Context.Items.TryGetValue(RateKey, out var item) || item is not Budget budget)
            Context.Items[RateKey] = budget = new Budget { Window = now };
        if (budget.Window != now) { budget.Window = now; budget.Count = 0; }
        if (++budget.Count > 30){SignalRBoardAdmission.ForgetCursor(Context.Items);throw new HubException("RATE_LIMIT");}
    }

    private BoardPrototypeEndpoints.Permit ParsePermit(string? token,bool editor)
    {
        var permit=BoardPrototypeEndpoints.ReadPermit(
            Convert.FromBase64String(config["BoardPrototype:SigningKey"]!),
            token,clock.GetUtcNow().ToUnixTimeSeconds());
        if(permit is null||!routing.Allows(permit)||(editor&&permit.role!="editor")||
            (pilot.Staging is { } stage && !stage.Allows(permit)))throw new HubException("ACCESS_DENIED");
        return permit;
    }

    private async ValueTask<IDisposable?> Admit(string? token,bool previewLane,bool editor=false)
    {
        if(!admission.Enabled)return null;
        // Reject invalid signatures/roles before consuming a bounded queue slot.
        // Check repeats signature, expiry, live policy and resource after waiting.
        ParsePermit(token,editor);
        return await admission.EnterAsync(previewLane,Context.ConnectionAborted,publish:previewLane&&editor);
    }

    private ValueTask<IDisposable?> AdmitBound(bool editor=false)=>
        Admit(Context.Items.TryGetValue(PermitKey,out var value)?value as string:null,false,editor);

    private async Task<BoardPrototypeEndpoints.Permit> Check(string? token, bool editor, Action<double,double,double>? measureStages = null)
    {
        var permit=ParsePermit(token,editor);
        if(!await BoardPrototypeEndpoints.CanUsePermitAsync(permit,db,authorization,Context.ConnectionAborted,measureStages) ||
            permit.exp<=clock.GetUtcNow().ToUnixTimeSeconds())
            throw new HubException("ACCESS_DENIED");
        await routing.CurrentAsync(permit,()=>true,Context.ConnectionAborted);
        return permit;
    }

    private Task<BoardPrototypeEndpoints.Permit> Bound(bool editor = false) =>
        Check(Context.Items.TryGetValue(PermitKey, out var item) ? item as string : null, editor);

    public async Task<Joined> Join(string token)
    {
        Limit();
        // Clear previous binding before any failed attempt to join another room.
        Context.Items.Remove(PermitKey);
        Context.Items.Remove(PreviewPermitKey);SignalRBoardAdmission.ForgetCursor(Context.Items);
        previews.Remove(Context.ConnectionId);
        routing.TrackLeave(Context.ConnectionId);
        using var slot=await Admit(token,false);
        var permit = await Check(token, false);
        return await routing.CurrentAsync(permit,()=>
        {
            Context.Items[PermitKey]=token;
            routing.TrackJoin(permit,Context.ConnectionId);
            return new Joined(1,permit.workspace,permit.board,permit.role,RouteOwner:permit.routeOwner,RouteRevision:permit.routeRevision,RouteGeneration:permit.routeGeneration);
        },Context.ConnectionAborted);
    }

    public async Task<SignalRBoardJournal.Ack> Submit(Submission request)
    {
        if (routing.Enabled || HostedSignalRBoard.Enabled(config, environment)) throw new HubException("UNSUPPORTED_PROTOCOL");
        Limit();
        using var slot=await AdmitBound(true);
        var permit = await Bound(true);
        if (request is null || request.ProtocolVersion != 1 || request.OperationId == Guid.Empty ||
            request.Ciphertext is not { Length: >= 16 and <= 262144 } || request.Iv is not { Length: 12 })
            throw new HubException("INVALID_FRAME");
        var ack = await journal.Append(permit, request.OperationId, request.Ciphertext, request.Iv, Context.ConnectionAborted);
        await Bound(true); // no successful response after loss of access
        return ack;
    }

    public async Task<SignalRBoardJournal.Page> Replay(int after)
    {
        if (routing.Enabled || HostedSignalRBoard.Enabled(config, environment)) throw new HubException("UNSUPPORTED_PROTOCOL");
        Limit();
        using var slot=await AdmitBound();
        var permit = await Bound();
        if (after is < 0 or > 10000) throw new HubException("INVALID_CURSOR");
        var page = await journal.Read(permit, after, Context.ConnectionAborted);
        await Bound(); // no scene disclosure after loss of access
        return page;
    }

    // RT-02 compatibility methods operate only on the dedicated test schema.
    public async Task<SignalRLegacyBoardReader.Page> ReplayLegacy(int after)
    {
        Limit();
        using var slot=await AdmitBound();
        var permit = await Bound();
        var page = await legacy.Replay(permit, after, Context.ConnectionAborted);
        await Bound();
        return page;
    }

    public async Task<SignalRLegacyBoardReader.FileReply> GetLegacyFile(string id)
    {
        Limit();
        using var slot=await AdmitBound();
        var permit = await Bound();
        var file = await legacy.GetFile(permit, id, Context.ConnectionAborted);
        await Bound();
        return file;
    }

    public async Task<SignalRLegacyBoardWriter.Ack> SubmitLegacy(SignalRLegacyBoardWriter.Submission request)
    {
        var started = System.Diagnostics.Stopwatch.GetTimestamp();
        Limit();
        using var slot=await AdmitBound(true);
        var permit = await Bound(true);
        var ack = await writer.Append(permit, request, Context.ConnectionAborted);
        await Bound(true);
        return ack with { ServerAckMs = System.Diagnostics.Stopwatch.GetElapsedTime(started).TotalMilliseconds };
    }

    public async Task<SignalRLegacyBoardWriter.CheckpointAck> CheckpointLegacy(SignalRLegacyBoardWriter.CheckpointSubmission request)
    {
        Limit();
        using var slot=await AdmitBound(true);
        var permit = await Bound(true);
        var ack = await writer.Checkpoint(permit, request, Context.ConnectionAborted);
        await Bound(true);
        return ack;
    }

    public async Task<SignalRLegacyBoardWriter.FileAck> PutLegacyFile(SignalRLegacyBoardWriter.FileSubmission request)
    {
        Limit();
        using var slot=await AdmitBound(true);
        var permit = await Bound(true);
        var ack = await writer.PutFile(permit, request, Context.ConnectionAborted);
        await Bound(true);
        return ack;
    }

    // Independent transient connection: never has the durable binding. This
    // avoids waiting on a durable submission and preserves one durable writer.
    public async Task<Joined> JoinPreview(string token)
    {
        Limit();
        Context.Items.Remove(PermitKey);
        Context.Items.Remove(PreviewPermitKey);SignalRBoardAdmission.ForgetCursor(Context.Items);
        previews.Remove(Context.ConnectionId);
        routing.TrackLeave(Context.ConnectionId);
        using var slot=await Admit(token,true);
        var permit=await Check(token,false);
        return await routing.CurrentAsync(permit,()=>
        {
            Context.Items[PreviewPermitKey]=token;
            routing.TrackJoin(permit,Context.ConnectionId);
            return new Joined(1,permit.workspace,permit.board,permit.role,RouteOwner:permit.routeOwner,RouteRevision:permit.routeRevision,RouteGeneration:permit.routeGeneration);
        },Context.ConnectionAborted);
    }

    public async Task<SignalRBoardPreviewStore.Reply> ExchangePreview(SignalRBoardPreviewStore.Update? update)
    {
        Limit();
        try
        {
            var token=Context.Items.TryGetValue(PreviewPermitKey,out var value)?value as string:null;
            using var slot=await Admit(token,true,update is not null);
            var permit=await Check(token,update is not null);
            if(update is not null&&!SignalRBoardPreviewStore.Valid(update))throw new HubException("INVALID_PREVIEW");
            return await routing.CurrentAsync(permit,()=>previews.Exchange(Context.ConnectionId,permit,update),Context.ConnectionAborted);
        }
        catch
        {
            SignalRBoardAdmission.ForgetCursor(Context.Items);
            previews.Remove(Context.ConnectionId);
            throw;
        }
    }

    // Versioned receive lane: wait only for a server-derived room change.
    // JoinPreview already authenticates the binding; verify signature/expiry
    // before waiting, then check current authorization immediately before any
    // projection is returned. No group payload push or cached access decision.
    public async Task<SignalRBoardPreviewStore.Reply> WaitPreview(long after)
    {
        var measure=MeasurePreview;
        var entered=measure?DateTimeOffset.UtcNow.ToUnixTimeMilliseconds():0;
        Limit();
        try
        {
            if(after < -1 || after > 9_007_199_254_740_991L)throw new HubException("INVALID_CURSOR");
            var token=Context.Items.TryGetValue(PreviewPermitKey,out var value)?value as string:null;
            var scope=ParsePermit(token,false);
            await routing.CurrentAsync(scope,()=>true,Context.ConnectionAborted);
            var waiting=measure?Stopwatch.GetTimestamp():0;
            if(after>=0)await previews.WaitForChangeAsync(scope,after,Context.ConnectionAborted);
            var checking=measure?Stopwatch.GetTimestamp():0;
            // The permit may have expired while waiting. Preserve the pre-admission
            // validation and the fresh live authorization below, for every class.
            if(admission.Enabled)ParsePermit(token,false);
            using var slot=await admission.EnterWaitAsync(Context.Items,token,after,Context.ConnectionAborted);
            var admissionMs=measure?Stopwatch.GetElapsedTime(checking).TotalMilliseconds:0;
            double? policyMs=null,modeMs=null,resourceMs=null;
            Action<double,double,double>? stages=measure?(policy,mode,resource)=>{policyMs=policy;modeMs=mode;resourceMs=resource;}:null;
            var permit=await Check(token,false,stages);
            var authMs=measure?Stopwatch.GetElapsedTime(checking).TotalMilliseconds:0;
            var result=await routing.CurrentAsync(permit,()=>previews.Exchange(Context.ConnectionId,permit,null,measure),Context.ConnectionAborted);
            admission.RememberCursor(Context.Items,token,result.Revision,result.Participants.Limited);
            return measure?result with {Timing=CompleteTiming(result.Timing!,entered,authMs,Stopwatch.GetElapsedTime(waiting,checking).TotalMilliseconds) with
                {Db=scaleDbMetrics.Read(),PolicyMs=policyMs,ModeRevisionMs=modeMs,ResourceAccessMs=resourceMs,AdmissionMs=admissionMs,AdmissionQueued=admission.Queued(true)}}:result;
        }
        catch
        {
            SignalRBoardAdmission.ForgetCursor(Context.Items);
            previews.Remove(Context.ConnectionId);
            throw;
        }
    }

    // Independent active publisher: no read projection or participant scan in
    // the response. Existing per-frame authorization, size and rate limits apply.
    public async Task<SignalRBoardPreviewStore.PublishReply> PublishPreview(SignalRBoardPreviewStore.Update? update)
    {
        var measure=MeasurePreview;
        var entered=measure?DateTimeOffset.UtcNow.ToUnixTimeMilliseconds():0;
        Limit();
        try
        {
            var checking=measure?Stopwatch.GetTimestamp():0;
            var token=Context.Items.TryGetValue(PreviewPermitKey,out var value)?value as string:null;
            using var slot=await Admit(token,true,update is not null);
            var admissionMs=measure?Stopwatch.GetElapsedTime(checking).TotalMilliseconds:0;
            double? policyMs=null,modeMs=null,resourceMs=null;
            Action<double,double,double>? stages=measure?(policy,mode,resource)=>{policyMs=policy;modeMs=mode;resourceMs=resource;}:null;
            var permit=await Check(token,update is not null,stages);
            var authMs=measure?Stopwatch.GetElapsedTime(checking).TotalMilliseconds:0;
            if(update is not null&&!SignalRBoardPreviewStore.Valid(update))throw new HubException("INVALID_PREVIEW");
            var result=await routing.CurrentAsync(permit,()=>previews.Publish(Context.ConnectionId,permit,update,measure),Context.ConnectionAborted);
            return measure?result with {Timing=CompleteTiming(result.Timing!,entered,authMs,0) with {Db=scaleDbMetrics.Read(),PolicyMs=policyMs,ModeRevisionMs=modeMs,ResourceAccessMs=resourceMs,AdmissionMs=admissionMs,AdmissionQueued=admission.Queued(true)}}:result;
        }
        catch
        {
            SignalRBoardAdmission.ForgetCursor(Context.Items);
            previews.Remove(Context.ConnectionId);
            throw;
        }
    }

    public void Leave()
    {
        Limit();Context.Items.Remove(PermitKey);Context.Items.Remove(PreviewPermitKey);SignalRBoardAdmission.ForgetCursor(Context.Items);previews.Remove(Context.ConnectionId);routing.TrackLeave(Context.ConnectionId);
    }

    public override Task OnDisconnectedAsync(Exception? exception)
    {
        previews.Remove(Context.ConnectionId);
        routing.TrackLeave(Context.ConnectionId);
        return base.OnDisconnectedAsync(exception);
    }
}
