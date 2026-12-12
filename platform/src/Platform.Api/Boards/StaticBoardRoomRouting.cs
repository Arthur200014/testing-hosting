using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.SignalR;
using Npgsql;
using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.Boards;

// Immutable, explicitly isolated static assignments. This is not a distributed
// lease: the isolated launcher must establish one process per owner and the
// identical full map before allowing either instance to serve.
internal sealed class StaticBoardRoomRouting
{
    internal const string Section = "BoardSignalR:StaticRoomRouting";
    internal const string Split40Section = "BoardSignalR:Split40RoomRouting";
    internal const string Split100Section = "BoardSignalR:Split100RoomRouting";
    // Shared static owner/fence semantics; only the two enumerated fixtures use this path.
    private readonly bool split40;
    private string? split40Connection;
    internal bool Split40 => split40;
    internal sealed record Route(string owner, string origin, string revision,
        [property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] long? generation=null,
        [property:JsonIgnore(Condition=JsonIgnoreCondition.WhenWritingNull)] int? cutoverHead=null);
    private string? plannedConnection;
    internal bool Planned => plannedConnection is not null;
    internal const string PlannedFlag = "BoardSignalR:PlannedRoomHandoff";
    private readonly object bindingGate=new();
    private readonly Dictionary<string,(string Workspace,string Board,long Generation)> plannedBindings=new(StringComparer.Ordinal);
    internal sealed class RoomDrainingException : Exception { }
    private readonly Dictionary<(string Workspace,string Board),string> assignments;
    private readonly string? localOwner;
    private readonly string? revision;
    internal bool Enabled => localOwner is not null;

