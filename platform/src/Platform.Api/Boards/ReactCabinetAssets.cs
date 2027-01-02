using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Boards;

// The two mounted cabinets ship as one bounded, validated artifact set. The
// published map is exact; no request parameters are ever used to open files.
internal sealed class ReactCabinetAssets
{
    internal const string Route = "/board-pilot/cabinet/react/{name}";
    private const string Manifest = "react-cabinets.manifest.json";
    private const string Notice = "FONT_NOTICES.txt";
    private const int StudioCap = 240_000;
    private const int StudioCssCap = 25_000;
    private const int StudioAuthorCap = 100_000;
    private const int StudioPlayerCap = 120_000;
    private const int PracticeCap = 170_000;
    private const int PracticeTrainerCap = 120_000;
    private const int PracticeOwnerCap = 30_000;
    private const int HomeworkCap = 240_000;
    private const int HomeworkCssCap = 55_000;
    private const int TeacherHomeworkCssCap = 75_000;
    private static readonly Regex StudioSuffix = new(@"\A[A-Za-z0-9_-]{8}\.mjs\z", RegexOptions.CultureInvariant);
    private static readonly Regex HomeworkCssSuffix = new(@"\A[A-Za-z0-9_-]{8}\.css\z", RegexOptions.CultureInvariant);
    // Fixed official PDF.js 6.2.108 artifacts. No general extra module permission.
    private sealed record PinnedPdf(string Name, string Kind, string ContentType, int Bytes, string Sha256);
    private static readonly PinnedPdf[] PdfAssets =
    [
        new("pdf-preview-6-2-108.mjs", "pdf-reader", "text/javascript", 454669, "e0be3863c23c8af2305b16548febd58e7f8874a460253317d7771cddbc1c0f6d"),
        new("pdf-preview-worker-6-2-108.mjs", "pdf-worker", "text/javascript", 1262398, "0613f41490dd6aaceed7a93fbbd38c85e6d6aa60474b6588c6e7709cfbe18cb3"),
        new("pdf-preview-license-6-2-108.txt", "pdf-license", "text/plain; charset=utf-8", 10174, "0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594")
    ];
    private readonly Dictionary<string, Asset> assets;

