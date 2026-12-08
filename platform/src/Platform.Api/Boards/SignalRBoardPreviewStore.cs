using System.Diagnostics;
using System.Text.Json.Serialization;

namespace TestingHosting.Platform.Boards;

// Ephemeral, per-process, bounded projection; never calls the durable journal,
// database writer, or a group broadcast. Hub checks current resource access
// before every exchange. Scope comes exclusively from the validated permit.
internal sealed class SignalRBoardPreviewStore(TimeProvider clock)
{
    internal const int MaxCiphertext = 8192;
    private const int GlobalLimit = 512;
    private const int RoomLimit = 64;
    private static readonly TimeSpan Lifetime = TimeSpan.FromMilliseconds(1200);
    private readonly object gate = new();
    private readonly Dictionary<string,Entry> entries = new(StringComparer.Ordinal);
    // One bounded wake signal per admitted room. Never contains payloads or
    // credentials. A global monotonic revision prevents ABA across room expiry.
    private readonly Dictionary<(string Workspace,string Board),RoomSignal> signals = new();
    private long revision;
    private sealed class RoomSignal
    {
        public long Revision;
        public TaskCompletionSource Changed = new(TaskCreationOptions.RunContinuationsAsynchronously);
    }

    public sealed record Update(Guid StrokeId,int Sequence,byte[] Ciphertext,byte[] Iv);
    public sealed record Frame(Guid SourceId,Guid StrokeId,int Sequence,byte[] Ciphertext,byte[] Iv);
    public sealed record Participants(int Teachers,int Students,int Editors,int Viewers,bool Limited);
    // Additive fields only in the explicitly enabled disposable test mode.
    public sealed record PreviewTiming(double LockWaitMs,double StoreWorkMs,long EnteredAt=0,long CompletedAt=0,
        double AuthorizationMs=0,double WaitMs=0,int Gen0=0,int Gen1=0,int Gen2=0,long ManagedBytes=0,long ThreadPoolPending=0)
    {
        [JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)]
        public SignalRScaleDbMetrics.Snapshot? Db { get; init; }
    }
    public sealed record Reply(bool Ok,Frame[] Previews,Participants Participants,long Revision)
    {
        [JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)]
        public PreviewTiming? Timing { get; init; }
    }
    public sealed record PublishReply(bool Ok,bool Limited)
    {
        [JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)]
        public PreviewTiming? Timing { get; init; }
    }
    private sealed record Entry(string Workspace,string Board,string User,string AuthRole,string Role,Guid SourceId,
        long At,Frame? Frame,Guid LastStroke,int LastSequence,bool Closed);

    internal static bool Valid(Update update) => update.StrokeId != Guid.Empty &&
        update.Sequence is > 0 and <= 1_000_000_000 &&
        update.Ciphertext is { Length: >= 16 and <= MaxCiphertext } && update.Iv is { Length: 12 };

    private void Pulse((string Workspace,string Board) room)
    {
        if(signals.Remove(room,out var old))old.Changed.TrySetResult();
        if(entries.Values.Any(e=>e.Workspace==room.Workspace&&e.Board==room.Board))
            signals[room]=new RoomSignal{Revision=++revision};
    }

    private void RemoveLocked(string connection)
    {
        if(entries.Remove(connection,out var prior))Pulse((prior.Workspace,prior.Board));
    }

    internal void Remove(string connection)
    {
        lock(gate)RemoveLocked(connection);
    }

    private void Prune(long now)
    {
        foreach(var key in entries.Where(p=>clock.GetElapsedTime(p.Value.At,now)>=Lifetime).Select(p=>p.Key).ToArray())
            RemoveLocked(key);
    }

    private bool Apply(string connection,BoardPrototypeEndpoints.Permit permit,Update? update,long now)
    {
        var room=(permit.workspace,permit.board);
        bool SameRoom(Entry e)=>e.Workspace==room.workspace&&e.Board==room.board;
        if(entries.TryGetValue(connection,out var prior)&&!SameRoom(prior))
        {
            RemoveLocked(connection);prior=null;
        }
        if(prior is null&&(entries.Count>=GlobalLimit||entries.Values.Count(SameRoom)>=RoomLimit))
            return false;
        var current=prior??new Entry(permit.workspace,permit.board,permit.user,permit.authRole,permit.role,
            Guid.NewGuid(),now,null,Guid.Empty,0,false);
        current=current with{At=now,Role=permit.role};
        if(update is null)
            current=current with{Frame=null,Closed=true};
        else if(current.LastStroke!=update.StrokeId||(!current.Closed&&update.Sequence>current.LastSequence))
            current=current with{Frame=new(current.SourceId,update.StrokeId,update.Sequence,update.Ciphertext,update.Iv),
                LastStroke=update.StrokeId,LastSequence=update.Sequence,Closed=false};
        entries[connection]=current;
        // A heartbeat or retransmission of the same sequence does not wake
        // readers. Expiration, removal, new geometry and changed presence do.
        if(prior is null||prior.Role!=current.Role||!ReferenceEquals(prior.Frame,current.Frame))
            Pulse(room);
        return true;
    }

    internal PublishReply Publish(string connection,BoardPrototypeEndpoints.Permit permit,Update? update,bool measure=false)
    {
        var queued=measure?Stopwatch.GetTimestamp():0;
        lock(gate)
        {
            var entered=measure?Stopwatch.GetTimestamp():0;
            var now=clock.GetTimestamp();Prune(now);
            var limited=!Apply(connection,permit,update,now);
            return new(true,limited){Timing=measure?new(Stopwatch.GetElapsedTime(queued,entered).TotalMilliseconds,Stopwatch.GetElapsedTime(entered).TotalMilliseconds):null};
        }
    }

    // Subscribe atomically to the next revision or return immediately if an
    // update already arrived. No payload leaves this store via the wake signal.
    // The timeout is shorter than entry TTL; cancellation never retains a waiter.
    internal async Task WaitForChangeAsync(BoardPrototypeEndpoints.Permit permit,long after,CancellationToken ct)
    {
        Task changed;
        lock(gate)
        {
            Prune(clock.GetTimestamp());
            if(!signals.TryGetValue((permit.workspace,permit.board),out var signal)||signal.Revision!=after)return;
            changed=signal.Changed.Task;
        }
        try{await changed.WaitAsync(TimeSpan.FromMilliseconds(500),ct);}
        catch(TimeoutException){}
    }

    internal Reply Exchange(string connection,BoardPrototypeEndpoints.Permit permit,Update? update,bool measure=false)
    {
        var queued=measure?Stopwatch.GetTimestamp():0;
        lock(gate)
        {
            var entered=measure?Stopwatch.GetTimestamp():0;
            var now=clock.GetTimestamp();Prune(now);
            bool SameRoom(Entry e)=>e.Workspace==permit.workspace&&e.Board==permit.board;
            var limited=!Apply(connection,permit,update,now);
            var peers=entries.Where(p=>p.Key!=connection&&SameRoom(p.Value)&&p.Value.Frame is not null)
                .Select(p=>p.Value.Frame!).ToArray();
            // Count authenticated actors, not tabs; no raw identity or credentials in presence response.
            var people=entries.Values.Where(SameRoom).GroupBy(p=>(p.AuthRole,p.User))
                .Select(g=>(AuthRole:g.Key.AuthRole,Editor:g.Any(p=>p.Role=="editor"))).ToArray();
            return new(true,peers,new(people.Count(p=>p.AuthRole=="teacher"),people.Count(p=>p.AuthRole=="student"),
                people.Count(p=>p.Editor),people.Count(p=>!p.Editor),limited),
                signals.TryGetValue((permit.workspace,permit.board),out var signal)?signal.Revision:0)
                {Timing=measure?new(Stopwatch.GetElapsedTime(queued,entered).TotalMilliseconds,Stopwatch.GetElapsedTime(entered).TotalMilliseconds):null};
        }
    }
}
