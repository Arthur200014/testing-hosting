using System.Globalization;
using Amazon.Runtime;
using Amazon.S3;
using Npgsql;
using Microsoft.Extensions.Configuration;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.BackgroundJobs;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.MaterialCopy;

namespace TestingHosting.Platform.BackgroundWorker;

internal static class MaterialWorker
{
    private const string FixtureIdentity = "tas_sa09_material_fixture";
    private const string FixtureBucketPrefix = "tas-sa09-";

    // Not a record: avoid the generated ToString() including any connection or provider credentials.
    internal sealed class Settings(NpgsqlConnectionStringBuilder connection, Guid deploymentId, Guid workspaceId,
        string objectOrigin, string bucket, string region, BasicAWSCredentials credentials, TimeSpan lease,
        bool isolatedFixture)
    {
        public NpgsqlConnectionStringBuilder Connection { get; } = connection;
        public Guid DeploymentId { get; } = deploymentId;
        public Guid WorkspaceId { get; } = workspaceId;
        public string ObjectOrigin { get; } = objectOrigin;
        public string Bucket { get; } = bucket;
        public string Region { get; } = region;
        public BasicAWSCredentials Credentials { get; } = credentials;
        public TimeSpan Lease { get; } = lease;
        public bool IsolatedFixture { get; } = isolatedFixture;
    }

    internal static bool TryReadSettings(bool fixture, out Settings? settings)
    {
        settings = null;
        var prefix = fixture ? "Sa09MaterialFixture__" : "Sa09MaterialWorker__";
        string? Read(string field) => Environment.GetEnvironmentVariable(prefix + field);
        // The ordinary SignalR fixture keeps its existing platform_tests guard; only this
        // loopback-only worker command can opt into that exact disposable database.
        var sharedApiFixture = fixture && string.Equals(Read("SharedApi"), "true", StringComparison.Ordinal);
        if ((!fixture && !string.Equals(Read("Enabled"), "true", StringComparison.Ordinal)) ||
            !Guid.TryParseExact(Read("WorkspaceId"), "D", out var workspace) || workspace == Guid.Empty ||
            !Guid.TryParseExact(Read("DeploymentId"), "D", out var deployment) || deployment == Guid.Empty ||
            !TryConnection(fixture, sharedApiFixture, Read("ConnectionString"), out var connection) ||
            Read("ObjectEndpoint") is not { Length: >= 9 and <= 255 } rawEndpoint ||
            !Uri.TryCreate(rawEndpoint, UriKind.Absolute, out var endpoint) ||
            !string.Equals(rawEndpoint, endpoint.GetLeftPart(UriPartial.Authority), StringComparison.Ordinal) ||
            endpoint.UserInfo.Length != 0 || endpoint.PathAndQuery != "/" || endpoint.Fragment.Length != 0 ||
            Read("Bucket") is not { Length: >= 3 and <= 63 } bucket || !bucket.All(BucketChar) ||
            Read("Region") is not { Length: >= 3 and <= 32 } region || !region.All(RegionChar) ||
            Read("AccessKey") is not { Length: >= 3 and <= 128 } access || !access.All(VisibleAscii) ||
            Read("SecretKey") is not { Length: >= 8 and <= 128 } secret || !secret.All(VisibleAscii) ||
            !int.TryParse(Read("LeaseMilliseconds") ?? (fixture ? "1800" : "15000"), NumberStyles.None,
                CultureInfo.InvariantCulture, out var lease) ||
            (fixture ? lease is < 600 or > 15000 : lease is < 5000 or > 60000))
            return false;

        if (fixture && (endpoint.Scheme != Uri.UriSchemeHttp || endpoint.Host != "127.0.0.1" ||
                        endpoint.Port < 1024 || !bucket.StartsWith(FixtureBucketPrefix, StringComparison.Ordinal) ||
                        bucket.Length <= FixtureBucketPrefix.Length || !bucket.All(RegionChar) || region != "us-east-1"))
            return false;
        if (!fixture && (endpoint.Scheme != Uri.UriSchemeHttps || endpoint.IsLoopback ||
                         endpoint.HostNameType != UriHostNameType.Dns))
            return false;

        settings = new(connection!, deployment, workspace, endpoint.GetLeftPart(UriPartial.Authority), bucket,
            region, new BasicAWSCredentials(access, secret), TimeSpan.FromMilliseconds(lease), fixture);
        return true;
    }

    private static bool TryConnection(bool fixture, bool sharedApiFixture, string? value, out NpgsqlConnectionStringBuilder? config)
    {
        config = null;
        if (string.IsNullOrEmpty(value) || value.Length > 4096) return false;
        NpgsqlConnectionStringBuilder requested;
        try { requested = new NpgsqlConnectionStringBuilder(value); }
        catch (ArgumentException) { return false; }
        catch (FormatException) { return false; }
        if (string.IsNullOrEmpty(requested.Username) || string.IsNullOrEmpty(requested.Database) ||
            string.IsNullOrEmpty(requested.Host) || string.IsNullOrEmpty(requested.Password) ||
            !requested.ShouldSerialize("Port") || requested.Port is < 1 or > 65535)
            return false;

        if (fixture && (requested.Host != "127.0.0.1" || requested.Port < 1024 ||
                        requested.Username != FixtureIdentity ||
                        requested.Database != (sharedApiFixture ? "platform_tests" : FixtureIdentity) ||
                        requested.Count != 5))
            return false;
        var privatePinned = !fixture && StagingDatabaseTls.IsPrivateIpv4(requested.Host) &&
            Environment.GetEnvironmentVariable("Sa09MaterialWorker__StoreTls__Host") == requested.Host &&
            string.IsNullOrEmpty(requested.RootCertificate);
        if (!fixture && (requested.SslMode != SslMode.VerifyFull ||
                         requested.Username != "tas_material_runtime" ||
                         (!privatePinned && Uri.CheckHostName(requested.Host) != UriHostNameType.Dns) ||
                         requested.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase) ||
                         requested.Count != (requested.ShouldSerialize("Root Certificate") ? 7 : 6)))
            return false;

