using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.SignalR;

namespace TestingHosting.Platform.InteractiveLessons;

internal static class InteractiveProtocol
{
    internal const int Version = 1;
    internal const int MaxRevision = 65536;
    internal const int MaxPayload = 16 * 1024;
    internal const int MaxStreamBytes = 16 * 1024 * 1024;
    internal sealed record Material(string Id, int Version, string Title, string Path, bool LaunchReady = false);
    internal static readonly Material[] Catalog =
    [
        new("ege-task17-geometry-freehand-v2", 1, "Планиметрия ЕГЭ №17", "EGA/17/picture.html", true),
        new("ege-task17-planimetry-tasks-v1", 1, "ЕГЭ №17 · Задачник по планиметрии", "EGA/17/tasks.html", true),
        new("ege-task14-stereo-mini-v1", 1, "Стереометрия ЕГЭ №14", "EGA/14/stereo-mini.html", true),
        new("ege-task17-planimetry-kitchen-v1", 1, "Формулы планиметрии ЕГЭ №17", "EGA/17/formula.html", true),
        new(TrigTheoryEventPolicy.MaterialId, 1, "Тригонометрическая окружность · теория", "EGA/6/триг-теория.html", true),
        new(MudTrigEventPolicy.MaterialId, 1, "Тригонометрия любых углов · теория", "EGA/7/привидение.html", true),
        new(LogTheoryEventPolicy.MaterialId, 1, "Болотная Академия · логарифмы", "EGA/7/лог-теория.html", true),
        new(AlgebraGuideEventPolicy.MaterialId, 1, "Алгебра Бикини Боттом · преобразования", "EGA/9/алгебра.html", true),
        new(Probability5EventPolicy.MaterialId, 1, "Вероятность ЕГЭ №5 · Миньоны", "EGA/5/gaid.html", true),
        new(MinecraftGuideEventPolicy.MaterialId, 1, "ЕГЭ №10 · текстовые задачи", "EGA/10/gaid.html", true),
        new(EquationsGuideEventPolicy.MaterialId, 1, "Тригонометрические уравнения · гид №13", "EGA/13/gaid.html", true),
        new(Swamp7EventPolicy.MaterialId, 1, "ЕГЭ №7 · Болотная академия", "EGA/7/gaid.html", true),
        new(Derivative12EventPolicy.MaterialId, 1, "ЕГЭ №12 · Производная", "EGA/12/gaid.html", true),
        new(Vector2EventPolicy.MaterialId, 1, "ЕГЭ №2 · Векторы, рабочие листы", "EGA/2/prototip.html", true),
        new(Finance16EventPolicy.MaterialId, 1, "ЕГЭ №16 · Финансовые задачи, рабочие листы", "EGA/16/prot.html", true),
        new(SpongeGuideEventPolicy.MaterialId, 1, "ЕГЭ №9 · Полный гайд", "EGA/9/gaid.html", true),
        new(Simpsons16EventPolicy.MaterialId, 1, "ЕГЭ №16 · Финансовый гайд", "EGA/16/gaid.html", true)
    ];
    internal sealed record Session(Guid Id, string MaterialId, int MaterialVersion, string Mode, string ClassKind, Guid ClassId, int ParticipantCount = 0, int ParticipantSlot = 0);
    internal sealed record CreateRequest(Guid RequestId, string MaterialId, int MaterialVersion, string Mode, string ClassKind, Guid ClassId, Guid[]? ParticipantIds = null);
    internal sealed record Submission(int ProtocolVersion, Guid OperationId, int BaseRevision, string Stream, string Kind, string Target, JsonElement Value);
    internal sealed record Ack(Guid OperationId, int Revision);
    internal sealed record Frame(Guid OperationId, int Revision, Guid Actor, string Kind, string Target, JsonElement Value);
    internal sealed record Page(int Head, int Next, bool More, Frame[] Events);
    internal sealed record Checkpoint(int Revision, Frame[] Events);

