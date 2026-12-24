// Explicit, offline artifact acceptance: run after the real Vite package build.
// dotnet run --project frontend/studio-assets-admission -- frontend/react-cabinets-dist .
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http.HttpResults;
using TestingHosting.Platform.Boards;

if (args.Length != 2) throw new ArgumentException("Supply packed dist and platform directory.");
var dist = Path.GetFullPath(args[0]);
var platform = Path.GetFullPath(args[1]);
const string manifestName = "react-cabinets.manifest.json";
var original = File.ReadAllText(Path.Combine(dist, manifestName));
JsonObject Manifest() => JsonNode.Parse(original)!.AsObject();
void Require(bool condition, string message) { if (!condition) throw new InvalidOperationException(message); }
var root = Path.Combine(Path.GetTempPath(), "tas-studio-assets-" + Guid.NewGuid().ToString("N"));
var child = Path.Combine(root, "react");
var teacher = Manifest()["roles"]!["teacher"]!["studio"]!.GetValue<string>();
var student = Manifest()["roles"]!["student"]!["studio"]!.GetValue<string>();
Directory.CreateDirectory(child);
try
{
    void Restore()
    {
        foreach (var file in Directory.EnumerateFiles(child)) File.Delete(file);
        foreach (var file in Directory.EnumerateFiles(dist))
        {
            var copy = Path.Combine(child, Path.GetFileName(file));
            File.Copy(file, copy);
            File.SetAttributes(copy, FileAttributes.Normal);
        }
    }
    void ChangeManifest(Action<JsonObject> change)
    {
        var manifest = Manifest();
        change(manifest);
        File.WriteAllText(Path.Combine(child, manifestName), manifest.ToJsonString());
    }
    void Reject(Action change, string message)
    {
        change();
        Require(ReactCabinetAssets.TryLoad(root) is null, message);
        Restore();
    }
    foreach (var row in Manifest()["dependencies"]!.AsArray())
    {
        var name = row!["fileName"]!.GetValue<string>();
        File.Copy(Path.Combine(platform, name), Path.Combine(root, name));
    }
    Restore();
    var real = ReactCabinetAssets.TryLoad(root) ?? throw new InvalidOperationException("Schema3 package rejected.");
    foreach (var name in new[] {teacher, student})
    {
        var context = new DefaultHttpContext();
        var result = real.Serve(context, name);
        Require(result is FileContentHttpResult file && file.ContentType == "text/javascript" &&
            file.FileContents.Span.SequenceEqual(File.ReadAllBytes(Path.Combine(dist, name))), "Deferred bytes or MIME differ");
        Require(context.Response.Headers.CacheControl == "no-store" && context.Response.Headers["X-Content-Type-Options"] == "nosniff", "Deferred cache policy differs");
    }
    Require(real.Serve(new DefaultHttpContext(), "teacher-studio-zzzzzzzz.mjs") is IStatusCodeHttpResult {StatusCode:404}, "Unadmitted chunk served");
    Reject(() => File.Delete(Path.Combine(child, teacher)), "Missing deferred module admitted");
    Reject(() => File.AppendAllText(Path.Combine(child, teacher), "/* corrupt */"), "Altered deferred module admitted");
    Reject(() => File.WriteAllText(Path.Combine(child, "teacher-studio-zzzzzzzz.mjs"), "export{}"), "Extra unapproved module admitted");
    Reject(() => ChangeManifest(m => m["roles"]!["teacher"]!["studio"] = student), "Cross-role alias admitted");
    Reject(() => ChangeManifest(m => m["roles"]!["teacher"]!["studio"] = "../" + teacher), "Traversal deferred module admitted");
    Reject(() => ChangeManifest(m => m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==teacher)!["kind"]="script"), "Wrong deferred kind admitted");
    Reject(() => {
        var bytes = new byte[240001];
        File.WriteAllBytes(Path.Combine(child, teacher), bytes);
        ChangeManifest(m => {
            var row = m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==teacher)!;
            row["bytes"] = bytes.Length; row["sha256"] = Convert.ToHexStringLower(SHA256.HashData(bytes));
        });
    }, "Oversized deferred module admitted with manifest digest");
    Reject(() => {
        var bytes = new byte[1_000_001];
        File.WriteAllBytes(Path.Combine(child, "teacher-react.mjs"), bytes);
        ChangeManifest(m => {
            var row = m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()=="teacher-react.mjs")!;
            row["bytes"] = bytes.Length; row["sha256"] = Convert.ToHexStringLower(SHA256.HashData(bytes));
        });
    }, "Entry cap relaxed");
    if (!OperatingSystem.IsWindows())
        Reject(() => {
            var path = Path.Combine(child, teacher);
            File.Delete(path);
            File.CreateSymbolicLink(path, Path.Combine(dist, teacher));
        }, "Symbolic deferred module admitted");
    // Legacy manifest shape remains recognized; this is a byte-admission
    // check, not a claim that stripped schema3 JS can mount as schema2.
    foreach (var name in new[]{teacher,student}) File.Delete(Path.Combine(child,name));
    ChangeManifest(m => {
        m["schema"]=2;
        m["roles"]!["teacher"]!.AsObject().Remove("studio");
        m["roles"]!["student"]!.AsObject().Remove("studio");
        var files=m["files"]!.AsArray();
        foreach(var row in files.Where(r=>r!["kind"]!.GetValue<string>()=="studio-script").ToArray()) files.Remove(row);
    });
    Require(ReactCabinetAssets.TryLoad(root) is not null, "Legacy schema2 admission lost");
    Console.WriteLine("STUDIO_ASSET_ADMISSION_PASS: exact role modules, corruption, missing, extra, cross-role, traversal, type, caps, symlink, schema2.");
}
finally { Directory.Delete(root, true); }
