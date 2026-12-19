using Npgsql;
using System.Text;
using TestingHosting.Platform.Configuration;

namespace TestingHosting.Platform.VideoConferencing;

internal interface IPreviewCallStore : ICallSessionStore
{
    Task<CallSession?> FindByIdempotencyKeyAsync(Guid workspaceId, string key, CancellationToken ct);
    Task<IReadOnlyList<CallSession>> FindActiveForLessonDiscoveryAsync(Guid workspaceId, Guid memberId, string providerKey, CancellationToken ct);
}

internal interface ILessonVideoPreviewLane
{
    bool Allows(Guid workspaceId);
    Uri ClientOrigin { get; }
    IPreviewCallStore Store { get; }
    IVideoProvider Provider { get; }
    IScopedVideoJoinProvider JoinProvider { get; }
    IObservedVideoRoomProvider? ObservedProvider => null;
    bool OrdinaryCloseEnabled => false;
    Uri? ObservedCabinetOrigin => null;
    Task<bool> IsStoreReadyAsync(CancellationToken ct);
    Task<bool> IsProviderReadyAsync(CancellationToken ct);
    Task<bool> HasRoomAsync(string room, CancellationToken ct);
}

internal sealed class LessonVideoPreviewLane : ILessonVideoPreviewLane, IAsyncDisposable
{
    private readonly VideoPreviewOptions _options;
    private readonly NpgsqlDataSource _source;
    private readonly PreviewLiveKitProvider _provider;
    private readonly PostgresCallSessionStore _store;

    internal static void Register(WebApplicationBuilder builder, StagingDatabaseTls? stagingTls = null, bool productionStoreTlsRejected = false)
    {
        var settings = VideoPreviewOptions.TryRead(builder.Environment, builder.Configuration);
        if (settings is not null && !productionStoreTlsRejected)
            builder.Services.AddSingleton<ILessonVideoPreviewLane>(services => new LessonVideoPreviewLane(
                settings, services.GetRequiredService<TimeProvider>(), stagingTls));
    }

    private LessonVideoPreviewLane(VideoPreviewOptions options, TimeProvider clock, StagingDatabaseTls? stagingTls)
    {
        _options = options;
        _source = stagingTls?.CreateDataSource(options.StoreConnectionString) ??
            NpgsqlDataSource.Create(options.StoreConnectionString);
        _store = new PostgresCallSessionStore(_source);
        _provider = new PreviewLiveKitProvider(options, clock, providerDeploymentId: options.ObservedProviderDeploymentId);
    }

    public bool Allows(Guid workspaceId) => _options.Workspaces.Contains(workspaceId);
    public Uri ClientOrigin => _provider.ClientOrigin;
    public IPreviewCallStore Store => _store;
    public IVideoProvider Provider => _provider;
    public IScopedVideoJoinProvider JoinProvider => _provider;
    public IObservedVideoRoomProvider? ObservedProvider => _provider.HasDurableBinding ? _provider : null;
    public bool OrdinaryCloseEnabled => _options.OrdinaryCloseEnabled;
    public Uri? ObservedCabinetOrigin => _options.ObservedCabinetOrigin;

    public Task<bool> IsProviderReadyAsync(CancellationToken ct) => _provider.IsReadyAsync(ct);
    public Task<bool> HasRoomAsync(string room, CancellationToken ct) => _provider.HasRoomAsync(room, ct);
    public Task<bool> IsStoreReadyAsync(CancellationToken ct) =>
        PostgresCallSessionStore.IsPreviewReadyAsync(_source, ct);

    public async ValueTask DisposeAsync()
    {
        _provider.Dispose();
        await _source.DisposeAsync();
    }
}

internal sealed class VideoPreviewOptions
{
    public required IReadOnlySet<Guid> Workspaces { get; init; }
    public required string Host { get; init; }
    public required string ApiKey { get; init; }
    public required string ApiSecret { get; init; }
    public required string StoreConnectionString { get; init; }
    internal Guid? ObservedProviderDeploymentId { get; init; }
    internal bool OrdinaryCloseEnabled { get; init; }
    internal Uri? ObservedCabinetOrigin { get; init; }

