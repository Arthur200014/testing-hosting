using System.Collections.Concurrent;
using System.Diagnostics;
using System.Text.Json.Serialization;

namespace TestingHosting.Platform.Boards;

// Ephemeral, per-process, bounded projection; never calls the durable journal,
// database writer, or a group broadcast. Hub checks current resource access
// before every exchange. Scope comes exclusively from the validated permit.
internal sealed class SignalRBoardPreviewStore : IDisposable
{
    internal const int MaxCiphertext = 8192;
    private const int GlobalRoomLimit = 512;
    internal const int DefaultConnectionLimit = 512;
    internal const int Scale1000ConnectionLimit = 2048;
    internal const string Scale1000FixtureFlag = "BoardSignalR:Scale1000Fixture";
    private readonly int connectionLimit;
    private const int RoomLimit = 64;
    private static readonly TimeSpan Lifetime = TimeSpan.FromMilliseconds(1200);
    private static readonly TimeSpan SweepInterval = TimeSpan.FromMilliseconds(250);
    private readonly TimeProvider clock;
    private readonly ITimer cleanup;
    private readonly ConcurrentDictionary<(string Workspace,string Board),Room> rooms = new();
    private readonly ConcurrentDictionary<string,Room> bindings = new(StringComparer.Ordinal);
    // Admission and retirement only. Lock ordering: room -> registry, never
    // registry -> room. The existing-entry hot path never takes this gate.
    private readonly object registry = new();
    private int admitted;
    private int peakConnections,peakRooms;
    private int sweeping;
    private long revision;

    public SignalRBoardPreviewStore(TimeProvider clock):this(clock,DefaultConnectionLimit){}

    internal SignalRBoardPreviewStore(TimeProvider clock,int connectionLimit)
    {
        if(connectionLimit is not (DefaultConnectionLimit or Scale1000ConnectionLimit))
            throw new ArgumentOutOfRangeException(nameof(connectionLimit));
        this.connectionLimit=connectionLimit;
        this.clock=clock;
        cleanup=clock.CreateTimer(_=>SweepExpired(),null,SweepInterval,SweepInterval);
    }

    internal static SignalRBoardPreviewStore ForHost(TimeProvider clock,IConfiguration config,IWebHostEnvironment environment)
    {
        if(!config.GetValue<bool>(Scale1000FixtureFlag))return new(clock);
        SignalRBoardPilot.ValidateTestDatabase(config,environment);
        if(!config.GetValue<bool>(SignalRBoardPilot.Flag)||
            !config.GetValue<bool>(SignalRBoardAdmission.TestFlag)||
            !config.GetValue<bool>(SignalRBoardPilot.PreviewDiagnosticsFlag))
            throw new InvalidOperationException("SCALE-06 1000 fixture requires isolated admission and diagnostics.");
        return new(clock,Scale1000ConnectionLimit);
    }

    // Peak counters updated under the existing registry lock; diagnostics
    // read them without acquiring that global lock on the hot path.
    internal int ConnectionLimit=>connectionLimit;
    internal int PeakConnections=>Volatile.Read(ref peakConnections);
    internal int PeakRooms=>Volatile.Read(ref peakRooms);

