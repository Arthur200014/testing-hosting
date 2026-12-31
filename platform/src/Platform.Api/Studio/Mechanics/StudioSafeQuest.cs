using System.Collections.Immutable;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Studio.Mechanics;

// Author/server-only definitions. The exact immutable task revision is part
// of every primary and remedial question; clients cannot choose the rubric.
internal sealed record SafeQuestOption(string Id, string Label);
internal sealed record SafeQuestTask(PracticeTaskPin? Pin, string Prompt, string Kind,
    SafeQuestOption[]? Options = null, double? CorrectNumber = null, double? Tolerance = null, string? CorrectChoice = null, string? AuthoredId = null);
internal sealed record SafeQuestLock(string Id,string Label,SafeQuestTask Primary,SafeQuestTask Remedial,string Fragment);
internal sealed record SafeQuestDefinition(string Label,SafeQuestLock[] Locks);
internal sealed record SafeQuestCommand([property:JsonRequired] Guid OperationId,[property:JsonRequired] string Kind,string? LockId=null,[property:JsonRequired] string? Answer=null,string? Challenge=null);
// Do not serialize the private definition. This projected view exposes only
// the current task for each lock and the fragment if already earned.
internal sealed record SafeQuestQuestion(string Challenge,string Prompt,string Kind,SafeQuestOption[]? Options);
internal sealed record SafeQuestPocket(string Id,string Label,string Phase,SafeQuestQuestion? Question,string? Fragment,int Errors);
internal sealed record SafeQuestState(string Label,SafeQuestPocket[] Pockets,bool Ready,bool Opened,int Steps,string? LastResult);

internal sealed partial class StudioSafeQuest
{
    internal const int MaximumMoves=80;
    private const int MinimumLocks=3, MaximumLocks=6;
    private readonly string label;
    private readonly ImmutableArray<SealedLock> locks;
    private sealed record SealedTask(PracticeTaskPin? Pin,string? AuthoredId,string Prompt,string Kind,ImmutableArray<SafeQuestOption> Options,
        double? CorrectNumber,double? Tolerance,string? CorrectChoice);
    private sealed record SealedLock(string Id,string Label,SealedTask Primary,SealedTask Remedial,string Fragment);
    private StudioSafeQuest(string label,ImmutableArray<SealedLock> locks) {this.label=label;this.locks=locks;}

    // Seal a copy, not a mutable array held by the authoring caller. A future
    // DB adapter must resolve and verify every pin against its authoritative
    // bank revision, then construct the trusted authored definition. This
    // intentionally does not query production or claim a bank import.
    internal static StudioSafeQuest? Seal(SafeQuestDefinition? definition)
    {
        if(definition is null || !Text(definition.Label,140) || definition.Locks is not {Length: >=MinimumLocks and <=MaximumLocks}) return null;
        var ids=new HashSet<string>(StringComparer.Ordinal);var pins=new HashSet<Guid>();var authored=new HashSet<string>(StringComparer.Ordinal);
        var result=ImmutableArray.CreateBuilder<SealedLock>();
        foreach(var item in definition.Locks)
        {
            if(item is null || !Id(item.Id) || !ids.Add(item.Id) || !Text(item.Label,100) ||
               item.Fragment is not {Length:1} || item.Fragment[0] is <'0' or >'9' ||
               SealTask(item.Primary,pins,authored) is not {} primary || SealTask(item.Remedial,pins,authored) is not {} remedial ||
               primary.Prompt.Trim()==remedial.Prompt.Trim())return null;
            result.Add(new(item.Id,item.Label,primary,remedial,item.Fragment));
        }
        return new(definition.Label,result.ToImmutable());
    }

    private static SealedTask? SealTask(SafeQuestTask? task,HashSet<Guid> pins,HashSet<string> authored)
    {
        if(task is null || !Text(task.Prompt,1000))return null;
        // Authored tasks are sealed by Studio's own immutable publication,
        // never pretended to be imported bank pins. The alternative Practice
        // reference is accepted only in the trusted server domain adapter.
        if(task.Pin is {} pin){if(task.AuthoredId is not null||pin.Id==Guid.Empty||pin.Revision<=0||!pins.Add(pin.Id))return null;}
        else if(!Id(task.AuthoredId)||!authored.Add(task.AuthoredId!))return null;
        if(task.Kind=="numeric")
        {
            if(task.Options is not null || task.CorrectChoice is not null || task.CorrectNumber is not {} number || task.Tolerance is not {} tolerance ||
                !Finite(number,-1e9,1e9) || !Finite(tolerance,0,1e9))return null;
            return new(task.Pin,task.AuthoredId,task.Prompt,task.Kind,[],number,tolerance,null);
        }
        if(task.Kind!="choice" || task.CorrectNumber is not null || task.Tolerance is not null || !Id(task.CorrectChoice) || task.Options is not {Length:>=2 and <=6})return null;
        var ids=new HashSet<string>(StringComparer.Ordinal);var labels=new HashSet<string>(StringComparer.Ordinal);
        foreach(var option in task.Options)
            if(option is null || !Id(option.Id)||!ids.Add(option.Id)||!Text(option.Label,200)||!labels.Add(option.Label.Trim()))return null;
        if(!ids.Contains(task.CorrectChoice!))return null;
        return new(task.Pin,task.AuthoredId,task.Prompt,task.Kind,task.Options.ToImmutableArray(),null,null,task.CorrectChoice);
    }