    private static readonly string[] FontStems =
    [
        "caveat-700", "cormorant-garamond-700", "ibm-plex-sans-400", "ibm-plex-sans-700",
        "jost-400", "jost-700", "lora-700", "manrope-400", "manrope-700", "montserrat-700",
        "nunito-400", "nunito-700", "oswald-700", "playfair-display-700", "raleway-700"
    ];
    private static readonly HashSet<string> ExternalImports = new(StringComparer.Ordinal)
    { "../lesson-board-ui.mjs", "../lesson-video-call.mjs" };
    private const string SessionSibling="browser-session.mjs";
    private const string SessionImport="../browser-session.mjs";
    private static readonly HashSet<string> Siblings = new(StringComparer.Ordinal)
    {
        "lesson-board-ui.mjs", "lesson-video-call.css", "lesson-video-call.mjs",
        "lesson-video-livekit-2-18-6.mjs", "lesson-video-livekit-license.mjs"
    };
    private static readonly Regex FontSuffix = new(@"\A[A-Za-z0-9_-]{8}\.woff2\z", RegexOptions.CultureInvariant);
    private static readonly Regex Digest = new(@"\A[a-f0-9]{64}\z", RegexOptions.CultureInvariant);
    private static readonly JsonSerializerOptions ManifestOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        AllowDuplicateProperties = false,
        MaxDepth = 6
    };
    private sealed record FileRow(string FileName, int Bytes, string Sha256, string Kind);
    private sealed record SiblingRow(string FileName, int Bytes, string Sha256);
    private sealed record RoleRow(string Script, string Stylesheet, string[] Imports, string? Studio = null, string? Practice = null, string? Homework = null, string? HomeworkStylesheet = null, string? StudioStylesheet = null, string? StudioAuthor = null, string? StudioPlayer = null, string? PracticeTrainer = null, string? PracticeOwner = null);
    private sealed record Roles(RoleRow Teacher, RoleRow Student);
    private sealed record AssetManifest(int Schema, Roles Roles, FileRow[] Files, SiblingRow[] Dependencies);
    private sealed record Asset(byte[] Bytes, string ContentType, bool Immutable);
    private ReactCabinetAssets(Dictionary<string, Asset> assets) => this.assets = assets;

    internal static ReactCabinetAssets? TryLoad(string cabinet)
    {
        try
        {
            var directory = new DirectoryInfo(System.IO.Path.Combine(cabinet, "react"));
            if (!directory.Exists || directory.LinkTarget is not null) return null;
            var raw = ReadFile(directory.FullName, Manifest, 20_000);
            if (raw is null) return null;
            var manifest = JsonSerializer.Deserialize<AssetManifest>(raw, ManifestOptions);
            if (manifest is null || manifest.Schema is not (1 or 2 or 3 or 4 or 5 or 6 or 7 or 8 or 9 or 10 or 11) || manifest.Roles is null ||
                !ValidRole(manifest.Roles.Teacher, "teacher", false, manifest.Schema) || !ValidRole(manifest.Roles.Student, "student", true, manifest.Schema) ||
                manifest.Files is null || manifest.Files.Length != 5 + FontStems.Length + (manifest.Schema >= 2 ? PdfAssets.Length : 0) + (manifest.Schema >= 3 ? 2 : 0) + (manifest.Schema >= 4 ? 2 : 0) + (manifest.Schema >= 5 ? 4 : 0) + (manifest.Schema >= 6 ? 1 : 0) + (manifest.Schema >= 7 ? 1 : 0) + (manifest.Schema >= 8 ? 2 : 0) + (manifest.Schema >= 9 ? 2 : 0) + (manifest.Schema >= 10 ? 1 : 0) ||
                manifest.Dependencies is null || manifest.Dependencies.Length != Siblings.Count+(manifest.Schema>=11?1:0))
                return null;

            var dependencies = new HashSet<string>(StringComparer.Ordinal);
            foreach (var row in manifest.Dependencies)
            {
                if (row is null || string.IsNullOrEmpty(row.FileName) || (!Siblings.Contains(row.FileName) && !(manifest.Schema>=11&&row.FileName==SessionSibling)) ||
                    !dependencies.Add(row.FileName) ||
                    ReadVerified(cabinet, row.FileName, row.Bytes, row.Sha256, 2_000_000) is null)
                    return null;
            }

            var allowed = new Dictionary<string, Asset>(StringComparer.Ordinal);
            var fonts = new HashSet<string>(StringComparer.Ordinal);
            foreach (var file in manifest.Files)
            {
                if (file is null || string.IsNullOrEmpty(file.FileName) || file.FileName.Length > 72 ||
                    allowed.ContainsKey(file.FileName)) return null;
                string type;
                int cap;
                bool immutable = false;
                var pinned = manifest.Schema >= 2 ? PdfAssets.SingleOrDefault(asset => asset.Name == file.FileName) : null;
                if (pinned is not null)
                {
                    if (file.Kind != pinned.Kind || file.Bytes != pinned.Bytes || file.Sha256 != pinned.Sha256)
                        return null;
                    type = pinned.ContentType;
                    cap = pinned.Bytes;
                }
                else if (manifest.Schema >= 3 && (file.FileName == manifest.Roles.Teacher.Studio || file.FileName == manifest.Roles.Student.Studio))
                {
                    if (file.Kind != "studio-script") return null;
                    type = "text/javascript";
                    cap = StudioCap;
                }
                else if (manifest.Schema >= 4 && (file.FileName == manifest.Roles.Teacher.Practice || file.FileName == manifest.Roles.Student.Practice))
                {
                    if (file.Kind != "practice-script") return null;
                    type = "text/javascript";
                    cap = PracticeCap;
                }
                else if (manifest.Schema >= 10 && file.FileName == manifest.Roles.Teacher.PracticeOwner)
                {
                    if (file.Kind != "practice-owner-script") return null;
                    type = "text/javascript";
                    cap = PracticeOwnerCap;
                }
                else if (manifest.Schema >= 9 && (file.FileName == manifest.Roles.Teacher.PracticeTrainer || file.FileName == manifest.Roles.Student.PracticeTrainer))
                {
                    if (file.Kind != "practice-trainer-script") return null;
                    type = "text/javascript";
                    cap = PracticeTrainerCap;
                }
                else if (manifest.Schema >= 6 && file.FileName == manifest.Roles.Teacher.StudioStylesheet)
                {
                    if (file.Kind != "studio-css") return null;
                    type = "text/css";
                    cap = StudioCssCap;
                }
                else if (manifest.Schema >= 7 && file.FileName == manifest.Roles.Teacher.StudioAuthor)
                {
                    if (file.Kind != "studio-author-script") return null;
                    type = "text/javascript";
                    cap = StudioAuthorCap;
                }
                else if (manifest.Schema >= 8 && (file.FileName == manifest.Roles.Teacher.StudioPlayer || file.FileName == manifest.Roles.Student.StudioPlayer))
                {
                    if (file.Kind != "studio-player-script") return null;
                    type = "text/javascript";
                    cap = StudioPlayerCap;
                }
                else if (manifest.Schema >= 5 && (file.FileName == manifest.Roles.Teacher.Homework || file.FileName == manifest.Roles.Student.Homework))
                {
                    if (file.Kind != "homework-script") return null;
                    type = "text/javascript";
                    cap = HomeworkCap;
                }
                else if (manifest.Schema >= 5 && (file.FileName == manifest.Roles.Teacher.HomeworkStylesheet || file.FileName == manifest.Roles.Student.HomeworkStylesheet))
                {
                    if (file.Kind != "homework-css") return null;
                    type = "text/css";
                    cap = file.FileName == manifest.Roles.Teacher.HomeworkStylesheet ? TeacherHomeworkCssCap : HomeworkCssCap;
                }
                else switch ((file.FileName, file.Kind))
                {
                    case ("teacher-react.mjs" or "student-react.mjs", "script"): type = "text/javascript"; cap = 1_000_000; break;
                    case ("teacher-react.css" or "student-react.css", "css"): type = "text/css"; cap = 180_000; break;
                    case (Notice, "notice"): type = "text/plain; charset=utf-8"; cap = 100_000; break;
                    default:
                        if (file.Kind != "font") return null;
                        var stem = FontStems.SingleOrDefault(value => file.FileName.StartsWith(value + "-", StringComparison.Ordinal)
                            && FontSuffix.IsMatch(file.FileName[(value.Length + 1)..]));
                        if (stem is null || !fonts.Add(stem)) return null;
                        type = "font/woff2"; cap = 200_000; immutable = true;
                        break;
                }
                var bytes = ReadVerified(directory.FullName, file.FileName, file.Bytes, file.Sha256, cap);
                if (bytes is null || immutable && !bytes.AsSpan().StartsWith("wOF2"u8)) return null;
                allowed.Add(file.FileName, new(bytes, type, immutable));
            }
            string[] fixedAssets = ["teacher-react.mjs", "teacher-react.css", "student-react.mjs", "student-react.css", Notice];
            if (fixedAssets.Any(name => !allowed.ContainsKey(name)) || fonts.Count != FontStems.Length ||
                manifest.Schema >= 2 && PdfAssets.Any(asset => !allowed.ContainsKey(asset.Name)) ||
                manifest.Schema >= 3 && (!allowed.ContainsKey(manifest.Roles.Teacher.Studio!) || !allowed.ContainsKey(manifest.Roles.Student.Studio!)) ||
                manifest.Schema >= 4 && (!allowed.ContainsKey(manifest.Roles.Teacher.Practice!) || !allowed.ContainsKey(manifest.Roles.Student.Practice!)) ||
                manifest.Schema >= 5 && (!allowed.ContainsKey(manifest.Roles.Teacher.Homework!) || !allowed.ContainsKey(manifest.Roles.Student.Homework!) ||
                    !allowed.ContainsKey(manifest.Roles.Teacher.HomeworkStylesheet!) || !allowed.ContainsKey(manifest.Roles.Student.HomeworkStylesheet!)) ||
                manifest.Schema >= 6 && !allowed.ContainsKey(manifest.Roles.Teacher.StudioStylesheet!) ||
                manifest.Schema >= 7 && !allowed.ContainsKey(manifest.Roles.Teacher.StudioAuthor!) ||
                manifest.Schema >= 8 && (!allowed.ContainsKey(manifest.Roles.Teacher.StudioPlayer!) || !allowed.ContainsKey(manifest.Roles.Student.StudioPlayer!)) ||
                manifest.Schema >= 9 && (!allowed.ContainsKey(manifest.Roles.Teacher.PracticeTrainer!) || !allowed.ContainsKey(manifest.Roles.Student.PracticeTrainer!)) ||
                manifest.Schema >= 10 && !allowed.ContainsKey(manifest.Roles.Teacher.PracticeOwner!)) return null;
            var actual = directory.EnumerateFileSystemInfos().Select(item => item.Name).ToHashSet(StringComparer.Ordinal);
            return actual.SetEquals(allowed.Keys.Append(Manifest)) ? new(allowed) : null;
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or JsonException)
        {
            return null;
        }
    }

    private static bool ValidRole(RoleRow? role, string name, bool student, int schema)
    {
        if (role is null || role.Script != name + "-react.mjs" || role.Stylesheet != name + "-react.css" ||
            role.Imports is null || role.Imports.Length > ExternalImports.Count+(schema>=11?1:0)) return false;
        var prefix = name + "-studio-";
        if (schema >= 3)
        {
            if (role.Studio is null || !role.Studio.StartsWith(prefix, StringComparison.Ordinal) ||
                !StudioSuffix.IsMatch(role.Studio[prefix.Length..])) return false;
        }
        else if (role.Studio is not null) return false;
        if (schema >= 6 && !student)
        {
            if (role.StudioStylesheet is null || !role.StudioStylesheet.StartsWith(prefix, StringComparison.Ordinal) ||
                !HomeworkCssSuffix.IsMatch(role.StudioStylesheet[prefix.Length..])) return false;
        }
        else if (role.StudioStylesheet is not null) return false;
        var authorPrefix = name + "-studio-author-";
        if (schema >= 7 && !student)
        {
            if (role.StudioAuthor is null || !role.StudioAuthor.StartsWith(authorPrefix, StringComparison.Ordinal) ||
                !StudioSuffix.IsMatch(role.StudioAuthor[authorPrefix.Length..])) return false;
        }
        else if (role.StudioAuthor is not null) return false;
        var playerPrefix = name + "-studio-player-";
        if (schema >= 8)
        {
            if (role.StudioPlayer is null || !role.StudioPlayer.StartsWith(playerPrefix, StringComparison.Ordinal) ||
                !StudioSuffix.IsMatch(role.StudioPlayer[playerPrefix.Length..])) return false;
        }
        else if (role.StudioPlayer is not null) return false;
        var practiceOwnerPrefix = name + "-practice-owner-";
        if (schema >= 10 && !student)
        {
            if (role.PracticeOwner is null || !role.PracticeOwner.StartsWith(practiceOwnerPrefix, StringComparison.Ordinal) ||
                !StudioSuffix.IsMatch(role.PracticeOwner[practiceOwnerPrefix.Length..])) return false;
        }
        else if (role.PracticeOwner is not null) return false;
        var practiceTrainerPrefix = name + "-practice-trainer-";
        if (schema >= 9)
        {
            if (role.PracticeTrainer is null || !role.PracticeTrainer.StartsWith(practiceTrainerPrefix, StringComparison.Ordinal) ||
                !StudioSuffix.IsMatch(role.PracticeTrainer[practiceTrainerPrefix.Length..])) return false;
        }
        else if (role.PracticeTrainer is not null) return false;
        var practicePrefix = name + "-practice-";
        if (schema >= 4)
        {
            if (role.Practice is null || !role.Practice.StartsWith(practicePrefix, StringComparison.Ordinal) ||
                !StudioSuffix.IsMatch(role.Practice[practicePrefix.Length..])) return false;
        }
        else if (role.Practice is not null) return false;
        var homeworkPrefix = name + "-homework-";
        if (schema >= 5)
        {
            if (role.Homework is null || !role.Homework.StartsWith(homeworkPrefix, StringComparison.Ordinal) ||
                !StudioSuffix.IsMatch(role.Homework[homeworkPrefix.Length..]) ||
                role.HomeworkStylesheet is null || !role.HomeworkStylesheet.StartsWith(homeworkPrefix, StringComparison.Ordinal) ||
                !HomeworkCssSuffix.IsMatch(role.HomeworkStylesheet[homeworkPrefix.Length..])) return false;
        }
        else if (role.Homework is not null || role.HomeworkStylesheet is not null) return false;
        var imports = role.Imports.ToHashSet(StringComparer.Ordinal);
        var allowedImports=schema>=11?new HashSet<string>(ExternalImports.Append(SessionImport),StringComparer.Ordinal):ExternalImports;
        return imports.Count == role.Imports.Length && imports.IsSubsetOf(allowedImports) &&
            (schema<11||imports.Contains(SessionImport))&&(!student || imports.SetEquals(allowedImports));
    }

    private static byte[]? ReadVerified(string directory, string name, int size, string? digest, int cap)
    {
        if (size <= 0 || size > cap || digest is null || digest.Length != 64 || !Digest.IsMatch(digest)) return null;
        var bytes = ReadFile(directory, name, cap);
        return bytes is not null && bytes.Length == size &&
            Convert.ToHexStringLower(SHA256.HashData(bytes)).Equals(digest, StringComparison.Ordinal) ? bytes : null;
    }

    private static byte[]? ReadFile(string directory, string approvedName, int cap)
    {
        var file = new FileInfo(System.IO.Path.Combine(directory, approvedName));
        if (!file.Exists || file.LinkTarget is not null || file.Length <= 0 || file.Length > cap) return null;
        using var stream = file.OpenRead();
        if (stream.Length <= 0 || stream.Length > cap) return null;
        var bytes = new byte[(int)stream.Length];
        stream.ReadExactly(bytes);
        return stream.ReadByte() == -1 ? bytes : null;
    }

    internal IResult Serve(HttpContext context, string name)
    {
        if (!assets.TryGetValue(name, out var asset)) return Results.NotFound();
        context.Response.Headers.CacheControl = asset.Immutable ? "public, max-age=31536000, immutable" : "no-store";
        context.Response.Headers["X-Content-Type-Options"] = "nosniff";
        context.Response.Headers["Referrer-Policy"] = "no-referrer";
        context.Response.Headers["X-Frame-Options"] = "SAMEORIGIN";
        return Results.File(asset.Bytes, asset.ContentType);
    }
}