    private sealed class Room((string Workspace,string Board) key)
    {
        internal readonly (string Workspace,string Board) Key=key;
        internal readonly object Gate=new();
        internal readonly Dictionary<string,Entry> Entries=new(StringComparer.Ordinal);
        internal long Revision;
        internal bool Retired;
        internal TaskCompletionSource Changed=new(TaskCreationOptions.RunContinuationsAsynchronously);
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
        [JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)]
        public double? PolicyMs { get; init; }
        [JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)]
        public double? ModeRevisionMs { get; init; }
        [JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)]
        public double? ResourceAccessMs { get; init; }
        [JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)]
        public double? AdmissionMs { get; init; }
        [JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)]
        public long? AdmissionQueued { get; init; }
        [JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)]
        public int? PreviewConnectionLimit { get; init; }
        [JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)]
        public int? PreviewPeakConnections { get; init; }
        [JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)]
        public int? PreviewPeakRooms { get; init; }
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
    private sealed record Entry(string User,string AuthRole,string Role,Guid SourceId,
        long At,Frame? Frame,Guid LastStroke,int LastSequence,bool Closed);

    internal static bool Valid(Update update) => update.StrokeId != Guid.Empty &&
        update.Sequence is > 0 and <= 1_000_000_000 && update.Ciphertext is { Length: >= 16 and <= MaxCiphertext } && update.Iv is { Length: 12 };

    private Room? FindOrCreate((string Workspace,string Board) key)
    {
        if(rooms.TryGetValue(key,out var room))return room;
        lock(registry)
        {
            if(rooms.TryGetValue(key,out room))return room;
            // Bound even empty, in-construction rooms under concurrent admission.
            if(rooms.Count>=GlobalRoomLimit)return null;
            room=new Room(key);
            rooms[key]=room;
            Volatile.Write(ref peakRooms,Math.Max(peakRooms,rooms.Count));
            return room;
        }
    }

    private void Pulse(Room room)
    {
        var old=room.Changed;
        // A process-wide sequence (not a process-wide lock) prevents ABA when
        // the same room is retired and recreated. Payloads never enter the signal.
        room.Revision=room.Entries.Count==0?0:Interlocked.Increment(ref revision);
        room.Changed=new(TaskCreationOptions.RunContinuationsAsynchronously);
        old.TrySetResult();
    }

    // All operations on a Room require its gate. The registry never holds a
    // room gate while looking up another room.
    private bool Reserve(Room room,string connection)
    {
        if(room.Entries.Count>=RoomLimit)return false;
        lock(registry)
        {
            if(admitted>=connectionLimit||!bindings.TryAdd(connection,room))return false;
            admitted++;
            Volatile.Write(ref peakConnections,Math.Max(peakConnections,admitted));
            return true;
        }
    }

    private void ReleaseBinding(Room room,string connection)
    {
        // Called only for an entry removed under its owning room gate.
        lock(registry)
        {
            if(bindings.TryGetValue(connection,out var bound)&&ReferenceEquals(bound,room))
            {
                bindings.TryRemove(connection,out _);
                admitted--;
            }
        }
    }

    private void RetireIfEmpty(Room room)
    {
        if(room.Entries.Count!=0||room.Retired)return;
        lock(registry)
        {
            room.Retired=true;
            if(rooms.TryGetValue(room.Key,out var current)&&ReferenceEquals(current,room))
                rooms.TryRemove(room.Key,out _);
        }
        // Wake a pending waiter even if the room disappeared entirely.
        room.Changed.TrySetResult();
    }

    private void RemoveFrom(Room room,string connection)
    {
        lock(room.Gate)
        {
            if(room.Retired)return;
            if(room.Entries.Remove(connection))
            {
                ReleaseBinding(room,connection);
                Pulse(room);
            }
            RetireIfEmpty(room);
        }
    }

    internal void Remove(string connection)
    {
        // SignalR serializes invocation/rebinding per connection. The reference
        // check in ReleaseBinding protects an old room against a newer binding.
        if(bindings.TryGetValue(connection,out var room))RemoveFrom(room,connection);
    }

    private void PruneLocked(Room room,long now)
    {
        var removed=false;
        foreach(var key in room.Entries.Where(p=>clock.GetElapsedTime(p.Value.At,now)>=Lifetime).Select(p=>p.Key).ToArray())
        {
            room.Entries.Remove(key);
            ReleaseBinding(room,key);
            removed=true;
        }
        if(removed)Pulse(room);
    }

    // A separate bounded sweep reclaims rooms even when no new request ever
    // arrives. Never wait for a busy room; the next sweep or that room's own
    // operation prunes it. No hot-path scan of the registry.
    internal void SweepExpired()
    {
        if(Interlocked.Exchange(ref sweeping,1)!=0)return;
        try
        {
            foreach(var pair in rooms)
            {
                var room=pair.Value;
                if(!Monitor.TryEnter(room.Gate))continue;
                try
                {
                    if(room.Retired)continue;
                    PruneLocked(room,clock.GetTimestamp());
                    RetireIfEmpty(room);
                }
                finally{Monitor.Exit(room.Gate);}
            }
        }
        finally{Volatile.Write(ref sweeping,0);}
    }

    // Internal diagnostics for deterministic store tests, not a Hub/API route.
    internal (int Rooms,int Connections) Counts
    {
        get{lock(registry)return (rooms.Count,admitted);}
    }

    private bool Apply(Room room,string connection,BoardPrototypeEndpoints.Permit permit,Update? update,long now)
    {
        if(!room.Entries.TryGetValue(connection,out var prior)&&!Reserve(room,connection))return false;
        var current=prior??new Entry(permit.user,permit.authRole,permit.role,
            Guid.NewGuid(),now,null,Guid.Empty,0,false);
        current=current with{At=now,Role=permit.role};
        if(update is null)
            current=current with{Frame=null,Closed=true};
        else if(current.LastStroke!=update.StrokeId||(!current.Closed&&update.Sequence>current.LastSequence))
            current=current with{Frame=new(current.SourceId,update.StrokeId,update.Sequence,update.Ciphertext,update.Iv),
                LastStroke=update.StrokeId,LastSequence=update.Sequence,Closed=false};
        room.Entries[connection]=current;
        if(prior is null||prior.Role!=current.Role||!ReferenceEquals(prior.Frame,current.Frame))
            Pulse(room);
        return true;
    }

    private static Reply Projection(Room? room,string connection,bool limited)
    {
        if(room is null)return new(true,[],new(0,0,0,0,limited),0);
        var peers=room.Entries.Where(p=>p.Key!=connection&&p.Value.Frame is not null).Select(p=>p.Value.Frame!).ToArray();
        // Count authenticated actors, not tabs; no raw identity or credentials in presence response.
        var people=room.Entries.Values.GroupBy(p=>(p.AuthRole,p.User))
            .Select(g=>(AuthRole:g.Key.AuthRole,Editor:g.Any(p=>p.Role=="editor"))).ToArray();
        return new(true,peers,new(people.Count(p=>p.AuthRole=="teacher"),people.Count(p=>p.AuthRole=="student"),
            people.Count(p=>p.Editor),people.Count(p=>!p.Editor),limited),room.Revision);
    }

    private (bool Limited,Reply? Read,PreviewTiming? Timing) Access(string connection,BoardPrototypeEndpoints.Permit permit,Update? update,bool read,bool measure)
    {
        var queued=measure?Stopwatch.GetTimestamp():0;
        var key=(permit.workspace,permit.board);
        // A rebind is exceptional (Join already calls Remove); it must not
        // acquire both rooms at once, nor remove another connection's state.
        if(bindings.TryGetValue(connection,out var old)&&old.Key!=key)RemoveFrom(old,connection);
        while(true)
        {
            var room=FindOrCreate(key);
            if(room is null)return (true,read?Projection(null,connection,true):null,
                measure?new(0,Stopwatch.GetElapsedTime(queued).TotalMilliseconds):null);
            lock(room.Gate)
            {
                // A reference obtained just before retirement is never reused.
                if(room.Retired)continue;
                var entered=measure?Stopwatch.GetTimestamp():0;
                try
                {
                    var now=clock.GetTimestamp();
                    PruneLocked(room,now);
                    var limited=!Apply(room,connection,permit,update,now);
                    var projection=read?Projection(room,connection,limited):null;
                    return (limited,projection,measure?new(Stopwatch.GetElapsedTime(queued,entered).TotalMilliseconds,
                        Stopwatch.GetElapsedTime(entered).TotalMilliseconds):null);
                }
                finally{RetireIfEmpty(room);}
            }
        }
    }

    internal PublishReply Publish(string connection,BoardPrototypeEndpoints.Permit permit,Update? update,bool measure=false)
    {
        var result=Access(connection,permit,update,false,measure);
        return new(true,result.Limited){Timing=result.Timing};
    }

    // Subscribe atomically to the current room revision, never hold a lock
    // while waiting. A room with no entries is not created by a wait alone.
    internal async Task WaitForChangeAsync(BoardPrototypeEndpoints.Permit permit,long after,CancellationToken ct)
    {
        if(!rooms.TryGetValue((permit.workspace,permit.board),out var room))return;
        Task changed;
        lock(room.Gate)
        {
            if(room.Retired)return;
            PruneLocked(room,clock.GetTimestamp());
            RetireIfEmpty(room);
            if(room.Retired||room.Revision!=after)return;
            changed=room.Changed.Task;
        }
        try{await changed.WaitAsync(TimeSpan.FromMilliseconds(500),ct);}
        catch(TimeoutException){}
    }

    internal Reply Exchange(string connection,BoardPrototypeEndpoints.Permit permit,Update? update,bool measure=false)
    {
        var result=Access(connection,permit,update,true,measure);
        return result.Read! with{Timing=result.Timing};
    }

    public void Dispose()=>cleanup.Dispose();
}
