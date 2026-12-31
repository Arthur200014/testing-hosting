using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace TestingHosting.Platform.Studio.Mechanics;

// A deliberately narrow first theme: one coherent, authored paper workshop
// group. This is not a Practice bank pin. The future bank adapter must verify
// exact group/revision, common stimulus and task rubrics server side.
internal sealed record PaperFactoryDefinition(string AuthoredGroupId,int AuthoredRevision,string Label,
    int OpeningA3,int OpeningRubles,int LibrarySheets,int PackCapacity,int PackRubles,
    int OfficeSheets,int SupplierRublesPerSheet,int OfficeRublesPerSheet);
internal sealed record PaperFactoryCommand([property:JsonRequired] Guid OperationId,[property:JsonRequired]string Kind,
    [property:JsonRequired]string Stage,[property:JsonRequired]string Challenge,[property:JsonRequired]string Answer);
internal sealed record PaperFactoryResources(int A3,int A4,int CashRubles,int LibraryPacks,int LibraryDelivered,int OfficeDelivered,
    int PackagingSpent,int SupplierSpent,int OfficeReceipts);
internal sealed record PaperFactoryStep(string Id,string Label,string Status);
internal sealed record PaperFactoryQuestion(string Challenge,string Prompt,string Unit);
internal sealed record PaperFactoryState(string Label,string Theme,string SharedPrompt,PaperFactoryResources Resources,
    PaperFactoryStep[] Orders,string? Stage,string Phase,PaperFactoryQuestion? Question,int Steps,int Errors,bool Completed,string? LastResult);

internal sealed partial class StudioPaperFactory
{
    internal const int MaximumMoves=80;
    private static readonly string[] Stages=["cut","pack","source","ship","close"];
    private static readonly string[] Labels=["Раскрой бумаги","Заказ библиотеки","Заказ снабжения","Заказ офиса","Закрытие кассы"];
    private readonly PaperFactoryDefinition definition;
    private readonly string sharedPrompt;
    private StudioPaperFactory(PaperFactoryDefinition definition)
    {
        this.definition=definition;
        sharedPrompt=FormattableString.Invariant($"Типография получила два заказа. На складе {definition.OpeningA3} листов A3, листов A4 нет. Один лист A3 разрезают ровно на два листа A4; обрезков нет. В кассе в начале смены {definition.OpeningRubles} руб. Библиотеке нужно {definition.LibrarySheets} листов A4. В один пакет помещается не более {definition.PackCapacity} листов; даже неполный пакет стоит {definition.PackRubles} руб. Оплата заказа библиотеки уже учтена в начальной кассе. Офису нужно {definition.OfficeSheets} листов A4 без упаковки. После библиотеки раскроите все оставшиеся A3, а недостающие A4 купите у поставщика по {definition.SupplierRublesPerSheet} руб. за лист. Офис платит {definition.OfficeRublesPerSheet} руб. за каждый доставленный лист. Других расходов, поступлений и запасов нет. Выполняйте библиотеку первой, затем офис; касса меняется только при проверенном ходе.");
    }

    internal static StudioPaperFactory? Seal(PaperFactoryDefinition? d)
    {
        if(d is null||!Id(d.AuthoredGroupId)||d.AuthoredRevision<1||d.AuthoredRevision>10000||!Text(d.Label,140)||
           !Range(d.OpeningA3,1,1000)||!Range(d.OpeningRubles,1,1_000_000)||!Range(d.LibrarySheets,1,1000)||
           !Range(d.OfficeSheets,1,1000)||!Range(d.PackCapacity,1,100)||!Range(d.PackRubles,1,10000)||
           !Range(d.SupplierRublesPerSheet,1,10000)||!Range(d.OfficeRublesPerSheet,1,10000))return null;
        // A genuine resource chain: library can be cut from stock; office must
        // use remaining stock AND purchase missing sheets. A feasible starting
        // cash reserve must pay the packaging and supply before the office pays.
        var cut=Ceil(d.LibrarySheets,2);var afterA3=d.OpeningA3-cut;var offcutA4=cut*2-d.LibrarySheets;
        var shortage=d.OfficeSheets-(afterA3*2+offcutA4);
        var packCost=Ceil(d.LibrarySheets,d.PackCapacity)*d.PackRubles;
        if(afterA3<1||shortage<=0||d.OpeningRubles<packCost+shortage*d.SupplierRublesPerSheet)return null;
        return new(d with {});
    }

