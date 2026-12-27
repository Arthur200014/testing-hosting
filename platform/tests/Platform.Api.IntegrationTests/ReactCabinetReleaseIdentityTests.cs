using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using TestingHosting.Platform.Boards;

namespace TestingHosting.Platform.IntegrationTests;

// No API factory, application host, live asset files or database are needed.
public sealed class ReactCabinetReleaseIdentityTests
{
    private static readonly string[] Fonts =
    [
        "caveat-700", "cormorant-garamond-700", "ibm-plex-sans-400", "ibm-plex-sans-700",
        "jost-400", "jost-700", "lora-700", "manrope-400", "manrope-700", "montserrat-700",
        "nunito-400", "nunito-700", "oswald-700", "playfair-display-700", "raleway-700"
    ];
    private static readonly string[] Siblings =
    [
        "lesson-board-ui.mjs", "lesson-video-call.css", "lesson-video-call.mjs",
        "lesson-video-livekit-2-18-6.mjs", "lesson-video-livekit-license.mjs"
    ];
    private const string Manifest = "react-cabinets.manifest.json";

    [Fact]
    public void CompleteBuildServesOnlyExactFilesWithTheirOwnCachePolicy()
    {
        using var fixture = new Fixture();
        var assets = Assert.IsType<ReactCabinetAssets>(ReactCabinetAssets.TryLoad(fixture.Root));
        var page = new DefaultHttpContext();
        var script = Assert.IsType<FileContentHttpResult>(assets.Serve(page, "teacher-react.mjs"));
        Assert.Equal("text/javascript", script.ContentType);
        Assert.Equal("no-store", page.Response.Headers.CacheControl.ToString());
        Assert.Equal("nosniff", page.Response.Headers["X-Content-Type-Options"].ToString());
        var fontContext = new DefaultHttpContext();
        var font = Assert.IsType<FileContentHttpResult>(assets.Serve(fontContext, "manrope-400-A1b2CdEf.woff2"));
        Assert.Equal("font/woff2", font.ContentType);
        Assert.Equal("public, max-age=31536000, immutable", fontContext.Response.Headers.CacheControl.ToString());
        foreach (var unavailable in new[] { Manifest, "teacher-react.mjs.map", "student.html", "lesson-video-call.mjs", "Teacher-react.mjs" })
            Assert.Equal(404, Assert.IsAssignableFrom<IStatusCodeHttpResult>(assets.Serve(new DefaultHttpContext(), unavailable)).StatusCode);
    }

    [Theory]
    [InlineData("missing")]
    [InlineData("bad-digest")]
    [InlineData("extra")]
    [InlineData("missing-sibling")]
    [InlineData("corrupt-manifest")]
    public void DoesNotAdmitPartialOrUnexpectedOutputs(string fault)
    {
        using var fixture = new Fixture();
        switch (fault)
        {
            case "missing": File.Delete(Path.Combine(fixture.Child, "student-react.css")); break;
            case "bad-digest": File.WriteAllText(Path.Combine(fixture.Child, "student-react.css"), "broken"); break;
            case "extra": File.WriteAllText(Path.Combine(fixture.Child, "unexpected.txt"), "not part of build"); break;
            case "missing-sibling": File.Delete(Path.Combine(fixture.Root, "lesson-video-call.mjs")); break;
            case "corrupt-manifest": File.WriteAllText(Path.Combine(fixture.Child, Manifest), "{}"); break;
        }
        Assert.Null(ReactCabinetAssets.TryLoad(fixture.Root));
    }

    [Theory]
    [InlineData("homework","teacher-homework-A1b2CdEf.mjs")]
    [InlineData("homeworkStylesheet","teacher-homework-A1b2CdEf.css")]
    public void LegacySchemaCannotSmuggleNewHomeworkRoleFields(string member,string value)
    {
        using var fixture = new Fixture();
        var path = Path.Combine(fixture.Child, Manifest);
        var manifest = JsonNode.Parse(File.ReadAllText(path))!.AsObject();
        manifest["roles"]!["teacher"]![member] = value;
        File.WriteAllText(path, manifest.ToJsonString());
        Assert.Null(ReactCabinetAssets.TryLoad(fixture.Root));
    }

