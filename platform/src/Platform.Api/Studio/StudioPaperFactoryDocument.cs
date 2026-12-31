using System.Text.Json;
using TestingHosting.Platform.Studio.Mechanics;

namespace TestingHosting.Platform.Studio;

internal static partial class StudioDocument
{
    private static StudioDocumentIssue? ValidatePaperFactory(JsonElement block,string path)=>
        ReadPaperFactory(block) is null?Issue("invalid_paper_factory",path):null;

    // First native v1 uses only authored facts, sealed by the publication. A
    // Practice source cannot be fabricated by setting a source field or pin.
    // Public config is only a descriptor; shared stimulus and permitted stage
    // prompt arrive via the authenticated typed game-state endpoint.
    internal static StudioPaperFactory? ReadPaperFactory(JsonElement block)
    {
        if(block.ValueKind!=JsonValueKind.Object||!block.TryGetProperty("config",out var config)||!block.TryGetProperty("rubric",out var rubric)||
           Shape(config,"config",["label","theme","orderCount"]) is not null||Text(config.GetProperty("label"),"label",140) is not null||
           config.GetProperty("theme").ValueKind!=JsonValueKind.String||!config.GetProperty("theme").ValueEquals("paper")||config.GetProperty("orderCount").ValueKind!=JsonValueKind.Number||!config.GetProperty("orderCount").TryGetInt32(out var count)||count!=5||
           Shape(rubric,"rubric",["source","authoredGroupId","authoredRevision","openingA3","openingRubles","librarySheets","packCapacity","packRubles","officeSheets","supplierRublesPerSheet","officeRublesPerSheet"]) is not null||
           rubric.GetProperty("source").ValueKind!=JsonValueKind.String||!rubric.GetProperty("source").ValueEquals("authored")||Id(rubric.GetProperty("authoredGroupId"),"authoredGroupId",new(StringComparer.Ordinal)) is not null)return null;
        int? Read(string key)=>rubric.GetProperty(key).ValueKind==JsonValueKind.Number&&rubric.GetProperty(key).TryGetInt32(out var n)?n:null;
        if(Read("authoredRevision") is not {} revision||Read("openingA3") is not {} a3||Read("openingRubles") is not {} cash||
           Read("librarySheets") is not {} library||Read("packCapacity") is not {} capacity||Read("packRubles") is not {} pack||
           Read("officeSheets") is not {} office||Read("supplierRublesPerSheet") is not {} supplier||Read("officeRublesPerSheet") is not {} receipt)return null;
        return StudioPaperFactory.Seal(new(rubric.GetProperty("authoredGroupId").GetString()!,revision,config.GetProperty("label").GetString()!,a3,cash,library,capacity,pack,office,supplier,receipt));
    }

    internal static JsonElement PaperFactoryPublicConfig(JsonElement config)=>JsonSerializer.SerializeToElement(new
    {
        label=config.GetProperty("label").GetString(),theme="paper",orderCount=5
    });
}
