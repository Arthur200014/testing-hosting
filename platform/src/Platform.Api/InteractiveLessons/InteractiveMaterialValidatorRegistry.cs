using Microsoft.AspNetCore.SignalR;
using TestingHosting.Platform.Studio;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.InteractiveLessons;

// Material-specific write policy belongs to a versioned registry, not the
// transport hub. A new material/version must be registered before it can
// accept writes; generic wire validation remains in InteractiveProtocol.
internal static class InteractiveMaterialValidatorRegistry
{
    internal readonly record struct WritePolicy(int AttemptSlot, bool FormulaState);

    private sealed record Context(
        Session Session,
        string Role,
        Guid Member,
        string Stream,
        Submission Request,
        Guid Workspace,
        InteractiveJournal Journal,
        CancellationToken CancellationToken);

    private delegate Task<WritePolicy> Validator(Context context);

    private static readonly IReadOnlyDictionary<(string MaterialId, int Version), Validator> Validators =
        new Dictionary<(string MaterialId, int Version), Validator>
        {
            [("ege-task17-geometry-freehand-v2", 1)] = ValidateGeometry,
            [("ege-task17-planimetry-tasks-v1", 1)] = ValidateTasks,
            [("ege-task14-stereo-mini-v1", 1)] = ValidateStereo,
            [("ege-task17-planimetry-kitchen-v1", 1)] = ValidateKitchen,
            [(TrigTheoryEventPolicy.MaterialId, 1)] = ValidateTrigTheory,
            [(MudTrigEventPolicy.MaterialId, 1)] = ValidateMudTrig,
            [(LogTheoryEventPolicy.MaterialId, 1)] = ValidateLogTheory,
            [(AlgebraGuideEventPolicy.MaterialId, 1)] = ValidateAlgebraGuide,
            [(Probability5EventPolicy.MaterialId, 1)] = ValidateProbability5,
            [(MinecraftGuideEventPolicy.MaterialId, 1)] = ValidateMinecraftGuide,
            [(EquationsGuideEventPolicy.MaterialId, 1)] = ValidateEquationsGuide,
            [(Swamp7EventPolicy.MaterialId, 1)] = ValidateSwamp7,
            [(Derivative12EventPolicy.MaterialId, 1)] = ValidateDerivative12,
            [(Vector2EventPolicy.MaterialId, 1)] = ValidateVector2,
            [(Finance16EventPolicy.MaterialId, 1)] = ValidateFinance16,
            [(SpongeGuideEventPolicy.MaterialId, 1)] = ValidateSpongeGuide,
            [(Simpsons16EventPolicy.MaterialId, 1)] = ValidateSimpsons16
        };

    internal static Task<WritePolicy> ValidateAsync(
        Session session,
        string role,
        Guid member,
        string stream,
        Submission request,
        Guid workspace,
        InteractiveJournal journal,
        CancellationToken cancellationToken)
    {
        if (StudioLiveSessionStore.IsNamespace(session.MaterialId))
            return StudioInteractiveEventPolicy.ValidateAsync(session, role, member, stream, request, workspace, journal, cancellationToken);
        if (!Validators.TryGetValue((session.MaterialId, session.MaterialVersion), out var validator))
            throw new HubException("INVALID_EVENT");

        return validator(new Context(session, role, member, stream, request, workspace, journal, cancellationToken));
    }

    private static async Task<WritePolicy> ValidateTrigTheory(Context context)
    {
        var seat=0;
        if(context.Role=="student")
        {
            var roster=await context.Journal.ParticipantRoster(context.Workspace,context.Session.Id,context.CancellationToken);
            seat=Array.IndexOf(roster,context.Member)+1;
            if(roster.Length is <1 or >2 || seat is <1 or >2)throw new HubException("ACCESS_DENIED");
        }
        TrigTheoryEventPolicy.Validate(context.Session,context.Role,context.Member,context.Stream,seat,context.Request);
        return new WritePolicy(0,false);
    }

