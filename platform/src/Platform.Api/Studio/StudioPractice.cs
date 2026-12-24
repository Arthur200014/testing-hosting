using System.Text.Json;

namespace TestingHosting.Platform.Studio;

internal static partial class StudioDocument
{
    private static StudioDocumentIssue? ValidateGeometry3D(JsonElement block, string path)
    {
        var config = block.GetProperty("config");
        path += ".config";
        if ((Shape(config,path,["label","vertices","edges"]) ??
            Text(config.GetProperty("label"),path+".label",120)) is { } bad) return bad;
        var vertices = config.GetProperty("vertices");
        var edges = config.GetProperty("edges");
        if (!Count(vertices,2,32)) return Issue("limit",path+".vertices");
        if (!Count(edges,1,96)) return Issue("limit",path+".edges");
        var labels = new HashSet<string>(StringComparer.Ordinal);
        var positions = new HashSet<(double X,double Y,double Z)>();
        var index = 0;
        foreach (var vertex in vertices.EnumerateArray())
        {
            var p = $"{path}.vertices[{index++}]";
            if ((Shape(vertex,p,["label","x","y","z"]) ??
                Text(vertex.GetProperty("label"),p+".label",8)) is { } malformed) return malformed;
            if (!labels.Add(vertex.GetProperty("label").GetString()!)) return Issue("duplicate_label",p+".label");
            if (!InRange(vertex.GetProperty("x"),-1_000_000,1_000_000,out var x)) return Issue("invalid_number",p+".x");
            if (!InRange(vertex.GetProperty("y"),-1_000_000,1_000_000,out var y)) return Issue("invalid_number",p+".y");
            if (!InRange(vertex.GetProperty("z"),-1_000_000,1_000_000,out var z)) return Issue("invalid_number",p+".z");
            if (!positions.Add((x,y,z))) return Issue("coincident_point",p);
        }
        var unique = new HashSet<(int From,int To)>();
        index = 0;
        var max = vertices.GetArrayLength()-1;
        foreach (var edge in edges.EnumerateArray())
        {
            var p = $"{path}.edges[{index++}]";
            if (Shape(edge,p,["from","to"]) is { } malformed) return malformed;
            if (!InRange(edge.GetProperty("from"),0,max,out var from) || !InRange(edge.GetProperty("to"),0,max,out var to) ||
                from != Math.Truncate(from) || to != Math.Truncate(to) || from == to) return Issue("invalid_reference",p);
            if (!unique.Add(((int)Math.Min(from,to),(int)Math.Max(from,to)))) return Issue("duplicate_shape",p);
        }
        return null;
    }

    private static StudioDocumentIssue? ValidateProofPractice(JsonElement block, string path)
    {
        var config = block.GetProperty("config");
        path += ".config";
        if ((Shape(config,path,["given","goal","steps"]) ??
            Text(config.GetProperty("given"),path+".given",1600) ??
            Text(config.GetProperty("goal"),path+".goal",1600)) is { } bad) return bad;
        var steps = config.GetProperty("steps");
        if (!Count(steps,1,16)) return Issue("limit",path+".steps");
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var index = 0;
        foreach (var step in steps.EnumerateArray())
        {
            var p = $"{path}.steps[{index++}]";
            if ((Shape(step,p,["id","label"],"hint") ??
                Id(step.GetProperty("id"),p+".id",ids) ??
                Text(step.GetProperty("label"),p+".label",300) ??
                (step.TryGetProperty("hint",out var hint) ? Text(hint,p+".hint",500) : null)) is { } malformed) return malformed;
        }
        return null;
    }

    private static StudioDocumentIssue? ValidateMatching(JsonElement block, string path)
    {
        var config = block.GetProperty("config");
        path += ".config";
        if ((Shape(config,path,["prompt","pairs"]) ??
            Text(config.GetProperty("prompt"),path+".prompt",1000)) is { } bad) return bad;
        var pairs = config.GetProperty("pairs");
        if (!Count(pairs,2,12)) return Issue("limit",path+".pairs");
        var ids = new HashSet<string>(StringComparer.Ordinal);
        var left = new HashSet<string>(StringComparer.Ordinal);
        var right = new HashSet<string>(StringComparer.Ordinal);
        var index = 0;
        foreach (var pair in pairs.EnumerateArray())
        {
            var p = $"{path}.pairs[{index++}]";
            if ((Shape(pair,p,["id","left","right"]) ??
                Id(pair.GetProperty("id"),p+".id",ids) ??
                Text(pair.GetProperty("left"),p+".left",200) ??
                Text(pair.GetProperty("right"),p+".right",200)) is { } malformed) return malformed;
            if (!left.Add(pair.GetProperty("left").GetString()!)) return Issue("duplicate_label",p+".left");
            if (!right.Add(pair.GetProperty("right").GetString()!)) return Issue("duplicate_label",p+".right");
        }
        return null;
    }
}