    internal static VideoPreviewOptions? TryRead(IHostEnvironment env, IConfiguration config)
    {
        // Production is a separate, explicitly enabled lane within the ordinary cabinet.
        // Old staging settings alone can never activate it.
        var production = env.IsProduction();
        if (!string.Equals(config["VideoCallPreview:Enabled"], "true", StringComparison.OrdinalIgnoreCase) ||
            !(production
                ? string.Equals(config["VideoCallPreview:ProductionEnabled"], "true", StringComparison.OrdinalIgnoreCase)
                : env.IsStaging() && string.Equals(config["VideoCallPreview:StagingMediaVerified"], "true", StringComparison.OrdinalIgnoreCase)))
            return null;
        if (production && config["VideoCallPreview:ProductionTrustedProxyIpv4"] is { Length: > 0 } peer &&
            !StagingDatabaseTls.IsPrivateIpv4(peer)) return null;
        var host = config["VideoCallPreview:LiveKitHost"];
        var key = config["VideoCallPreview:LiveKitApiKey"];
        var secret = config["VideoCallPreview:LiveKitApiSecret"];
        var configuredWorkspaces = config["VideoCallPreview:WorkspaceAllowlist"];
        var connection = config["VideoCallPreview:StoreConnectionString"];
        var deploymentValue = config["VideoCallPreview:ObservedProviderDeploymentId"];
        var ordinaryClose = string.Equals(config["VideoCallPreview:OrdinaryCloseEnabled"], "true", StringComparison.OrdinalIgnoreCase);
        Guid? deployment = null;
        Uri? observedOrigin = null;
        if (!string.IsNullOrWhiteSpace(deploymentValue))
        {
            observedOrigin = LessonVideoPreviewCabinet.ReadOrigin(env, config);
            if (!Guid.TryParseExact(deploymentValue, "D", out var id) || id == Guid.Empty || observedOrigin is null)
                return null;
            deployment = id;
        }
        if (ordinaryClose && deployment is null || production && (!ordinaryClose || deployment is null)) return null;
        if (!IsCanonicalHost(host) || !Opaque(key, 1, 128) || !Opaque(secret, 32, 512) ||
            configuredWorkspaces is null || configuredWorkspaces.Length is 0 or > 320 || string.IsNullOrWhiteSpace(connection))
            return null;

        var workspaces = new HashSet<Guid>();
        foreach (var value in configuredWorkspaces.Split(',', StringSplitOptions.TrimEntries))
            if (!Guid.TryParseExact(value, "D", out var workspace) || workspace == Guid.Empty ||
                !workspaces.Add(workspace) || workspaces.Count > 8)
                return null;

        try
        {
            var builder = new NpgsqlConnectionStringBuilder(connection);
            if (string.IsNullOrWhiteSpace(builder.Host) || builder.Host.Contains(',') || builder.Host.StartsWith('/') ||
                string.IsNullOrWhiteSpace(builder.Database) || builder.SslMode != SslMode.VerifyFull ||
                string.IsNullOrWhiteSpace(builder.Username) || string.IsNullOrWhiteSpace(builder.Password))
                return null;
            builder.Pooling = true;
            builder.MinPoolSize = 0;
            builder.MaxPoolSize = 8;
            builder.Timeout = 3;
            builder.CommandTimeout = 3;
            builder.IncludeErrorDetail = false;
            return new VideoPreviewOptions
            {
                Host = host!, ApiKey = key!, ApiSecret = secret!, Workspaces = workspaces,
                StoreConnectionString = builder.ConnectionString,
                ObservedProviderDeploymentId = deployment,
                OrdinaryCloseEnabled = ordinaryClose,
                ObservedCabinetOrigin = observedOrigin
            };
        }
        catch (ArgumentException)
        {
            return null;
        }
    }

    internal static bool IsCanonicalHost(string? value) =>
        value is { Length: >= 3 and <= 253 } && value.Contains('.') &&
        Uri.CheckHostName(value) == UriHostNameType.Dns &&
        value.Split('.').All(l => l.Length is >= 1 and <= 63 && l[0] != '-' && l[^1] != '-' &&
            l.All(c => c is >= 'a' and <= 'z' or >= '0' and <= '9' or '-')) &&
        !value.EndsWith(".localhost", StringComparison.Ordinal) && !value.EndsWith(".local", StringComparison.Ordinal);

    private static bool Opaque(string? value, int minimum, int maximum) =>
        value is not null && Encoding.UTF8.GetByteCount(value) >= minimum &&
        Encoding.UTF8.GetByteCount(value) <= maximum && value.All(c => c is >= '!' and <= '~');

    public override string ToString() => nameof(VideoPreviewOptions);
}
