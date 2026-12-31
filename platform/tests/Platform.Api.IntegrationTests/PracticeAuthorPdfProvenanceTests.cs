using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;
using A=TestingHosting.Platform.Practice.PracticeAuthorPdfProvenance;
namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeAuthorPdfProvenanceTests
{
    private static PracticeImportTask Fixture(A.Scope scope,int n=1)
    {
        var p=new PracticeImportAuthorPdfEvidence(A.Schema,scope.PdfSha,scope.PdfBytes,scope.Pages,scope.Edition,scope.Author,scope.Title,scope.Publisher,$"{n}.1",5,1151,$"ans::{n}.1","42",["42"],5,"Текст к задачам 1.1–5.1",1,new string('d',64),[],scope.DraftSha,scope.EvidenceSha,scope.Reviewer,scope.IndependentReviewer,false);
        return new(scope.IdPrefix+":"+scope.PdfSha+":"+p.SectionId,scope.Publisher,scope.Exam,scope.Subject,n,"Практические задачи","QA",null,"Средний",[new(scope.BankId,scope.BankTitle,A.Ref(scope,p),null)],[new("text","QA shared text",null,null,null,null),new("text","QA question "+n,null,null,null,null)],new("exact",["42"],null),[new("QA solution",[new("text","QA answer 42",null,null,null,null)])],null,scope.BankId+":"+scope.PdfSha+":group:1",n,null,p);
    }
    [Fact] public void RequiresRegisteredTypedAuthorEvidenceAndExactLinkedGroup()
    {
        var s=A.Scopes.Single();var t=Fixture(s);var p=t.AuthorPdfEvidence!;var assets=new Dictionary<string,PracticeImportAsset>();Assert.True(A.ValidTask(s,t,assets));
        Assert.False(A.ValidTask(s,t with{AuthorPdfEvidence=null},assets));Assert.False(A.ValidTask(s,t with{AuthorPdfEvidence=p with{PdfSha256=new string('a',64)}},assets));Assert.False(A.ValidTask(s,t with{AuthorPdfEvidence=p with{QuestionPage=s.Pages+1}},assets));Assert.False(A.ValidTask(s,t with{AuthorPdfEvidence=p with{AnswerDestination="ans::2.1"}},assets));Assert.False(A.ValidTask(s,t with{AuthorPdfEvidence=p with{OfficialFipiPerCardIdentityVerified=true}},assets));Assert.False(A.ValidTask(s,t with{AuthorPdfEvidence=p with{Figures=[new(new string('f',64),1,5,12)]}},assets));
        Assert.False(A.ValidTask(s,t with{SourceUrl="https://bank-zadach.ru/tasks/qa"},assets));Assert.False(A.ValidTask(s,t with{Memberships=[new("bank-zadach-fipi","ФИПИ",A.Ref(s,p),null)]},assets));
        var group=Enumerable.Range(1,5).Select(n=>Fixture(s,n)).ToArray();Assert.True(A.ValidGroups(group));Assert.False(A.ValidGroups(group[..4]));Assert.False(A.ValidGroups([..group[..4],group[4] with{Statement=[new("text","different shared text",null,null,null,null),group[4].Statement[1]]}]));
        var m=new PracticeImportManifest(1,new(s.Provider,"review"),group,[],[],[],null,null,true);Assert.Equal("PRACTICE_AUTHOR_PDF_UNREGISTERED_PROOF",Assert.Throws<PracticeImportRejected>(()=>A.Validate(m,new string('e',64))).Message);
        Assert.Equal("PRACTICE_AUTHOR_PDF_UNREGISTERED_PROOF",Assert.Throws<PracticeImportRejected>(()=>A.Validate(m with{Source=new("generic","review")},new string('e',64))).Message);
        var ordinary=t with{SourceId="ordinary-qa",AuthorPdfEvidence=null,Memberships=[new("qa","QA",null,null)],StimulusId=null,Position=null};Assert.Null(A.Validate(m with{Source=new("generic","review"),Tasks=[ordinary]},new string('e',64)));
    }
    [Fact] public async Task RegisteredExactAuthorPackageOptionalLocalProof()
    {
        var path=Environment.GetEnvironmentVariable("TAS_AUTHOR_PDF_LOCAL_PACKAGE");if(string.IsNullOrEmpty(path))return;
        var dir=Directory.CreateTempSubdirectory("qa-author-pdf-load-");try{var loaded=await PracticeOwnerImportEndpoints.LoadZipAsync(await File.ReadAllBytesAsync(path),dir.FullName,CancellationToken.None);Assert.Equal(15,loaded.Content.Summary.Tasks);Assert.Equal(4,loaded.Content.Summary.Assets);Assert.Equal(3,loaded.Content.Manifest.Tasks.Select(t=>t.StimulusId).Distinct().Count());Assert.All(loaded.Content.Manifest.Tasks,t=>Assert.False(t.AuthorPdfEvidence!.OfficialFipiPerCardIdentityVerified));}finally{dir.Delete(true);}
    }
}