    // Replay raw commands against the sealed, shared facts. A correct answer
    // posts an actual inventory/cash movement; a wrong answer never does.
    // Correct remediation merely removes that stage's obstacle and cannot
    // bypass the real order. No official points or grades are generated.
    internal PaperFactoryState? Replay(IReadOnlyList<PaperFactoryCommand?>? history)
    {
        if(history is null||history.Count>MaximumMoves)return null;
        var resources=new PaperFactoryResources(definition.OpeningA3,0,definition.OpeningRubles,0,0,0,0,0,0);
        var index=0;var remedial=false;var errors=0;string? result=null;
        var seen=new Dictionary<Guid,PaperFactoryCommand>();
        foreach(var command in history)
        {
            if(command is null||command.OperationId==Guid.Empty)return null;
            if(seen.TryGetValue(command.OperationId,out var prior)){if(command!=prior)return null;continue;}
            if(index>=Stages.Length||command.Kind!="answer"||command.Stage!=Stages[index]||command.Challenge!=Challenge(index,remedial)||
               command.Answer is not {Length:>0 and <=64} raw||Parse(raw) is not {} actual)return null;
            var target=Expected(index,remedial,resources);
            var key=JsonSerializer.SerializeToElement(new{correctAnswer=target,tolerance=0});
            var correct=StudioDocument.MatchesNumericRubric(actual,key);
            if(!correct){errors++;result=remedial?"remedial_retry":"remedial_required";remedial=true;}
            else if(remedial){remedial=false;result="remedial_solved";}
            else
            {
                resources=Complete(index,resources,target);
                if(resources.A3<0||resources.A4<0||resources.CashRubles<0)throw new InvalidOperationException("Sealed paper factory became infeasible.");
                index++;result=index==Stages.Length?"factory_completed":"order_completed";
            }
            seen.Add(command.OperationId,command);
        }
        var completed=index==Stages.Length;
        var status=Stages.Select((id,i)=>new PaperFactoryStep(id,Labels[i],i<index?"done":i==index?"active":"waiting")).ToArray();
        return new(definition.Label,"paper",sharedPrompt,resources,status,completed?null:Stages[index],
            completed?"completed":remedial?"remedial":"primary",completed?null:Question(index,remedial,resources),seen.Count,errors,completed,result);
    }

