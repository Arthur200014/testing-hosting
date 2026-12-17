using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using TestingHosting.Platform.IntegrationTests.VideoConferencing;

namespace TestingHosting.Platform.IntegrationTests;

public sealed partial class TeacherSessionTests
{
    private const string RealLoopbackOptIn = "TAS_SA08_REAL_LOOPBACK_LIVEKIT";

    [Sa08RealLiveKitFact]
    public async Task VideoCallsUseTasCredentialsInTwoRealLoopbackBrowsers()
    {
        if (Environment.GetEnvironmentVariable(RealLoopbackOptIn) != "1" ||
            Environment.GetEnvironmentVariable("TAS_SA08_LIVEKIT_PRIVATE_STAND") != "1" ||
            !int.TryParse(RequiredFixtureEnvironment("TAS_SA08_LIVEKIT_PORT"), NumberStyles.None,
                CultureInfo.InvariantCulture, out var port) || port is < 1024 or > 65535)
        {
            throw new InvalidOperationException("The private loopback LiveKit stand is not explicitly configured.");
        }

        // All credentials are synthetic and provided by the ephemeral SFU launcher.
        // HttpClient is constrained to an explicit IPv4 loopback endpoint.
        using var realAdapter = new LoopbackLiveKitProvider(new Uri($"http://127.0.0.1:{port}/"),
            RequiredFixtureEnvironment("TAS_SA08_LIVEKIT_SYNTHETIC_KEY"),
            RequiredFixtureEnvironment("TAS_SA08_LIVEKIT_SYNTHETIC_SECRET"));

        Exception? mainFailure = null;
        try
        {
            await VerifyCallHttpAsync(useChromium: false, realAdapter: realAdapter, realPort: port);
        }
        catch (Exception error)
        {
            mainFailure = error;
            throw;
        }
        finally
        {
            try
            {
                // Transport cleanup only, never advertised as a strong
                // EndCall capability or sent through the public controller.
                using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
                foreach (var room in realAdapter.AttemptedRooms)
                {
                    await realAdapter.DeleteRoomForFixtureAsync(room, timeout.Token);
                }
            }
            catch (Exception cleanupFailure) when (mainFailure is not null)
            {
                throw new AggregateException("The isolated test and its room cleanup both failed.",
                    mainFailure, cleanupFailure);
            }
        }
    }