    [Fact]
    public void SchemaTwoRejectsForgedPdfAssetsEvenWhenLengthsAndManifestDigestsMatch()
    {
        using var fixture = new Fixture();
        var path = Path.Combine(fixture.Child, Manifest);
        var manifest = JsonNode.Parse(File.ReadAllText(path))!.AsObject();
        manifest["schema"] = 2;
        var files = manifest["files"]!.AsArray();
        foreach (var (name, kind, size) in new[]
        {
            ("pdf-preview-6-2-108.mjs", "pdf-reader", 454669),
            ("pdf-preview-worker-6-2-108.mjs", "pdf-worker", 1262398),
            ("pdf-preview-license-6-2-108.txt", "pdf-license", 10174)
        })
        {
            // Exact approved lengths, own matching SHA-256, but not official bytes.
            var forged = new byte[size];
            Array.Fill(forged, (byte)'x');
            File.WriteAllBytes(Path.Combine(fixture.Child, name), forged);
            files.Add(new JsonObject
            {
                ["fileName"] = name, ["kind"] = kind, ["bytes"] = size,
                ["sha256"] = Convert.ToHexStringLower(SHA256.HashData(forged))
            });
        }
        File.WriteAllText(path, manifest.ToJsonString());
        Assert.Null(ReactCabinetAssets.TryLoad(fixture.Root));
    }

    [Fact]
    public void SymlinkCannotStandInForAnArtifactEvenWhenItsBytesMatch()
    {
        if (OperatingSystem.IsWindows()) return; // Windows CI may not permit symlink creation.
        using var fixture = new Fixture();
        var target = Path.Combine(fixture.Child, "student-react.css");
        var copy = Path.Combine(fixture.Root, "test-css-copy");
        File.Move(target, copy);
        File.CreateSymbolicLink(target, copy);
        Assert.Null(ReactCabinetAssets.TryLoad(fixture.Root));
    }

    private sealed class Fixture : IDisposable
    {
        public string Root { get; } = Path.Combine(Path.GetTempPath(), "tas-react-artifact-" + Guid.NewGuid().ToString("N"));
        public string Child => Path.Combine(Root, "react");

        public Fixture()
        {
            Directory.CreateDirectory(Child);
            var contents = new List<(string Name, string Kind, string Text)>
            {
                ("teacher-react.mjs", "script", "export {};"), ("teacher-react.css", "css", "body{}"),
                ("student-react.mjs", "script", "export {};"), ("student-react.css", "css", "body{}"),
                ("FONT_NOTICES.txt", "notice", "Fixture OFL notice")
            };
            contents.AddRange(Fonts.Select(stem => (stem + "-A1b2CdEf.woff2", "font", "wOF2fixture")));
            var files = contents.Select(file =>
            {
                var bytes = Encoding.UTF8.GetBytes(file.Text);
                File.WriteAllBytes(Path.Combine(Child, file.Name), bytes);
                return new { fileName = file.Name, bytes = bytes.Length, sha256 = Convert.ToHexStringLower(SHA256.HashData(bytes)), kind = file.Kind };
            }).ToArray();
            var dependencies = Siblings.Select(name =>
            {
                var bytes = Encoding.UTF8.GetBytes("Native fixture: " + name);
                File.WriteAllBytes(Path.Combine(Root, name), bytes);
                return new { fileName = name, bytes = bytes.Length, sha256 = Convert.ToHexStringLower(SHA256.HashData(bytes)) };
            }).ToArray();
            File.WriteAllText(Path.Combine(Child, Manifest), JsonSerializer.Serialize(new
            {
                schema = 1,
                roles = new
                {
                    teacher = new { script = "teacher-react.mjs", stylesheet = "teacher-react.css", imports = new[] { "../lesson-board-ui.mjs" } },
                    student = new { script = "student-react.mjs", stylesheet = "student-react.css", imports = new[] { "../lesson-board-ui.mjs", "../lesson-video-call.mjs" } }
                },
                files, dependencies
            }));
        }
        public void Dispose() => Directory.Delete(Root, recursive: true);
    }
}
