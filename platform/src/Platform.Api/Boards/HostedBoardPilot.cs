namespace TestingHosting.Platform.Boards;

// Hosted cabinet/editor is served by ASP.NET Core only. No relay, subprocess,
// forwarding key, fallback transport or legacy route in the application.
internal sealed class HostedBoardPilot(IConfiguration configuration, IWebHostEnvironment environment)
{
    public const string Prefix = "/board-pilot";

    internal StagingHostedLessonBoard? Staging { get; } = StagingHostedLessonBoard.Read(configuration, environment);

    public bool Enabled => HostedSignalRBoard.Enabled(configuration, environment);

    public static void Register(WebApplicationBuilder builder) =>
        builder.Services.AddSingleton<HostedBoardPilot>();

    public void Map(WebApplication app)
    {
        if (Enabled) HostedSignalRBoard.MapAssets(app);
    }
}