    internal static bool Valid(CreateRequest? request) => request is not null &&
        request.RequestId != Guid.Empty && request.ClassId != Guid.Empty &&
        (request.ParticipantIds is null || request.ParticipantIds.Length is >= 1 and <= 100 &&
            request.ParticipantIds.All(x=>x!=Guid.Empty) && request.ParticipantIds.Distinct().Count()==request.ParticipantIds.Length) &&
        request.ClassKind is "individual" or "group" &&
        request.Mode is "teacher-led" or "shared" or "personal" &&
        Catalog.Any(x => x.Id == request.MaterialId && x.Version == request.MaterialVersion);

    // Streams are resolved by the server, never trusted as storage paths.
    // Teacher inspection of a student's private stream is read-only.
    internal static string ResolveStream(string role, Guid member, string mode, string? stream, bool writing, string? kind = null)
    {
        if (role is not ("teacher" or "student") || member == Guid.Empty)
            throw new HubException("ACCESS_DENIED");
        if (stream == "shared")
        {
            if (role == "student" && mode == "personal") throw new HubException("ACCESS_DENIED");
            if (writing && (kind is "answer" or "hint" or "progress" ||
                role == "student" && (mode != "shared" || kind is "page" or "reveal")))
                throw new HubException("ACCESS_DENIED");
            return "shared";
        }
        if (stream == "teacher" && role == "teacher")
            return "teacher";
        if (stream == "personal" && role == "student")
        {
            if (writing && kind is "hint" or "reveal") throw new HubException("ACCESS_DENIED");
            return "student/" + member.ToString("N");
        }
        if (!writing && role == "teacher" && stream is not null && stream.StartsWith("student/", StringComparison.Ordinal) &&
            Guid.TryParseExact(stream[8..], "N", out var student) && student != Guid.Empty)
            return "student/" + student.ToString("N");
        throw new HubException("ACCESS_DENIED");
    }

    private static bool SafeTree(JsonElement value, int depth = 0)
    {
        if (depth > 8) return false;
        return value.ValueKind switch
        {
            JsonValueKind.Object => value.EnumerateObject().Count() <= 128 &&
                value.EnumerateObject().All(p => p.Name.Length <= 128 &&
                    p.Name is not ("__proto__" or "prototype" or "constructor") && SafeTree(p.Value, depth+1)),
            JsonValueKind.Array => value.GetArrayLength() <= 2048 && value.EnumerateArray().All(x => SafeTree(x,depth+1)),
            JsonValueKind.Number => value.TryGetDouble(out var number) && double.IsFinite(number),
            JsonValueKind.String => value.GetString()!.Length <= 4096,
            JsonValueKind.True or JsonValueKind.False or JsonValueKind.Null => true,
            _ => false
        };
    }

    internal static int Validate(Submission? request)
    {
        if (request is null || request.ProtocolVersion != Version || request.OperationId == Guid.Empty ||
            request.BaseRevision is < 0 or > MaxRevision ||
            request.Target is null || !Regex.IsMatch(request.Target, @"\A[A-Za-z0-9_:.\-]{1,128}\z") ||
            request.Value.ValueKind == JsonValueKind.Undefined)
            throw new HubException("INVALID_EVENT");
        var size = Encoding.UTF8.GetByteCount(request.Value.GetRawText());
        if (size > MaxPayload || !SafeTree(request.Value)) throw new HubException("INVALID_EVENT");
        var value = request.Value;
        var valid = request.Kind switch
        {
            "page" => value.ValueKind == JsonValueKind.String && Regex.IsMatch(value.GetString()!, @"\A[A-Za-z0-9_:.\-]{1,128}\z"),
            "reveal" => value.ValueKind is JsonValueKind.True or JsonValueKind.False,
            "camera" => value.ValueKind == JsonValueKind.Object && value.TryGetProperty("angle",out var a) &&
                a.ValueKind == JsonValueKind.Number && value.TryGetProperty("tilt",out var t) && t.ValueKind == JsonValueKind.Number,
            "object" or "ink" => value.ValueKind == JsonValueKind.Object,
            "answer" => value.ValueKind is JsonValueKind.String or JsonValueKind.Number or JsonValueKind.True or JsonValueKind.False or JsonValueKind.Array,
            "hint" => value.ValueKind == JsonValueKind.String,
            "progress" => value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out var p) && p >= 0 && p <= 100,
            _ => false
        };
        if (!valid) throw new HubException("INVALID_EVENT");
        return size + 256; // include conservative envelope overhead in quota
    }
}
