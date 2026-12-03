using System.Buffers.Binary;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.SignalR;

namespace TestingHosting.Platform.Boards;

// Port of files.mjs: bounded validation before any file is persisted.
internal static class SignalRLegacyFileValidation
{
    internal sealed record Validated(string Id, string Name, string MimeType, byte[] Data, string Sha256, int Width, int Height)
    {
        public int Size => Data.Length;
        public long Pixels => (long)Width * Height;
    }

    private static HubException Invalid() => new("INVALID_FILE");
    internal static Validated Validate(string? id, string? name, string? mimeType, byte[]? data)
    {
        if (id is not { Length: >= 1 and <= 128 } || !Regex.IsMatch(id, @"\A[A-Za-z0-9_-]+\z") ||
            string.IsNullOrWhiteSpace(name) || name.Length > 128 ||
            name.Any(c => c < 32 || c == 127 || c == '/' || c == '\\') ||
            data is not { Length: >= 1 and <= 2097152 }) throw Invalid();
        (int Width, int Height) dimensions;
        try
        {
            dimensions = mimeType switch
            {
                "image/png" => Png(data),
                "image/jpeg" => Jpeg(data),
                "application/pdf" when data.AsSpan().StartsWith("%PDF-"u8) &&
                    Encoding.Latin1.GetString(data.AsSpan(Math.Max(0, data.Length - 1024))).TrimEnd().EndsWith("%%EOF", StringComparison.Ordinal) => (0, 0),
                _ => throw Invalid()
            };
        }
        catch (InvalidDataException) { throw Invalid(); }
        catch (IOException) { throw Invalid(); }
        return new(id, name.Trim(), mimeType!, data,
            Convert.ToHexString(SHA256.HashData(data)).ToLowerInvariant(), dimensions.Width, dimensions.Height);
    }

    private static (int, int) Dimensions(uint w, uint h)
    {
        if (w is 0 or > 2048 || h is 0 or > 2048 || (ulong)w * h > 4194304) throw Invalid();
        return ((int)w, (int)h);
    }
    private static uint Crc(ReadOnlySpan<byte> bytes)
    {
        uint crc = 0xffffffff;
        foreach (var b in bytes)
        {
            crc ^= b;
            for (int i = 0; i < 8; i++) crc = (crc >> 1) ^ ((crc & 1) == 1 ? 0xedb88320u : 0);
        }
        return ~crc;
    }

    private static (int, int) Png(byte[] data)
    {
        if (data.Length < 57 || !data.AsSpan(0, 8).SequenceEqual(new byte[] { 137,80,78,71,13,10,26,10 })) throw Invalid();
        int offset = 8, w = 0, h = 0, channels = 0;
        bool indexed = false, palette = false, ended = false;
        using var compressed = new MemoryStream();
        while (offset < data.Length)
        {
            if (data.Length - offset < 12) throw Invalid();
            var size = BinaryPrimitives.ReadUInt32BigEndian(data.AsSpan(offset, 4));
            if (size > data.Length - offset - 12) throw Invalid();
            int n = (int)size, end = offset + 12 + n;
            var type = Encoding.ASCII.GetString(data, offset + 4, 4);
            var body = data.AsSpan(offset + 8, n);
            if (Crc(data.AsSpan(offset + 4, 4 + n)) != BinaryPrimitives.ReadUInt32BigEndian(data.AsSpan(offset + 8 + n, 4))) throw Invalid();
            if (offset == 8 && type != "IHDR") throw Invalid();
            switch (type)
            {
                case "IHDR":
                    if (w != 0 || n != 13 || body[8] != 8 || body[10] != 0 || body[11] != 0 || body[12] != 0) throw Invalid();
                    (w, h) = Dimensions(BinaryPrimitives.ReadUInt32BigEndian(body), BinaryPrimitives.ReadUInt32BigEndian(body[4..]));
                    channels = body[9] switch { 0 => 1, 2 => 3, 3 => 1, 4 => 2, 6 => 4, _ => throw Invalid() };
                    indexed = body[9] == 3;
                    break;
                case "IDAT":
                    compressed.Write(body);
                    break;
                case "PLTE":
                    if (n == 0 || n > 768 || n % 3 != 0) throw Invalid();
                    palette = true;
                    break;
                case "IEND":
                    if (n != 0 || end != data.Length) throw Invalid();
                    ended = true;
                    break;
                default:
                    if (char.IsUpper(type[0])) throw Invalid();
                    break;
            }
            offset = end;
        }
        if (w == 0 || !ended || compressed.Length == 0 || (indexed && !palette)) throw Invalid();
        compressed.Position = 0;
        using var inflated = new ZLibStream(compressed, CompressionMode.Decompress);
        // No unbounded decompression: at most one row in memory and exactly h rows.
        var row = new byte[w * channels + 1];
        for (int y = 0; y < h; y++)
        {
            inflated.ReadExactly(row);
            if (row[0] > 4) throw Invalid();
        }
        if (inflated.ReadByte() != -1) throw Invalid();
        return (w, h);
    }

    private static (int, int) Jpeg(byte[] data)
    {
        if (data.Length < 12 || data[0] != 255 || data[1] != 216 ||
            data[^2] != 255 || data[^1] != 217) throw Invalid();
        int p = 2;
        (int W, int H)? dimensions = null;
        while (p < data.Length - 2)
        {
            if (data[p++] != 255) throw Invalid();
            while (p < data.Length && data[p] == 255) p++;
            if (p >= data.Length) throw Invalid();
            int marker = data[p++];
            if (marker == 0xda) return dimensions ?? throw Invalid();
            if (p + 2 > data.Length) throw Invalid();
            int n = BinaryPrimitives.ReadUInt16BigEndian(data.AsSpan(p, 2));
            if (n < 2 || p + n > data.Length) throw Invalid();
            if (marker is 0xc0 or 0xc1 or 0xc2)
            {
                if (n < 8 || data[p + 2] != 8) throw Invalid();
                dimensions = Dimensions(BinaryPrimitives.ReadUInt16BigEndian(data.AsSpan(p + 5, 2)),
                    BinaryPrimitives.ReadUInt16BigEndian(data.AsSpan(p + 3, 2)));
            }
            p += n;
        }
        throw Invalid();
    }
}
