using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeCurrentSourceMembershipTests
{
    [Theory]
    [InlineData(@"\dfrac{1}{\sqrt{5}-2}",@"\frac1{\sqrt5-2}")]
    [InlineData(@"\sqrt{\dfrac{1}{9}\cdot x^{4}y^{6}}",@"\sqrt{\frac19\cdot x^4y^6}")]
    [InlineData(@"\left(\sqrt{8}-3\right) \left(\sqrt{8}+3\right)",@"(\sqrt8-3)(\sqrt8+3)")]
    [InlineData(@"\sqrt{a^2+2ab+b^2}",@"\sqrt{a^{2}+2ab+b^{2}}")]
    public void CurrentSourceMathPreservesOnlyExplicitTexPresentation(string a,string b)
    {
        var key=PracticeCurrentSourceMathV1.Key(a);Assert.NotNull(key);Assert.Equal(key,PracticeCurrentSourceMathV1.Key(b));
    }
    [Theory]
    [InlineData(@"\sqrt{8}",@"\sqrt{9}")]
    [InlineData(@"\frac{3}{2}",@"\frac{2}{3}")]
    [InlineData(@"2x",@"2\cdot x")]
    [InlineData(@"a+b",@"b+a")]
    [InlineData(@"\sqrt{a^2}",@"\sqrt{a}^2")]
    [InlineData(@"(a+b)^2",@"a+b^2")]
    public void CurrentSourceMathDoesNotEquateDifferentStructure(string a,string b)
    {
        var x=PracticeCurrentSourceMathV1.Key(a);var y=PracticeCurrentSourceMathV1.Key(b);Assert.NotNull(x);Assert.NotNull(y);Assert.NotEqual(x,y);
    }
    [Theory]
    [InlineData(@"\sqrt10")]
    [InlineData(@"\sqrt{2")]
    [InlineData(@"\sin{x}")]
    [InlineData(@"\left(2+3)")]
    [InlineData(@"(2+3\right)")]
    [InlineData(@"1 2")]
    [InlineData(@"2++3")]
    [InlineData(@"x^12")]
    [InlineData(@"a=b")]
    [InlineData(@"\frac{1}")]
    [InlineData(@"\frac{a}{b}/2")]
    public void CurrentSourceMathRejectsUnsupportedSyntax(string math)=>Assert.Null(PracticeCurrentSourceMathV1.Key(math));
    [Fact]
    public void CurrentSourceTypedNativeKeyRequiresExactPromptAndAssignments()
    {
        var b=JsonSerializer.SerializeToElement(new object[]{new{type="text",text="Найдите значение выражения"},new{type="math",latex=@"\sqrt{a^2}",display=true},new{type="text",text="при a = 2."}});
        var k=PracticeBankMetadataBackfill.NativeCurrentSourceKey(b);Assert.NotNull(k);
        Assert.Equal(k,PracticeBankMetadataBackfill.RawCurrentSourceKey(@"Найдите значение выражения $\sqrt{a^{2}}$ при $a=2$."));
        Assert.NotEqual(k,PracticeBankMetadataBackfill.RawCurrentSourceKey(@"Найдите значение выражения $\sqrt{a^{2}}$ при $a=3$."));
        Assert.Null(PracticeBankMetadataBackfill.RawCurrentSourceKey(@"Вычислите $\sqrt{a^2}$ при $a=2$."));
        Assert.Null(PracticeBankMetadataBackfill.RawCurrentSourceKey(@"Найдите значение выражения $\sqrt{a^2}$ при $a=2$. xx"));
        var invalid=JsonSerializer.SerializeToElement(new object[]{new{type="text",text="Найдите значение выражения"},new{type="math",latex=@"\sqrt{a^2}",display=false}});
        Assert.Null(PracticeBankMetadataBackfill.NativeCurrentSourceKey(invalid));
    }
    [Fact]
    public void CurrentSourceProofCannotAssertHistoricalOriginOrPrivateReview()
    {
        const string raw="2d8db78d1ce4af480c07d7581a45bf382f3d4bc3439277f9dd174effecd3a50c",witness="f3a5e4473a08ec0958cabc997427611d9e7b148db7f5952e9676666eaf48225f",observation="0ec0c4e305b4fd322cf7fc570d4e1dcd2ba608e4aa98f659377aaee72de16bc0";
        var digest=new string('a',64);var w=Guid.NewGuid();var id=Guid.NewGuid();var old="pdf:45dd39d4b961c7456a83d1a82eaa829f5104880b964290b014ad712a973ef008:1";
        var p=new PracticeBankMetadataBackfill.CurrentSourceProof("captures/"+witness+".json",witness,"captures/"+observation+".json",observation,digest,digest,false,false);
        var row=new PracticeBankMetadataBackfill.Entry(id,"bank-zadach-pdf",old,1,digest,[]);
        var e=new PracticeBankMetadataBackfill.Evidence("reviewed-current-source-membership-v1",w,id,row.Provider,old,1,digest,Guid.NewGuid().ToString("D"),"exact-reviewed-current-statement","Банк ОГЭ","bank-zadach-bank-oge","https://bank-zadach.ru/task/synthetic-card",null,"TAS source observation agent","TAS independent structural reviewer","captures/"+raw+".json",raw,"current-source-membership-only-reviewed",Checks:new(){["identity"]=true,["statement"]=true,["figures"]=true,["bankBadge"]=true,["sourceCorpus"]=true,["currentScope"]=true},EvidencePageUrl:"https://bank-zadach.ru/tasks/959b487a-435a-485c-b978-d2a31841f43f",CurrentSource:p);
        Assert.True(PracticeBankMetadataBackfill.CurrentSourceIdentity(e,row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{HistoricalImportOriginVerified=true}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{PrivateContentReviewed=true}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{CurrentSource=p with{ObservationSha256=digest}},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{Type="exact-pdf-source-attribution-v1"},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{BankId="bank-zadach-fipi"},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e with{Reviewer="unverified"},row));
        Assert.False(PracticeBankMetadataBackfill.CurrentSourceIdentity(e,row with{SourceId=old+"0"}));
        var options=new JsonSerializerOptions(JsonSerializerDefaults.Web);var n=System.Text.Json.Nodes.JsonNode.Parse(JsonSerializer.Serialize(p,options))!.AsObject();n.Remove("historicalImportOriginVerified");
        Assert.Throws<JsonException>(()=>JsonSerializer.Deserialize<PracticeBankMetadataBackfill.CurrentSourceProof>(n.ToJsonString(),options));
    }

}

