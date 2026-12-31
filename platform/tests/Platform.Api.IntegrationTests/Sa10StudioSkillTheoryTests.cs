using System.Text;
using System.Text.Json;
using TestingHosting.Platform.Studio;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class Sa10StudioSkillTheoryTests
{
    private static StudioSkillTheoryRow Fixture(Guid workspace, string provider = "tas-original") => new(
        PracticeImport.StableId(workspace,provider,"skill","fixture"), "Неравенства", "ОГЭ", "Математика", "Алгебра", provider, "fixture", null,
        new string('a',64), """[{"type":"text","text":"При делении знак изменяется."},{"type":"math","latex":"x > 0"},{"type":"text","text":"Проверка ответа."}]""", true);

    [Fact]
    public void Existing_bank_skill_requires_known_provenance_exact_workspace_and_no_fictitious_review()
    {
        var workspace = Guid.NewGuid(); var source = Fixture(workspace);
        var index = Assert.IsType<StudioSkillTheoryIndex>(StudioSkillTheory.Create(workspace,source));
        Assert.Equal(1,index.UnsupportedBlocks); Assert.Equal(new[]{0,2},index.Blocks.Select(x=>x.BlockIndex));
        var match=Assert.Single(StudioSkillTheory.Search(index,"делении",0));
        Assert.Equal(0,match.BlockIndex); Assert.Equal(1,match.Score);
        Assert.Empty(StudioSkillTheory.Search(index,"квадратные",0));
        Assert.Null(StudioSkillTheory.Create(Guid.NewGuid(),source));
        Assert.Null(StudioSkillTheory.Create(workspace,source with { HasImportReceipt=false }));
        Assert.Null(StudioSkillTheory.Create(workspace,source with { ContentDigest="unknown" }));
        Assert.Null(StudioSkillTheory.Create(workspace,Fixture(workspace,"external")));
        Assert.Null(StudioSkillTheory.Create(workspace,Fixture(workspace,"external") with {SourceUrl="file:///private.txt"}));
        Assert.NotNull(StudioSkillTheory.Create(workspace,Fixture(workspace,"external") with {SourceUrl="https://example.invalid/fixture"}));
    }

    [Fact]
    public void Admitted_text_block_null_metadata_remains_part_of_exact_source_digest()
    {
        var workspace=Guid.NewGuid();var row=Fixture(workspace) with
        {TheoryJson="""[{"type":"text","text":"Теория.","assetId":null}]"""};
        var index=Assert.IsType<StudioSkillTheoryIndex>(StudioSkillTheory.Create(workspace,row));
        var block=Assert.Single(index.Blocks);
        Assert.Equal(StudioLessonDefinition.Hash("""{"assetId":null,"text":"Теория.","type":"text"}"""),block.BlockSha256);
        Assert.Equal("Теория.",block.Text);
        Assert.Null(StudioSkillTheory.Create(workspace,row with
            {TheoryJson="""[{"type":"text","text":"Теория.","assetId":"not-null"}]"""}));
    }

    [Fact]
    public async Task Compiler_pins_exact_content_and_original_block_hash_without_a_skill_revision()
    {
        var workspace=Guid.NewGuid(); var row=Fixture(workspace);
        var index=Assert.IsType<StudioSkillTheoryIndex>(StudioSkillTheory.Create(workspace,row));
        var block=Assert.Single(StudioSkillTheory.Search(index,"делении",0));
        var raw=JsonSerializer.SerializeToUtf8Bytes(new {schemaVersion=1,title="Учебный шаг",minutes=3,steps=new[] {
            new {id="theory",minutes=3,kind="skill-theory",skillId=row.Id,contentDigest=row.ContentDigest,blockIndex=block.BlockIndex,blockSha256=block.BlockSha256} }});
        Assert.True(StudioLessonDefinition.TryRead(raw,out var plan,out var issue),issue);
        var fragment=new StudioCompositionFragment(StudioLessonDefinition.Theory(block.Text),new("theory","skill-theory",row.Id,null,row.ContentDigest,BlockIndex:block.BlockIndex,BlockSha256:block.BlockSha256));
        var result=await StudioLessonDefinition.CompileAsync(plan!,(_,_)=>Task.FromResult<StudioCompositionFragment?>(fragment),default);
        Assert.NotNull(result.Result);
        var pin=Assert.Single(result.Result.SourcePins); Assert.Null(pin.Revision); Assert.Equal(row.ContentDigest,pin.Sha256);
        Assert.Equal(block.BlockSha256,pin.BlockSha256);
        Assert.Empty(StudioDocument.Validate(result.Result.Document));
        var stale=await StudioLessonDefinition.CompileAsync(plan!,(_,_)=>Task.FromResult<StudioCompositionFragment?>(fragment with {Pin=fragment.Pin with {Sha256=new string('b',64)}}),default);
        Assert.Equal("source_unavailable",stale.Issue);
        var wrongBlock=await StudioLessonDefinition.CompileAsync(plan!,(_,_)=>Task.FromResult<StudioCompositionFragment?>(fragment with {Pin=fragment.Pin with {BlockSha256=new string('b',64)}}),default);
        Assert.Equal("source_unavailable",wrongBlock.Issue);
        var fakeVersion=await StudioLessonDefinition.CompileAsync(plan!,(_,_)=>Task.FromResult<StudioCompositionFragment?>(fragment with {Pin=fragment.Pin with {Revision=1}}),default);
        Assert.Equal("source_unavailable",fakeVersion.Issue);
        var withRevision=Encoding.UTF8.GetString(raw).Replace("\"kind\":\"skill-theory\"", "\"kind\":\"skill-theory\",\"revision\":1",StringComparison.Ordinal);
        Assert.False(StudioLessonDefinition.TryRead(Encoding.UTF8.GetBytes(withRevision),out _,out _));
    }
}