    private static async Task<WritePolicy> ValidateMudTrig(Context context)
    {
        var seat=0;
        if(context.Role=="student")
        {
            var roster=await context.Journal.ParticipantRoster(context.Workspace,context.Session.Id,context.CancellationToken);
            seat=Array.IndexOf(roster,context.Member)+1;
            if(roster.Length is <1 or >2 || seat is <1 or >2)throw new HubException("ACCESS_DENIED");
        }
        MudTrigEventPolicy.Validate(context.Session,context.Role,context.Member,context.Stream,seat,context.Request);
        return new WritePolicy(0,false);
    }

    private static async Task<WritePolicy> ValidateLogTheory(Context context)
    {
        var seat=0;
        if(context.Role=="student")
        {
            var roster=await context.Journal.ParticipantRoster(context.Workspace,context.Session.Id,context.CancellationToken);
            seat=Array.IndexOf(roster,context.Member)+1;
            if(roster.Length is <1 or >2 || seat is <1 or >2)throw new HubException("ACCESS_DENIED");
        }
        LogTheoryEventPolicy.Validate(context.Session,context.Role,context.Member,context.Stream,seat,context.Request);
        return new WritePolicy(0,false);
    }

    private static async Task<WritePolicy> ValidateAlgebraGuide(Context context)
    {
        var seat=0;
        if(context.Role=="student")
        {
            var roster=await context.Journal.ParticipantRoster(context.Workspace,context.Session.Id,context.CancellationToken);
            seat=Array.IndexOf(roster,context.Member)+1;
            if(roster.Length is <1 or >2 || seat is <1 or >2)throw new HubException("ACCESS_DENIED");
        }
        AlgebraGuideEventPolicy.Validate(context.Session,context.Role,context.Member,context.Stream,seat,context.Request);
        return new WritePolicy(0,false);
    }

    private static async Task<WritePolicy> ValidateProbability5(Context context)
    {
        var seat=0;
        if(context.Role=="student")
        {
            var roster=await context.Journal.ParticipantRoster(context.Workspace,context.Session.Id,context.CancellationToken);
            seat=Array.IndexOf(roster,context.Member)+1;
            if(roster.Length is <1 or >2 || seat is <1 or >2)throw new HubException("ACCESS_DENIED");
        }
        Probability5EventPolicy.Validate(context.Session,context.Role,context.Member,context.Stream,seat,context.Request);
        return new WritePolicy(0,false);
    }

    private static async Task<WritePolicy> ValidateMinecraftGuide(Context context)
    {
        var seat=0;
        if(context.Role=="student")
        {
            var roster=await context.Journal.ParticipantRoster(context.Workspace,context.Session.Id,context.CancellationToken);
            seat=Array.IndexOf(roster,context.Member)+1;
            if(roster.Length is <1 or >2 || seat is <1 or >2)throw new HubException("ACCESS_DENIED");
        }
        MinecraftGuideEventPolicy.Validate(context.Session,context.Role,context.Member,context.Stream,seat,context.Request);
        return new WritePolicy(0,false);
    }

    private static async Task<WritePolicy> ValidateEquationsGuide(Context context)
    {
        var seat=0;
        if(context.Role=="student")
        {
            var roster=await context.Journal.ParticipantRoster(context.Workspace,context.Session.Id,context.CancellationToken);
            seat=Array.IndexOf(roster,context.Member)+1;
            if(roster.Length is <1 or >2 || seat is <1 or >2)throw new HubException("ACCESS_DENIED");
        }
        EquationsGuideEventPolicy.Validate(context.Session,context.Role,context.Member,context.Stream,seat,context.Request);
        return new WritePolicy(0,false);
    }

    private static async Task<WritePolicy> ValidateSwamp7(Context context)
    {
        var seat=0;
        if(context.Role=="student")
        {
            var roster=await context.Journal.ParticipantRoster(context.Workspace,context.Session.Id,context.CancellationToken);
            seat=Array.IndexOf(roster,context.Member)+1;
            if(roster.Length is <1 or >2 || seat is <1 or >2)throw new HubException("ACCESS_DENIED");
        }
        Swamp7EventPolicy.Validate(context.Session,context.Role,context.Member,context.Stream,seat,context.Request);
        return new WritePolicy(0,false);
    }

