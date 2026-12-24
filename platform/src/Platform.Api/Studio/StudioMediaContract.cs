namespace TestingHosting.Platform.Studio;

/// <summary>Pure versioned media reference shape, not an access grant.</summary>
internal static class StudioMediaContract
{
    internal const int MaximumBlocks = 8;
    internal static bool AllowedType(string? type) => type is "application/pdf" or "image/png" or "image/jpeg";
    internal static bool Digest(string? value) => value is { Length: 64 } && value.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f');
    internal static bool FileId(string? value, out Guid fileId) =>
        Guid.TryParseExact(value, "D", out fileId) && fileId != Guid.Empty && value == fileId.ToString("D");
}
