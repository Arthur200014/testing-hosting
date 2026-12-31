using System.Text.Json;

namespace TestingHosting.Platform.Studio;

/// <summary>Reviewed, model-free native game stage registry. Only the exact
/// authored v1 game block schema can be assembled; never arbitrary lesson JSON,
/// code, media, bank assessment, or invented source references. Published reuse
/// resolves a single immutable block via the existing authorized version store.</summary>
internal static class StudioNativeGameStage
{
    private const int MaximumBlocks=128;
    private static readonly HashSet<string> Types=new(StringComparer.Ordinal)
    {
        "maze","error-detective","safe-quest","proof-bridge","paper-factory","math-sort"
    };
    internal static bool IsNativeType(string? type)=>type is not null&&Types.Contains(type);
    internal static bool IsBlockId(JsonElement e)=>e.ValueKind==JsonValueKind.String&&e.GetString() is {Length:>=1 and <=64} id&&
        char.IsAsciiLetterOrDigit(id[0])&&id.All(c=>char.IsAsciiLetterOrDigit(c)||c is '-' or '_');

    private static JsonElement Wrap(JsonElement block)
    {
        // Avoid colliding with an existing valid block ID in our temporary
        // fragment; the outer LessonDefinition compiler remaps both global IDs.
        var blockId=block.GetProperty("id").GetString();
        var pageId=blockId=="native-stage-page"?"native-stage-page-2":"native-stage-page";
        return JsonSerializer.SerializeToElement(new{schemaVersion=1,title="Игровой этап",pages=new[]{new{id=pageId,blocks=new[]{block.Clone()}}}});
    }
    internal static bool ValidBlock(JsonElement block)=>StudioLessonDefinition.Shape(block,"id","type","version","config","rubric")&&
        IsBlockId(block.GetProperty("id"))&&block.GetProperty("type").ValueKind==JsonValueKind.String&&IsNativeType(block.GetProperty("type").GetString())&&
        StudioLessonDefinition.Integer(block.GetProperty("version"),1,1,out _)&&ValidDocument(Wrap(block));

    private static bool ValidDocument(JsonElement document)
    {
        try{return StudioDocument.Validate(document).Count==0;}
        catch(Exception ex) when(ex is JsonException or InvalidOperationException or ArgumentException or FormatException){return false;}
    }

    internal static bool ValidAuthoredStep(JsonElement row)=>StudioLessonDefinition.Shape(row,"id","minutes","kind","block")&&
        row.GetProperty("kind").ValueKind==JsonValueKind.String&&row.GetProperty("kind").ValueEquals("native-game")&&ValidBlock(row.GetProperty("block"));
    internal static bool ValidPublishedStep(JsonElement row)=>StudioLessonDefinition.Shape(row,"id","minutes","kind","lessonId","version","blockId")&&
        row.GetProperty("kind").ValueKind==JsonValueKind.String&&row.GetProperty("kind").ValueEquals("native-game-version")&&StudioLessonDefinition.GuidField(row.GetProperty("lessonId"),out _)&&StudioLessonDefinition.Integer(row.GetProperty("version"),1,StudioLessonStore.VersionLimit,out _)&&IsBlockId(row.GetProperty("blockId"));

    internal static JsonElement? AuthoredFragment(StudioCompositionStep step)=>step.Kind=="native-game"&&ValidAuthoredStep(step.Content)?Wrap(step.Content.GetProperty("block")):null;

    private static IEnumerable<JsonElement> Blocks(JsonElement document)=>document.GetProperty("pages").EnumerateArray().SelectMany(p=>p.GetProperty("blocks").EnumerateArray());
    private static bool HashText(string? value)=>value is {Length:64}&&value.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f');

    // Called only with a document read through existing workspace/teacher ACL
    // and exact published version; it neither opens storage nor invents a pin.
    internal static StudioCompositionFragment? PublishedFragment(StudioCompositionStep step,JsonElement authorizedVersion)
    {
        if(step.Kind!="native-game-version"||!ValidPublishedStep(step.Content)||!ValidDocument(authorizedVersion))return null;
        var selected=step.Content.GetProperty("blockId").GetString();var index=0;
        foreach(var block in Blocks(authorizedVersion))
        {
            if(block.GetProperty("id").GetString()==selected)
            {
                if(!ValidBlock(block))return null;
                var pin=new StudioCompositionPin(step.Id,step.Kind,step.Content.GetProperty("lessonId").GetGuid(),
                    step.Content.GetProperty("version").GetInt32(),StudioLessonDefinition.Hash(StudioDocument.CanonicalJson(authorizedVersion)),
                    BlockIndex:index,BlockSha256:StudioLessonDefinition.Hash(StudioDocument.CanonicalJson(block)));
                return new(Wrap(block),pin);
            }
            index++;
        }
        return null;
    }

    /// <summary>Validate the resolver receipt AND the actual returned fragment.
    /// A valid but different game, extra blocks, or changed private rubric cannot
    /// be substituted under the selected ID/version/hash.</summary>
    internal static bool MatchesResolved(StudioCompositionStep step,StudioCompositionFragment found)
    {
        var pin=found.Pin;
        if(pin is null||step.Kind!="native-game-version"||!ValidPublishedStep(step.Content)||pin.StepId!=step.Id||pin.Kind!=step.Kind||
           pin.SourceId!=step.Content.GetProperty("lessonId").GetGuid()||pin.Revision!=step.Content.GetProperty("version").GetInt32()||
           pin.ChunkIndex is not null||pin.Grading is not null||pin.BlockIndex is not (>=0 and <MaximumBlocks)||!HashText(pin.Sha256)||!HashText(pin.BlockSha256)||
           !ValidDocument(found.Document))return false;
        var pages=found.Document.GetProperty("pages");if(pages.GetArrayLength()!=1)return false;
        var blocks=pages[0].GetProperty("blocks");if(blocks.GetArrayLength()!=1)return false;
        var block=blocks[0];return ValidBlock(block)&&block.GetProperty("id").GetString()==step.Content.GetProperty("blockId").GetString()&&
            StudioLessonDefinition.Hash(StudioDocument.CanonicalJson(block))==pin.BlockSha256;
    }

    // Same exact published document/version read by endpoint again after all
    // resolving and inside reviewed save transaction. Verify actual ordinal and
    // digest as well as whole source hash, not merely a valid game at another ID.
    internal static bool Recheck(StudioCompositionPin pin,JsonElement authorizedVersion)
    {
        if(pin.Kind!="native-game-version"||pin.SourceId==Guid.Empty||pin.Revision is not (>=1 and <=StudioLessonStore.VersionLimit)||
           pin.BlockIndex is not (>=0 and <MaximumBlocks)||!HashText(pin.Sha256)||!HashText(pin.BlockSha256)||pin.ChunkIndex is not null||pin.Grading is not null||
           !ValidDocument(authorizedVersion)||StudioLessonDefinition.Hash(StudioDocument.CanonicalJson(authorizedVersion))!=pin.Sha256)return false;
        var blocks=Blocks(authorizedVersion).ToArray();var index=pin.BlockIndex.Value;
        return index<blocks.Length&&ValidBlock(blocks[index])&&StudioLessonDefinition.Hash(StudioDocument.CanonicalJson(blocks[index]))==pin.BlockSha256;
    }
}
