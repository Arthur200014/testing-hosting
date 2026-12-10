using System.Security.Cryptography;
using System.Text;

namespace TestingHosting.Platform.Boards;

// Immutable, explicitly isolated static assignments. This is not a distributed
// lease: the isolated launcher must establish one process per owner and the
// identical full map before allowing either instance to serve.
internal sealed class StaticBoardRoomRouting
{
    internal const string Section = "BoardSignalR:StaticRoomRouting";
    internal sealed record Route(string owner, string origin, string revision);
    private readonly Dictionary<(string Workspace,string Board),string> assignments;
    private readonly string? localOwner;
    private readonly string? revision;
    internal bool Enabled => localOwner is not null;

    private StaticBoardRoomRouting(string? owner, Dictionary<(string,string),string> rooms)
    {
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
        if (!section.Exists()) return new(null,new());
        SignalRBoardPilot.ValidateTestDatabase(config,environment);
        Require(config.GetValue<bool>(SignalRBoardPilot.Flag) &&
            !HostedSignalRBoard.Enabled(config,environment) &&
            !config.GetValue<bool>(HostedSignalRBoard.TestFlag) &&
            !config.GetValue<bool>(SignalRBoardPreviewStore.Scale1000FixtureFlag));
        return Parse(section);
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

    internal Route? Resolve(string workspace,string board) =>
        Enabled && assignments.TryGetValue((workspace,board),out var owner)
            ? new(owner,Origin(owner),revision!) : null;

    internal static bool ValidClaims(string? owner,string? revision) =>
        (owner is null && revision is null) ||
        (IsOwner(owner) && revision is {Length:64} && revision.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f'));

    internal bool Allows(BoardPrototypeEndpoints.Permit permit)
    {
        if (!Enabled) return permit.routeOwner is null && permit.routeRevision is null;
        var route=Resolve(permit.workspace,permit.board);
        return route is not null && route.owner==localOwner && permit.routeOwner==route.owner && permit.routeRevision==route.revision;
    }
}
