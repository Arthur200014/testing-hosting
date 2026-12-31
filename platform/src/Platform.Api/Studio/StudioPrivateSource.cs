using System.Security.Cryptography;
using System.Text;

namespace TestingHosting.Platform.Studio;

internal sealed record StudioSourceChunk(int Index, string Text, int Score = 0);
internal sealed record StudioSourceIndex(Guid MaterialId, int Revision, string FileSha256, IReadOnlyList<StudioSourceChunk> Chunks);

// Deterministic, request-scoped lexical retrieval. This type has no persistence,
// provider, index service or model; the caller must authorize the file and verify
// the exact bytes before creating an index. Input is UTF-8 TXT, not PDF/DOCX/OCR.
internal static class StudioPrivateSource
{
    internal const int MaximumBytes = 64 * 1024;
    internal const int MaximumChunks = 80;
    private const int ChunkCharacters = 1200;
    internal const int MaxResultChunks = 20;

    // Native TeacherFileAsset stores uppercase hexadecimal SHA-256. Normalize
    // only trusted stored metadata; all public plan pins remain lowercase.
    internal static string? NormalizeStoredDigest(string value) => value.Length == 64 &&
        value.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f' or >= 'A' and <= 'F')
            ? value.ToLowerInvariant() : null;

    internal static StudioSourceIndex? Create(Guid materialId, int revision, byte[] bytes, string expectedDigest)
    {
        if (materialId == Guid.Empty || revision <= 0 || bytes.Length is < 1 or > MaximumBytes) return null;
        var digest = Convert.ToHexStringLower(SHA256.HashData(bytes));
        if (digest != NormalizeStoredDigest(expectedDigest)) return null;
        try
        {
            var text = new UTF8Encoding(false, true).GetString(bytes);
            if (text.Length > 0 && text[0] == '\uFEFF') text = text[1..];
            if (string.IsNullOrWhiteSpace(text)) return null;
            var chunks = new List<StudioSourceChunk>();
            int start = 0;
            while (start < text.Length)
            {
                int end = Math.Min(start + ChunkCharacters, text.Length);
                if (end < text.Length && char.IsHighSurrogate(text[end - 1])) end--;
                if (end < text.Length)
                {
                    var boundary = text.LastIndexOf('\n', end - 1, end - start);
                    if (boundary >= start + ChunkCharacters / 2) end = boundary + 1;
                }
                var chunk = text[start..end]; start = end;
                if (string.IsNullOrWhiteSpace(chunk)) continue;
                if (chunks.Count >= MaximumChunks || !StudioLessonDefinition.SafeTheory(chunk)) return null;
                chunks.Add(new(chunks.Count, chunk));
            }
            return chunks.Count == 0 ? null : new(materialId, revision, digest, chunks);
        }
        catch (Exception e) when (e is ArgumentException or InvalidOperationException) { return null; }
    }

    internal static HashSet<string> Tokens(string text)
    {
        var result = new HashSet<string>(StringComparer.Ordinal);
        var word = new StringBuilder();
        void Flush() { if (word.Length > 0) { result.Add(word.ToString()); word.Clear(); } }
        foreach (var rune in text.Normalize(NormalizationForm.FormC).ToLowerInvariant().EnumerateRunes())
            if (Rune.IsLetterOrDigit(rune)) word.Append(rune.ToString()); else Flush();
        Flush(); return result;
    }

    internal static IReadOnlyList<StudioSourceChunk> Search(StudioSourceIndex index, string query, int offset = 0)
    {
        if (query.Length > 200 || offset is < 0 or >= MaximumChunks) return [];
        var tokens = Tokens(query);
        if (tokens.Count == 0) return string.IsNullOrWhiteSpace(query)
            ? index.Chunks.Skip(offset).Take(MaxResultChunks).ToArray() : [];
        return index.Chunks.Select(chunk => chunk with { Score = Tokens(chunk.Text).Count(tokens.Contains) })
            .Where(x => x.Score > 0).OrderByDescending(x => x.Score).ThenBy(x => x.Index)
            .Skip(offset).Take(MaxResultChunks).ToArray();
    }
}
