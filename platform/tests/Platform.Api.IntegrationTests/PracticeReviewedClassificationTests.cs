using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;
using M=TestingHosting.Platform.Practice.PracticeReviewedClassification;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeReviewedClassificationTests
{
    private static readonly Guid Id=Guid.NewGuid();
    private static readonly string Digest=new('a',64);
    private static M.Taxonomy Tax(string topic,string subtopic="")=>new("ЕГЭ (профильный уровень)","Математика",4,topic,subtopic);
    private static M.Assessment Review(string level="Средний")=>new(M.Rubric,level,new(2,1,0,1),null,null,"Several mathematical steps","Independent reviewer");
    private static M.Stored Current(string? difficulty=null)=>new(Id,1,Digest,"qa","qa-one",Tax("Вероятность").Exam,"Математика",4,"Вероятность","",difficulty);
    private static M.Edit Edit(M.Assessment? assessment=null,M.TaxonomyMapping[]? mappings=null)=>new(Id,1,Digest,"qa","qa-one",null,assessment??Review(),mappings);
    [Theory]
    [InlineData(0,0,0,0,"Лёгкий")]
    [InlineData(1,1,0,0,"Лёгкий")]
    [InlineData(2,1,0,0,"Средний")]
    [InlineData(3,1,0,1,"Средний")]
    [InlineData(3,2,1,0,"Сложный")]
    [InlineData(3,2,2,2,"Сложный")]
    [InlineData(4,0,0,0,null)]
    [InlineData(0,-1,0,0,null)]
    public void RubricUsesBoundedScores(int a,int b,int c,int d,string? level)=>Assert.Equal(level,M.Level(new(a,b,c,d)));
    [Fact]
    public void ExplicitSourceDifficultyCannotBeGuessedFromNumericRank()
    {
        var review=new M.Assessment("source-explicit-difficulty-v1","Лёгкий",null,"Легкий",Digest,"Exact literal source", "Reviewer");
        Assert.True(M.ValidAssessment(review));Assert.False(M.ValidAssessment(review with{SourceDifficulty="1"}));
        Assert.False(M.ValidAssessment(review with{Level="Сложный"}));Assert.False(M.ValidAssessment(review with{SourceEvidenceSha256=null}));
        Assert.False(M.ValidAssessment(Review("Сложный")));Assert.False(M.ValidAssessment(Review() with{SourceDifficulty="Средний"}));
    }
    [Fact]
    public void AliasMappingCollapsesDuplicatesKeepsOtherClassificationsAndBindsPriorIdentity()
    {
        var one=Tax("Вероятность");var two=Tax("Теория вероятностей");var other=Tax("Начала теории вероятностей","Комбинаторная вероятность");
        var canonical=Tax("Теория вероятностей");var input=Edit(mappings:[new(one,canonical),new(two,canonical)]);
        var p=M.Prepare(input,Current(),[one,two,other]);
        Assert.Equal(2,p.Classifications.Length);Assert.Contains(canonical,p.Classifications);Assert.Contains(other,p.Classifications);
        Assert.Equal(one,p.Change.OldPrimary);Assert.Equal(canonical,p.Change.NewPrimary);Assert.Equal("Средний",p.Change.NewDifficulty);Assert.Equal(2,p.Change.NewRevision);
        Assert.Equal(p.Change.NewDigest,M.Prepare(input,Current(),[other,two,one]).Change.NewDigest);
        Assert.NotEqual(Digest,p.Change.NewDigest);Assert.Equal(Id,p.Change.TaskId);
        Assert.Equal("PRACTICE_CLASSIFICATION_STALE",Assert.Throws<PracticeImportRejected>(()=>M.Prepare(input,Current() with{Revision=2},[one,two,other])).Message);
        Assert.Equal("PRACTICE_CLASSIFICATION_STALE",Assert.Throws<PracticeImportRejected>(()=>M.Prepare(input,Current() with{SourceId="different"},[one,two,other])).Message);
        Assert.Equal("PRACTICE_CLASSIFICATION_TAXONOMY",Assert.Throws<PracticeImportRejected>(()=>M.Prepare(Edit(mappings:[new(Tax("unknown"),canonical)]),Current(),[one,two,other])).Message);
    }
    [Fact]
    public void RejectsCrossTrackNumberAndDuplicateMappings()
    {
        var one=Tax("Вероятность");var canonical=Tax("Теория вероятностей");
        Assert.True(M.ValidRequest(new(M.Schema,[Edit(mappings:[new(one,canonical)])])));
        Assert.False(M.ValidRequest(new(M.Schema,[Edit(mappings:[new(one,canonical with{Number=5})])])));
        Assert.False(M.ValidRequest(new(M.Schema,[Edit(mappings:[new(one,canonical with{Exam="ОГЭ"})])])));
        Assert.False(M.ValidRequest(new(M.Schema,[Edit(mappings:[new(one,canonical),new(one,canonical)])])));
        Assert.False(M.ValidRequest(new(M.Schema,[Edit(),Edit()])));
        Assert.False(M.ValidRequest(new(M.Schema,[Edit() with{ExpectedRevision=0}])));
        Assert.False(M.ValidRequest(new(M.Schema,[Edit() with{ExpectedDigest="fake"}])));
        Assert.False(M.ValidRequest(new(M.Schema,[Edit() with{Assessment=null,Mappings=[]}])));
    }
    [Fact]
    public void ExistingDifficultyCannotBeSilentlyOverwrittenAndNoOpRejected()
    {
        var one=Tax("Вероятность");
        Assert.Equal("PRACTICE_CLASSIFICATION_DIFFICULTY_EXISTS",Assert.Throws<PracticeImportRejected>(()=>M.Prepare(Edit() with{ExpectedDifficulty="Лёгкий"},Current("Лёгкий"),[one])).Message);
        Assert.Equal("PRACTICE_CLASSIFICATION_NO_CHANGE",Assert.Throws<PracticeImportRejected>(()=>M.Prepare(Edit() with{ExpectedDifficulty="Средний"},Current("Средний"),[one])).Message);
    }
    [Fact]
    public void GenericRubricIsSubjectAndExamNeutralWithoutCrossScopeMoves()
    {
        var old=Tax("Probability") with{Exam="ОГЭ",Subject="Информатика",Number=7};
        var target=old with{Topic="Прототип"};
        var stored=Current() with{Exam=old.Exam,Subject=old.Subject,Number=old.Number,Topic=old.Topic};
        var edit=Edit(mappings:[new(old,target)]) with{Assessment=Review() with{Method=M.GeneralRubric}};
        Assert.True(M.ValidRequest(new(M.Schema,[edit])));Assert.Equal(target,M.Prepare(edit,stored,[old]).Change.NewPrimary);
        Assert.Equal("PRACTICE_CLASSIFICATION_SCOPE",Assert.Throws<PracticeImportRejected>(()=>M.Prepare(edit with{Assessment=Review()},stored,[old])).Message);
        Assert.False(M.ValidRequest(new(M.Schema,[edit with{Mappings=[new(old,target with{Subject="Математика"})]}])));
    }
    [Fact]
    public void ReceiptRequiresFullMatchingLedgerAndRevisionLineage()
    {
        var w=Guid.NewGuid();var old=Tax("Вероятность");var target=Tax("Теория вероятностей");var e=Edit(mappings:[new(old,target)]);var request=new M.Request(M.Schema,[e]);
        var p=M.Prepare(e,Current(),[old]);var digest=M.Hash(new{kind=M.Schema,request});var c=p.Change;
        var evidence=new M.LedgerEvidence(M.Schema,e.Provider,e.SourceId,c.OldPrimary,c.NewPrimary,c.OldDifficulty,c.NewDifficulty,c.Assessment,"estimated",c.Mappings,p.Classifications);
        var row=new M.LedgerRow(e.TaskId,c.NewRevision,c.OldRevision,c.OldDigest,c.NewDigest,JsonSerializer.Serialize(evidence,M.Json),c.OldDigest,c.NewDigest,c.NewRevision,e.Provider,e.SourceId,c.OldPrimary.Exam,c.OldPrimary.Subject,c.OldPrimary.Number,c.OldPrimary.Topic,c.OldPrimary.Subtopic,c.OldDifficulty,c.NewPrimary.Topic,c.NewPrimary.Subtopic,c.NewDifficulty);
        var snapshot=M.SnapshotDigest(w,digest,[c]);
        Assert.True(M.VerifiedCommitted(w,request,digest,snapshot,[row]));
        Assert.False(M.VerifiedCommitted(w,request,digest,snapshot,[]));
        Assert.False(M.VerifiedCommitted(w,request,digest,snapshot,[row with{NewRevisionDigest=Digest}]));
        Assert.False(M.VerifiedCommitted(w,request,digest,snapshot,[row with{LatestRevision=1}]));
        Assert.False(M.VerifiedCommitted(w,request,digest,snapshot,[row with{Evidence=JsonSerializer.Serialize(evidence with{SourceId="forged"},M.Json)}]));
        Assert.False(M.VerifiedCommitted(w,request,digest,Digest,[row]));
    }
    [Fact]
    public async Task OrdinaryImportRejectsReservedClassificationReceiptProviderBeforeWrite()
    {
        var dir=Directory.CreateTempSubdirectory("qa-reserved-classification-");try{
            var path=Path.Combine(dir.FullName,"manifest.json");
            await File.WriteAllTextAsync(path,JsonSerializer.Serialize(new{schemaVersion=1,source=new{provider=M.ReceiptProvider,snapshotId=new string('a',64)},tasks=Array.Empty<object>(),assets=Array.Empty<object>(),variants=Array.Empty<object>(),skills=Array.Empty<object>(),quarantine=Array.Empty<object>()}));
            Assert.Equal("PRACTICE_IMPORT_RESERVED_PROVIDER",(await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeImport.LoadAsync(path,CancellationToken.None))).Message);
        }finally{dir.Delete(true);}
    }
    [Fact]
    public void SchemaCannotContainPrivateContentOrUnboundedFreeText()
    {
        var request=new M.Request(M.Schema,[Edit()]);var json=JsonSerializer.Serialize(request,M.Json);
        Assert.Throws<JsonException>(()=>JsonSerializer.Deserialize<M.Request>(json.Replace("\"sourceId\":","\"statement\":[],\"sourceId\":"),M.Json));
        Assert.False(M.ValidRequest(request with {Entries=[Edit() with{Assessment=Review() with{ReviewReason=new string('x',601)}}]}));
    }
}
