namespace TestingHosting.Platform.Interactives;

// Stable published material identity, separate from the identity of a lesson launch.
public sealed record InteractiveMaterial(string Id, int Version, string Title, string Path);

public static class InteractiveCatalog
{
    private static readonly IReadOnlyList<InteractiveMaterial> Materials = Array.AsReadOnly(new[]
    {
        new InteractiveMaterial("ege-task17-geometry-freehand-v2", 1, "Планиметрия ЕГЭ №17", "/EGA/17/picture.html"),
        new InteractiveMaterial("ege-task14-stereo-mini-v1", 1, "Стереометрия ЕГЭ №14", "/EGA/14/stereo-mini.html")
    });

    public static IReadOnlyList<InteractiveMaterial> All => Materials;
    public static InteractiveMaterial? Find(string id, int version) =>
        Materials.FirstOrDefault(x => x.Id == id && x.Version == version);

    public static void Map(WebApplication app)
    {
        app.MapGet("/api/v1/teacher/interactive-materials", () => Results.Ok(All))
            .RequireAuthorization("teacher");
    }
}
