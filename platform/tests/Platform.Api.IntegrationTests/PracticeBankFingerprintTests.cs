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
    [Fact]
    public void MathStructureProfilesAreConservativeAndPublicOnly()
    {
        const string expression="Найдите значение выражения.",equation="Найдите корень уравнения.";
        string? D(string tex,int n=16)=>PracticeMathStructureV1.Digest(n==17?equation:expression,tex,n);
        Assert.Equal("ace612868972c3190468b5961020ab5d089f191c2e89c03a874c804bbb9465c8",D(@"\sqrt{18}\cdot\sqrt{2}"));
        Assert.Equal(D(@"\sqrt{18}\cdot\sqrt{2}"),D(@"\sqrt{18}*\sqrt{2}"));
        Assert.Equal("9ca4cf7706a1eda8e7c63073c04c9b4c27ea06693a76e499ac6605b568ed77fe",D(@"\log_{3}(9)"));
        Assert.Equal(D(@"\log_{3}(9)"),D(@"\log_{3}9"));
        Assert.Equal("b991bfb65de66c35caacd3026e66389d4365865faca24e350261aaed8988b195",D("4^{2x-1}=8",17));
        Assert.Equal(D("4^{2x-1}=8",17),D(@"4^{2\cdot x-1}=8",17));
        Assert.Equal("c5fe4690cb08aa6744f6fb41d30acedca3a7fe7b35fb695798614d16b8a625a4",D(@"2\frac{3}{4}+5",14));
        Assert.Equal(D(@"2\frac{3}{4}+5",14),D(@"2\dfrac{3}{4}+5",14));
        Assert.NotEqual(D(@"2\frac{3}{4}+5",14),D(@"2*\frac{3}{4}+5",14));
        Assert.Null(D(@"2\frac{3}{2}",14));Assert.Null(D(@"2\frac{1}{0}",14));Assert.Null(D(@"0\frac{1}{2}",14));
        Assert.Equal(D(@"\frac{1{,}2}{3}"),D(@"\dfrac{1.2}{3}"));
        Assert.Equal(D(@"\left(2+3\right)"),D("(2+3)"));
        foreach(var invalid in new[]{"1 2","2++3",@"\frac{1}{2",@"\frac12","a+b",@"\sin(2)",@"\log_2 3^2",@"\log_{2}3x",@"\log_{2}x(x+1)","1/2x",@"1\div 2(x+1)",@"\left(2)+(3\right)",@"2\frac{3}{4}","x^12","2^","2\0x".Replace("\\0","\0")})
            Assert.Null(D(invalid));
        Assert.Null(D("1=2=3",17));
        foreach(var pair in new[]{("2+3","3+2"),("x+x","2x"),("x/x","1"),(@"\sqrt{x^2}","x"),(@"\frac{1}{2}",@"\frac{2}{1}"),("2*(3+4)","2*3+4")})
        {Assert.NotNull(D(pair.Item1));Assert.NotNull(D(pair.Item2));Assert.NotEqual(D(pair.Item1),D(pair.Item2));}
        Assert.NotEqual(D("x=2",17),D("2=x",17));
        var input=Fixture(true);input=input with{Metadata=input.Metadata with{Exam="ЕГЭ (базовый уровень)",Number=16},
            StatementJson=JsonSerializer.Serialize(new object[]{new{type="text",text=expression},new{type="math",latex=@"\sqrt{18}\cdot\sqrt{2}",display=true}})};
        var output=PracticeBankFingerprintAudit.CreateRow(input);Assert.Equal(PracticeMathStructureV1.Version,output.MathStructureVersion);
        Assert.Equal(D(@"\sqrt{18}\cdot\sqrt{2}"),output.MathStructureDigest);
        var encoded=JsonSerializer.Serialize(output);Assert.DoesNotContain("sqrt",encoded);Assert.DoesNotContain("PRIVATE_",encoded);
        Assert.Null(PracticeBankFingerprintAudit.CreateRow(input with{Metadata=input.Metadata with{Exam="ОГЭ"}}).MathStructureDigest);
        Assert.Null(PracticeBankFingerprintAudit.CreateRow(input with{Metadata=input.Metadata with{StimulusId="synthetic"}}).MathStructureDigest);
    }
    [Fact]
    public void BankIdentityRegistrySqlIsLiteralWorkspaceScopedAndContainsNoTaskContents()
    {
        var sql=PracticeBankFingerprintAudit.BankIdentityRegistrySql;
        Assert.Contains("b.workspace_id=@workspace",sql);
        Assert.Contains("b.title=ANY(@titles)",sql);
        Assert.Contains("LEFT JOIN",sql);
        Assert.Contains("count(DISTINCT m.task_id) FILTER",sql);
        Assert.Contains("t.latest_revision=m.revision",sql);
        Assert.DoesNotContain("PracticeTaskAnswers",sql);
        Assert.DoesNotContain("statement",sql,StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("source_id",sql,StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("source_ref",sql,StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("student",sql,StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("INSERT",sql,StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("UPDATE",sql,StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("DELETE",sql,StringComparison.OrdinalIgnoreCase);
    }
}
