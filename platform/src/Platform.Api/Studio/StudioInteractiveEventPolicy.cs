using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.InteractiveLessons;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.Studio;

// Native documents are inert. Only these explicitly registered control
// messages may use the existing journal. No answers, score or rubric values.
internal static class StudioInteractiveEventPolicy
{
    private const string ParameterPrefix = "studio:parameter:";
    private const string InkPrefix = "studio:ink:";
    internal static async Task<InteractiveMaterialValidatorRegistry.WritePolicy> ValidateAsync(Session session,
        string role, Guid member, string stream, Submission request, Guid workspace, InteractiveJournal journal, CancellationToken ct)
    {
        var binding = await journal.GetStudioBinding(workspace, session.Id, ct);
        if (binding is null || !StudioLiveSessionStore.Matches(session, binding) ||
            StudioDeliveryDocument.Read(binding.Document) is not { } doc)
            throw new HubException("ACCESS_DENIED");
        if (request.Kind=="ink" && request.Target.StartsWith(StudioAnnotationSurface.Prefix,StringComparison.Ordinal) &&
            (!journal.StudioAnnotationsEnabled(workspace) || binding.ScheduledLessonId is null))
            throw new HubException("INVALID_EVENT");
        ValidateDocument(doc, session.Mode, role, member, stream, request);
        return new(0, false);
    }

    internal static void ValidateDocument(JsonElement doc, string mode, string role, Guid member, string stream, Submission request)
    {
        var pages = doc.GetProperty("pages");
        if (request.Kind == "page" && request.Target == "studio:navigation")
        {
            if (role != "teacher" || stream != "shared" || request.Value.ValueKind != JsonValueKind.String ||
                !pages.EnumerateArray().Any(page => page.GetProperty("id").ValueEquals(request.Value.GetString()!)))
                throw new HubException("INVALID_EVENT");
            return;
        }
        if (request.Kind == "ink")
        {
            ValidateInk(pages, mode, role, member, stream, request);
            return;
        }
        if (request.Kind != "object" || !request.Target.StartsWith(ParameterPrefix, StringComparison.Ordinal) ||
            !(role == "teacher" && stream == "shared" || role == "student" &&
              (stream == "shared" && mode == "shared" || stream == "student/" + member.ToString("N"))) ||
            request.Value.ValueKind != JsonValueKind.Object || request.Value.EnumerateObject().Count() != 1 ||
            !request.Value.TryGetProperty("value", out var raw) || raw.ValueKind != JsonValueKind.Number ||
            !raw.TryGetDouble(out var value) || !double.IsFinite(value))
            throw new HubException("INVALID_EVENT");
        var id = request.Target[ParameterPrefix.Length..];
        foreach (var page in pages.EnumerateArray())
        foreach (var block in page.GetProperty("blocks").EnumerateArray())
        {
            if (!block.GetProperty("id").ValueEquals(id) || !block.GetProperty("type").ValueEquals("graph") ||
                !block.GetProperty("config").TryGetProperty("parameter", out var p)) continue;
            var min = p.GetProperty("min").GetDouble(); var max = p.GetProperty("max").GetDouble();
            var step = p.GetProperty("step").GetDouble(); var steps = (value - min) / step;
            // Same finite range and discrete grid as the pinned config.
            if (value >= min && value <= max && Math.Abs(steps - Math.Round(steps)) <= 1e-8) return;
            throw new HubException("INVALID_EVENT");
        }
        throw new HubException("INVALID_EVENT");
    }

    // One bounded snapshot per authenticated actor and drawing block. Empty
    // strokes removes only the author's own lines. The existing journal locks
    // revision/room/recipient scope, counts bytes and persists receipts.
    private static void ValidateInk(JsonElement pages, string mode, string role, Guid member, string stream, Submission request)
    {
        var annotation=request.Target.StartsWith(StudioAnnotationSurface.Prefix,StringComparison.Ordinal);
        if (member == Guid.Empty || !annotation && !request.Target.StartsWith(InkPrefix, StringComparison.Ordinal) ||
            !(role == "teacher" && stream == "shared" || role == "student" &&
              (stream == "shared" && mode == "shared" || stream == "student/" + member.ToString("N"))))
            throw new HubException("INVALID_EVENT");
        var target = request.Target[(annotation ? StudioAnnotationSurface.Prefix.Length : InkPrefix.Length)..];
        var separator = target.IndexOf(':');
        if (separator <= 0 || target[(separator+1)..] != member.ToString("N"))
            throw new HubException("INVALID_EVENT");
        var surface=target[..separator];
        if (annotation)
        {
            if (!StudioAnnotationSurface.Valid(pages,surface,out var dynamicScene) ||
                // A learner's adaptive-game node can reveal their private
                // answer path. Never expose their scene ordinal on shared ink.
                dynamicScene && role=="student" && stream=="shared")
                throw new HubException("INVALID_EVENT");
        }
        else if (!pages.EnumerateArray().SelectMany(p => p.GetProperty("blocks").EnumerateArray())
                .Any(b => b.GetProperty("id").ValueEquals(surface) && b.GetProperty("type").ValueEquals("drawing")))
            throw new HubException("INVALID_EVENT");
        var value = request.Value;
        if (value.ValueKind != JsonValueKind.Object || value.EnumerateObject().Count() != 1 ||
            !value.TryGetProperty("strokes", out var strokes) || strokes.ValueKind != JsonValueKind.Array ||
            strokes.GetArrayLength() > 32) throw new HubException("INVALID_EVENT");
        var total = 0;
        foreach (var stroke in strokes.EnumerateArray())
        {
            if (stroke.ValueKind != JsonValueKind.Array || stroke.GetArrayLength() is < 1 or > 128 ||
                (total += stroke.GetArrayLength()) > 1024) throw new HubException("INVALID_EVENT");
            foreach (var point in stroke.EnumerateArray())
            {
                if (point.ValueKind != JsonValueKind.Array || point.GetArrayLength() != 2 ||
                    !InkCoordinate(point[0],1000) || !InkCoordinate(point[1],600))
                    throw new HubException("INVALID_EVENT");
            }
        }
    }

    private static bool InkCoordinate(JsonElement value, int max) =>
        StudioDocument.TryNumericAnswer(value,out var n) && n >= 0 && n <= max && n == Math.Truncate(n);

    // Normalize accepted numeric values before JSONB storage. Input may use
    // legal exponential notation, but the canonical ink snapshot uses integers.
    internal static Submission Normalize(Submission request) => request.Kind switch
    {
        "object" => request with { Value = JsonSerializer.SerializeToElement(new { value = request.Value.GetProperty("value").GetDouble() }) },
        "ink" => request with { Value = JsonSerializer.SerializeToElement(new
        {
            strokes = request.Value.GetProperty("strokes").EnumerateArray().Select(stroke => stroke.EnumerateArray()
                .Select(p => new[] { (int)p[0].GetDouble(), (int)p[1].GetDouble() }).ToArray()).ToArray()
        }) },
        _ => request
    };
}
