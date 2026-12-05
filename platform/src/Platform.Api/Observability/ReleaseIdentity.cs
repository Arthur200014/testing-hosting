using System.Text.Json;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Observability;

// Read once from the immutable image artifact, never a request, configuration
// variable or runtime-mounted Git checkout. An absent SHA is explicitly unknown.
public sealed record ReleaseIdentity(string? Commit, string SourceId)
{
    public static ReleaseIdentity? Load(string path)
    {
        try
        {
            using var stream=File.OpenRead(path);
            if(stream.Length>4096)return null;
            using var json=JsonDocument.Parse(stream);
            var root=json.RootElement;
            if(root.GetProperty("schema").GetInt32()!=1)return null;
            var sha=root.GetProperty("commit").GetString();
            var source=root.GetProperty("sourceId").GetString();
            if(source is null||!Regex.IsMatch(source,@"\A[0-9a-f]{64}\z"))return null;
            if(sha is not (null or "")&&!Regex.IsMatch(sha,@"\A[0-9a-f]{40}\z"))return null;
            return new(string.IsNullOrEmpty(sha)?null:sha,source);
        }
        catch(Exception ex) when(ex is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException or KeyNotFoundException or FormatException)
        {return null;}
    }
}