    private StaticBoardRoomRouting(string? owner, Dictionary<(string,string),string> rooms, bool split40 = false)
    {
        this.split40 = split40;
        localOwner = owner;
        assignments = rooms;
        if (owner is not null)
        {
            var canonical = string.Join("\n", rooms.OrderBy(p=>p.Key.Item1,StringComparer.Ordinal)
                .ThenBy(p=>p.Key.Item2,StringComparer.Ordinal)
                .Select(p=>p.Key.Item1+"|"+p.Key.Item2+"|"+p.Value));
            revision = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("tas-static-room-routing:v1\n"+canonical))).ToLowerInvariant();
        }
    }

    private static void Require(bool valid)
    {
        if (!valid) throw new InvalidOperationException("Invalid isolated static room routing configuration.");
    }
    private static bool Keys(IConfigurationSection s, params string[] keys) =>
        s.Value is null && s.GetChildren().Select(c=>c.Key).ToHashSet(StringComparer.Ordinal).SetEquals(keys);
    private static bool CanonicalId(string? value) =>
        Guid.TryParseExact(value,"N",out var id) && id != Guid.Empty && value == id.ToString("N");
    private static bool CanonicalBoard(string? value)
    {
        if (value is null) return false;
        foreach (var prefix in new[]{"board-","lesson-","class-individual-","class-group-"})
            if (value.StartsWith(prefix,StringComparison.Ordinal)) return CanonicalId(value[prefix.Length..]);
        return false;
    }
    private static bool IsOwner(string? value) => value is "a" or "b";
    private static string Origin(string owner) => owner == "a" ? "http://127.0.0.1:18081" : "http://127.0.0.1:18082";

    internal static StaticBoardRoomRouting FromHost(IConfiguration config,IWebHostEnvironment environment)
    {
        var section=config.GetSection(Section);
        var planned=config.GetValue<bool>(PlannedFlag);
        var split=config.GetSection(Split40Section);
        var expanded=config.GetSection(Split100Section);
        Require(!(split.Exists() && expanded.Exists()));
        Require(!(split.Exists() || expanded.Exists()) || (!section.Exists() && !planned));
        if (!section.Exists() && !split.Exists() && !expanded.Exists())
        {
            Require(!planned);return new(null,new());
        }
        SignalRBoardPilot.ValidateTestDatabase(config,environment);
        Require(config.GetValue<bool>(SignalRBoardPilot.Flag) &&
            !HostedSignalRBoard.Enabled(config,environment) &&
            !config.GetValue<bool>(HostedSignalRBoard.TestFlag) &&
            !config.GetValue<bool>(SignalRBoardPreviewStore.Scale1000FixtureFlag));
        if(split.Exists() || expanded.Exists())
        {
            Require(!config.GetValue<bool>("BoardPrototype:HostedPilot") && !config.GetValue<bool>(HostedSignalRBoard.Flag));
            var fixedMode=expanded.Exists()?ParseFixedSplit(expanded,true):ParseSplit40(split);
            var cs=StartupConfiguration.GetConnectionString(config);
            PlannedRoomOwnership.RequireFixtureConnectionString(cs);
            var settings=new NpgsqlConnectionStringBuilder(cs);
            Require(settings.Host=="127.0.0.1" && settings.Port==15439 && config["urls"]==Origin(fixedMode.localOwner!));
            fixedMode.split40Connection=cs;
            return fixedMode;
        }
        var result=Parse(section);
        if(planned)
        {
            result.plannedConnection=StartupConfiguration.GetConnectionString(config);
            PlannedRoomOwnership.RequireFixtureConnectionString(result.plannedConnection);
        }
        return result;
    }

    // One static room per owner in this initial two-room contract. No
    // hot reload, runtime reallocation, client-selected owner or fallback.
    internal static StaticBoardRoomRouting Parse(IConfigurationSection section)
    {
        if (!section.Exists()) return new(null,new());
        Require(Keys(section,"LocalOwner","Rooms"));
        var owner=section["LocalOwner"];
        Require(IsOwner(owner));
        var entries=section.GetSection("Rooms");
        Require(Keys(entries,"0","1"));
        var rooms=new Dictionary<(string,string),string>();
        foreach (var entry in entries.GetChildren())
        {
            Require(Keys(entry,"Workspace","Board","Owner"));
            var workspace=entry["Workspace"];var board=entry["Board"];var target=entry["Owner"];
            Require(CanonicalId(workspace)&&CanonicalBoard(board)&&IsOwner(target));
            Require(rooms.TryAdd((workspace!,board!),target!));
        }
        Require(rooms.Count==2 && rooms.Values.ToHashSet(StringComparer.Ordinal).SetEquals(new[]{"a","b"}));
        return new(owner,rooms);
    }

    // Separate immutable profile: the original Parse and two-room handoff
    // are intentionally untouched. The setup launcher must bind the ordinary
    // lesson/participant census before either routed replica starts.
    internal static StaticBoardRoomRouting ParseSplit40(IConfigurationSection section) => ParseFixedSplit(section,false);
    private static StaticBoardRoomRouting ParseFixedSplit(IConfigurationSection section,bool expanded)
    {
        var roomCount=expanded?25:10;var splitAt=expanded?13:5;
        Require(Keys(section,"LocalOwner","Rooms"));
        var owner=section["LocalOwner"];
        Require(IsOwner(owner));
        var entries=section.GetSection("Rooms");
        Require(Keys(entries,Enumerable.Range(0,roomCount).Select(i=>i.ToString(System.Globalization.CultureInfo.InvariantCulture)).ToArray()));
        var rooms=new Dictionary<(string,string),string>();
        var boards=new HashSet<string>(StringComparer.Ordinal);
        string? north=null,south=null;
        for(var i=0;i<roomCount;i++)
        {
            var entry=entries.GetSection(i.ToString(System.Globalization.CultureInfo.InvariantCulture));
            Require(Keys(entry,"Workspace","Board","Owner"));
            var workspace=entry["Workspace"];var board=entry["Board"];var target=entry["Owner"];
            var expected=i<splitAt?"a":"b";
            Require(CanonicalId(workspace) && board is not null &&
                board.StartsWith("lesson-",StringComparison.Ordinal) && CanonicalId(board[7..]) && target==expected);
            if(i<splitAt){north??=workspace;Require(workspace==north);}
            else{south??=workspace;Require(workspace==south && workspace!=north);}
            Require(boards.Add(board!) && rooms.TryAdd((workspace!,board!),expected));
        }
        Require(rooms.Count==roomCount);
        return new(owner,rooms,true);
    }

    internal Route? Resolve(string workspace,string board) =>
        Enabled && assignments.TryGetValue((workspace,board),out var owner)
            ? new(owner,Origin(owner),revision!) : null;

    internal static bool ValidClaims(string? owner,string? revision) =>
        (owner is null && revision is null) ||
        (IsOwner(owner) && revision is {Length:64} && revision.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f'));

    // Static mode never accepts a generation claim; planned mode never falls
    // back to the immutable map. The map only allowlists the fixture room keys.
    internal bool Allows(BoardPrototypeEndpoints.Permit permit)
    {
        if(Planned)return assignments.ContainsKey((permit.workspace,permit.board))&&
            permit.routeOwner==localOwner&&permit.routeGeneration is >0 and <=PlannedRoomOwnership.MaxGeneration&&
            ValidClaims(permit.routeOwner,permit.routeRevision);
        if(permit.routeGeneration is not null)return false;
        if (!Enabled) return permit.routeOwner is null && permit.routeRevision is null;
        var route=Resolve(permit.workspace,permit.board);
        return route is not null && route.owner==localOwner && permit.routeOwner==route.owner && permit.routeRevision==route.revision;
    }

    internal async Task<Route?> ResolveAsync(string workspace,string board,CancellationToken ct)
    {
        if(Split40)
        {
            var route=Resolve(workspace,board);
            if(route is null)return null;
            await using var fixedConnection=new NpgsqlConnection(split40Connection??throw new InvalidOperationException("Split40 fixture connection missing."));
            await fixedConnection.OpenAsync(ct);
            await using var fixedTx=await fixedConnection.BeginTransactionAsync(ct);
            try
            {
                await PlannedRoomOwnership.RequireCurrentAsync(fixedConnection,fixedTx,workspace,board,route.owner,route.owner,1,
                    PlannedRoomOwnership.RoomRevision(workspace,board,route.owner,1),ct);
                return route;
            }
            catch(InvalidOperationException e) when(e.Message=="ROOM_OWNERSHIP_CONFLICT"){return null;}
        }
        if(!Planned)return Resolve(workspace,board);
        if(!assignments.ContainsKey((workspace,board)))return null;
        await using var c=new NpgsqlConnection(plannedConnection!);
        await c.OpenAsync(ct);
        await using var tx=await c.BeginTransactionAsync(ct);
        try
        {
            var room=await PlannedRoomOwnership.ReadAsync(c,tx,workspace,board,ct);
            if(room.State=="draining")throw new RoomDrainingException();
            if(room.State!="active")return null;
            return new(room.Owner,Origin(room.Owner),room.Revision,room.Generation,room.CutoverHead);
        }
        catch(InvalidOperationException e) when(e.Message=="ROOM_OWNERSHIP_CONFLICT"){return null;}
    }

    internal async Task RequireWriteAsync(NpgsqlConnection c,NpgsqlTransaction tx,BoardPrototypeEndpoints.Permit permit,CancellationToken ct)
    {
        if(Split40)
        {
            // Fixed generation 1 in the DB; retain the ordinary immutable
            // signed route claims, so the client never enables handoff.
            if(!Allows(permit))throw new HubException("ACCESS_DENIED");
            try
            {
                await PlannedRoomOwnership.RequireCurrentAsync(c,tx,permit.workspace,permit.board,localOwner!,permit.routeOwner!,1,
                    PlannedRoomOwnership.RoomRevision(permit.workspace,permit.board,localOwner!,1),ct);
                if(permit.exp<=DateTimeOffset.UtcNow.ToUnixTimeSeconds())throw new HubException("ACCESS_DENIED");
            }
            catch(InvalidOperationException e) when(e.Message=="ROOM_OWNERSHIP_CONFLICT"){throw new HubException("ROOM_OWNER_CHANGED");}
            return;
        }
        if(!Planned)
        {
            if(permit.routeGeneration is not null)throw new HubException("ACCESS_DENIED");
            return;
        }
        if(!Allows(permit))throw new HubException("ACCESS_DENIED");
        try
        {
            await PlannedRoomOwnership.RequireCurrentAsync(c,tx,permit.workspace,permit.board,localOwner!,permit.routeOwner!,
                permit.routeGeneration!.Value,permit.routeRevision!,ct);
            if(permit.exp<=DateTimeOffset.UtcNow.ToUnixTimeSeconds())throw new HubException("ACCESS_DENIED");
        }
        catch(InvalidOperationException e) when(e.Message=="ROOM_OWNERSHIP_CONFLICT"){throw new HubException("ROOM_OWNER_CHANGED");}
    }

    // Test-only drain evidence. The log contains only the synthetic room hash
    // and binding count, not IDs, tokens, frames, or user information.
    internal void TrackJoin(BoardPrototypeEndpoints.Permit permit,string connection)
    {
        if(!Planned)return;
        lock(bindingGate)
        {
            plannedBindings[connection]=(permit.workspace,permit.board,permit.routeGeneration!.Value);
            BindingEvidence(plannedBindings[connection],"join");
        }
    }
    internal void TrackLeave(string connection)
    {
        if(!Planned)return;
        lock(bindingGate)
            if(plannedBindings.Remove(connection,out var scope))BindingEvidence(scope,"leave");
    }
    private void BindingEvidence((string Workspace,string Board,long Generation) scope,string action)
    {
        var digest=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(scope.Workspace+"|"+scope.Board))).ToLowerInvariant();
        var count=plannedBindings.Values.Count(v=>v==scope);
        Console.WriteLine("SCALE07_ROOM_BINDINGS "+digest+" "+scope.Generation+" "+action+" "+count);
    }

    // Keep the ownership row locked through a short local effect. Never hold
    // it across an idle WaitPreview, HTTP call, or browser acknowledgement.
    internal async Task<T> CurrentAsync<T>(BoardPrototypeEndpoints.Permit permit,Func<T> effect,CancellationToken ct)
    {
        if(!Planned&&!Split40)return effect();
        await using var c=new NpgsqlConnection(Split40?split40Connection??throw new InvalidOperationException("Split40 fixture connection missing."):plannedConnection!);
        await c.OpenAsync(ct);
        await using var tx=await c.BeginTransactionAsync(ct);
        await RequireWriteAsync(c,tx,permit,ct);
        var result=effect();
        await tx.CommitAsync(ct);
        return result;
    }
}
