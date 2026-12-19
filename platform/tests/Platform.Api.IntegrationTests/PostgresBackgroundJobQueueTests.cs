using Npgsql;
using TestingHosting.Platform.BackgroundJobs;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class PostgresBackgroundJobQueueTests(PostgresBackgroundJobQueueTests.QueueFixture fixture)
    : IClassFixture<PostgresBackgroundJobQueueTests.QueueFixture>
{
    private readonly QueueFixture _fixture = fixture;
    private static readonly TimeSpan LeaseDuration = TimeSpan.FromSeconds(30);

    [IsolatedPostgresFact]
    public async Task EnqueuePersistsAcrossConnectionsAndDoesNotOverwriteConflictingInput()
    {
        var workspace = Guid.NewGuid();
        var job = await _fixture.Queue.EnqueueAsync(workspace, "fixture.transcode", "lesson:ref", """{"v":1,"id":"reference"}""", 3);
        Assert.Equal(BackgroundJobEnqueueDisposition.Created, job.Disposition);
        Assert.NotEqual(Guid.Empty, job.JobId);

        await using var reconnected = NpgsqlDataSource.Create(QueueFixture.GetFixtureConnectionString());
        var queueOnNewConnection = new PostgresBackgroundJobQueue(reconnected);
        var persisted = await queueOnNewConnection.EnqueueAsync(workspace, "fixture.transcode", "lesson:ref", """{"id":"reference","v":1}""", 3);
        Assert.Equal(BackgroundJobEnqueueDisposition.Existing, persisted.Disposition);
        Assert.Equal(job.JobId, persisted.JobId);

        var conflict = await queueOnNewConnection.EnqueueAsync(workspace, "fixture.transcode", "lesson:ref", """{"v":2}""", 3);
        Assert.Equal(BackgroundJobEnqueueDisposition.Conflict, conflict.Disposition);
        Assert.Equal(Guid.Empty, conflict.JobId);
        Assert.Equal(BackgroundJobEnqueueDisposition.Conflict,
            (await queueOnNewConnection.EnqueueAsync(workspace, "fixture.transcode", "lesson:ref", """{"id":"reference","v":1}""", 2)).Disposition);
        var lease = Assert.IsType<BackgroundJobLease>(await queueOnNewConnection.ClaimAsync(workspace, LeaseDuration));
        Assert.Equal(job.JobId, lease.JobId);
        Assert.Contains("reference", lease.PayloadJson);
        Assert.True(await queueOnNewConnection.CompleteAsync(lease));
        Assert.False(await queueOnNewConnection.CompleteAsync(lease));
        Assert.Null(await _fixture.Queue.ClaimAsync(workspace, LeaseDuration));
    }

    [IsolatedPostgresFact]
    public async Task SimultaneousEnqueueForSameKeyReturnsOneJob()
    {
        var queue = _fixture.Queue;
        var workspace = Guid.NewGuid();
        var submissions = await Task.WhenAll(Enumerable.Range(0, 10)
            .Select(_ => queue.EnqueueAsync(workspace, "fixture.transcode", "concurrent", """{"v":1}""", 3)));
        var created = Assert.Single(submissions, x => x.Disposition == BackgroundJobEnqueueDisposition.Created);
        Assert.Equal(9, submissions.Count(x => x.Disposition == BackgroundJobEnqueueDisposition.Existing));
        Assert.All(submissions, x => Assert.Equal(created.JobId, x.JobId));
        Assert.Equal(created.JobId,
            Assert.IsType<BackgroundJobLease>(await queue.ClaimAsync(workspace, LeaseDuration)).JobId);
        Assert.Null(await queue.ClaimAsync(workspace, LeaseDuration));
    }

    [IsolatedPostgresFact]
    public async Task BackoffWaitsAndFinalRetryMovesToDeadLetter()
    {
        var queue = _fixture.Queue;
        var workspace = Guid.NewGuid();
        var job = await queue.EnqueueAsync(workspace, "fixture.transcode", "backoff", "{}", 2);
        var first = Assert.IsType<BackgroundJobLease>(await queue.ClaimAsync(workspace, LeaseDuration));
        Assert.True(await queue.RenewAsync(first, TimeSpan.FromMinutes(1)));
        Assert.True(await queue.RetryAsync(first, TimeSpan.FromMinutes(1)));
        Assert.Null(await queue.ClaimAsync(workspace, LeaseDuration));

        await using var advance = _fixture.Source.CreateCommand("""
            UPDATE tas_background_sa09.jobs SET available_at = clock_timestamp() - interval '1 second'
            WHERE workspace_id = @workspace AND job_id = @id AND state = 'queued'
            """);
        advance.Parameters.AddWithValue("workspace", workspace);
        advance.Parameters.AddWithValue("id", job.JobId);
        Assert.Equal(1, await advance.ExecuteNonQueryAsync());
        var second = Assert.IsType<BackgroundJobLease>(await queue.ClaimAsync(workspace, LeaseDuration));
        Assert.Equal(job.JobId, second.JobId);
        Assert.Equal(first.Generation + 1, second.Generation);
        Assert.True(await queue.RetryAsync(second, TimeSpan.Zero));
        Assert.False(await queue.CompleteAsync(second));
        Assert.Null(await queue.ClaimAsync(workspace, LeaseDuration));

        await using var read = _fixture.Source.CreateCommand("""
            SELECT state FROM tas_background_sa09.jobs WHERE workspace_id = @workspace AND job_id = @id
            """);
        read.Parameters.AddWithValue("workspace", workspace);
        read.Parameters.AddWithValue("id", job.JobId);
        Assert.Equal("dead", await read.ExecuteScalarAsync());
    }

    [IsolatedPostgresFact]
    public async Task CancelStopsQueuedAndRunningJobsAndIsIdempotent()
    {
        var workspace = Guid.NewGuid();
        var queue = _fixture.Queue;
        var queued = await queue.EnqueueAsync(workspace, "fixture.transcode", "queued", "{}", 3);
        Assert.True(await queue.CancelAsync(workspace, queued.JobId));
        Assert.False(await queue.CancelAsync(workspace, queued.JobId));
        Assert.Null(await queue.ClaimAsync(workspace, LeaseDuration));

        var running = await queue.EnqueueAsync(workspace, "fixture.transcode", "running", "{}", 3);
        var lease = Assert.IsType<BackgroundJobLease>(await queue.ClaimAsync(workspace, LeaseDuration));
        Assert.Equal(running.JobId, lease.JobId);
        Assert.True(await queue.CancelAsync(workspace, running.JobId));
        Assert.False(await queue.CompleteAsync(lease));
        Assert.False(await queue.RenewAsync(lease, LeaseDuration));
        Assert.False(await queue.RetryAsync(lease, TimeSpan.Zero));
        Assert.Null(await queue.ClaimAsync(workspace, LeaseDuration));
    }

    [Fact]
    public async Task InvalidIdsInputsAndTimesFailBeforeOpeningAConnection()
    {
        await using var source = NpgsqlDataSource.Create("Host=127.0.0.1;Port=1;Database=unreachable;Username=fixture");
        var queue = new PostgresBackgroundJobQueue(source);
        var workspace = Guid.NewGuid();
        await Assert.ThrowsAsync<ArgumentException>(() => queue.EnqueueAsync(Guid.Empty, "fixture", "key", "{}", 1));
        await Assert.ThrowsAsync<ArgumentException>(() => queue.EnqueueAsync(workspace, "bad kind", "key", "{}", 1));
        await Assert.ThrowsAsync<ArgumentException>(() => queue.EnqueueAsync(workspace, "fixture", "key\n", "{}", 1));
        await Assert.ThrowsAsync<ArgumentException>(() => queue.EnqueueAsync(workspace, "fixture", "key", "[]", 1));
        await Assert.ThrowsAsync<ArgumentException>(() => queue.EnqueueAsync(
            workspace, "fixture", "key", "{\"payload\":\"" + new string('я', 8192) + "\"}", 1));
        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => queue.EnqueueAsync(workspace, "fixture", "key", "{}", 0));
        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => queue.ClaimAsync(workspace, TimeSpan.Zero));
        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => queue.ClaimAsync(workspace, TimeSpan.FromMinutes(16)));
        await Assert.ThrowsAsync<ArgumentException>(() => queue.CancelAsync(workspace, Guid.Empty));
    }

    public sealed class IsolatedPostgresFactAttribute : FactAttribute
    {
        public IsolatedPostgresFactAttribute()
        {
            if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable(QueueFixture.ConnectionVariable)))
                Skip = "Requires explicit opt-in to a disposable, loopback-only SA-09 PostgreSQL fixture.";
        }
    }

    public sealed class QueueFixture : IAsyncLifetime
    {
        internal const string ConnectionVariable = "TAS_SA09_ISOLATED_POSTGRES";
        private const string DatabaseName = "tas_sa09_queue_fixture";
        private const string UserName = "tas_sa09_fixture";
        public NpgsqlDataSource Source { get; private set; } = null!;
        internal PostgresBackgroundJobQueue Queue { get; private set; } = null!;

        public async Task InitializeAsync()
        {
            if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable(ConnectionVariable))) return;
            Source = NpgsqlDataSource.Create(GetFixtureConnectionString());
            await using var connection = await Source.OpenConnectionAsync();
            await using var validate = new NpgsqlCommand("SELECT current_database(), current_user;", connection);
            await using (var reader = await validate.ExecuteReaderAsync())
            {
                if (!await reader.ReadAsync() || reader.GetString(0) != DatabaseName || reader.GetString(1) != UserName)
                    throw new InvalidOperationException("The SA-09 database is not the expected test fixture.");
            }
            var ddl = await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "BackgroundJobs", "sa09-job-queue.sql"));
            await using var transaction = await connection.BeginTransactionAsync();
            await using var setup = new NpgsqlCommand(ddl, connection, transaction);
            await setup.ExecuteNonQueryAsync();
            await transaction.CommitAsync();
            Queue = new PostgresBackgroundJobQueue(Source);
        }

        public async Task DisposeAsync()
        {
            if (Source is not null) await Source.DisposeAsync();
        }

        internal static string GetFixtureConnectionString()
        {
            var provided = new NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable(ConnectionVariable));
            if (provided.Host != "127.0.0.1" || provided.Port is < 1024 or > 65535 ||
                provided.Database != DatabaseName || provided.Username != UserName)
                throw new InvalidOperationException("Refusing to use a non-disposable SA-09 database.");
            // Build from the verified port, not untrusted server or session settings.
            return new NpgsqlConnectionStringBuilder
            {
                Host = "127.0.0.1", Port = provided.Port, Database = DatabaseName, Username = UserName,
                Password = provided.Password, SslMode = SslMode.Disable, MaxPoolSize = 8, Timeout = 5, CommandTimeout = 5
            }.ConnectionString;
        }
    }
}
