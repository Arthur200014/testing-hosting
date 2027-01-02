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
var practiceTeacher = Manifest()["roles"]!["teacher"]!["practice"]!.GetValue<string>();
var practiceStudent = Manifest()["roles"]!["student"]!["practice"]!.GetValue<string>();
var schema = Manifest()["schema"]!.GetValue<int>();
Require(schema is 4 or 5 or 6 or 7 or 8 or 9 or 10 or 11, "Unsupported packed schema for this test.");
var homework = schema >= 5 ? new[] {Manifest()["roles"]!["teacher"]!["homework"]!.GetValue<string>(), Manifest()["roles"]!["student"]!["homework"]!.GetValue<string>()} : Array.Empty<string>();
var homeworkCss = schema >= 5 ? new[] {Manifest()["roles"]!["teacher"]!["homeworkStylesheet"]!.GetValue<string>(), Manifest()["roles"]!["student"]!["homeworkStylesheet"]!.GetValue<string>()} : Array.Empty<string>();

var studioCss = schema >= 6 ? Manifest()["roles"]!["teacher"]!["studioStylesheet"]!.GetValue<string>() : null;

var studioAuthor = schema >= 7 ? Manifest()["roles"]!["teacher"]!["studioAuthor"]!.GetValue<string>() : null;
var studioPlayers = schema >= 8 ? new[]{Manifest()["roles"]!["teacher"]!["studioPlayer"]!.GetValue<string>(),Manifest()["roles"]!["student"]!["studioPlayer"]!.GetValue<string>()} : Array.Empty<string>();
var practiceOwner = schema >= 10 ? Manifest()["roles"]!["teacher"]!["practiceOwner"]!.GetValue<string>() : null;
var practiceTrainers = schema >= 9 ? new[]{Manifest()["roles"]!["teacher"]!["practiceTrainer"]!.GetValue<string>(),Manifest()["roles"]!["student"]!["practiceTrainer"]!.GetValue<string>()} : Array.Empty<string>();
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
    // Historical descriptor checks are shape/byte admission checks; the new
    // browser-session import must be removed only in deliberate valid legacy
    // descriptors, not in negative downgrade tests.
    void RemoveSessionDescriptor(JsonObject m)
    {
        var dependencies=m["dependencies"]!.AsArray();
        foreach(var row in dependencies.Where(r=>r!["fileName"]!.GetValue<string>()=="browser-session.mjs").ToArray())dependencies.Remove(row);
        foreach(var role in new[]{"teacher","student"})
        {
            var imports=m["roles"]![role]!["imports"]!.AsArray();
            foreach(var value in imports.Where(v=>v!.GetValue<string>()=="../browser-session.mjs").ToArray())imports.Remove(value);
        }
    }
    void ChangeLegacyManifest(Action<JsonObject> change)=>ChangeManifest(m=>{change(m);RemoveSessionDescriptor(m);});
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
    var expectedSiblings=new[]{"lesson-board-ui.mjs","lesson-video-call.css","lesson-video-call.mjs","lesson-video-livekit-2-18-6.mjs","lesson-video-livekit-license.mjs"}
        .Concat(schema>=11?new[]{"browser-session.mjs"}:Array.Empty<string>()).Order(StringComparer.Ordinal).ToArray();
    Require(Manifest()["dependencies"]!.AsArray().Select(r=>r!["fileName"]!.GetValue<string>()).Order(StringComparer.Ordinal).SequenceEqual(expectedSiblings),
        "Native sibling manifest set changed unexpectedly");
    if(schema>=11)
    {
        const string session="browser-session.mjs";
        var sessionPath=Path.Combine(root,session);
        void RejectSessionFile(Action change,string message)
        {
            try{change();Require(ReactCabinetAssets.TryLoad(root) is null,message);}
            finally{File.Delete(sessionPath);File.Copy(Path.Combine(platform,session),sessionPath);}
        }
        RejectSessionFile(()=>File.Delete(sessionPath),"Missing browser-session sibling admitted");
        RejectSessionFile(()=>File.AppendAllText(sessionPath,"/* corrupt */"),"Changed browser-session sibling admitted");
        if(!OperatingSystem.IsWindows())RejectSessionFile(()=>{File.Delete(sessionPath);File.CreateSymbolicLink(sessionPath,Path.Combine(platform,session));},"Symbolic browser-session sibling admitted");
        Reject(()=>ChangeManifest(m=>m["schema"]=10),"Schema10 admitted new browser-session descriptor");
        Reject(()=>ChangeManifest(m=>RemoveSessionDescriptor(m)),"Schema11 admitted absent browser-session sibling and imports");
        Reject(()=>ChangeManifest(m=>{
            var row=m["dependencies"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==session)!;
            row["fileName"]="unapproved-session.mjs";
        }),"Unexpected native sibling admitted");
        Reject(()=>ChangeManifest(m=>{
            var rows=m["dependencies"]!.AsArray();
            rows.Add(rows.Single(r=>r!["fileName"]!.GetValue<string>()==session)!.DeepClone());
        }),"Duplicate native sibling admitted");
        foreach(var role in new[]{"teacher","student"})
            Reject(()=>ChangeManifest(m=>{
                var imports=m["roles"]![role]!["imports"]!.AsArray();
                imports.Remove(imports.Single(v=>v!.GetValue<string>()=="../browser-session.mjs"));
            }),"Missing browser-session import admitted for "+role);
        ChangeLegacyManifest(m=>m["schema"]=10);
        Require(ReactCabinetAssets.TryLoad(root) is not null,"Legacy schema10 shape admission lost");
        Restore();
    }
    var real = ReactCabinetAssets.TryLoad(root) ?? throw new InvalidOperationException("Schema" + schema + " package rejected.");
    foreach (var name in new[] {teacher, student, practiceTeacher, practiceStudent}.Concat(homework).Concat(studioAuthor is null ? Array.Empty<string>() : new[] {studioAuthor}).Concat(studioPlayers).Concat(practiceTrainers).Concat(practiceOwner is null?Array.Empty<string>():new[]{practiceOwner}))
    {
        var context = new DefaultHttpContext();
        var result = real.Serve(context, name);
        Require(result is FileContentHttpResult file && file.ContentType == "text/javascript" &&
            file.FileContents.Span.SequenceEqual(File.ReadAllBytes(Path.Combine(dist, name))), "Deferred bytes or MIME differ");
        Require(context.Response.Headers.CacheControl == "no-store" && context.Response.Headers["X-Content-Type-Options"] == "nosniff", "Deferred cache policy differs");
    }
    foreach (var name in homeworkCss.Concat(studioCss is null ? Array.Empty<string>() : new[] {studioCss}))
    {
        var context = new DefaultHttpContext();
        var result = real.Serve(context, name);
        Require(result is FileContentHttpResult file && file.ContentType == "text/css" &&
            file.FileContents.Span.SequenceEqual(File.ReadAllBytes(Path.Combine(dist, name))), "Deferred Homework CSS bytes or MIME differ");
        Require(context.Response.Headers.CacheControl == "no-store" && context.Response.Headers["X-Content-Type-Options"] == "nosniff", "Homework CSS cache policy differs");
    }
    Require(real.Serve(new DefaultHttpContext(), "teacher-homework-zzzzzzzz.mjs") is IStatusCodeHttpResult {StatusCode:404}, "Unadmitted homework module served");
    Require(real.Serve(new DefaultHttpContext(), "teacher-homework-zzzzzzzz.css") is IStatusCodeHttpResult {StatusCode:404}, "Unadmitted homework CSS served");
    if (schema >= 5)
    {
        foreach (var (names, member, kind, cap) in new[] {(homework, "homework", "homework-script", 240_000), (homeworkCss, "homeworkStylesheet", "homework-css", 55_000)})
        {
            foreach (var name in names)
            {
                Reject(() => File.Delete(Path.Combine(child,name)), "Missing Homework asset admitted");
                Reject(() => File.AppendAllText(Path.Combine(child,name), "/* corrupt */"), "Altered Homework asset admitted");
                Reject(() => ChangeManifest(m=>m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==name)!["kind"]="script"), "Wrong Homework kind admitted");
                Reject(() => {
                    var effectiveCap = kind == "homework-css" && name.StartsWith("teacher-homework-", StringComparison.Ordinal) ? 75_000 : cap;
                    var bytes=new byte[effectiveCap+1];
                    File.WriteAllBytes(Path.Combine(child,name),bytes);
                    ChangeManifest(m=>{
                        var row=m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==name)!;
                        row["bytes"]=bytes.Length;row["sha256"]=Convert.ToHexStringLower(SHA256.HashData(bytes));
                    });
                }, "Oversized Homework asset admitted with manifest digest");
                if (!OperatingSystem.IsWindows())
                    Reject(() => {
                        var path=Path.Combine(child,name);
                        File.Delete(path);File.CreateSymbolicLink(path,Path.Combine(dist,name));
                    }, "Symbolic Homework asset admitted");
            }
            Reject(() => ChangeManifest(m=>m["roles"]!["teacher"]![member]=names[1]), "Cross-role Homework alias admitted");
            Reject(() => ChangeManifest(m=>m["roles"]!["teacher"]![member]="../"+names[0]), "Homework traversal admitted");
            Reject(() => ChangeManifest(m=>m["roles"]!["teacher"]!.AsObject().Remove(member)), "Missing Homework role field admitted");
            Reject(() => {
                var fake="teacher-homework-zzzzzzzz"+Path.GetExtension(names[0]);
                var bytes=System.Text.Encoding.UTF8.GetBytes("not admitted");
                File.WriteAllBytes(Path.Combine(child,fake),bytes);
                ChangeManifest(m=>m["files"]!.AsArray().Add(new JsonObject{["fileName"]=fake,["kind"]=kind,["bytes"]=bytes.Length,["sha256"]=Convert.ToHexStringLower(SHA256.HashData(bytes))}));
            }, "Extra manifest Homework asset admitted");
        }
        // Old schemas cannot smuggle new deferred role fields.
        Reject(()=>ChangeLegacyManifest(m=>m["schema"]=4), "Schema 4 admitted Homework role fields");
    }
    void RemoveOwnerFile(){if(practiceOwner is not null)File.Delete(Path.Combine(child,practiceOwner));}
    void RemoveOwner(JsonObject m){m["roles"]!["teacher"]!.AsObject().Remove("practiceOwner");var files=m["files"]!.AsArray();foreach(var row in files.Where(r=>r!["kind"]!.GetValue<string>()=="practice-owner-script").ToArray())files.Remove(row);}
    if(practiceOwner is not null)
    {
        Require(real.Serve(new DefaultHttpContext(),"teacher-practice-owner-zzzzzzzz.mjs") is IStatusCodeHttpResult {StatusCode:404},"Unadmitted practice owner chunk served");
        Reject(()=>File.Delete(Path.Combine(child,practiceOwner)),"Missing practice owner admitted");
        Reject(()=>File.AppendAllText(Path.Combine(child,practiceOwner),"/* corrupt */"),"Altered practice owner admitted");
        Reject(()=>ChangeManifest(m=>m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==practiceOwner)!["kind"]="practice-script"),"Wrong practice owner kind admitted");
        Reject(()=>ChangeManifest(m=>m["roles"]!["student"]!["practiceOwner"]=practiceOwner),"Cross-role practice owner admitted");
        Reject(()=>ChangeManifest(m=>m["roles"]!["teacher"]!["practiceOwner"]="../"+practiceOwner),"Practice owner traversal admitted");
        Reject(()=>ChangeManifest(m=>m["roles"]!["teacher"]!.AsObject().Remove("practiceOwner")),"Missing practice owner role field admitted");
        Reject(()=>{var bytes=new byte[30001];File.WriteAllBytes(Path.Combine(child,practiceOwner),bytes);ChangeManifest(m=>{var row=m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==practiceOwner)!;row["bytes"]=bytes.Length;row["sha256"]=Convert.ToHexStringLower(SHA256.HashData(bytes));});},"Oversized practice owner admitted");
        if(!OperatingSystem.IsWindows())Reject(()=>{var path=Path.Combine(child,practiceOwner);File.Delete(path);File.CreateSymbolicLink(path,Path.Combine(dist,practiceOwner));},"Symbolic practice owner admitted");
        Reject(()=>File.WriteAllText(Path.Combine(child,"teacher-practice-owner-zzzzzzzz.mjs"),"export{}"),"Extra practice owner admitted");
        Reject(()=>ChangeLegacyManifest(m=>m["schema"]=9),"Schema9 admitted schema10 practice owner entry");
        RemoveOwnerFile();ChangeLegacyManifest(m=>{m["schema"]=9;RemoveOwner(m);});Require(ReactCabinetAssets.TryLoad(root) is not null,"Legacy schema9 admission lost");Restore();
    }
    void RemoveTrainerFiles(){RemoveOwnerFile();foreach(var name in practiceTrainers)File.Delete(Path.Combine(child,name));}
    void RemoveTrainers(JsonObject m){RemoveOwner(m);foreach(var role in new[]{"teacher","student"})m["roles"]![role]!.AsObject().Remove("practiceTrainer");var files=m["files"]!.AsArray();foreach(var row in files.Where(r=>r!["kind"]!.GetValue<string>()=="practice-trainer-script").ToArray())files.Remove(row);}
    if(practiceTrainers.Length>0)
    {
        Require(real.Serve(new DefaultHttpContext(),"teacher-practice-trainer-zzzzzzzz.mjs") is IStatusCodeHttpResult {StatusCode:404},"Unadmitted practice trainer chunk served");
        for(var i=0;i<practiceTrainers.Length;i++)
        {
            var name=practiceTrainers[i];var role=i==0?"teacher":"student";var opposite=practiceTrainers[1-i];
            Reject(()=>File.Delete(Path.Combine(child,name)),"Missing practice trainer admitted");
            Reject(()=>File.AppendAllText(Path.Combine(child,name),"/* corrupt */"),"Altered practice trainer admitted");
            Reject(()=>ChangeManifest(m=>m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==name)!["kind"]="practice-script"),"Wrong practice trainer kind admitted");
            Reject(()=>ChangeManifest(m=>m["roles"]![role]!["practiceTrainer"]=opposite),"Cross-role practice trainer admitted");
            Reject(()=>ChangeManifest(m=>m["roles"]![role]!["practiceTrainer"]="../"+name),"Practice trainer traversal admitted");
            Reject(()=>ChangeManifest(m=>m["roles"]![role]!.AsObject().Remove("practiceTrainer")),"Missing practice trainer role field admitted");
            Reject(()=>{var bytes=new byte[120001];File.WriteAllBytes(Path.Combine(child,name),bytes);ChangeManifest(m=>{var row=m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==name)!;row["bytes"]=bytes.Length;row["sha256"]=Convert.ToHexStringLower(SHA256.HashData(bytes));});},"Oversized practice trainer admitted");
            if(!OperatingSystem.IsWindows())Reject(()=>{var path=Path.Combine(child,name);File.Delete(path);File.CreateSymbolicLink(path,Path.Combine(dist,name));},"Symbolic practice trainer admitted");
        }
        Reject(()=>File.WriteAllText(Path.Combine(child,"teacher-practice-trainer-zzzzzzzz.mjs"),"export{}"),"Extra practice trainer admitted");
        Reject(()=>ChangeLegacyManifest(m=>m["schema"]=8),"Schema8 admitted schema9 practice trainer entries");
        RemoveTrainerFiles();ChangeLegacyManifest(m=>{m["schema"]=8;RemoveTrainers(m);});Require(ReactCabinetAssets.TryLoad(root) is not null,"Legacy schema8 admission lost");Restore();
    }
    void RemovePlayerFiles(){RemoveTrainerFiles();foreach(var name in studioPlayers)File.Delete(Path.Combine(child,name));}
    void RemovePlayers(JsonObject manifest)
    {
        RemoveTrainers(manifest);
        foreach(var role in new[]{"teacher","student"})manifest["roles"]![role]!.AsObject().Remove("studioPlayer");
        var files=manifest["files"]!.AsArray();
        foreach(var row in files.Where(r=>r!["kind"]!.GetValue<string>()=="studio-player-script").ToArray())files.Remove(row);
    }
    if(studioPlayers.Length>0)
    {
        Require(real.Serve(new DefaultHttpContext(),"teacher-studio-player-zzzzzzzz.mjs") is IStatusCodeHttpResult {StatusCode:404},"Unadmitted player chunk served");
        for(var i=0;i<studioPlayers.Length;i++)
        {
            var name=studioPlayers[i];var role=i==0?"teacher":"student";var opposite=studioPlayers[1-i];
            Reject(()=>File.Delete(Path.Combine(child,name)),"Missing player admitted");
            Reject(()=>File.AppendAllText(Path.Combine(child,name),"/* corrupt */"),"Altered player admitted");
            Reject(()=>ChangeManifest(m=>m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==name)!["kind"]="studio-script"),"Wrong player kind admitted");
            Reject(()=>ChangeManifest(m=>m["roles"]![role]!["studioPlayer"]=opposite),"Cross-role player admitted");
            Reject(()=>ChangeManifest(m=>m["roles"]![role]!["studioPlayer"]="../"+name),"Player traversal admitted");
            Reject(()=>ChangeManifest(m=>m["roles"]![role]!.AsObject().Remove("studioPlayer")),"Missing player role field admitted");
            Reject(()=>{var bytes=new byte[120001];File.WriteAllBytes(Path.Combine(child,name),bytes);ChangeManifest(m=>{var row=m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==name)!;row["bytes"]=bytes.Length;row["sha256"]=Convert.ToHexStringLower(SHA256.HashData(bytes));});},"Oversized player admitted");
            if(!OperatingSystem.IsWindows())Reject(()=>{var path=Path.Combine(child,name);File.Delete(path);File.CreateSymbolicLink(path,Path.Combine(dist,name));},"Symbolic player admitted");
        }
        Reject(()=>File.WriteAllText(Path.Combine(child,"teacher-studio-player-zzzzzzzz.mjs"),"export{}"),"Extra player admitted");
        Reject(()=>ChangeLegacyManifest(m=>m["schema"]=7),"Schema7 admitted schema8 player entries");
        RemovePlayerFiles();ChangeLegacyManifest(m=>{m["schema"]=7;RemovePlayers(m);});
        Require(ReactCabinetAssets.TryLoad(root) is not null,"Legacy schema7 admission lost");Restore();
    }
    if (studioAuthor is not null)
    {
        Require(real.Serve(new DefaultHttpContext(), "teacher-studio-author-zzzzzzzz.mjs") is IStatusCodeHttpResult {StatusCode:404}, "Unadmitted Studio author child served");
        Reject(() => File.Delete(Path.Combine(child, studioAuthor)), "Missing Studio author child admitted");
        Reject(() => File.AppendAllText(Path.Combine(child, studioAuthor), "/* corrupt */"), "Altered Studio author child admitted");
        Reject(() => ChangeManifest(m=>m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==studioAuthor)!["kind"]="studio-script"), "Wrong Studio author kind admitted");
        Reject(() => ChangeManifest(m=>m["roles"]!["teacher"]!["studioAuthor"]="../"+studioAuthor), "Studio author traversal admitted");
        Reject(() => ChangeManifest(m=>m["roles"]!["student"]!["studioAuthor"]=studioAuthor), "Cross-role Studio author admitted");
        Reject(() => ChangeManifest(m=>m["roles"]!["teacher"]!.AsObject().Remove("studioAuthor")), "Missing Studio author field admitted");
        Reject(() => {
            var bytes = new byte[100_001]; File.WriteAllBytes(Path.Combine(child,studioAuthor),bytes);
            ChangeManifest(m=>{
                var row=m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==studioAuthor)!;
                row["bytes"]=bytes.Length;row["sha256"]=Convert.ToHexStringLower(SHA256.HashData(bytes));
            });
        }, "Oversized Studio author admitted");
        if (!OperatingSystem.IsWindows()) Reject(() => {
            var path=Path.Combine(child,studioAuthor);File.Delete(path);File.CreateSymbolicLink(path,Path.Combine(dist,studioAuthor));
        }, "Symbolic Studio author admitted");
        Reject(()=>ChangeLegacyManifest(m=>m["schema"]=6), "Legacy schema6 admitted Studio author field");
        File.Delete(Path.Combine(child,studioAuthor));
        RemovePlayerFiles();
        ChangeLegacyManifest(m=>{
            m["schema"]=6;RemovePlayers(m);m["roles"]!["teacher"]!.AsObject().Remove("studioAuthor");
            var files=m["files"]!.AsArray();files.Remove(files.Single(r=>r!["fileName"]!.GetValue<string>()==studioAuthor));
        });
        Require(ReactCabinetAssets.TryLoad(root) is not null, "Legacy schema6 admission lost");
        Restore();
    }
    if (studioCss is not null)
    {
        Require(real.Serve(new DefaultHttpContext(), "teacher-studio-zzzzzzzz.css") is IStatusCodeHttpResult {StatusCode:404}, "Unadmitted Studio CSS served");
        Reject(() => File.Delete(Path.Combine(child, studioCss)), "Missing Studio CSS admitted");
        Reject(() => File.AppendAllText(Path.Combine(child, studioCss), "/* corrupt */"), "Altered Studio CSS admitted");
        Reject(() => ChangeManifest(m=>m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==studioCss)!["kind"]="homework-css"), "Wrong Studio CSS kind admitted");
        Reject(() => ChangeManifest(m=>m["roles"]!["teacher"]!["studioStylesheet"]="../"+studioCss), "Studio CSS traversal admitted");
        Reject(() => ChangeManifest(m=>m["roles"]!["student"]!["studioStylesheet"]=studioCss), "Cross-role Studio CSS alias admitted");
        Reject(() => ChangeManifest(m=>m["roles"]!["teacher"]!.AsObject().Remove("studioStylesheet")), "Missing Studio CSS role field admitted");
        Reject(() => {
            var bytes = new byte[25_001];
            File.WriteAllBytes(Path.Combine(child,studioCss),bytes);
            ChangeManifest(m=>{
                var row=m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==studioCss)!;
                row["bytes"]=bytes.Length;row["sha256"]=Convert.ToHexStringLower(SHA256.HashData(bytes));
            });
        }, "Oversized Studio CSS admitted");
        if (!OperatingSystem.IsWindows())
            Reject(() => {
                var path=Path.Combine(child,studioCss);
                File.Delete(path);File.CreateSymbolicLink(path,Path.Combine(dist,studioCss));
            }, "Symbolic Studio CSS admitted");
        Reject(()=>ChangeLegacyManifest(m=>m["schema"]=5), "Legacy schema5 admitted Studio CSS field");
        File.Delete(Path.Combine(child,studioCss));
        if(studioAuthor is not null)File.Delete(Path.Combine(child,studioAuthor));
        RemovePlayerFiles();
        ChangeLegacyManifest(m=>{
            m["schema"]=5;RemovePlayers(m);
            m["roles"]!["teacher"]!.AsObject().Remove("studioStylesheet");
            m["roles"]!["teacher"]!.AsObject().Remove("studioAuthor");
            var files=m["files"]!.AsArray();
            files.Remove(files.Single(r=>r!["fileName"]!.GetValue<string>()==studioCss));
            if(studioAuthor is not null)files.Remove(files.Single(r=>r!["fileName"]!.GetValue<string>()==studioAuthor));
        });
        Require(ReactCabinetAssets.TryLoad(root) is not null, "Legacy schema5 admission lost");
        Restore();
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
    // A precise practice-only growth allowance. Root, Studio and all other caps remain unchanged.
    foreach (var name in new[] {practiceTeacher, practiceStudent})
    {
        var boundary = new byte[170_000];
        File.WriteAllBytes(Path.Combine(child, name), boundary);
        ChangeManifest(m => {
            var row = m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==name)!;
            row["bytes"] = boundary.Length; row["sha256"] = Convert.ToHexStringLower(SHA256.HashData(boundary));
        });
        Require(ReactCabinetAssets.TryLoad(root) is not null, "Exact practice cap rejected");
        Restore();
    }
    Reject(() => {
        var bytes = new byte[170001];
        File.WriteAllBytes(Path.Combine(child, practiceTeacher), bytes);
        ChangeManifest(m => {
            var row = m["files"]!.AsArray().Single(r=>r!["fileName"]!.GetValue<string>()==practiceTeacher)!;
            row["bytes"] = bytes.Length; row["sha256"] = Convert.ToHexStringLower(SHA256.HashData(bytes));
        });
    }, "Oversized practice module admitted with manifest digest");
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
    // Legacy manifest shapes remain recognized; byte-admission only,
    // not a claim that stripped schema4 JS can mount as an older build.
    void RemoveHomeworkFromManifest(JsonObject m)
    {
        RemovePlayers(m);
        foreach(var role in new[]{"teacher","student"})
        {
            m["roles"]![role]!.AsObject().Remove("homework");
            m["roles"]![role]!.AsObject().Remove("homeworkStylesheet");
        }
        m["roles"]!["teacher"]!.AsObject().Remove("studioStylesheet");
        m["roles"]!["teacher"]!.AsObject().Remove("studioAuthor");
        var files=m["files"]!.AsArray();
        foreach(var row in files.Where(r=>r!["kind"]!.GetValue<string>() is "homework-script" or "homework-css" or "studio-css" or "studio-author-script").ToArray())files.Remove(row);
    }
    if(schema>=5)
    {
        foreach(var name in homework.Concat(homeworkCss))File.Delete(Path.Combine(child,name));
        if(studioCss is not null)File.Delete(Path.Combine(child,studioCss));
        if(studioAuthor is not null)File.Delete(Path.Combine(child,studioAuthor));
        RemovePlayerFiles();
        ChangeLegacyManifest(m=>{m["schema"]=4;RemoveHomeworkFromManifest(m);});
        Require(ReactCabinetAssets.TryLoad(root) is not null, "Legacy schema4 admission lost");
        Restore();
    }
    foreach (var name in new[]{practiceTeacher,practiceStudent}.Concat(homework).Concat(homeworkCss)) File.Delete(Path.Combine(child,name));
    if(studioCss is not null)File.Delete(Path.Combine(child,studioCss));
        if(studioAuthor is not null)File.Delete(Path.Combine(child,studioAuthor));
    RemovePlayerFiles();
    ChangeLegacyManifest(m => {
        m["schema"]=3;RemoveHomeworkFromManifest(m);
        m["roles"]!["teacher"]!.AsObject().Remove("practice");
        m["roles"]!["student"]!.AsObject().Remove("practice");
        var files=m["files"]!.AsArray();
        foreach(var row in files.Where(r=>r!["kind"]!.GetValue<string>()=="practice-script").ToArray()) files.Remove(row);
    });
    Require(ReactCabinetAssets.TryLoad(root) is not null, "Legacy schema3 admission lost");
    Restore();
    foreach (var name in new[]{teacher,student,practiceTeacher,practiceStudent}.Concat(homework).Concat(homeworkCss)) File.Delete(Path.Combine(child,name));
    if(studioCss is not null)File.Delete(Path.Combine(child,studioCss));
        if(studioAuthor is not null)File.Delete(Path.Combine(child,studioAuthor));
    RemovePlayerFiles();
    ChangeLegacyManifest(m => {
        m["schema"]=2;RemoveHomeworkFromManifest(m);
        m["roles"]!["teacher"]!.AsObject().Remove("studio");
        m["roles"]!["student"]!.AsObject().Remove("studio");
        m["roles"]!["teacher"]!.AsObject().Remove("practice");
        m["roles"]!["student"]!.AsObject().Remove("practice");
        var files=m["files"]!.AsArray();
        foreach(var row in files.Where(r=>r!["kind"]!.GetValue<string>() is "studio-script" or "practice-script").ToArray()) files.Remove(row);
    });
    Require(ReactCabinetAssets.TryLoad(root) is not null, "Legacy schema2 admission lost");
    Console.WriteLine("STUDIO_ASSET_ADMISSION_PASS: exact role modules, corruption, missing, extra, cross-role, traversal, type, caps, symlink, schema2, schema3, schema4, packed schema"+schema+".");
}
finally { Directory.Delete(root, true); }
