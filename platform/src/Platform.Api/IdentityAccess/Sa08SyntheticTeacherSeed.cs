using System.Data;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.VideoConferencing;

namespace TestingHosting.Platform.IdentityAccess;

// Explicit operator command. Never mounted as an HTTP endpoint or run on startup.
internal static partial class Sa08SyntheticTeacherSeed
{
    internal const string CommandName = "--sa08-seed-synthetic-teacher";
    internal const string ConfigurationPrefix = "Sa08SyntheticTeacherSeed:";
    private static readonly string[] ReservedDatabaseNames = ["postgres", "template0", "template1", "tas_video_pilot"];

    internal static async Task<Guid> RunAsync(string[] args, TextReader input, bool isInputRedirected)
    {
        if (args is not [CommandName] || !isInputRedirected)
            throw new InvalidOperationException();

        var builder = WebApplication.CreateBuilder([]);
        var (connection, database, email) = ReadAdmission(builder.Environment, builder.Configuration);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        var ct = timeout.Token;
        var password = await input.ReadLineAsync(ct);
        if (!IsSeedPassword(password) || await input.ReadLineAsync(ct) is not null)
            throw new InvalidOperationException();

        using var stagingTls = await StagingDatabaseTls.ReadAsync(builder.Environment, builder.Configuration)
            ?? throw new InvalidOperationException();
        await using var lease = await WorkspaceMaintenanceAdmission.AcquireAsync(connection, ct, stagingTls.For(connection));
        await using var source = stagingTls.CreateDataSource(connection);
        var options = new DbContextOptionsBuilder<PlatformDbContext>().UseNpgsql(source,
            db => db.MigrationsHistoryTable("__EFMigrationsHistory", "public")).Options;
        await using var context = new PlatformDbContext(options, builder.Configuration, builder.Environment);
        return await SeedAsync(context, database, email, password!, ct);
    }

    internal static (string Connection, string Database, string Email) ReadAdmission(
        IHostEnvironment environment, IConfiguration configuration)
    {
        // The perimeter is fixed in source. The operator must independently
        // confirm the application DB; the command never switches database.
        var gate = StagingPilotGate.Read(environment, configuration);
        if (!environment.IsStaging() || gate is null ||
            gate.Origin.GetLeftPart(UriPartial.Authority) != StagingCallStoreOperator.PilotOrigin)
            throw new InvalidOperationException();

        var database = configuration[ConfigurationPrefix + "ExpectedAppDatabase"];
        var email = configuration[ConfigurationPrefix + "Email"];
        var parsed = new NpgsqlConnectionStringBuilder(StartupConfiguration.GetConnectionString(configuration));
        if (database is null || !DatabasePattern().IsMatch(database) ||
            ReservedDatabaseNames.Contains(database, StringComparer.OrdinalIgnoreCase) ||
            parsed.Database != database || !StagingDatabaseTls.IsPrivateIpv4(parsed.Host ?? string.Empty) ||
            parsed.SslMode != SslMode.VerifyFull || !string.IsNullOrEmpty(parsed.RootCertificate) ||
            email is null || !EmailPattern().IsMatch(email))
            throw new InvalidOperationException();
        parsed.Pooling = false;
        parsed.IncludeErrorDetail = false;
        parsed.PersistSecurityInfo = false;
        return (parsed.ConnectionString, database, email);
    }

    // Kept distinct for the real isolated PostgreSQL test. Production never calls this method.
    internal static async Task<Guid> SeedAsync(PlatformDbContext db, string database, string email, string password,
        CancellationToken ct)
    {
        if (ReservedDatabaseNames.Contains(database, StringComparer.OrdinalIgnoreCase) ||
            !DatabasePattern().IsMatch(database) || !EmailPattern().IsMatch(email) || !IsSeedPassword(password))
            throw new InvalidOperationException();
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        await using (var probe = db.Database.GetDbConnection().CreateCommand())
        {
            probe.Transaction = transaction.GetDbTransaction();
            probe.CommandText = "SELECT current_database()";
            if (await probe.ExecuteScalarAsync(ct) is not string actualDatabase || actualDatabase != database)
                throw new InvalidOperationException();
        }
        if ((await db.Database.GetPendingMigrationsAsync(ct)).Any())
            throw new InvalidOperationException();

        var normalized = email.ToUpperInvariant();
        if (await db.TeacherUsers.AnyAsync(x => x.NormalizedEmail == normalized, ct))
            throw new InvalidOperationException();

        var signup = new TeacherSignup(db, new PasswordHasher<TeacherUser>());
        var result = await signup.RegisterAsync(new TeacherSignupRequest(email, password), ct);
        if (result is not IStatusCodeHttpResult { StatusCode: StatusCodes.Status201Created })
            throw new InvalidOperationException();

        var ownerScopes = await db.WorkspaceMemberships
            .Where(x => x.TeacherUser.NormalizedEmail == normalized && x.TeacherUser.IsActive && x.IsActive &&
                x.Role == "owner")
            .Select(x => x.WorkspaceId).Take(2).ToListAsync(ct);
        if (ownerScopes is not [var workspaceId] || workspaceId == Guid.Empty ||
            await db.Programs.CountAsync(x => x.WorkspaceId == workspaceId && x.Code == "GENERAL", ct) != 1)
            throw new InvalidOperationException();
        await transaction.CommitAsync(ct);
        return workspaceId;
    }

    private static bool IsSeedPassword(string? value) => value is { Length: >= 24 and <= 128 } &&
        value.All(c => c is >= '!' and <= '~');

    [GeneratedRegex(@"\A[a-zA-Z0-9_-]{1,63}\z", RegexOptions.CultureInvariant)]
    private static partial Regex DatabasePattern();

    [GeneratedRegex(@"\Asa08-pilot-[a-f0-9]{32}@qa\.invalid\z", RegexOptions.CultureInvariant)]
    private static partial Regex EmailPattern();
}
