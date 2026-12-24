using System.Buffers.Binary;
using System.Security.Cryptography;

namespace TestingHosting.Platform.Homework;

public enum HomeworkAttachmentWrite { Verified,Conflict,Unavailable }

// The adapter accepts only this exact server-generated reference. No file
// assets, library permissions, client URLs, arbitrary keys or public buckets.
public sealed record HomeworkAttachmentObject(Guid WorkspaceId,Guid AssignmentId,Guid Id,string FileName,
    string ContentType,int SizeBytes,string Sha256)
{
    public string ObjectKey => $"primary/v1/{WorkspaceId:N}/homework/{AssignmentId:N}/{Id:N}";
}
public interface IHomeworkAttachmentStore
{
    bool WritesTo(Guid workspace);
    Task<HomeworkAttachmentWrite> PutVerifiedAsync(HomeworkAttachmentObject reference,byte[] bytes,CancellationToken ct);
    Task<byte[]?> ReadVerifiedAsync(HomeworkAttachmentObject reference,CancellationToken ct);
}

public static class HomeworkAttachmentBinary
{
    public const int MaxBytes=5*1024*1024;
    private const int MaxDimension=8192;
    private const long MaxPixels=20_000_000;
    private static readonly byte[] PngSignature=[137,80,78,71,13,10,26,10];

    public static bool ValidName(string? name)
    {
        if(name is null||name.Length is <1 or >200||name!=name.Trim()||name is "." or "..")return false;
        foreach(var c in name)
            if(char.IsControl(c)||char.IsSurrogate(c)||c is '/' or '\\' or ':' or '<' or '>' or '"' or '|' or '?' or '*')return false;
        return true;
    }

    private static bool ValidDimensions(int width,int height) => width is >0 and <=MaxDimension&&height is >0 and <=MaxDimension&&
        (long)width*height<=MaxPixels;

    private static bool Png(ReadOnlySpan<byte> b) =>
        b.Length>=45&&b[..8].SequenceEqual(PngSignature)&&BinaryPrimitives.ReadInt32BigEndian(b[8..12])==13&&
        b[12..16].SequenceEqual("IHDR"u8)&&ValidDimensions(BinaryPrimitives.ReadInt32BigEndian(b[16..20]),
            BinaryPrimitives.ReadInt32BigEndian(b[20..24]))&&b[^8..^4].SequenceEqual("IEND"u8);

    private static bool Jpeg(ReadOnlySpan<byte> b)
    {
        if(b.Length<16||b[0]!=255||b[1]!=216||b[^2]!=255||b[^1]!=217)return false;
        int i=2;
        while(i<b.Length-1)
        {
            if(b[i++]!=255)return false;
            while(i<b.Length&&b[i]==255)i++;
            if(i>=b.Length)return false;
            byte marker=b[i++];
            if(marker is 0 or 216 or 217 or 218)return false;
            if(marker is 1 or >=208 and <=215)continue;
            if(i+2>b.Length)return false;
            int len=BinaryPrimitives.ReadUInt16BigEndian(b[i..(i+2)]);
            if(len<2||i+len>b.Length)return false;
            if(marker is 192 or 193 or 194 or 195 or 197 or 198 or 199 or 201 or 202 or 203 or 205 or 206 or 207)
                return len>=8&&ValidDimensions(BinaryPrimitives.ReadUInt16BigEndian(b[(i+5)..(i+7)]),
                    BinaryPrimitives.ReadUInt16BigEndian(b[(i+3)..(i+5)]));
            i+=len;
        }
        return false;
    }

    private static bool Pdf(ReadOnlySpan<byte> b) => b.Length>=16&&b[..5].SequenceEqual("%PDF-"u8)&&
        b[5] is (byte)'1' or (byte)'2'&&b[6]==(byte)'.'&&b[7] is >=(byte)'0' and <=(byte)'9'&&
        b[Math.Max(0,b.Length-1024)..].IndexOf("%%EOF"u8)>=0;

    // Exact extension + signature, with declared MIME as an additional
    // consistency check. This is format admission, not malware detection.
    public static string? ContentType(string? name,string? declared,ReadOnlySpan<byte> b)
    {
        if(!ValidName(name)||b.Length is <1 or >MaxBytes)return null;
        var type=Path.GetExtension(name!).ToLowerInvariant() switch
        { ".pdf" when Pdf(b)=>"application/pdf",".png" when Png(b)=>"image/png",
          ".jpg" or ".jpeg" when Jpeg(b)=>"image/jpeg",_=>null };
        return type is not null&&(string.IsNullOrEmpty(declared)||declared=="application/octet-stream"||declared==type)?type:null;
    }

    public static string Digest(ReadOnlySpan<byte> b)=>Convert.ToHexStringLower(SHA256.HashData(b));
    public static bool ValidDigest(string? hash)=>hash is {Length:64}&&hash.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f');
    public static bool Matches(HomeworkAttachmentObject reference,byte[] b)=>
        reference.SizeBytes==b.Length&&ValidDigest(reference.Sha256)&&Digest(b)==reference.Sha256&&
        ContentType(reference.FileName,reference.ContentType,b)==reference.ContentType;
}
