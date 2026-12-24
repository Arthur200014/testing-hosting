using System.Security.Cryptography;
using Microsoft.Net.Http.Headers;

namespace TestingHosting.Platform.Boards;

// Optional public, non-personal, versioned OCR code/models. Separate from the
// small eager cabinet manifest; no request parameters select a filesystem path.
// Assets are root-owned/read-only in the image. Verify at admission and stream
// the same verified file handle on each request; keep no model byte arrays.
internal sealed class PrintedOcrAssets
{
    internal const string Version = "7.0.0-fast4.1.0-r2";
    internal const string Route = "/board-pilot/cabinet/ocr/" + Version + "/{**name}";
    internal const string Marker = "<meta name=\"tas-homework-printed-ocr\" content=\"" + Version + "\">";
    internal const string WorkerCsp = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self'; img-src 'self' blob:; object-src 'none'; base-uri 'none'";
    private const string Js = "text/javascript";
    private const string Text = "text/plain; charset=utf-8";
    private const string Binary = "application/octet-stream";
    private sealed record Pin(string Name, int Bytes, string Sha256, string ContentType, bool Worker = false, bool Immutable = true);
    private static readonly Pin Manifest = new("manifest.json", 2242, "370b29b3f34eec26d569077ec828e07fbce290284159e4f8892c77984df3857f", "application/json");
    private static readonly Pin[] AssetPins =
    [
        new("runner.js", 4244, "59497329d39859127cec2d04be35d333a03403dc670c08cf55d90a9c61dceb71", Js, Worker:true, Immutable:false),
        new("tesseract.min.js", 62961, "000c27d9cd0def655f77b36c72a389c0ab13793aa31cb4d7aab56d09c0afbc7e", Js),
        new("worker.min.js", 111307, "576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d", Js, Worker:true),
        new("tesseract.min.js.LICENSE.txt", 149, "cdf963ced7d25a0f98901a547647b4d6e2dbe0197fd78c87a059a87b0e542fe2", Text),
        new("worker.min.js.LICENSE.txt", 466, "45f54171aeaa1d10c0c1a66f374b7bba1f02472b1487fbe892eec04f840002ac", Text),
        new("core/tesseract-core-lstm.wasm.js", 3896484, "eef5f8b2f8e20e150680b20adaec4a60babafee3adbe8a94583c81fee46e8680", Js),
        new("core/tesseract-core-relaxedsimd-lstm.wasm.js", 3905767, "861a536cf9ef8e63cb644d57bab39c388f37f7d6b6f60024b741c5f6b39a59b3", Js),
        new("core/tesseract-core-simd-lstm.wasm.js", 3899472, "c58b46a4c796c0b8afccf77591d5b875b6896b45d402bbce8caa6f5362447b38", Js),
        new("lang/eng.traineddata.gz", 1967599, "f1c22599ed6fd3eb821d87fdb43e09f98b61179a4abe38c43cfca2cdcb9f5ec2", Binary),
        new("lang/rus.traineddata.gz", 1599713, "5693b2a0efe21b66d3d8e74c53fcfb1f836e0a0169373633facc617479164df5", Binary),
        new("licenses/tesseract.js-LICENSE.md", 11357, "b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1", Text),
        new("licenses/tesseract.js-core-LICENSE", 11358, "c6596eb7be8581c18be736c846fb9173b69eccf6ef94c5135893ec56bd92ba08", Text),
        new("licenses/tessdata-fast-LICENSE", 11358, "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30", Text),
    ];
    private static readonly Dictionary<string, Pin> Pins = AssetPins.ToDictionary(x => x.Name, StringComparer.Ordinal);
    private static readonly string[] ChildDirectories = ["core", "lang", "licenses"];
    private readonly string directory;
    private PrintedOcrAssets(string directory) => this.directory = directory;

