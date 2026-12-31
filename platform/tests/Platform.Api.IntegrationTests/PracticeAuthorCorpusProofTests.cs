using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;
using A=TestingHosting.Platform.Practice.PracticeAuthorPdfProvenance;
using C=TestingHosting.Platform.Practice.PracticeAuthorCorpusProof;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeAuthorCorpusProofTests
{
    // Real pinned source leaf and glyph witness of supplied source 6.1.
    // Test review actor labels/hashes are test-only, never registered on production.
    internal static PracticeImportManifest Fixture()
    {
        var scope=A.Scopes.Single();const string leaf="""["tas-mathstart-source-leaf-v1","a9098cc42ce21a07c160c98dc0a4c001a6e8f18b63d007a26ce08b995bdd45aa","6.1",6,"Задача",[72283,208337,152378,222683],[[22,[48000,208337,550000,301397]]],"606ba81f23081ebebc2a88f51edad34ff3eb4dad61619edfa6a7ffaec55f291c","printed",1160,"ans::6.1",[456799,201472,523988,231541],[309706,455494],[325485,384306,350591,397630],[300000,372763,546000,409174],"22177b2809fcecd393bf302e9abf99f5c623aae4f7c5dff48b0063d2593ebf35",[153,10],null,null,null,[],[],15,"vector-association-unreviewed"]""";const string glyph="""[[1160,28,0,0,0,[8470],[325485,384306,335659,397630],[325485,394629]],[1160,28,0,0,1,[54],[335659,384306,341505,397630],[335659,394629]],[1160,28,0,0,2,[46],[341505,384306,344745,397630],[341505,394629]],[1160,28,0,0,3,[49],[344745,384306,350591,397630],[344745,394629]],[1160,28,1,0,0,[49],[381287,384535,387145,396502],[381287,393501]],[1160,28,1,0,1,[53],[387145,384535,393003,396502],[387145,393501]],[1160,28,1,1,0,[44],[393003,384535,396255,396490],[393003,393501]],[1160,28,1,2,0,[51],[396255,384535,402113,396502],[396255,393501]],[1160,28,1,3,0,[46],[402113,383178,405353,396502],[402113,393501]]]""";
        var p=new PracticeImportAuthorCorpusEvidence(C.Schema,leaf,365,["53bb855d7ac5fabd78cb19116eed78d6139a364c9f4677b939bc6c65374f9ecb","053218b886086b46a09356a238911d9b2fa3450403c77a737f3eaa5e848e588f","e227e9dae121eb128241d34b8218ba2e132251231a9fe294d39af749b41532e2","ec24f979b102b80fbdf5b24e509d77ad506f0d5e148064461fd82ce135761098","dc5083ea30145e5d7404978da72d8a5eefed3abab93896a28a71f6666b85e818","671200a2eff5367d3a6be106ea959b8a547de5a364f7b27f064bcda570dee634","e6cab8dccfe9f89d3832d17b43ba5211accacdaa3e2f67baddf2da2673190c01","9f0a25ff45a6525398b96d581edf479474a837df50f7ecc313593afcee433a7f","9cb872134d6d96bbb4a185170eab20a7ec975af154458fa853d7bbc8af7e22a4","5b1fcd2e30c35d3a9d5f737ced0f7eb90e6733536d020275faa304c8af1bde24","0af0a9895ca5ebe494806cd9b8726f9c887bb7fce2671fe39b6a9153f9ed7b49","6e544483b1b0660bbd7e7baf8c51d02834d1bae4f08449bd7ac18681a28e3116"],glyph,"15,3",["15,3","15.3"],null,[],"reviewed-complete",new string('a',64),new string('b',64),new string('c',64),"fixture-author","fixture-reviewer",false);
        using var d=JsonDocument.Parse(leaf);var t=new PracticeImportTask(scope.IdPrefix+":"+C.PdfSha+":6.1",scope.Publisher,scope.Exam,scope.Subject,6,"Вычисления","Десятичные дроби",null,"Лёгкий",[new(scope.BankId,scope.BankTitle,C.Ref(scope,d.RootElement),null)],[new("text","Найдите значение выражения",null,null,null,null),new("math",null,"5{,}6+9{,}7",null,true,null)],new("exact",p.Accepted,null),[new("Основной способ",[new("math",null,"5{,}6+9{,}7=15{,}3",null,true,null),new("text","Ответ: 15,3.",null,null,null,null)])],null,null,null,null,null,p);
        return new(1,new(scope.Provider,"qa-corpus-actual-leaf"),[t],[],[],[],null,null,true);
    }
    [Fact] public void InclusionGlyphSourceAnswerAndReviewedPackageCannotBeForged()
    {
        var m=Fixture();var t=m.Tasks[0];var p=t.AuthorCorpusEvidence!;var s=A.Scopes.Single();var assets=new Dictionary<string,PracticeImportAsset>();
        Assert.True(C.Inclusion(p));Assert.True(C.Valid(s,m));Assert.Equal(s,A.Validate(m,new string('d',64)));
        Assert.False(C.Inclusion(p with{LeafJson=p.LeafJson.Replace("6.1","6.2")}));Assert.False(C.Inclusion(p with{LeafIndex=p.LeafIndex+1}));Assert.False(C.Inclusion(p with{Siblings=[..p.Siblings[..11],new string('e',64)]}));
        Assert.False(C.ValidTask(s,t with{AuthorCorpusEvidence=p with{AnswerGlyphJson=p.AnswerGlyphJson+" "}},assets));Assert.False(C.ValidTask(s,t with{AuthorCorpusEvidence=p with{PrintedAnswer="16"}},assets));
        Assert.False(C.ValidTask(s,t with{Answer=new("exact",["16"],null),AuthorCorpusEvidence=p with{Accepted=["16"]}},assets));Assert.False(C.ValidTask(s,t with{SourceId=t.SourceId.Replace("6.1","6.2")},assets));
        Assert.False(C.ValidTask(s,t with{AuthorCorpusEvidence=p with{OfficialFipiPerCardIdentityVerified=true}},assets));Assert.False(C.ValidTask(s,t with{AuthorCorpusEvidence=p with{IndependentReviewer=p.Reviewer}},assets));Assert.False(C.ValidTask(s,t with{AuthorCorpusEvidence=p with{FigureReviewStatus="vector-association-unreviewed"}},assets));
        Assert.False(C.Valid(s,m with{Source=new("generic","qa")}));Assert.False(C.Valid(s,m with{Tasks=[t,t]}));Assert.False(C.Valid(s,m with{InsertOnly=false}));
        Assert.Equal("PRACTICE_AUTHOR_PDF_UNREGISTERED_PROOF",Assert.Throws<PracticeImportRejected>(()=>A.Validate(m with{Tasks=[t with{AuthorCorpusEvidence=null}]},new string('d',64))).Message);
    }
    [Fact] public void RegistrationAndPublicationPlanTokensArePurposeAndMemberBound()
    {
        var signer=new PracticeImportPlanSigner();var w=Guid.NewGuid();var actor=Guid.NewGuid();var zip=new string('a',64);var manifest=new string('b',64);var now=DateTimeOffset.UtcNow;
        var reg=signer.Create(w,actor,zip,manifest,now,authorReview:true);var publish=signer.Create(w,actor,zip,manifest,now);Assert.NotEqual(reg,publish);
        Assert.True(signer.Verify(reg,w,actor,zip,now,out var found,authorReview:true));Assert.Equal(manifest,found);Assert.False(signer.Verify(reg,w,actor,zip,now,out _));Assert.False(signer.Verify(publish,w,actor,zip,now,out _,authorReview:true));Assert.False(signer.Verify(reg,w,Guid.NewGuid(),zip,now,out _,authorReview:true));Assert.False(signer.Verify(reg,w,actor,new string('c',64),now,out _,authorReview:true));
    }
    [Fact] public async Task ActualV2PackageOptionalLocalProof()
    {
        var path=Environment.GetEnvironmentVariable("TAS_AUTHOR_CORPUS_LOCAL_PACKAGE");if(string.IsNullOrEmpty(path))return;
        using(var zip=System.IO.Compression.ZipFile.OpenRead(path)){using var stream=zip.GetEntry("manifest.json")!.Open();var raw=JsonSerializer.Deserialize<PracticeImportManifest>(stream,new JsonSerializerOptions(JsonSerializerDefaults.Web))!;var pages=PracticeAuthorVectorProof.VerifyPages(raw.AuthorVectorPages);Assert.NotNull(pages);var assets=raw.Assets.ToDictionary(a=>a.Id);foreach(var t in raw.Tasks)Assert.True(C.ValidTask(A.Scopes.Single(),t,assets,pages),t.SourceId);}
        var dir=Directory.CreateTempSubdirectory("qa-author-corpus-load-");try{var loaded=await PracticeOwnerImportEndpoints.LoadZipAsync(await File.ReadAllBytesAsync(path),dir.FullName,CancellationToken.None);Assert.True(C.IsV2(loaded.Content.Manifest));Assert.NotEmpty(loaded.Content.Manifest.Tasks);Assert.All(loaded.Content.Manifest.Tasks,t=>Assert.True(C.Inclusion(t.AuthorCorpusEvidence!)));}finally{dir.Delete(true);}
    }
}
