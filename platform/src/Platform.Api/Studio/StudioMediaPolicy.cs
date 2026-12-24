using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using TestingHosting.Platform.Classes;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Studio;

// Files stay in the existing library, with its normal authorization and private
// S3/legacy reader. A published block pins metadata, not a new storage grant.
internal sealed record StudioMediaPin(Guid FileId, string Sha256, string ContentType);
internal sealed record StudioMediaReference(Guid FileId, string Sha256, string ContentType, string Label, long SizeBytes);
internal static class StudioMediaPolicy
{
    internal const int MaximumBlocks = 8;
    internal static bool AllowedType(string? type) => type is "application/pdf" or "image/png" or "image/jpeg";
    internal static bool Digest(string? value) => value is { Length: 64 } && value.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f');

    private static bool TryPin(JsonElement block, out StudioMediaPin? pin)
    {
        pin = null;
        if (!block.TryGetProperty("config", out var config) || config.ValueKind != JsonValueKind.Object ||
            !config.TryGetProperty("fileId", out var id) || id.ValueKind != JsonValueKind.String ||
            !Guid.TryParseExact(id.GetString(), "D", out var fileId) || fileId == Guid.Empty || id.GetString() != fileId.ToString("D") ||
            !config.TryGetProperty("sha256", out var hash) || hash.ValueKind != JsonValueKind.String || !Digest(hash.GetString()) ||
            !config.TryGetProperty("contentType", out var mime) || mime.ValueKind != JsonValueKind.String || !AllowedType(mime.GetString()))
            return false;
        pin = new(fileId, hash.GetString()!, mime.GetString()!);
        return true;
    }

    private static IEnumerable<JsonElement> Blocks(JsonElement document) =>
        document.GetProperty("pages").EnumerateArray().SelectMany(p => p.GetProperty("blocks").EnumerateArray())
            .Where(b => b.GetProperty("type").ValueEquals("media"));

    // Call only after the registry validated the document. Bound the total independently
    // of the UI; same ID with two different metadata pins will fail at preflight.
    internal static bool TryPins(JsonElement validated, out StudioMediaPin[] pins)
    {
        pins = [];
        var media = Blocks(validated).Take(MaximumBlocks + 1).ToArray();
        if (media.Length > MaximumBlocks) return false;
        var result = new HashSet<StudioMediaPin>();
        foreach (var b in media)
        {
            if (!TryPin(b, out var pin) || pin is null) return false;
            result.Add(pin);
        }
        pins = result.ToArray();
        return true;
    }

    internal static StudioMediaPin? Find(JsonElement validated, string blockId)
    {
        if (blockId is not { Length: >= 1 and <= 64 }) return null;
        var block = Blocks(validated).SingleOrDefault(b => b.GetProperty("id").ValueEquals(blockId));
        return block.ValueKind != JsonValueKind.Undefined && TryPin(block, out var pin) ? pin : null;
    }

    private static IQueryable<TeacherMaterial> CurrentFiles(ClaimsPrincipal p, PlatformDbContext db)
        => new TeacherEducationalScope(p, db).Materials().Where(m => m.FileAssetId != null &&
            m.FileAsset!.DeletedAt == null && (m.FileAsset.ContentType == "application/pdf" ||
            m.FileAsset.ContentType == "image/png" || m.FileAsset.ContentType == "image/jpeg"));

    // Use the strict educational material scope for new Studio functionality in ALL
    // workspaces, including older workspaces not opted into the limited-role pilot.
    internal static async Task<StudioMediaReference?> Reference(ClaimsPrincipal p, PlatformDbContext db, Guid id, CancellationToken ct)
    {
        if (id == Guid.Empty) return null;
        var row = await CurrentFiles(p, db).Where(m => m.FileAssetId == id)
            .Select(m => new StudioMediaReference(id, m.FileAsset!.Sha256, m.FileAsset.ContentType, m.Title, m.FileAsset.SizeBytes))
            .SingleOrDefaultAsync(ct);
        if (row is null || row.SizeBytes is < 1 or > TeacherFileService.MaxFileBytes ||
            !Digest(row.Sha256.ToLowerInvariant())) return null;
        return row with { Sha256 = row.Sha256.ToLowerInvariant() };
    }

