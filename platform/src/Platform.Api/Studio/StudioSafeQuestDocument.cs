using System.Text.Json;
using TestingHosting.Platform.Studio.Mechanics;

namespace TestingHosting.Platform.Studio;

// Only explicit authored math questions are accepted in this first native
// schema. Actual Practice pins will require a verified source adapter; JSON
// cannot invent a bank rubric or reference. Everything except the pocket map
// is private author content, revealed only by the server's phase projection.
internal static partial class StudioDocument
{
    private static StudioDocumentIssue? ValidateSafeQuest(JsonElement block,string path) =>
        ReadSafeQuest(block) is null?Issue("invalid_safe_quest",path):null;

    internal static StudioSafeQuest? ReadSafeQuest(JsonElement block)
    {
        if(block.ValueKind!=JsonValueKind.Object||!block.TryGetProperty("config",out var config)||!block.TryGetProperty("rubric",out var rubric)||
           Shape(config,"config",["label","pockets"]) is not null||Text(config.GetProperty("label"),"label",140) is not null||
           Shape(rubric,"rubric",["pockets"]) is not null)return null;
        var pockets=config.GetProperty("pockets");var answers=rubric.GetProperty("pockets");
        if(!Count(pockets,3,6)||!Count(answers,pockets.GetArrayLength(),pockets.GetArrayLength()))return null;
        var ids=new HashSet<string>(StringComparer.Ordinal);var keys=new Dictionary<string,JsonElement>(StringComparer.Ordinal);
        foreach(var answer in answers.EnumerateArray())
        {
            if(Shape(answer,"pocket",["id","primary","remedial","fragment"]) is not null||
               ReadText(answer.GetProperty("id")) is not {} id||!keys.TryAdd(id,answer))return null;
        }
        var items=new List<SafeQuestLock>();
        foreach(var pocket in pockets.EnumerateArray())
        {
            if(Shape(pocket,"pocket",["id","label"]) is not null||Id(pocket.GetProperty("id"),"id",ids) is not null||
               Text(pocket.GetProperty("label"),"label",100) is not null||!keys.TryGetValue(pocket.GetProperty("id").GetString()!,out var key)||
               ReadAuthoredTask(key.GetProperty("primary")) is not {} primary||ReadAuthoredTask(key.GetProperty("remedial")) is not {} remedial||
               ReadText(key.GetProperty("fragment")) is not {} fragment)return null;
            items.Add(new(pocket.GetProperty("id").GetString()!,pocket.GetProperty("label").GetString()!,primary,remedial,fragment));
        }
        return StudioSafeQuest.Seal(new(config.GetProperty("label").GetString()!,items.ToArray()));
    }

    private static SafeQuestTask? ReadAuthoredTask(JsonElement task)
    {
        if(task.ValueKind!=JsonValueKind.Object||!task.TryGetProperty("kind",out var kindValue)||ReadText(kindValue) is not {} kind||
           (kind!="numeric"&&kind!="choice")||Shape(task,"task",kind=="numeric"?["source","id","prompt","kind","correctNumber","tolerance"]:
               ["source","id","prompt","kind","options","correctChoice"]) is not null||
           !task.GetProperty("source").ValueEquals("authored")||Id(task.GetProperty("id"),"id",new(StringComparer.Ordinal)) is not null||
           Text(task.GetProperty("prompt"),"prompt",1000) is not null)return null;
        var id=task.GetProperty("id").GetString()!;var prompt=task.GetProperty("prompt").GetString()!;
        if(kind=="numeric")
        {
            if(!InRange(task.GetProperty("correctNumber"),-MaxMagnitude,MaxMagnitude,out var number)||
               !InRange(task.GetProperty("tolerance"),0,MaxMagnitude,out var tolerance))return null;
            return new(null,prompt,kind,CorrectNumber:number,Tolerance:tolerance,AuthoredId:id);
        }
        var options=task.GetProperty("options");if(!Count(options,2,6)||ReadText(task.GetProperty("correctChoice")) is not {} correct)return null;
        var optionIds=new HashSet<string>(StringComparer.Ordinal);var result=new List<SafeQuestOption>();
        foreach(var option in options.EnumerateArray())
        {
            if(Shape(option,"option",["id","label"]) is not null||Id(option.GetProperty("id"),"id",optionIds) is not null||
               Text(option.GetProperty("label"),"label",200) is not null)return null;
            result.Add(new(option.GetProperty("id").GetString()!,option.GetProperty("label").GetString()!));
        }
        return new(null,prompt,kind,result.ToArray(),CorrectChoice:correct,AuthoredId:id);
    }

    internal static JsonElement SafeQuestPublicConfig(JsonElement config) => JsonSerializer.SerializeToElement(new
    {
        label=config.GetProperty("label").GetString(),
        pockets=config.GetProperty("pockets").EnumerateArray().Select(p=>new{id=p.GetProperty("id").GetString(),label=p.GetProperty("label").GetString()}).ToArray()
    });
}
