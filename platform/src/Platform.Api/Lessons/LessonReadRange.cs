using System.Globalization;
using Microsoft.Extensions.Primitives;

namespace TestingHosting.Platform.Lessons;

// Half-open interval on absolute instants, never machine-local dates.
internal static class LessonReadRange
{
    internal static bool TryParse(StringValues from, StringValues to, out DateTimeOffset start, out DateTimeOffset end)
    {
        start = default; end = default;
        if (from.Count != 1 || to.Count != 1 || !Instant(from[0], out start) || !Instant(to[0], out end))
            return false;
        start = start.ToUniversalTime();
        end = end.ToUniversalTime();
        return end > start && end - start <= TimeSpan.FromDays(93);
    }

    private static bool Instant(string? value, out DateTimeOffset instant)
    {
        instant = default;
        if (value is null || value.Length is < 20 or > 35 || value[10] != 'T') return false;
        var suffix = value[^6..];
        var offset = (suffix[0] is '+' or '-') && suffix[3] == ':';
        if (!offset && !value.EndsWith('Z')) return false;
        return DateTimeOffset.TryParseExact(value,
            ["yyyy-MM-dd'T'HH:mm:ssK", "yyyy-MM-dd'T'HH:mm:ss.FFFFFFFK"],
            CultureInfo.InvariantCulture, DateTimeStyles.None, out instant);
    }
}
