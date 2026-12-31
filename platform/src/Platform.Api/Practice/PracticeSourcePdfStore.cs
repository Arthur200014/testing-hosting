namespace TestingHosting.Platform.Practice;

// A source is an immutable private original, never a learner-visible task asset.
// This separate bound does not change ordinary practice ZIP or material limits.
internal sealed record PracticeSourcePdfRef(Guid WorkspaceId,string Sha256,long SizeBytes)
{
    internal const int MaxBytes=16*1024*1024;
    internal bool IsValid=>WorkspaceId!=Guid.Empty&&PracticeAssetRef.ValidDigest(Sha256)&&SizeBytes is >0 and <=MaxBytes;
    internal string ObjectKey=>$"primary/v1/{WorkspaceId:N}/practice/source-pdf/{Sha256}";
}
internal interface IPracticeSourcePdfStore
{
    bool WritesTo(Guid workspace);
    Task<PracticeAssetWrite> PutVerifiedAsync(PracticeSourcePdfRef reference,Stream bytes,CancellationToken ct);
    Task<bool> ReadVerifiedAsync(PracticeSourcePdfRef reference,CancellationToken ct);
}
internal sealed class UnavailablePracticeSourcePdfStore:IPracticeSourcePdfStore
{
    public bool WritesTo(Guid workspace)=>false;
    public Task<PracticeAssetWrite> PutVerifiedAsync(PracticeSourcePdfRef reference,Stream bytes,CancellationToken ct)=>Task.FromResult(PracticeAssetWrite.Unavailable);
    public Task<bool> ReadVerifiedAsync(PracticeSourcePdfRef reference,CancellationToken ct)=>Task.FromResult(false);
}