    internal static async Task<bool> TeacherAllowed(ClaimsPrincipal p, PlatformDbContext db,
        Guid workspace, JsonElement validated, CancellationToken ct)
    {
        if (!TryPins(validated, out var pins)) return false;
        if (pins.Length == 0) return true;
        // Same lock as file uploads, attachments, unlink and deletion. This method
        // is called within the existing authenticated Studio write transaction.
        await TeacherMaterialManagement.LockAsync(db, workspace, ct);
        var ids = pins.Select(pin => pin.FileId).Distinct().ToArray();
        var rows = await CurrentFiles(p, db).Where(m => m.WorkspaceId == workspace && ids.Contains(m.FileAssetId!.Value))
            .Select(m => new { FileId = m.FileAssetId!.Value, m.FileAsset!.Sha256, m.FileAsset.ContentType, m.FileAsset.SizeBytes })
            .ToListAsync(ct);
        return pins.All(pin => rows.Any(row => row.FileId == pin.FileId && row.ContentType == pin.ContentType &&
            row.SizeBytes is >= 1 and <= TeacherFileService.MaxFileBytes &&
            string.Equals(row.Sha256, pin.Sha256, StringComparison.OrdinalIgnoreCase)));
    }

    // Intentionally require the existing class attachment for every media pin.
    // This narrower prerequisite avoids fabricating a new student permission or
    // duplicating the full class/topic/lesson ACL in the realtime SQL writer.
    // Both personal and live callers hold current identity/roster/class locks.
    internal static async Task<bool> AttachedToClass(NpgsqlConnection connection, NpgsqlTransaction tx,
        Guid workspace, string classKind, Guid classId, JsonElement validated, CancellationToken ct)
    {
        if (!TryPins(validated, out var pins)) return false;
        if (pins.Length == 0) return true;
        await using (var guard = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended(@key, 0))", connection, tx))
        {
            guard.Parameters.AddWithValue("key", "file-workspace:" + workspace.ToString("N"));
            await guard.ExecuteNonQueryAsync(ct);
        }
        await using var q = new NpgsqlCommand("""
            SELECT NOT EXISTS (
              SELECT 1 FROM unnest(@ids::uuid[],@hashes::text[],@mimes::text[]) x(id,digest,mime)
              WHERE NOT EXISTS (
                SELECT 1 FROM platform."TeacherFileAssets" f JOIN platform."TeacherMaterials" m
                  ON m."WorkspaceId"=f."WorkspaceId" AND m."FileAssetId"=f."Id" AND m."DeletedAt" IS NULL
                JOIN platform."TeacherClassMaterialLinks" l ON l."WorkspaceId"=m."WorkspaceId" AND l."MaterialId"=m."Id"
                WHERE f."WorkspaceId"=@workspace AND f."Id"=x.id AND f."DeletedAt" IS NULL
                  AND lower(f."Sha256")=x.digest AND f."ContentType"=x.mime
                  AND f."SizeBytes" BETWEEN 1 AND 5242880
                  AND ((@kind='individual' AND l."IndividualClassId"=@class AND l."GroupClassId" IS NULL) OR
                       (@kind='group' AND l."GroupClassId"=@class AND l."IndividualClassId" IS NULL))))
            """, connection, tx);
        q.Parameters.AddWithValue("workspace", workspace);
        q.Parameters.AddWithValue("kind", classKind);
        q.Parameters.AddWithValue("class", classId);
        q.Parameters.AddWithValue("ids", pins.Select(x => x.FileId).ToArray());
        q.Parameters.AddWithValue("hashes", pins.Select(x => x.Sha256).ToArray());
        q.Parameters.AddWithValue("mimes", pins.Select(x => x.ContentType).ToArray());
        return (bool)(await q.ExecuteScalarAsync(ct))!;
    }

    internal static bool Matches(StudioMediaPin pin, FileDownload file) =>
        file.Bytes.Length is >= 1 and <= TeacherFileService.MaxFileBytes && file.ContentType == pin.ContentType &&
        string.Equals(Convert.ToHexString(SHA256.HashData(file.Bytes)), pin.Sha256, StringComparison.OrdinalIgnoreCase);
}
