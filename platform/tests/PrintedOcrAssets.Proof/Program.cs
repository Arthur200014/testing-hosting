using System.Net;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using TestingHosting.Platform.Boards;

// Standalone proof of the actual production asset admission and HTTP stream.
// This only accepts a separately built public OSS pack; no database, user
// material, session tokens, production server or paid service is involved.
if (args.Length != 1) throw new ArgumentException("Supply the built ocr-assets-dist path");
var source = System.IO.Path.GetFullPath(args[0]);
var cabinet = Directory.CreateTempSubdirectory("tas-ocr-assets-proof-");
var target = System.IO.Path.Combine(cabinet.FullName, "ocr");
int checks = 0;
void Check(bool ok, string description)
{
    if (!ok) throw new InvalidOperationException(description);
    Console.WriteLine("PASS " + (++checks) + " " + description);
}
try
{
    Check(PrintedOcrAssets.TryLoad(cabinet.FullName) is null, "absent optional pack fails closed");
    Directory.CreateDirectory(target);
    foreach (var dir in Directory.EnumerateDirectories(source, "*", SearchOption.AllDirectories))
        Directory.CreateDirectory(System.IO.Path.Combine(target, System.IO.Path.GetRelativePath(source, dir)));
    foreach (var file in Directory.EnumerateFiles(source, "*", SearchOption.AllDirectories))
        File.Copy(file, System.IO.Path.Combine(target, System.IO.Path.GetRelativePath(source, file)));
    var assets = PrintedOcrAssets.TryLoad(cabinet.FullName);
    Check(assets is not null, "exact 13-file official pack admitted");
    var runner = System.IO.Path.Combine(target, "runner.js");
    var original = File.ReadAllBytes(runner);
    var extra = System.IO.Path.Combine(target, "extra.js");
    File.WriteAllText(extra, "fixture");
    Check(PrintedOcrAssets.TryLoad(cabinet.FullName) is null, "extra file denied");File.Delete(extra);
    File.Delete(runner);
    Check(PrintedOcrAssets.TryLoad(cabinet.FullName) is null, "missing file denied");
    File.CreateSymbolicLink(runner, System.IO.Path.Combine(source, "runner.js"));
    Check(PrintedOcrAssets.TryLoad(cabinet.FullName) is null, "symlink to exact bytes denied");File.Delete(runner);
    File.WriteAllBytes(runner, original);
    var manifest = System.IO.Path.Combine(target, "manifest.json");var manifestBytes = File.ReadAllBytes(manifest);
    File.Delete(manifest);File.WriteAllText(manifest,"{}");
    Check(PrintedOcrAssets.TryLoad(cabinet.FullName) is null, "forged manifest denied");File.WriteAllBytes(manifest,manifestBytes);
    var bad = original.ToArray();bad[0] ^= 1;File.WriteAllBytes(runner,bad);
    Check(PrintedOcrAssets.TryLoad(cabinet.FullName) is null, "same-size source corruption denied");
    var builder = WebApplication.CreateSlimBuilder();
    builder.WebHost.UseUrls("http://127.0.0.1:0");
    builder.Logging.ClearProviders();
    await using var app = builder.Build();
    app.MapGet(PrintedOcrAssets.Route, (HttpContext http, string? name) => assets!.Serve(http,name)).RequireHost("127.0.0.1:*");
    await app.StartAsync();
    try
    {
        var address = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.Single();
        using var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { BaseAddress = new Uri(address), Timeout = TimeSpan.FromSeconds(10) };
        var root = "/board-pilot/cabinet/ocr/" + PrintedOcrAssets.Version + "/";
        using (var altered = await client.GetAsync(root+"runner.js"))
            Check(altered.StatusCode == HttpStatusCode.NotFound, "post-admission altered bytes denied by actual HTTP route");
        File.WriteAllBytes(runner, original);
        using (var script = await client.GetAsync(root+"runner.js"))
        {
            Check(script.StatusCode == HttpStatusCode.OK, "verified dedicated owner worker served");
            Check(script.Content.Headers.ContentType?.MediaType == "text/javascript", "worker exact JavaScript MIME");
            Check(script.Headers.CacheControl?.NoStore == true, "app-owned worker no-store");
            Check(script.Headers.GetValues("Content-Security-Policy").Single()==PrintedOcrAssets.WorkerCsp, "worker CSP exact local WASM only");
            Check(script.Headers.GetValues("Cross-Origin-Resource-Policy").Single()=="same-origin"&&script.Headers.GetValues("X-Content-Type-Options").Single()=="nosniff", "resource scope and MIME fence");
            Check((await script.Content.ReadAsByteArrayAsync()).SequenceEqual(original), "HTTP worker byte-exact");
        }
        using (var vendor = await client.GetAsync(root+"worker.min.js"))
            Check(vendor.StatusCode==HttpStatusCode.OK&&vendor.Headers.GetValues("Content-Security-Policy").Single()==PrintedOcrAssets.WorkerCsp&&vendor.Headers.CacheControl?.MaxAge==TimeSpan.FromDays(365), "vendor worker is pinned and worker CSP enforced");
        using (var lang = await client.GetAsync(root+"lang/rus.traineddata.gz",HttpCompletionOption.ResponseHeadersRead))
        {
            Check(lang.StatusCode==HttpStatusCode.OK&&lang.Content.Headers.ContentType?.MediaType=="application/octet-stream"&&lang.Content.Headers.ContentEncoding.Count==0, "gzip model served as raw binary not transparent content encoding");
            Check(!lang.Headers.Contains("Content-Security-Policy")&&lang.Headers.CacheControl?.MaxAge==TimeSpan.FromDays(365), "model caching independent of worker CSP");
            await using var stream=await lang.Content.ReadAsStreamAsync();
            Check(Convert.ToHexStringLower(await SHA256.HashDataAsync(stream))=="5693b2a0efe21b66d3d8e74c53fcfb1f836e0a0169373633facc617479164df5", "streamed model hash exact");
        }
        foreach(var name in new[]{"manifest.json","missing.js","core/tesseract-core.wasm.js","lang/eng.traineddata","Runner.js","../react/teacher-react.mjs","licenses/extra.txt"})
            using(var response=await client.GetAsync(root+name))Check(response.StatusCode==HttpStatusCode.NotFound,"unapproved path denied: "+name);
        using(var response=await client.GetAsync(root+"licenses/tessdata-fast-LICENSE"))
            Check(response.StatusCode==HttpStatusCode.OK&&response.Content.Headers.ContentType?.MediaType=="text/plain", "exact model license available");
    }
    finally { await app.StopAsync(); }
}
finally { cabinet.Delete(recursive:true); }
Console.WriteLine("TAS_PRINTED_OCR_ASSET_PROOF: "+checks+" PASS; exact official assets; no production/server data.");
