using TestingHosting.Platform.Interactives;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class InteractiveCatalogTests
{
    [Fact]
    public void PublishedPilotsRetainStableIdentityAndPaths()
    {
        Assert.Equal(2, InteractiveCatalog.All.Count);
        Assert.Equal("/EGA/17/picture.html", InteractiveCatalog.Find("ege-task17-geometry-freehand-v2", 1)?.Path);
        Assert.Equal("/EGA/14/stereo-mini.html", InteractiveCatalog.Find("ege-task14-stereo-mini-v1", 1)?.Path);
        Assert.Null(InteractiveCatalog.Find("ege-task14-stereo-mini-v1", 2));
        Assert.Null(InteractiveCatalog.Find("unknown", 1));
    }
}
