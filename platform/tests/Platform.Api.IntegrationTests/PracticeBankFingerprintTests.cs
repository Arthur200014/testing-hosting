using System.Text.Json;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;

public sealed class PracticeBankFingerprintTests
{
    private static PracticeBankFingerprintAudit.TaskInput Fixture(bool unknown=false)=>new(
        new(Guid.Parse("00000000-0000-4000-8000-000000000001"),"fixture","pdf:"+new string('a',64)+":1",2,new string('b',64),
            "https://example.invalid/tasks/fixture","ОГЭ","Математика",8,"тема","",null,null,null,unknown,true),
        false,"[{\"type\":\"text\",\"text\":\"PRIVATE_SENTENCE\"}]", "choice",false,"[\"PRIVATE_CHOICE_1\",\"PRIVATE_CHOICE_2\"]",null);
    [Fact]
    public void ReadOnlyFingerprintOutputNeverContainsPublicContentOrPrivateAnswerFields()
    {
        var row=PracticeBankFingerprintAudit.CreateRow(Fixture(true));
        Assert.Equal("ready",row.FingerprintState);Assert.True(row.UnknownBank);Assert.Equal(64,row.StatementExactDigest!.Length);
        Assert.Equal(64,row.ReadingCandidateDigest!.Length);Assert.Equal(64,row.PublicAnswerShapeDigest!.Length);
        var text=JsonSerializer.Serialize(row,new JsonSerializerOptions(JsonSerializerDefaults.Web));
        Assert.DoesNotContain("PRIVATE_",text);Assert.DoesNotContain("accepted",text);Assert.DoesNotContain("solution",text);
        Assert.Equal(row.StatementExactDigest,PracticeBankFingerprintAudit.CreateRow(Fixture(false)).StatementExactDigest);
        Assert.DoesNotContain("PracticeTaskAnswers",PracticeBankFingerprintAudit.FingerprintSql);
    }
    [Fact]
    public void BankCatalogIsBoundedAndContainsOnlyActualGroupedIdentityMetadata()
    {
        var row=PracticeBankFingerprintAudit.CreateBankCatalogRow("actual-fipi","ФИПИ","ОГЭ","fixture",2);
        Assert.Equal("bankCatalog",row.Kind);Assert.Equal("actual-fipi",row.BankId);Assert.Equal(2,row.Tasks);
        Assert.DoesNotContain("PracticeTaskAnswers",PracticeBankFingerprintAudit.BankCatalogSql);
        Assert.Throws<PracticeBankAuditRejected>(()=>PracticeBankFingerprintAudit.CreateBankCatalogRow("x","title","МЦКО","fixture",1));
        Assert.Throws<PracticeBankAuditRejected>(()=>PracticeBankFingerprintAudit.CreateBankCatalogRow("x","title","ОГЭ","fixture",0));
    }
    [Fact]
    public void InvalidOrOverBoundShapeNeverClaimsSuccessfulFingerprint()
    {
        foreach(var fixture in new [] { Fixture() with{StatementOverBound=true},Fixture() with{PublicShapeOverBound=true},Fixture() with{StatementJson="[]"},Fixture() with{PublicChoicesJson="{\"unknown\":true}"} })
        {
            var row=PracticeBankFingerprintAudit.CreateRow(fixture);
            Assert.NotEqual("ready",row.FingerprintState);Assert.Null(row.StatementExactDigest);Assert.Null(row.ReadingCandidateDigest);Assert.Null(row.PublicAnswerShapeDigest);
        }
    }
}
