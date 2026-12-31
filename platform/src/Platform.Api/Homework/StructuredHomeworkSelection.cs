using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Homework;

// Resolve these fields using the authenticated workspace's PracticeTasks and
// the exact PracticeTaskRevisions pin. Metadata supplied by a client is
// insufficient to validate a selection.
internal sealed record StructuredHomeworkSelectionPin(Guid Id, int Revision, string Exam, string Subject,
    string Provider, int Number, string? StimulusId, int? Position);

internal static class StructuredHomeworkSelection
{
    internal const int MaxTasks = 50;

    private static bool Supported(string exam, string subject) =>
        subject == PracticeMathBlueprint.Subject && exam is ("ОГЭ" or PracticeMathBlueprint.ProfileExam or
            "ЕГЭ (базовый уровень)" or PracticeMathBlueprint.ProfileCollectionExam or PracticeMathBlueprint.Profile2027Exam);

    private static bool Text(string? value) =>
        !string.IsNullOrWhiteSpace(value) && !value.Any(char.IsControl);

    private static ArgumentException Invalid() =>
        new("The structured homework selection is invalid or incomplete.");

    internal static void Validate(IReadOnlyList<StructuredHomeworkSelectionPin> pins)
    {
        if (pins is null || pins.Count is < 1 or > MaxTasks) throw Invalid();

        var track = pins[0];
        if (track is null || !Supported(track.Exam, track.Subject)) throw Invalid();
        var ids = new HashSet<Guid>();
        foreach (var pin in pins)
        {
            if (pin is null || pin.Id == Guid.Empty || pin.Revision <= 0 ||
                !ids.Add(pin.Id) || pin.Subject != track.Subject ||
                !Supported(pin.Exam,pin.Subject) || PracticeMathBlueprint.CanonicalExam(pin.Exam,pin.Subject)!=PracticeMathBlueprint.CanonicalExam(track.Exam,track.Subject) ||
                pin.Number is < 1 or > 1000 || !Text(pin.Provider))
                throw Invalid();
            if ((pin.StimulusId is null) != (pin.Position is null) ||
                pin.StimulusId is not null && (!Text(pin.StimulusId) || pin.Position <= 0))
                throw Invalid();
        }

        if (track.Exam != "ОГЭ") return;

        // A practical mathematics variant is one shared condition and its
        // five dependent tasks. Require contiguous, ordered complete groups,
        // never infer from a title or a source ID. Provider is part of the
        // stimulus identity: different providers may reuse a stimulus string.
        var usedGroups = new HashSet<(string Provider, string StimulusId)>();
        for (var i = 0; i < pins.Count; i++)
        {
            var first = pins[i];
            if (first.Number is < 1 or > 5) continue;
            if (first.Number != 1 || first.Position != 1 ||
                first.StimulusId is null || !usedGroups.Add((first.Provider, first.StimulusId)) ||
                pins.Count - i < 5)
                throw Invalid();

            for (var offset = 0; offset < 5; offset++)
            {
                var member = pins[i + offset];
                if (member.Number != offset + 1 || member.Position != offset + 1 ||
                    member.Provider != first.Provider || member.StimulusId != first.StimulusId)
                    throw Invalid();
            }
            i += 4;
        }
        foreach (var group in usedGroups)
            if (pins.Count(pin => pin.Provider == group.Provider && pin.StimulusId == group.StimulusId) != 5)
                throw Invalid();
    }
}