        // Read approved fields only; timeout, target selection, logging and pool size are not user overrides.
        config = new NpgsqlConnectionStringBuilder
        {
            Host = requested.Host,
            Port = requested.Port,
            Database = requested.Database,
            Username = requested.Username,
            Password = requested.Password,
            SslMode = fixture ? SslMode.Disable : SslMode.VerifyFull,
            Pooling = true,
            MaxPoolSize = 2,
            Timeout = 3,
            CommandTimeout = 5,
            IncludeErrorDetail = false,
            ApplicationName = "tas-sa09-material-worker"
        };
        if (!fixture && requested.RootCertificate is { Length: > 0 } ca) config.RootCertificate = ca;
        return true;
    }

    internal static async Task<int> RunAsync(Settings settings, CancellationToken stopping)
    {
        try
        {
            using var tls = !settings.IsolatedFixture &&
                StagingDatabaseTls.IsPrivateIpv4(settings.Connection.Host!)
                ? await StagingDatabaseTls.ReadPinnedEndpointAsync(settings.Connection.ConnectionString,
                    new ConfigurationBuilder().AddEnvironmentVariables().Build().GetSection("Sa09MaterialWorker:StoreTls"))
                : null;
            await using var db = tls?.CreateDataSource(settings.Connection.ConnectionString) ??
                NpgsqlDataSource.Create(settings.Connection.ConnectionString);
            if (!await VerifyBindingAsync(settings, db, stopping))
            {
                WorkerEvents.Emit("material_binding_rejected");
                return 64;
            }

            // Explicit BasicAWSCredentials avoid ambient roles, default profiles and metadata lookups.
            using var provider = new AmazonS3Client(settings.Credentials, new AmazonS3Config
            {
                ServiceURL = settings.ObjectOrigin,
                AuthenticationRegion = settings.Region,
                ForcePathStyle = true,
                Timeout = TimeSpan.FromSeconds(10),
                MaxErrorRetry = 0
            });
            var copy = new PrivateMaterialCopy(new S3PrivateMaterialObjectStore(provider, settings.Bucket));
            var handler = new MaterialCopyJobHandler(settings.WorkspaceId, new PostgresMaterialCopySource(db, scopedProduction: !settings.IsolatedFixture), copy);
            var runner = new BackgroundJobRunner(new PostgresBackgroundJobQueue(db), [handler], TimeProvider.System,
                new(settings.Lease, settings.Lease / 3, TimeSpan.FromSeconds(1)));
            var pause = settings.IsolatedFixture ? TimeSpan.FromMilliseconds(200) : TimeSpan.FromSeconds(1);
            return await BackgroundWorkerProcess.RunAsync(runner, settings.WorkspaceId, pause, stopping,
                token => VerifyBindingAsync(settings, db, token));
        }
        catch (OperationCanceledException) when (stopping.IsCancellationRequested) { return 0; }
        catch (Exception)
        {
            WorkerEvents.Emit("material_worker_unavailable");
            return 70;
        }
    }

    private static async Task<bool> VerifyBindingAsync(Settings settings, NpgsqlDataSource dataSource, CancellationToken ct)
    {
        // Separately provisioned binding; the worker does not create, enable, or rewrite it. This ties
        // the one configured workspace to the exact approved endpoint/bucket before any provider I/O.
        await using var command = dataSource.CreateCommand("""
            SELECT current_database(), session_user, current_user, EXISTS (
                SELECT 1 FROM tas_background_sa09.material_worker_bindings
                WHERE deployment_id = @deployment AND workspace_id = @workspace AND enabled
                  AND object_origin = @origin AND object_bucket = @bucket AND object_region = @region
            )
            """);
        command.Parameters.AddWithValue("deployment", settings.DeploymentId);
        command.Parameters.AddWithValue("workspace", settings.WorkspaceId);
        command.Parameters.AddWithValue("origin", settings.ObjectOrigin);
        command.Parameters.AddWithValue("bucket", settings.Bucket);
        command.Parameters.AddWithValue("region", settings.Region);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) && reader.GetString(0) == settings.Connection.Database &&
            reader.GetString(1) == settings.Connection.Username && reader.GetString(2) == settings.Connection.Username &&
            reader.GetBoolean(3);
    }

    private static bool VisibleAscii(char value) => value is >= '!' and <= '~';
    private static bool RegionChar(char value) => char.IsAsciiLetterLower(value) || char.IsAsciiDigit(value) || value == '-';
    private static bool BucketChar(char value) => RegionChar(value) || value == '.';
}
