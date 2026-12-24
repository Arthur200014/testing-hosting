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
    internal static async Task<InteractiveMaterialValidatorRegistry.WritePolicy> ValidateAsync(Session session,
        string role, Guid member, string stream, Submission request, Guid workspace, InteractiveJournal journal, CancellationToken ct)
    {
        var binding = await journal.GetStudioBinding(workspace, session.Id, ct);
        if (binding is null || !StudioLiveSessionStore.Matches(session, binding) ||
            StudioDeliveryDocument.Read(binding.Document) is not { } doc)
            throw new HubException("ACCESS_DENIED");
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

    // Prevent arbitrarily long decimal exponents accepted as floating-point
    // underflow from entering PostgreSQL numeric storage. The registry already
    // validates this shape and finite value against the selected graph grid.
    internal static Submission Normalize(Submission request) => request.Kind == "object"
        ? request with { Value = JsonSerializer.SerializeToElement(new { value = request.Value.GetProperty("value").GetDouble() }) }
        : request;
}