    private int Expected(int index,bool remedial,PaperFactoryResources s)
    {
        var d=definition;
        if(remedial)return index switch
        {
            0=>6, // three sheets A3 become six A4
            1=>2, // one more than capacity demands two packs
            2=>s.A3*2, // use actual remaining A3, not the shortage itself
            3=>2*d.OfficeRublesPerSheet,
            4=>-10, // demonstration: income 20 minus expense 30
            _=>throw new InvalidOperationException("Unknown factory step.")
        };
        return index switch
        {
            0=>Ceil(d.LibrarySheets,2),1=>Ceil(d.LibrarySheets,d.PackCapacity),
            2=>d.OfficeSheets-s.A4-s.A3*2,3=>d.OfficeSheets*d.OfficeRublesPerSheet,
            4=>s.CashRubles-d.OpeningRubles,_=>throw new InvalidOperationException("Unknown factory step.")
        };
    }
    private PaperFactoryResources Complete(int index,PaperFactoryResources s,int answer)
    {
        var d=definition;
        return index switch
        {
            0=>s with {A3=s.A3-answer,A4=s.A4+2*answer},
            1=>s with {A4=s.A4-d.LibrarySheets,LibraryDelivered=d.LibrarySheets,LibraryPacks=answer,
                CashRubles=s.CashRubles-answer*d.PackRubles,PackagingSpent=answer*d.PackRubles},
            2=>s with {A3=0,A4=s.A4+2*s.A3+answer,CashRubles=s.CashRubles-answer*d.SupplierRublesPerSheet,SupplierSpent=answer*d.SupplierRublesPerSheet},
            3=>s with {A4=s.A4-d.OfficeSheets,OfficeDelivered=d.OfficeSheets,CashRubles=s.CashRubles+answer,OfficeReceipts=answer},
            4=>s, _=>throw new InvalidOperationException("Unknown factory step.")
        };
    }
    private PaperFactoryQuestion Question(int index,bool remedial,PaperFactoryResources s)
    {
        var d=definition;
        (string prompt,string unit)=remedial?index switch
        {
            0=>("Пробный раскрой, без изменения склада: из 3 листов A3 сколько листов A4 получится?","листов A4"),
            1=>($"Пробная упаковка: если нужно уложить {d.PackCapacity+1} листов, сколько пакетов потребуется?","пакетов"),
            2=>($"Перед снабжением проверьте раскрой: сколько A4 получится из оставшихся {s.A3} листов A3? Это пробный расчёт.","листов A4"),
            3=>($"Пробный счёт: если офис получит 2 листа по {d.OfficeRublesPerSheet} руб., сколько он заплатит?","руб."),
            4=>("Пробный баланс: из кассы потратили 30 руб., затем внесли 20 руб. На сколько рублей изменилась касса? Если уменьшилась, введите отрицательное число.","руб."),
            _=>throw new InvalidOperationException("Unknown factory step.")
        }:index switch
        {
            0=>($"Библиотеке нужно {d.LibrarySheets} листов A4. Какое минимальное число листов A3 нужно раскроить, чтобы хватило бумаги?","листов A3"),
            1=>($"Какое минимальное число пакетов понадобится для {d.LibrarySheets} листов библиотеки? Неполный пакет тоже считается.","пакетов"),
            2=>($"Теперь для офиса нужно {d.OfficeSheets} листов A4. Осталось {s.A3} листов A3 и {s.A4} листов A4. Раскроите оставшиеся A3. Сколько A4 надо докупить?","листов A4"),
            3=>($"Офис получит {d.OfficeSheets} листов A4 по {d.OfficeRublesPerSheet} руб. за лист. Какова сумма к оплате?","руб."),
            4=>("На сколько рублей изменилась касса относительно начала смены после всех заказов? Если уменьшилась, введите отрицательное число.","руб."),
            _=>throw new InvalidOperationException("Unknown factory step.")
        };
        return new(Challenge(index,remedial),prompt,unit);
    }
    private static string Challenge(int index,bool remedial)=>Stages[index]+(remedial?":remedial":":primary");
    private static int Ceil(int numerator,int denominator)=>(numerator+denominator-1)/denominator;
    private static bool Range(int value,int min,int max)=>value>=min&&value<=max;
    private static bool Id(string? x)=>x is {Length:>0 and <=64}&&IdInput().IsMatch(x);
    private static bool Text(string? x,int max)=>x is {Length:>0}&&x.Length<=max&&!string.IsNullOrWhiteSpace(x)&&!x.Any(c=>char.IsControl(c)||char.IsSurrogate(c))&&!Markup().IsMatch(x);
    private static double? Parse(string raw)
    {
        var normalized=raw.Trim().Replace(',','.');
        if(!NumericInput().IsMatch(normalized)||!double.TryParse(normalized,NumberStyles.AllowLeadingSign|NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out var number)||
           !double.IsFinite(number)||Math.Abs(number)>1e9||number!=0&&Math.Abs(number)<1e-12||number==0&&normalized.Any(c=>c is>='1' and<='9'))return null;
        return number;
    }
    [GeneratedRegex(@"\A[A-Za-z0-9][A-Za-z0-9_-]{0,63}\z", RegexOptions.CultureInvariant)] private static partial Regex IdInput();
    [GeneratedRegex(@"\A[-+]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)\z", RegexOptions.CultureInvariant)] private static partial Regex NumericInput();
    [GeneratedRegex(@"<\s*(?:/?[A-Za-z][A-Za-z0-9:-]*(?:\s+[^<>]*)?\s*/?>|[!?])", RegexOptions.CultureInvariant)] private static partial Regex Markup();
}
