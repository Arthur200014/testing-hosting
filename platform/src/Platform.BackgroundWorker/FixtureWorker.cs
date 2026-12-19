using System.Globalization;
using System.Text.Json;
using Npgsql;
using TestingHosting.Platform.BackgroundJobs;

namespace TestingHosting.Platform.BackgroundWorker;

internal static class FixtureWorker
{
    private const string Prefix = "Sa09WorkerFixture__";
    private const string FixtureIdentity = "tas_sa09_worker_fixture";

    internal sealed record Settings(NpgsqlConnectionStringBuilder Connection, Guid WorkspaceId, int LeaseMilliseconds);

    internal static bool TryReadSettings(out Settings? settings)
    {
        settings = null;
        var raw = Environment.GetEnvironmentVariable(Prefix + "ConnectionString");
        var workspace = Environment.GetEnvironmentVariable(Prefix + "WorkspaceId");
        var leaseRaw = Environment.GetEnvironmentVariable(Prefix + "LeaseMilliseconds") ?? "1800";
        if (string.IsNullOrEmpty(raw) || raw.Length > 4096 ||
            !Guid.TryParseExact(workspace, "D", out var workspaceId) || workspaceId == Guid.Empty ||
            !int.TryParse(leaseRaw, NumberStyles.None, CultureInfo.InvariantCulture, out var lease) ||
            lease is < 600 or > 15000)
            return false;

        NpgsqlConnectionStringBuilder requested;
        try { requested = new NpgsqlConnectionStringBuilder(raw); }
        catch (ArgumentException) { return false; }
        catch (FormatException) { return false; }

        if (!string.Equals(requested.Host, "127.0.0.1", StringComparison.Ordinal) ||
            !string.Equals(requested.Database, FixtureIdentity, StringComparison.Ordinal) ||
            !string.Equals(requested.Username, FixtureIdentity, StringComparison.Ordinal) ||
            requested.Port is < 1024 or > 65535 || string.IsNullOrEmpty(requested.Password) ||
            !requested.ShouldSerialize("Port"))
            return false;

        // Read only the 5 approved fields and rebuild. This rejects inherited options, db targets,
        // multi-host routes, arbitrary startup settings, and accidental use of the app data source.
        if (requested.Count != 5) return false;
        var connection = new NpgsqlConnectionStringBuilder
        {
            Host = "127.0.0.1",
            Port = requested.Port,
            Database = FixtureIdentity,
            Username = FixtureIdentity,
            Password = requested.Password,
            SslMode = SslMode.Disable,
            Pooling = true,
            MaxPoolSize = 2,
            Timeout = 3,
            CommandTimeout = 3,
            IncludeErrorDetail = false,
            ApplicationName = "tas-sa09-isolated-worker"
        };
        settings = new(connection, workspaceId, lease);
        return true;
    }

    internal static async Task<int> RunAsync(Settings settings, CancellationToken stopping)
    {
        await using var db = NpgsqlDataSource.Create(settings.Connection.ConnectionString);
        try
        {
            // The fixture is provisioned by the caller; the executable never issues schema DDL.
            await using var command = db.CreateCommand("SELECT current_database(), session_user");
            await using var reader = await command.ExecuteReaderAsync(stopping);
            if (!await reader.ReadAsync(stopping) || reader.GetString(0) != FixtureIdentity ||
                reader.GetString(1) != FixtureIdentity)
            {
                WorkerEvents.Emit("fixture_rejected");
                return 64;
            }
        }
        catch (OperationCanceledException) when (stopping.IsCancellationRequested) { return 0; }
        catch (Exception)
        {
            WorkerEvents.Emit("fixture_unavailable");
            return 70;
        }

        var lease = TimeSpan.FromMilliseconds(settings.LeaseMilliseconds);
        var runner = new BackgroundJobRunner(new PostgresBackgroundJobQueue(db), [new ProbeHandler()], TimeProvider.System,
            new(lease, lease / 3, TimeSpan.FromMilliseconds(200)));
        return await BackgroundWorkerProcess.RunAsync(runner, settings.WorkspaceId,
            TimeSpan.FromMilliseconds(100), stopping);
    }

    // This synthetic handler cannot execute user expressions, access material data or create effects.
    private sealed class ProbeHandler : IBackgroundJobHandler
    {
        public string Kind => "sa09.fixture.probe";

        public async Task<BackgroundJobHandlerResult> ExecuteAsync(BackgroundJobLease job, CancellationToken ct)
        {
            using var doc = JsonDocument.Parse(job.PayloadJson, new JsonDocumentOptions { MaxDepth = 2 });
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object || root.EnumerateObject().Count() != 1 ||
                !root.TryGetProperty("delayMs", out var value) || value.ValueKind != JsonValueKind.Number ||
                !value.TryGetInt32(out var delay) || delay is < 0 or > 15000)
                return BackgroundJobHandlerResult.Failed;

            WorkerEvents.Started(job.Generation);
            await Task.Delay(delay, ct);
            return BackgroundJobHandlerResult.Succeeded;
        }
    }
}