    private static async Task<WritePolicy> ValidateDerivative12(Context context)
    {
        var seat=0;
        if(context.Role=="student")
        {
            var roster=await context.Journal.ParticipantRoster(context.Workspace,context.Session.Id,context.CancellationToken);
            seat=Array.IndexOf(roster,context.Member)+1;
            if(roster.Length is <1 or >2 || seat is <1 or >2)throw new HubException("ACCESS_DENIED");
        }
        Derivative12EventPolicy.Validate(context.Session,context.Role,context.Member,context.Stream,seat,context.Request);
        return new WritePolicy(0,false);
    }

    private static async Task<WritePolicy> ValidateVector2(Context context)
    {
        var seat=0;
        if(context.Role=="student")
        {
            var roster=await context.Journal.ParticipantRoster(context.Workspace,context.Session.Id,context.CancellationToken);
            seat=Array.IndexOf(roster,context.Member)+1;
            if(roster.Length is <1 or >2 || seat is <1 or >2)throw new HubException("ACCESS_DENIED");
        }
        Vector2EventPolicy.Validate(context.Session,context.Role,context.Member,context.Stream,seat,context.Request);
        return new WritePolicy(0,false);
    }

    private static async Task<WritePolicy> ValidateFinance16(Context context)
    {
        var seat=0;
        if(context.Role=="student")
        {
            var roster=await context.Journal.ParticipantRoster(context.Workspace,context.Session.Id,context.CancellationToken);
            seat=Array.IndexOf(roster,context.Member)+1;
            if(roster.Length is <1 or >2 || seat is <1 or >2)throw new HubException("ACCESS_DENIED");
        }
        Finance16EventPolicy.Validate(context.Session,context.Role,context.Member,context.Stream,seat,context.Request);
        return new WritePolicy(0,false);
    }

    private static async Task<WritePolicy> ValidateSimpsons16(Context context)
    {
        var seat=0;
        if(context.Role=="student")
        {
            var roster=await context.Journal.ParticipantRoster(context.Workspace,context.Session.Id,context.CancellationToken);
            seat=Array.IndexOf(roster,context.Member)+1;
            if(roster.Length is <1 or >2 || seat is <1 or >2)throw new HubException("ACCESS_DENIED");
        }
        Simpsons16EventPolicy.Validate(context.Session,context.Role,context.Member,context.Stream,seat,context.Request);
        return new WritePolicy(0,false);
    }

    private static async Task<WritePolicy> ValidateSpongeGuide(Context context)
    {
        // Establish the exact room roster even for teacher erasure targets.
        var roster=await context.Journal.ParticipantRoster(context.Workspace,context.Session.Id,context.CancellationToken);
        var seat=context.Role=="teacher"?0:Array.IndexOf(roster,context.Member)+1;
        if(roster.Length is <1 or >8 || context.Role=="student"&&(seat<1||seat>roster.Length))throw new HubException("ACCESS_DENIED");
        SpongeGuideEventPolicy.Validate(context.Session,context.Role,context.Member,context.Stream,seat,roster.Length,context.Request);
        return new WritePolicy(0,false);
    }

    private static Task<WritePolicy> ValidateGeometry(Context context)
    {
        ValidatePrivateSharedWrites(context);
        ValidatePublicGameShape(context);
        return ValidateAttemptAsync(context, attemptsAllowed: true, formulaState: false);
    }

