namespace TestingHosting.Platform.Classes;

// Not registered in the API: a trusted, isolated caller supplies the authorized legacy snapshot.
// The store must never overwrite an object and must dispose each response after the read callback.
internal interface IPrivateMaterialObjectStore
{
    Task<bool> CreateIfAbsentAsync(string key, Stream content, long length, CancellationToken ct);
    Task<TResult> ReadAsync<TResult>(string key,
        Func<Stream, CancellationToken, Task<TResult>> read, CancellationToken ct);
}

internal enum PrivateMaterialCopyPhase { Create, ReadBack }
internal enum PrivateMaterialCopyStatus { ScopeDenied, SourceRejected, DestinationRejected, Verified }
internal sealed record PrivateMaterialCopyReceipt(PrivateMaterialCopyStatus Status,
    string? ObjectKey = null, bool Created = false);

internal sealed class PrivateMaterialCopy(IPrivateMaterialObjectStore store)
{
    internal static string CandidateKey(Guid workspaceId, Guid fileId, string digest) =>
        $"candidates/v1/{workspaceId:N}/{fileId:N}/{digest.ToLowerInvariant()}";

    internal async Task<PrivateMaterialCopyReceipt> CopyAndVerifyAsync(Guid workspaceId,
        TeacherFileAsset asset, Stream source, CancellationToken ct = default,
        Action<PrivateMaterialCopyPhase>? observeProvider = null)
    {
        ArgumentNullException.ThrowIfNull(asset);
        ArgumentNullException.ThrowIfNull(source);
        ct.ThrowIfCancellationRequested();
        if (workspaceId == Guid.Empty || asset.WorkspaceId != workspaceId)
            return new(PrivateMaterialCopyStatus.ScopeDenied);

        // Take an independent snapshot before the first await. Reconcile this against the exact
        // live asset generation only in a future, independently authorized cutover.
        TeacherFileAsset snapshot = new()
        {
            Id = asset.Id, WorkspaceId = asset.WorkspaceId, SizeBytes = asset.SizeBytes,
            Sha256 = asset.Sha256, DeletedAt = asset.DeletedAt, ContentType = asset.ContentType,
            FileName = ""  // No user-controlled filename or title in candidate metadata.
        };
        if (snapshot.WorkspaceId != workspaceId ||
            snapshot.ContentType is not ("application/pdf" or "image/png" or "image/jpeg" or "text/plain"))
            return new(PrivateMaterialCopyStatus.SourceRejected);

        // The current legacy upload limit is 5 MiB. Verify first; no corrupt source bytes
        // can create a candidate. The original source remains open and untouched after reading.
        using var buffer = new MemoryStream(
            snapshot.SizeBytes is > 0 and <= TeacherFileService.MaxFileBytes ? (int)snapshot.SizeBytes : 0);
        if (await TeacherFileCopyVerifier.VerifyAndCaptureAsync(snapshot, source, buffer, ct)
            != TeacherFileCopyVerification.Verified)
            return new(PrivateMaterialCopyStatus.SourceRejected);

        var key = CandidateKey(workspaceId, snapshot.Id, snapshot.Sha256);
        buffer.Position = 0;
        ct.ThrowIfCancellationRequested();
        observeProvider?.Invoke(PrivateMaterialCopyPhase.Create);
        var created = await store.CreateIfAbsentAsync(key, buffer, snapshot.SizeBytes, ct);

        // After a lost response/retry the candidate can already exist. Never infer that its
        // contents match, even with a digest in the key: read back through the same private store.
        ct.ThrowIfCancellationRequested();
        observeProvider?.Invoke(PrivateMaterialCopyPhase.ReadBack);
        var status = await store.ReadAsync(key,
            (candidate, readCt) => TeacherFileCopyVerifier.VerifyAsync(snapshot, candidate, readCt), ct);
        ct.ThrowIfCancellationRequested();
        return status == TeacherFileCopyVerification.Verified
            ? new(PrivateMaterialCopyStatus.Verified, key, created)
            : new(PrivateMaterialCopyStatus.DestinationRejected);
    }
}