    internal static PrintedOcrAssets? TryLoad(string cabinet)
    {
        try
        {
            var root = new DirectoryInfo(System.IO.Path.Combine(cabinet, "ocr"));
            if (!root.Exists || root.LinkTarget is not null) return null;
            if (!ExactChildren(root, AssetPins.Where(x => !x.Name.Contains('/')).Select(x => x.Name).Append(Manifest.Name), ChildDirectories)) return null;
            foreach (var child in ChildDirectories)
            {
                var dir = new DirectoryInfo(System.IO.Path.Combine(root.FullName, child));
                if (!ExactChildren(dir, AssetPins.Where(x => x.Name.StartsWith(child + "/", StringComparison.Ordinal)).Select(x => x.Name[(child.Length + 1)..]), [])) return null;
            }
            foreach (var pin in AssetPins.Append(Manifest))
            {
                using var stream = OpenVerified(root.FullName, pin);
                if (stream is null) return null;
            }
            return new(root.FullName);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return null; }
    }

    private static bool ExactChildren(DirectoryInfo dir, IEnumerable<string> fileNames, IEnumerable<string> directoryNames)
    {
        if (!dir.Exists || dir.LinkTarget is not null) return false;
        var files = new HashSet<string>(fileNames, StringComparer.Ordinal);
        var directories = new HashSet<string>(directoryNames, StringComparer.Ordinal);
        foreach (var entry in dir.EnumerateFileSystemInfos())
        {
            if (entry.LinkTarget is not null || !entry.Exists) return false;
            if (entry is DirectoryInfo) { if (!directories.Remove(entry.Name)) return false; }
            else if (entry is FileInfo) { if (!files.Remove(entry.Name)) return false; }
            else return false;
        }
        return files.Count == 0 && directories.Count == 0;
    }

    private static FileStream? OpenVerified(string root, Pin pin)
    {
        FileStream? stream = null;
        try
        {
            var parent = root;
            // Names come only from the fixed pins. Check parent directories as
            // well, so replacing a nested directory with a symlink fails closed.
            if (new DirectoryInfo(root).LinkTarget is not null) return null;
            if (pin.Name.Contains('/'))
            {
                parent = System.IO.Path.Combine(root, pin.Name[..pin.Name.IndexOf('/')]);
                if (new DirectoryInfo(parent).LinkTarget is not null) return null;
            }
            var file = new FileInfo(System.IO.Path.Combine(root, pin.Name));
            if (!file.Exists || file.LinkTarget is not null || file.Length != pin.Bytes) return null;
            stream = new FileStream(file.FullName, FileMode.Open, FileAccess.Read, FileShare.Read, 65536, FileOptions.SequentialScan);
            if (stream.Length != pin.Bytes || Convert.ToHexStringLower(SHA256.HashData(stream)) != pin.Sha256 || stream.Length != pin.Bytes)
            { stream.Dispose(); return null; }
            stream.Position = 0;
            return stream;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { stream?.Dispose(); return null; }
    }

    internal IResult Serve(HttpContext context, string? name)
    {
        if (name is null || !Pins.TryGetValue(name, out var pin)) return Results.NotFound();
        var stream = OpenVerified(directory, pin);
        if (stream is null) return Results.NotFound();
        context.Response.Headers.CacheControl = pin.Immutable ? "public, max-age=31536000, immutable" : "no-store";
        context.Response.Headers["X-Content-Type-Options"] = "nosniff";
        context.Response.Headers["Referrer-Policy"] = "no-referrer";
        context.Response.Headers["Cross-Origin-Resource-Policy"] = "same-origin";
        context.Response.Headers["X-Frame-Options"] = "DENY";
        if (pin.Worker) context.Response.Headers["Content-Security-Policy"] = WorkerCsp;
        // Never set Content-Encoding:gzip for the .traineddata.gz files: the
        // worker consumes and decompresses those exact binary bytes itself.
        return Results.Stream(stream, pin.ContentType, entityTag: new EntityTagHeaderValue("\"" + pin.Sha256 + "\""));
    }
}
