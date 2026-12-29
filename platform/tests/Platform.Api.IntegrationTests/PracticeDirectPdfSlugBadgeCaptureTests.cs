using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeDirectPdfSlugBadgeCaptureTests
{
    const string When="2026-12-29T01:55:21.347Z";
    const string V1="visible-sibling-span-pipe-v1", V2="visible-sibling-span-token-array-v2";
    const string Slug="hydrated-card-root-slug-v1";
    const string OldStatus="observed from fully hydrated card";
    const string NewStatus="observed from distinct sibling spans in same fully hydrated card; pipe is capture delimiter";
    static string[] Tokens()=>["ФИПИ","ЕГЭ 2026 (Основная волна)"];
    static Dictionary<string,object?> Raw()=>new(){{"rawBankBadge",string.Join("|",Tokens())},{"rawBankBadgeStatus",NewStatus},
        {"observedUtc",When},{"rawBankBadgeTokens",Tokens()}};
    static bool Check(Dictionary<string,object?> raw,string enc=V2,string? mode=Slug,string[]? tokens=null)=>
        PracticeBankMetadataBackfill.DirectV3BadgeCaptureMatches(JsonSerializer.SerializeToElement(raw),enc,mode,tokens??Tokens(),When);
    [Fact]
    public void LiteralSeparateArrayAcceptsOnlyMatchingCompleteSet()
    {
        Assert.True(Check(Raw()));
        Assert.False(Check(Raw(),V2,null));
        Assert.False(Check(Raw(),V2,"unknown"));
        Assert.False(Check(Raw(),V1));
        Assert.False(Check(Raw(),"unrecognized"));
        Assert.False(Check(Raw(),tokens:["ФИПИ"]));
        Assert.False(Check(Raw(),tokens:["ЕГЭ 2026 (Основная волна)","ФИПИ"]));
        Assert.False(Check(Raw(),tokens:["ФИПИ","МЦКО"]));
    }
    [Theory]
    [InlineData("rawBankBadgeTokens")]
    [InlineData("rawBankBadge")]
    [InlineData("rawBankBadgeStatus")]
    [InlineData("observedUtc")]
    public void AllObservedFieldsAreMandatory(string key)
    {
        var raw=Raw();raw.Remove(key);Assert.False(Check(raw));
    }
    [Fact]
    public void RejectsAlteredTokenArrayAndContradictoryAliases()
    {
        foreach(object? invalid in new object?[]{null,"ФИПИ|ЕГЭ 2026 (Основная волна)",new[]{"ФИПИ"},
            new[]{"ЕГЭ 2026 (Основная волна)","ФИПИ"},new[]{"ФИПИ","ФИПИ"},new object[]{"ФИПИ",1}})
        { var raw=Raw();raw["rawBankBadgeTokens"]=invalid;Assert.False(Check(raw)); }
        var r=Raw();r["rawBankBadges"]=new[]{"ФИПИ"};Assert.False(Check(r));
        r["rawBankBadges"]=Tokens();Assert.True(Check(r));
        r["observedUtc"]="2026-12-29T01:55:21.348Z";Assert.False(Check(r));
    }
    [Fact]
    public void LegacyPipeShapeRemainsUnchangedAndCannotUpgradeMissingArrays()
    {
        var raw=Raw();raw.Remove("rawBankBadgeTokens");raw["rawBankBadgeStatus"]=OldStatus;
        Assert.True(Check(raw,V1,null));Assert.True(Check(raw,V1,Slug));Assert.False(Check(raw,V2));
        raw["rawBankBadgeStatus"]=NewStatus;Assert.False(Check(raw,V2));Assert.False(Check(raw,V1));
        raw["rawBankBadgeStatus"]=OldStatus;raw["rawBankBadges"]=Tokens();Assert.True(Check(raw,V1));
        raw["rawBankBadges"]=new[]{"ФИПИ"};Assert.False(Check(raw,V1));
    }
    [Fact]
    public void DuplicateJsonKeysAreRejected()
    {
        using var doc=JsonDocument.Parse("""{"rawBankBadge":"a","rawBankBadge":"a","rawBankBadgeStatus":"observed from fully hydrated card","observedUtc":"2026-12-29T01:55:21.347Z"}""");
        Assert.False(PracticeBankMetadataBackfill.DirectV3BadgeCaptureMatches(doc.RootElement,V1,null,["a"],When));
    }
}
