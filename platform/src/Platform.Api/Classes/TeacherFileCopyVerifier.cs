using System.Security.Cryptography;

namespace TestingHosting.Platform.Classes;

internal enum TeacherFileCopyVerification
{
    Verified,
    InvalidSourceMetadata,
    SourceDeleted,
    SizeMismatch,
    Sha256Mismatch
}

// An inert copy check. Callers must supply authorized metadata and the exact candidate object
// version to be verified; success is not a storage switch or permission grant.
internal static class TeacherFileCopyVerifier
{
    private const int ReadBufferBytes = 16 * 1024;
    private const int DigestHexLength = 64;

    // Reads from the current stream position and never takes ownership of that stream.
    internal static async Task<TeacherFileCopyVerification> VerifyAsync(
        TeacherFileAsset asset, Stream candidate, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(asset);
        ArgumentNullException.ThrowIfNull(candidate);
        ct.ThrowIfCancellationRequested();

        if (asset.DeletedAt is not null) return TeacherFileCopyVerification.SourceDeleted;
        var length = asset.SizeBytes;
        var sourceDigest = asset.Sha256;
        if (asset.WorkspaceId == Guid.Empty || asset.Id == Guid.Empty ||
            length is < 1 or > TeacherFileService.MaxFileBytes || sourceDigest?.Length != DigestHexLength)
            return TeacherFileCopyVerification.InvalidSourceMetadata;

        byte[] expected;
        try { expected = Convert.FromHexString(sourceDigest); }
        catch (FormatException) { return TeacherFileCopyVerification.InvalidSourceMetadata; }

        using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        var buffer = new byte[ReadBufferBytes];
        var remaining = (int)length;
        while (true)
        {
            // One extra byte is enough to reject an oversized object; do not drain it.
            var requested = Math.Min(remaining + 1, buffer.Length);
            var received = await candidate.ReadAsync(buffer.AsMemory(0, requested), ct);
            ct.ThrowIfCancellationRequested();
            if (received == 0) break;
            if (received < 0 || received > requested)
                throw new IOException("The candidate stream returned an invalid read length.");
            if (received > remaining) return TeacherFileCopyVerification.SizeMismatch;
            sha.AppendData(buffer, 0, received);
            remaining -= received;
        }

        if (remaining != 0) return TeacherFileCopyVerification.SizeMismatch;
        return CryptographicOperations.FixedTimeEquals(sha.GetHashAndReset(), expected)
            ? TeacherFileCopyVerification.Verified
            : TeacherFileCopyVerification.Sha256Mismatch;
    }
}
