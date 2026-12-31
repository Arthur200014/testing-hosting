using System.Text.Json;
using TestingHosting.Platform.Studio;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class Sa10StudioCompositionProvenanceTests
{
    private static object Definition(int minutes=1) => new { schemaVersion=1,title="Теория",minutes,steps=new[] {
        new {id="theory",kind="theory",text="Решим пример.",minutes} }};
    [Theory]
    [InlineData(false,false,false,"Absent")]
    [InlineData(true,true,true,"Ready")]
    [InlineData(false,true,false,"Partial")]
    [InlineData(true,false,true,"Partial")]
    [InlineData(true,true,false,"Partial")]
    public void Provenance_and_game_schema_only_allow_real_pre_feature_or_complete_state(bool present,bool applied,bool columns,string expected)
        =>Assert.Equal(expected,StudioSchemaReadiness.Classify(present,applied,columns).ToString());

    [Fact]
    public void Reviewed_save_admits_only_definition_and_expected_digest()
    {
        var digest=new string('a',64);
        var good=JsonSerializer.SerializeToUtf8Bytes(new {expectedRevision=0,definition=Definition(),expectedDocumentSha256=digest,reviewed=true});
        var parsed=Assert.IsType<StudioCompositionEndpoints.SaveCompositionRequest>(StudioCompositionEndpoints.ParseSaveComposition(good));
        Assert.Equal(0,parsed.ExpectedRevision); Assert.Equal(digest,parsed.ExpectedDocumentSha256);
        foreach(var bad in new object[] {
            new {expectedRevision=0,definition=Definition(),expectedDocumentSha256=digest,reviewed=false},
            new {expectedRevision=0,definition=Definition(),expectedDocumentSha256=digest.ToUpperInvariant(),reviewed=true},
            new {expectedRevision=0,definition=Definition(),expectedDocumentSha256=digest,reviewed=true,sourcePins=Array.Empty<object>()},
            new {expectedRevision=0,definition=Definition(),expectedDocumentSha256=digest,reviewed=true,document=Definition()},
            new {expectedRevision=-1,definition=Definition(),expectedDocumentSha256=digest,reviewed=true},
            new {expectedRevision=0,definition=Definition(0),expectedDocumentSha256=digest,reviewed=true} })
            Assert.Null(StudioCompositionEndpoints.ParseSaveComposition(JsonSerializer.SerializeToUtf8Bytes(bad)));
    }

    [Fact]
    public async Task Receipt_binds_both_definition_and_document_and_original_pins()
    {
        Assert.True(StudioLessonDefinition.TryRead(JsonSerializer.SerializeToUtf8Bytes(Definition()),out var plan,out _));
        var compiled=(await StudioLessonDefinition.CompileAsync(plan!,(_,_)=>throw new InvalidOperationException(),default)).Result!;
        var row=new StudioCompositionProvenanceStore.Row(Guid.NewGuid(),1,JsonSerializer.Serialize(Definition()),compiled.DefinitionSha256,
            compiled.DocumentSha256,"[]",Guid.NewGuid(),DateTimeOffset.UtcNow);
        Assert.True(row.Matches(compiled)); Assert.True(row.MatchesDocument(compiled.Document.GetRawText()));
        Assert.False(row.Matches(compiled with { DefinitionSha256=new string('b',64) }));
        Assert.False(row.Matches(compiled with { SourcePins=[new("a","practice-task",Guid.NewGuid(),1,new string('c',64))] }));
        Assert.False(row.MatchesDocument(StudioLessonDefinition.Theory("Другое решение.").GetRawText()));
    }
}
