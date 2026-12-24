using System.Text.Json;

namespace TestingHosting.Platform.Studio;

internal static partial class StudioDocument
{
    // Geometry is static data, no expressions, URLs, markup, assets or executable code.
    private const int MaxGeometryPoints = 32;
    private const int MaxGeometryLines = 48;
    private const int MaxGeometryCircles = 16;
    private const int MaxGeometryLabel = 24;
    private const double MaxGeometryCoordinate = 10000;
    private const double MinGeometryRadius = 1e-6;

    private static StudioDocumentIssue? ValidateGeometry(JsonElement block, string blockPath)
    {
        var path = blockPath + ".config";
        var config = block.GetProperty("config");
        if ((Shape(config, path, ["label", "points", "lines", "circles"]) ??
            Text(config.GetProperty("label"), path + ".label", 140)) is { } configIssue)
            return configIssue;
        var points = config.GetProperty("points");
        var lines = config.GetProperty("lines");
        var circles = config.GetProperty("circles");
        if (!Count(points, 1, MaxGeometryPoints)) return Issue("limit", path + ".points");
        if (!Count(lines, 0, MaxGeometryLines)) return Issue("limit", path + ".lines");
        if (!Count(circles, 0, MaxGeometryCircles)) return Issue("limit", path + ".circles");

        var ids = new HashSet<string>(StringComparer.Ordinal);
        var labels = new HashSet<string>(StringComparer.Ordinal);
        var positions = new HashSet<(double X, double Y)>();
        var index = 0;
        foreach (var point in points.EnumerateArray())
        {
            var pointPath = $"{path}.points[{index++}]";
            if (Shape(point, pointPath, ["id", "label", "x", "y"]) is { } pointShape) return pointShape;
            if (Id(point.GetProperty("id"), pointPath + ".id", ids) is { } pointId) return pointId;
            var label = point.GetProperty("label");
            if (Text(label, pointPath + ".label", MaxGeometryLabel) is { } labelIssue) return labelIssue;
            if (!labels.Add(label.GetString()!)) return Issue("duplicate_label", pointPath + ".label");
            if (!InRange(point.GetProperty("x"), -MaxGeometryCoordinate, MaxGeometryCoordinate, out var x))
                return Issue("invalid_number", pointPath + ".x");
            if (!InRange(point.GetProperty("y"), -MaxGeometryCoordinate, MaxGeometryCoordinate, out var y))
                return Issue("invalid_number", pointPath + ".y");
            if (!positions.Add((x, y))) return Issue("coincident_point", pointPath);
        }
        var uniqueLines = new HashSet<(string From, string To)>();
        index = 0;
        foreach (var line in lines.EnumerateArray())
        {
            var linePath = $"{path}.lines[{index++}]";
            if (Shape(line, linePath, ["from", "to"]) is { } lineShape) return lineShape;
            var from = ReadText(line.GetProperty("from"));
            var to = ReadText(line.GetProperty("to"));
            if (from is null || to is null || !ids.Contains(from) || !ids.Contains(to) || from == to)
                return Issue("invalid_reference", linePath);
            var pair = StringComparer.Ordinal.Compare(from, to) <= 0 ? (from, to) : (to, from);
            if (!uniqueLines.Add(pair)) return Issue("duplicate_shape", linePath);
        }
        var uniqueCircles = new HashSet<(string Center, double Radius)>();
        index = 0;
        foreach (var circle in circles.EnumerateArray())
        {
            var circlePath = $"{path}.circles[{index++}]";
            if (Shape(circle, circlePath, ["center", "radius"]) is { } circleShape) return circleShape;
            var center = ReadText(circle.GetProperty("center"));
            if (center is null || !ids.Contains(center)) return Issue("invalid_reference", circlePath + ".center");
            if (!InRange(circle.GetProperty("radius"), MinGeometryRadius, MaxGeometryCoordinate, out var radius))
                return Issue("invalid_number", circlePath + ".radius");
            if (!uniqueCircles.Add((center, radius))) return Issue("duplicate_shape", circlePath);
        }
        return null;
    }
}