public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaCurrentSourceStructuralDuplicateAcrossTaxonomiesRejected()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var life=new CancellationTokenSource(TimeSpan.FromMinutes(3));var ct=life.Token;
        await ResetAsync(factory);var owner=await SeedAsync(factory,"qa-current-source-structural","qa-current-source-owner@example.invalid","owner");
        var w=owner.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-current-source-structural-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
            var tasks=Enumerable.Range(1,2).Select(n=>new PracticeImportTask(PracticePdfSourceAttributionTests.Source(n),PracticePdfSourceAttributionTests.Page,
                n==1?"ОГЭ":"ЕГЭ (базовый уровень)","Математика",n==1?8:16,"QA","",null,null,
                [new("bank-not-verified","Банк не установлен (PDF)",PracticePdfSourceAttributionTests.Page,null)],
                [new("text","Найдите значение выражения",null,null,null,null),new("math",null,n==1?@"\sqrt{8}":@"\sqrt{9}",null,true,null)],new("exact",["SYNTHETIC_ANSWER"],null),
                [new("Synthetic",[new("text","Synthetic solution",null,null,null,null)])],null,null,null,
                new(PracticePdfSourceAttributionTests.HistoricalSha,n,"human-reviewed"))).ToArray();
            var provider=PracticePdfSourceAttributionTests.Provider;var path=Path.Combine(root.FullName,"import.json");
            await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(new PracticeImportManifest(1,new(provider,"qa-current-source-structural"),tasks,[],[],[],null,null),PracticePdfSourceAttributionTests.Json),ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);
            var id=PracticeImport.StableId(w,provider,"task",tasks[0].SourceId);var second=PracticeImport.StableId(w,provider,"task",tasks[1].SourceId);
            var e=new PracticeBankMetadataBackfill.Evidence("reviewed-current-source-membership-v1",w,id,provider,tasks[0].SourceId,1,new string('a',64),null,"","","","",null,"","","","", "");
            await PracticeBankMetadataBackfill.RequireCurrentSourceUniqueAsync(db,w,[e],ct);
            // Different exam/number/punctuation/display/TeX spelling. Same ordered
            // supported public mathematical structure must reject before any write.
            var duplicate=JsonSerializer.Serialize(new object[]{new{type="text",text="Найдите значение выражения."},new{type="math",latex=@"\sqrt8",display=false}},PracticePdfSourceAttributionTests.Json);
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskRevisions\" SET statement=CAST({duplicate} AS jsonb) WHERE workspace_id={w} AND task_id={second} AND revision=1",ct);
            var failure=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireCurrentSourceUniqueAsync(db,w,[e],ct));
            Assert.Contains("CURRENT_SOURCE_AMBIGUOUS_CURRENT",failure.Message);
            Assert.Equal(0,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND revision=2").SingleAsync(ct));
        }
        finally{root.Delete(true);}
    }
}
