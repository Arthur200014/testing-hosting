using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;
using A=TestingHosting.Platform.Practice.PracticeAuthorPdfProvenance;
using C=TestingHosting.Platform.Practice.PracticeAuthorCorpusProof;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeAuthorAuthoredProofTests
{
    // Actual pinned 24.1 source index leaf; test-only review hashes.
    internal static PracticeImportManifest Fixture()
    {
        var scope=A.Scopes.Single();const string leaf="""["tas-mathstart-source-leaf-v1","a9098cc42ce21a07c160c98dc0a4c001a6e8f18b63d007a26ce08b995bdd45aa","24.1",24,"Задача",[72283,152195,160254,166541],[[124,[48000,152195,550000,252126]]],"437b8fd71223ab9e505e05951c00d676dceb5676763802ec17f350a4ffddb127","proof-no-printed",null,null,null,null,null,null,null,null,null,null,null,[],[],9,"vector-association-unreviewed"]""";
        var p=new PracticeImportAuthorCorpusEvidence(C.AuthoredProofSchema,leaf,3748,["cd87a415656e140634034ec9da51e19409371f81e14af5a6a747825f67dc6682","5cd0932a214836bab388da756608e39ada8819b7a3dc235a8a55f108dbc3d8a6","9f7b002dd066c90d1598b11d6c9f2579813248ba0b77a299f4bd427419cc6061","4a76e30145443d61005ba369b98201ffe7b9de5d418c048047a2edde678d3979","27553fcfef4a57060bf4eab08ce4059d238dd952bbdf41a687a0adf2bbda14c0","239177c9091f5cdcbc627ef8c1b19d7b48d135f8e891e20da6a4b62af71d8661","c8a8f134c7449ba84bc6fdbc7f3aefa3b91f7c7dd46ceaf8c68cabf6abed331a","6c8eeb043b234bfcc14d41392850d2d4b2e640c9a903d4a2be859d031f315a23","cdf4f87ff21cbb805280ecd33affe47efde6804f3552325045f238384efd4526","23d50ee29aae64f7534b24c7d4a47b85ba1222aeb18651b541c24982df4a91cb","a960fa807caac959a33fe5d6c5d7434c5aeeeb3239b12049ded61ed8973ccf42","67c4e0d1412803836c3ba7e0f1f049014ee44b491e150d1eebdb9203e7879a58"],"","",[],null,[],"reviewed-complete",new string('a',64),new string('b',64),new string('c',64),"fixture-author","fixture-reviewer",false,ManualReason:C.AuthoredProofReason);
        using var d=JsonDocument.Parse(leaf);var t=new PracticeImportTask(scope.IdPrefix+":"+C.PdfSha+":24.1",scope.Publisher,scope.Exam,scope.Subject,24,"Геометрические задачи на доказательство","Биссектрисы в параллелограмме",null,"Лёгкий",[new(scope.BankId,scope.BankTitle,C.Ref(scope,d.RootElement),null)],[new("text","Биссектрисы углов B и C параллелограмма ABCD пересекаются в точке M, лежащей на стороне AD. Докажите, что M — середина AD.",null,null,null,null)],new("manual",[],null),[new(C.AuthoredProofTitle,[new("text","Из параллельности AD и BC и равенства углов при биссектрисах получаем AM=AB и DM=DC.",null,null,null,null),new("math",null,"AM=AB=DC=DM",null,true,null),new("text","Что и требовалось доказать.",null,null,null,null)])],null,null,null,null,null,p);
        return new(1,new(scope.Provider,"qa-corpus-authored-proof-leaf"),[t],[],[],[],null,null,true);
    }
    [Fact] public void OnlyPinnedNoPrintedSourceProofWithExplicitManualAuthorshipIsAllowed()
    {
        var m=Fixture();var t=m.Tasks[0];var p=t.AuthorCorpusEvidence!;var s=A.Scopes.Single();var assets=new Dictionary<string,PracticeImportAsset>();
        Assert.True(C.Inclusion(p));Assert.True(C.Valid(s,m));Assert.Equal(s,A.Validate(m,new string('d',64)));
        Assert.Contains("печатного ответа нет",t.Memberships[0].SourceRef);
        Assert.False(C.ValidTask(s,t with{Answer=new("exact",["1"],null)},assets));
        Assert.False(C.ValidTask(s,t with{Answer=new("manual",["1"],null)},assets));
        Assert.False(C.ValidTask(s,t with{AuthorCorpusEvidence=p with{PrintedAnswer="1"}},assets));
        Assert.False(C.ValidTask(s,t with{AuthorCorpusEvidence=p with{AnswerGlyphJson="[]"}},assets));
        Assert.False(C.ValidTask(s,t with{AuthorCorpusEvidence=p with{ManualReason="written-solution-required"}},assets));
        Assert.False(C.ValidTask(s,t with{AuthorCorpusEvidence=p with{Schema=PracticeAuthorVectorProof.Schema}},assets));
        Assert.False(C.ValidTask(s,t with{AuthorCorpusEvidence=p with{LeafJson=p.LeafJson.Replace("proof-no-printed","printed")}},assets));
        Assert.False(C.ValidTask(s,t with{AuthorCorpusEvidence=p with{OfficialFipiPerCardIdentityVerified=true}},assets));
        Assert.False(C.ValidTask(s,t with{AuthorCorpusEvidence=p with{IndependentReviewer=p.Reviewer}},assets));
        Assert.False(C.ValidTask(s,t with{Solutions=[]},assets));
        Assert.False(C.ValidTask(s,t with{Solutions=[t.Solutions[0] with{Title="Основной способ"}]},assets));
        Assert.False(C.ValidTask(s,t with{Solutions=[t.Solutions[0] with{Blocks=t.Solutions[0].Blocks[..2]}]},assets));
        var printed=PracticeAuthorCorpusProofTests.Fixture().Tasks[0];Assert.False(C.ValidTask(s,printed with{AuthorCorpusEvidence=printed.AuthorCorpusEvidence! with{Schema=C.AuthoredProofSchema,ManualReason=C.AuthoredProofReason}},assets));
        Assert.False(C.Valid(s,m with{Tasks=[t,printed]}));Assert.True(C.Valid(s,PracticeAuthorCorpusProofTests.Fixture()));
    }
}
