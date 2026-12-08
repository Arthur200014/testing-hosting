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

    public sealed record Update(Guid StrokeId,int Sequence,byte[] Ciphertext,byte[] Iv);
    public sealed record Frame(Guid SourceId,Guid StrokeId,int Sequence,byte[] Ciphertext,byte[] Iv);
    public sealed record Participants(int Teachers,int Students,int Editors,int Viewers,bool Limited);
    public sealed record Reply(bool Ok,Frame[] Previews,Participants Participants);
    private sealed record Entry(string Workspace,string Board,string User,string AuthRole,string Role,Guid SourceId,
        long At,Frame? Frame,Guid LastStroke,int LastSequence,bool Closed);

    internal static bool Valid(Update update) => update.StrokeId != Guid.Empty &&
        update.Sequence is > 0 and <= 1_000_000_000 &&
        update.Ciphertext is { Length: >= 16 and <= MaxCiphertext } && update.Iv is { Length: 12 };

    internal void Remove(string connection)
    {
        lock(gate)entries.Remove(connection);
    }

    internal Reply Exchange(string connection,BoardPrototypeEndpoints.Permit permit,Update? update)
    {
        lock(gate)
        {
            var now=clock.GetTimestamp();
            foreach(var key in entries.Where(p=>clock.GetElapsedTime(p.Value.At,now)>=Lifetime).Select(p=>p.Key).ToArray())
                entries.Remove(key);
            bool SameRoom(Entry e)=>e.Workspace==permit.workspace&&e.Board==permit.board;
            if(entries.TryGetValue(connection,out var prior)&&!SameRoom(prior))
            {
                entries.Remove(connection);prior=null;
            }
            var roomCount=entries.Values.Count(SameRoom);
            var limited=prior is null&&(entries.Count>=GlobalLimit||roomCount>=RoomLimit);
            if(!limited)
            {
                var current=prior??new Entry(permit.workspace,permit.board,permit.user,permit.authRole,permit.role,
                    Guid.NewGuid(),now,null,Guid.Empty,0,false);
                current=current with{At=now,Role=permit.role};
                if(update is null)
                    current=current with{Frame=null,Closed=true};
                else if(current.LastStroke!=update.StrokeId||(!current.Closed&&update.Sequence>current.LastSequence))
                    current=current with{Frame=new(current.SourceId,update.StrokeId,update.Sequence,update.Ciphertext,update.Iv),
                        LastStroke=update.StrokeId,LastSequence=update.Sequence,Closed=false};
                entries[connection]=current;
            }
            var peers=entries.Where(p=>p.Key!=connection&&SameRoom(p.Value)&&p.Value.Frame is not null)
                .Select(p=>p.Value.Frame!).ToArray();
            // Count authenticated actors, not tabs; no raw identity or credentials in presence response.
            var people=entries.Values.Where(SameRoom).GroupBy(p=>(p.AuthRole,p.User))
                .Select(g=>(AuthRole:g.Key.AuthRole,Editor:g.Any(p=>p.Role=="editor"))).ToArray();
            return new(true,peers,new(people.Count(p=>p.AuthRole=="teacher"),people.Count(p=>p.AuthRole=="student"),
                people.Count(p=>p.Editor),people.Count(p=>!p.Editor),limited));
        }
    }
}