    // All lock sections are independent. The chosen order is the student's.
    // Wrong primary answer locks ONLY its own pocket until a different,
    // server-scored remedial question is solved. Remediation never earns a clue.
    internal SafeQuestState? Replay(IReadOnlyList<SafeQuestCommand?>? history)
    {
        if(history is null || history.Count>MaximumMoves)return null;
        var phases=new string[locks.Length];Array.Fill(phases,"primary");
        var errors=new int[locks.Length];var opened=false;string? last=null;
        var seen=new Dictionary<Guid,SafeQuestCommand>();
        foreach(var command in history)
        {
            if(command is null || command.OperationId==Guid.Empty)return null;
            if(seen.TryGetValue(command.OperationId,out var prior)){if(command!=prior)return null;continue;}
            if(opened)return null;
            if(command.Kind=="open")
            {
                if(command.LockId is not null || command.Challenge is not null || command.Answer is not { } code || code.Length!=locks.Length || code.Any(c=>c is <'0' or >'9') || phases.Any(p=>p!="earned"))return null;
                opened=code==string.Concat(locks.Select(l=>l.Fragment));last=opened?"opened":"wrong_code";
            }
            else if(command.Kind=="answer")
            {
                if(!Id(command.LockId)||command.Answer is not {Length:>0 and <=64} answer)return null;
                var index=-1;for(var i=0;i<locks.Length;i++)if(locks[i].Id==command.LockId){index=i;break;}
                if(index<0||phases[index]=="earned")return null;
                var item=locks[index];var isPrimary=phases[index]=="primary";
                var target=isPrimary?item.Primary:item.Remedial;
                if(command.Challenge!=Challenge(item.Id,phases[index]))return null;
                var correct=Matches(target,answer);
                if(correct is null)return null;
                if(correct.Value)
                {
                    phases[index]=isPrimary?"earned":"primary";
                    last=isPrimary?"clue_earned":"remedial_solved";
                }
                else
                {
                    phases[index]="remedial";errors[index]++;last=isPrimary?"remedial_required":"remedial_retry";
                }
            }
            else return null;
            seen.Add(command.OperationId,command);
        }
        return new(label,locks.Select((item,index)=>new SafeQuestPocket(item.Id,item.Label,phases[index],
            phases[index]=="earned"?null:PublicQuestion(item.Id,phases[index],phases[index]=="primary"?item.Primary:item.Remedial),
            phases[index]=="earned"?item.Fragment:null,errors[index])).ToArray(),phases.All(p=>p=="earned"),opened,seen.Count,last);
    }
    // Do not leak bank IDs: student Practice currently permits ordinary study
    // solution reads. A later adapter must also enforce a suitable reveal fence.
    private static string Challenge(string lockId,string phase)=>lockId+":"+phase;
    private static SafeQuestQuestion PublicQuestion(string lockId,string phase,SealedTask task)=>new(Challenge(lockId,phase),task.Prompt,task.Kind,task.Kind=="choice"?task.Options.ToArray():null);
    private static bool? Matches(SealedTask task,string answer)
    {
        if(task.Kind=="choice")return task.Options.Any(o=>o.Id==answer)?task.CorrectChoice==answer:null;
        var normalized=answer.Trim().Replace(',','.');
        if(!NumericInput().IsMatch(normalized)||!double.TryParse(normalized,NumberStyles.AllowLeadingSign|NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out var number)||
            !Finite(number,-1e9,1e9)||number==0&&normalized.Any(c=>c is>='1' and<='9'))return null;
        return StudioDocument.MatchesNumericRubric(number,JsonSerializer.SerializeToElement(new {correctAnswer=task.CorrectNumber!.Value,tolerance=task.Tolerance!.Value}));
    }
    private static bool Finite(double x,double min,double max)=>double.IsFinite(x)&&x>=min&&x<=max&&(x==0||Math.Abs(x)>=1e-12);
    private static bool Id(string? x)=>x is {Length:>0 and <=64}&&IdInput().IsMatch(x);
    private static bool Text(string? x,int max)=>x is {Length:>0}&&x.Length<=max&&!string.IsNullOrWhiteSpace(x)&&
        !x.Any(c=>char.IsControl(c)&&c is not('\n' or '\r' or '\t'))&&ValidSurrogates(x)&&!Markup().IsMatch(x);
    private static bool ValidSurrogates(string text)
    {
        for(var i=0;i<text.Length;i++)
        {
            if(char.IsHighSurrogate(text[i])){if(i+1>=text.Length||!char.IsLowSurrogate(text[++i]))return false;}
            else if(char.IsLowSurrogate(text[i]))return false;
        }
        return true;
    }
    [GeneratedRegex(@"\A[A-Za-z0-9][A-Za-z0-9_-]{0,63}\z",RegexOptions.CultureInvariant)] private static partial Regex IdInput();
    [GeneratedRegex(@"\A[-+]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)\z",RegexOptions.CultureInvariant)] private static partial Regex NumericInput();
    [GeneratedRegex(@"<\s*(?:/?[A-Za-z][A-Za-z0-9:-]*(?:\s+[^<>]*)?\s*/?>|[!?])",RegexOptions.CultureInvariant)] private static partial Regex Markup();
}