    // The workbook only synchronizes the selected sheet and drawing strokes.
    // The teacher's solution window is never an event in any stream.
    private static Task<WritePolicy> ValidateTasks(Context context)
    {
        var request = context.Request;
        var page = request.Kind == "page" && request.Target == "planimetry:navigation" &&
            request.Value.ValueKind == System.Text.Json.JsonValueKind.String &&
            request.Value.GetString() is { } value && value.StartsWith("sheet:", StringComparison.Ordinal) &&
            int.TryParse(value.AsSpan(6), System.Globalization.NumberStyles.None,
                System.Globalization.CultureInfo.InvariantCulture, out var sheet) &&
            sheet is >= 1 and <= 157 && value == $"sheet:{sheet}";
        var stroke = request.Kind == "ink" && request.Target.StartsWith("stroke:", StringComparison.Ordinal) &&
            Guid.TryParseExact(request.Target.AsSpan(7), "D", out _);
        if (!page && !stroke)
            throw new HubException("INVALID_EVENT");

        return Task.FromResult(new WritePolicy(0, false));
    }

    private static Task<WritePolicy> ValidateStereo(Context context)
    {
        ValidatePrivateSharedWrites(context);
        ValidatePublicGameShape(context);
        return ValidateAttemptAsync(context, attemptsAllowed: false, formulaState: false);
    }

    private static Task<WritePolicy> ValidateKitchen(Context context)
    {
        ValidatePrivateSharedWrites(context);
        ValidatePublicGameShape(context);
        var target = context.Request.Target;
        var formulaState = target is "planimetry:game" or "planimetry:game-public";
        if (formulaState && (context.Request.Kind != "object" ||
            (target == "planimetry:game"
                ? context.Role != "student" || context.Session.Mode != "personal" ||
                    context.Stream != "student/" + context.Member.ToString("N")
                : context.Role != "teacher" || context.Session.Mode == "personal" || context.Stream != "shared")))
            throw new HubException("INVALID_EVENT");

        return ValidateAttemptAsync(context, attemptsAllowed: true, formulaState: formulaState);
    }

    private static void ValidatePrivateSharedWrites(Context context)
    {
        var request = context.Request;
        if (context.Role == "student" && context.Stream == "shared" && request.Kind == "object" &&
            (request.Target.StartsWith("stereo:work:", StringComparison.Ordinal) ||
             request.Target == "stereo:method" ||
             request.Target.StartsWith("planimetry:quiz:", StringComparison.Ordinal) ||
             request.Target.StartsWith("planimetry:selfcheck:", StringComparison.Ordinal) ||
             request.Target == "planimetry:game" ||
             request.Target == "planimetry:game-public" ||
             request.Target.StartsWith("planimetry:attempt:", StringComparison.Ordinal)))
            throw new HubException("ACCESS_DENIED");
    }

    private static void ValidatePublicGameShape(Context context)
    {
        var request = context.Request;
        if (context.Stream == "shared" && request.Target == "planimetry:game-public" &&
            (context.Role != "teacher" || request.Kind != "object" ||
             !request.Value.TryGetProperty("selected", out var selected) || selected.ValueKind != System.Text.Json.JsonValueKind.Null ||
             new[] { "attempted", "first", "mistakes" }.Any(key =>
                 !request.Value.TryGetProperty(key, out var array) ||
                 array.ValueKind != System.Text.Json.JsonValueKind.Array || array.GetArrayLength() != 0)))
            throw new HubException("INVALID_EVENT");
    }

    private static async Task<WritePolicy> ValidateAttemptAsync(Context context, bool attemptsAllowed, bool formulaState)
    {
        if (!context.Request.Target.StartsWith("planimetry:attempt:", StringComparison.Ordinal))
            return new WritePolicy(0, formulaState);

        if (!attemptsAllowed || context.Role != "student" || context.Session.Mode == "personal" ||
            context.Stream != "student/" + context.Member.ToString("N") || context.Request.Kind != "object")
            throw new HubException("INVALID_EVENT");

        var roster = await context.Journal.ParticipantRoster(
            context.Workspace, context.Session.Id, context.CancellationToken);
        var slot = Array.IndexOf(roster, context.Member) + 1;
        if (slot is < 1 or > 2)
            throw new HubException("ACCESS_DENIED");

        return new WritePolicy(slot, formulaState);
    }
}
