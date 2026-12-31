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
    internal static Task<TeacherFileCopyVerification> VerifyAsync(
        TeacherFileAsset asset, Stream candidate, CancellationToken ct = default) =>
        VerifyCoreAsync(asset, candidate, capture: null, ct);

    // Keep at most the allowed, already read bytes, never the extra byte used to test EOF.
    // The caller must not publish the captured bytes unless this returns Verified.
    internal static Task<TeacherFileCopyVerification> VerifyAndCaptureAsync(
        TeacherFileAsset asset, Stream candidate, Stream capture, CancellationToken ct) =>
        VerifyCoreAsync(asset, candidate, capture, ct);

    private static async Task<TeacherFileCopyVerification> VerifyCoreAsync(
        TeacherFileAsset asset, Stream candidate, Stream? capture, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(asset);
        ArgumentNullException.ThrowIfNull(candidate);
        ct.ThrowIfCancellationRequested();

        if (asset.DeletedAt is not null) return TeacherFileCopyVerification.SourceDeleted;
        if (asset.WorkspaceId == Guid.Empty || asset.Id == Guid.Empty)
            return TeacherFileCopyVerification.InvalidSourceMetadata;
        return await VerifyBytesAsync(asset.SizeBytes, asset.Sha256, candidate, capture, ct);
    }

    // Shared byte-only verifier for server-authorized references in distinct storage
    // namespaces. It does not interpret asset ownership or permit arbitrary keys.
    internal static Task<TeacherFileCopyVerification> VerifyBytesAsync(long length,
        string? sourceDigest, Stream candidate, Stream? capture, CancellationToken ct)=>
        VerifyBoundedAsync(length,sourceDigest,candidate,capture,TeacherFileService.MaxFileBytes,ct);
    internal static Task<TeacherFileCopyVerification> VerifySourcePdfBytesAsync(long length,string? sourceDigest,Stream candidate,CancellationToken ct)=>
        VerifyBoundedAsync(length,sourceDigest,candidate,null,TestingHosting.Platform.Practice.PracticeSourcePdfRef.MaxBytes,ct);
    private static async Task<TeacherFileCopyVerification> VerifyBoundedAsync(long length,
        string? sourceDigest, Stream candidate, Stream? capture,int cap,CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(candidate);
        ct.ThrowIfCancellationRequested();
        if (length<1||length>cap||sourceDigest?.Length!=DigestHexLength)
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
            if (capture is not null) await capture.WriteAsync(buffer.AsMemory(0, received), ct);
            remaining -= received;
        }

        if (remaining != 0) return TeacherFileCopyVerification.SizeMismatch;
        return CryptographicOperations.FixedTimeEquals(sha.GetHashAndReset(), expected)
            ? TeacherFileCopyVerification.Verified
            : TeacherFileCopyVerification.Sha256Mismatch;
    }
}