    private static async Task VerifyRealLiveKitBrowserAsync(
        int port, string teacherToken, string pupilToken, string teacherIdentity, string pupilIdentity)
    {
        var node = ExistingFixturePath("TAS_SA08_NODE");
        var probe = ExistingFixturePath("TAS_SA08_LIVEKIT_MEDIA_PROBE");
        var chromium = ExistingFixturePath("TAS_SA08_CHROMIUM");
        var sdk = ExistingFixturePath("TAS_SA08_LIVEKIT_SDK");
        var playwright = ExistingFixturePath("TAS_SA08_PLAYWRIGHT_MODULE");
        var start = new ProcessStartInfo(node)
        {
            UseShellExecute = false, RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true
        };
        start.ArgumentList.Add(probe);
        // Never inherit synthetic JWT signing keys or disposable DB credentials.
        // The worker needs only local browser artifacts and ordinary process paths.
        start.Environment.Clear();
        foreach (var name in new[] { "PATH", "HOME", "TMPDIR", "LD_LIBRARY_PATH" })
        {
            if (Environment.GetEnvironmentVariable(name) is { } value)
            {
                start.Environment[name] = value;
            }
        }
        start.Environment[RealLoopbackOptIn] = "1";
        start.Environment["TAS_SA08_LIVEKIT_PORT"] = port.ToString(CultureInfo.InvariantCulture);
        start.Environment["TAS_SA08_PLAYWRIGHT_MODULE"] = playwright;
        start.Environment["TAS_SA08_LIVEKIT_SDK"] = sdk;
        start.Environment["LOCAL_CHROMIUM"] = chromium;
        start.Environment["SA08_HOSTED_LOOPBACK"] = "1";
        // Tokens are passed only over stdin; no argv, environment, disk, or raw logs.
        using var process = Process.Start(start) ?? throw new InvalidOperationException("Could not start the browser fixture.");
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(105));
        try
        {
            var output = process.StandardOutput.ReadToEndAsync(timeout.Token);
            var errors = process.StandardError.ReadToEndAsync(timeout.Token);
            var payload = JsonSerializer.Serialize(new
            {
                service = $"ws://127.0.0.1:{port}/", teacherToken, pupilToken, teacherIdentity, pupilIdentity
            });
            await process.StandardInput.WriteAsync(payload.AsMemory(), timeout.Token);
            process.StandardInput.Close();
            await process.WaitForExitAsync(timeout.Token);
            _ = await errors;
            JsonDocument report;
            try
            {
                report = JsonDocument.Parse(await output);
            }
            catch (JsonException)
            {
                throw new InvalidOperationException("The isolated media fixture returned no valid result.");
            }
            using (report)
            {
                var result = report.RootElement;
                if (process.ExitCode != 0 ||
                    !result.TryGetProperty("status", out var status) || status.GetString() != "PASS" ||
                    !result.TryGetProperty("mode", out var mode) || mode.GetString() != "tas_external_credentials")
                {
                    // Report only a small enumerated failure classification; raw output can
                    // contain an upstream exception and is deliberately never asserted/printed.
                    var code = result.TryGetProperty("errorCode", out var error) && error.ValueKind == JsonValueKind.String
                        ? error.GetString() : null;
                    string[] known = ["INPUT_REJECTED", "SIGNAL_OR_ICE", "PEER_CONNECTION_TIMEOUT", "SIGNAL_TIMEOUT",
                        "TIMEOUT", "AUTH_REFUSED", "UNCLASSIFIED", "CAPTURE_DEVICE", "BROWSER_EXEC", "PAGE_CLOSED", "SDK_NOT_LOADED",
                        "MISSING_BROWSER_LIBRARY", "HOST_PERMISSION"];
                    throw new InvalidOperationException($"Isolated TAS media fixture failed: {(known.Contains(code) ? code : "UNKNOWN")}.");
                }
                Assert.Equal(2, result.GetProperty("contexts").GetInt32());
                Assert.True(result.GetProperty("initialMedia").GetBoolean());
                Assert.True(result.GetProperty("cleanRejoin").GetBoolean());
                foreach (var phase in new[] { "initialCounters", "rejoinCounters" })
                foreach (var role in new[] { "teacher", "pupil" })
                {
                    var counters = result.GetProperty(phase).GetProperty(role);
                    var frames = counters.GetProperty("renderedFrames").GetInt32();
                    var audio = counters.GetProperty("inboundAudioPackets").GetInt32();
                    var video = counters.GetProperty("inboundVideoPackets").GetInt32();
                    Assert.True(frames >= 3 && audio > 4 && video > 4);
                    Console.WriteLine($"SA08 fixture {phase} {role}: frames={frames} audioPackets={audio} videoPackets={video}");
                }
            }
        }
        finally
        {
            if (!process.HasExited)
            {
                process.Kill(entireProcessTree: true);
                await process.WaitForExitAsync();
            }
        }
    }

    private static string RequiredFixtureEnvironment(string name) =>
        Environment.GetEnvironmentVariable(name) is { Length: > 0 } value
            ? value
            : throw new InvalidOperationException($"Missing isolated LiveKit environment setting: {name}.");

    private static string ExistingFixturePath(string name)
    {
        var path = RequiredFixtureEnvironment(name);
        return Path.IsPathFullyQualified(path) && File.Exists(path) ? path
            : throw new InvalidOperationException($"Expected an existing absolute fixture path: {name}.");
    }

    private sealed class Sa08RealLiveKitFactAttribute : FactAttribute
    {
        public Sa08RealLiveKitFactAttribute()
        {
            if (Environment.GetEnvironmentVariable(RealLoopbackOptIn) != "1")
            {
                Skip = "Requires explicit opt-in to a disposable, loopback-only LiveKit and PostgreSQL stand.";
            }
        }
    }
}
