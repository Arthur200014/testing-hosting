using System.Security.Cryptography;

namespace TestingHosting.Platform.Practice;

// The private key is derived from the verified bytes, never input URLs or paths.
internal sealed record PracticeAssetRef(Guid WorkspaceId,string Id,string Sha256,string MediaType,int SizeBytes)
{
    internal const int MaxBytes=5*1024*1024;
    // Reuse the configured primary workspace prefix, with a disjoint content-addressed namespace.
    internal string ObjectKey => $"primary/v1/{WorkspaceId:N}/practice/{Id}";
    internal static bool ValidDigest(string? hash)=>hash is {Length:64} && hash.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f');
    internal bool IsValid=>WorkspaceId!=Guid.Empty&&ValidDigest(Id)&&Id==Sha256&&SizeBytes is >0 and <=MaxBytes&&
        MediaType is "image/png" or "image/jpeg";
    internal bool Matches(byte[] bytes)
    {
        if(!IsValid||bytes.Length!=SizeBytes)return false;
        // Never allow active SVG, HTML, external links or an arbitrary content type.
        var magic=MediaType=="image/png"?bytes.AsSpan().StartsWith(new byte[]{137,80,78,71,13,10,26,10}):
            bytes.Length>=4&&bytes[0]==255&&bytes[1]==216&&bytes[2]==255&&bytes[^2]==255&&bytes[^1]==217;
        return magic&&Convert.ToHexStringLower(SHA256.HashData(bytes))==Sha256;
    }
}
// Only bounded, allowlisted outcomes cross the practice import boundary.
internal enum PracticeAssetWrite
{
    Verified, Conflict, Unavailable, WriteAccessDenied, SignatureRejected,
    ReadAccessDenied, Timeout, Integrity, Other
}
internal interface IPracticeAssetStore
{
    bool WritesTo(Guid workspace);
    Task<PracticeAssetWrite> PutVerifiedAsync(PracticeAssetRef reference,byte[] bytes,CancellationToken ct);
    Task<byte[]?> ReadVerifiedAsync(PracticeAssetRef reference,CancellationToken ct);
}
internal sealed class UnavailablePracticeAssetStore:IPracticeAssetStore
{
    public bool WritesTo(Guid workspace)=>false;
    public Task<PracticeAssetWrite> PutVerifiedAsync(PracticeAssetRef reference,byte[] bytes,CancellationToken ct)=>
        Task.FromResult(PracticeAssetWrite.Unavailable);
    public Task<byte[]?> ReadVerifiedAsync(PracticeAssetRef reference,CancellationToken ct)=>Task.FromResult<byte[]?>(null);
}
