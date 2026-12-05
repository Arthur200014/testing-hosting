using Microsoft.EntityFrameworkCore;
using Npgsql;
using System.Text.Json;
using TestingHosting.Platform.Observability;
using TestingHosting.Platform.Persistence;
namespace TestingHosting.Platform.InteractiveLessons;

// Operator-managed admission. Process restart is the admission/disable boundary.
// The gate result is an operator attestation from the external release probe,
// not an automatic promotion or a substitute for immutable build identity.
internal sealed class InteractiveCanary
{
    private readonly bool enabled, scoped, approved;
    private readonly Guid workspace;
    public InteractiveCanary(IConfiguration config)
    {
        enabled=config.GetValue<bool>("InteractiveLessons:Enabled");
        scoped=config.GetValue<bool>("InteractiveLessons:CanaryMode");
        if(!enabled || !scoped ||
            !config.GetValue<bool>("InteractiveLessons:CanaryApproved") ||
            !Guid.TryParse(config["InteractiveLessons:CanaryWorkspaceId"],out workspace) ||
            workspace==Guid.Empty)return;
        var identity=ReleaseIdentity.Load(System.IO.Path.Combine(AppContext.BaseDirectory,"tas-release.json"));
        approved=identity?.Commit is not null &&
            identity.Commit==config["InteractiveLessons:CanaryExpectedCommit"] &&
            identity.SourceId==config["InteractiveLessons:CanaryExpectedSource"] &&
            GateMatches(config["InteractiveLessons:CanaryReleaseGateEvidence"],identity);
    }
    // The operator supplies the complete private release probe report after
    // observing PASS. Configuration is trusted operator input, not a signed proof.
    private static bool GateMatches(string? evidence, ReleaseIdentity identity)
    {
        if(string.IsNullOrWhiteSpace(evidence)||evidence.Length>16384)return false;
        try
        {
            using var json=JsonDocument.Parse(evidence);
            var root=json.RootElement;
            if(root.GetProperty("result").GetString()!="PASS" ||
                root.GetProperty("expectedCommit").GetString()!=identity.Commit ||
                root.GetProperty("observedCommit").GetString()!=identity.Commit ||
                root.GetProperty("expectedSource").GetString()!=identity.SourceId)return false;
            (string Path,int Status)[] expected=[
                ("/health/version",200),("/health/live",200),("/health/ready",200),
                ("/health/migrations",200),("/api/v1/teacher/students",401),
                ("/board-pilot/cabinet/teacher.html",200),("/board-pilot/cabinet/student.html",200),
                ("/board-pilot/board/",200),("/health/version",200)];
            var checks=root.GetProperty("checks");
            if(checks.GetArrayLength()!=expected.Length)return false;
            for(var i=0;i<expected.Length;i++)
            {
                var row=checks[i];
                if(row.GetProperty("path").GetString()!=expected[i].Path ||
                    row.GetProperty("http").GetInt32()!=expected[i].Status ||
                    !row.GetProperty("sourceMatches").GetBoolean() ||
                    !row.GetProperty("pass").GetBoolean())return false;
            }
            return true;
        }
        catch(Exception ex) when(ex is JsonException or InvalidOperationException or
            KeyNotFoundException or FormatException)
        {return false;}
    }

    public async Task<bool> Allows(Guid requested,PlatformDbContext db,CancellationToken ct)
    {
        if(!enabled)return false;
        // Existing global flag contract remains unchanged outside canary mode.
        if(!scoped)return true;
        if(!approved || requested==Guid.Empty || requested!=workspace)return false;
        using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(2));
        var oldTimeout=db.Database.GetCommandTimeout();
        try
        {
            db.Database.SetCommandTimeout(2);
            var applied=await db.Database.GetAppliedMigrationsAsync(timeout.Token);
            if(!applied.SequenceEqual(db.Database.GetMigrations(),StringComparer.Ordinal))return false;
            return await db.Workspaces.AsNoTracking().AnyAsync(w=>w.Id==workspace&&w.IsActive,timeout.Token);
        }
        catch(Exception ex) when(ex is NpgsqlException or OperationCanceledException or TimeoutException or InvalidOperationException)
        {return false;}
        finally {db.Database.SetCommandTimeout(oldTimeout);}
    }
}
