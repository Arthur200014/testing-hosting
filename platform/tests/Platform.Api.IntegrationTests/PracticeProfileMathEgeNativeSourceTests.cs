using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeProfileMathEgeNativeSourceTests
{
    [Fact]
    public void ProfileNativeMotionUsesOnlyObservedLiteralPresentation()
    {
        Assert.Equal("Пункт A, путь 1,5 км.",PracticeBankMetadataBackfill.RenderProfileMotion("Пункт $A,$ путь $1{,}5$ км."));
        Assert.Equal("Пункт B, путь 240-километровый 4,5 км.",PracticeBankMetadataBackfill.ProfileMotionPdfText("Пункт B , путь 240 -километровый 4 , 5 км."));
        Assert.Equal("AB , путь 1240 -километровый 14 , 5 км.",PracticeBankMetadataBackfill.ProfileMotionPdfText("AB , путь 1240 -километровый 14 , 5 км."));
        foreach(var invalid in new[]{"x$12$","$12$кг","_$12$","$12$\u0301","$D$","$1.25$","$1$$2$",@"$\frac{1}{2}$",@"$12\%$","$ 12$","$12","A  B"})
            Assert.Null(PracticeBankMetadataBackfill.RenderProfileMotion(invalid));
    }
    [Fact]
    public void ProfileNativeMathAdmitsOnlyExactReviewedNativeBlockShape()
    {
        static JsonElement B(string latex,bool display=true)=>JsonSerializer.SerializeToElement(new object[]{new{type="text",text="Найдите значение выражения."},new{type="math",latex,display}});
        foreach(var x in new[]{@"64^{\log_8\sqrt3}",@"\sqrt{65^2-56^2}",@"\sqrt[3]{49}\cdot\sqrt[6]{49}",@"5^{3\sqrt7-1}\cdot5^{1-\sqrt7}:5^{2\sqrt7-1}"})
            Assert.True(PracticeBankMetadataBackfill.ValidProfileNativeBlocks(B(x)));
        Assert.False(PracticeBankMetadataBackfill.ValidProfileNativeBlocks(B(@"\sqrt{65^2-56^2}",false)));
        Assert.False(PracticeBankMetadataBackfill.ValidProfileNativeBlocks(B(@"\sqrt{56^2-65^2}")));
        Assert.False(PracticeBankMetadataBackfill.ValidProfileNativeBlocks(B(@"64^{\log_{8}\sqrt{3}}")));
        Assert.False(PracticeBankMetadataBackfill.ValidProfileNativeBlocks(JsonSerializer.SerializeToElement(new[]{new{type="text",text="x $1$"}})));
        Assert.False(PracticeBankMetadataBackfill.ValidProfileNativeBlocks(JsonSerializer.SerializeToElement(new[]{new{type="text",text="text",alt="private"}})));
    }
    private static (PracticeBankMetadataBackfill.Entry row,PracticeBankMetadataBackfill.Evidence e,PracticeBankMetadataBackfill.PdfAttributionProof p,JsonElement blocks) ReviewedMotion()
    {
        const string pdf="eac387d05e9dd425ac0f19cbc4ced9aa6d520d65f44c54fb7aa6c60ed5bf1140",raw="2f656c08d3d3514743502514f026eab47db6a85e17822e9abbb1a33b64978ac8",witness="ee7de2eaca6f2098b059781d365c82a6021e1647774a83e3fc6c6d81a3226345";
        var digest=new string('a',64);var blocks=JsonSerializer.SerializeToElement(new[]{new{type="text",text="Synthetic condition."}});var fp=PracticeAliasFingerprintV1.Statement(blocks);
        var p=new PracticeBankMetadataBackfill.PdfAttributionProof(pdf,25,"pdfs/"+pdf+".pdf",pdf,25,42,"captures/"+witness+".json",witness,"https://bank-zadach.ru/tasks/c77fad85-bc01-4366-85c3-ebc7aac389c9","2026-12-29T01:55:21.347Z","ЕГЭ (профильный уровень)","Математика",10,"Текстовые задачи","Движение по прямой",fp.StatementExactDigest,"exact-reviewed-profile-mathege-native-v1",ProfileNativeSelection:new(fp.ReadingCandidateDigest));
        var row=new PracticeBankMetadataBackfill.Entry(Guid.NewGuid(),"bank-zadach-pdf","pdf:"+pdf+":25",1,digest,[]);var observed=Guid.NewGuid().ToString("D");
        var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",Guid.NewGuid(),row.TaskId,row.Provider,row.SourceId,1,digest,observed,"reviewed-source-attribution-only-v1","MathЕГЭ","bank-zadach-mathege","https://bank-zadach.ru/task/qa-reviewed-slug",null,"A","B","captures/"+raw+".jsonl",raw,"source-attribution-only-reviewed",Attribution:p);
        return(row,e,p,blocks);
    }
    [Fact]
    public void ProfileNativeRequiresPinnedMismatchedCorpusCountsAndExactFullSelectedOrdinals()
    {
        var (_,e,p,_)=ReviewedMotion();Assert.True(PracticeBankMetadataBackfill.ProfileNativeScopeIsReviewed(p,e));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeScopeIsReviewed(p with{SourceCount=43},e)); // raw count cannot replace original PDF count
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeScopeIsReviewed(p with{Exam="ЕГЭ (базовый уровень)"},e));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeScopeIsReviewed(p with{Subject="Физика"},e));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeScopeIsReviewed(p with{HistoricalOrdinal=24,SourcePdfOrdinal=24},e));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeScopeIsReviewed(p with{HistoricalPdfSha256=new string('b',64)},e));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeScopeIsReviewed(p with{WitnessSha256=new string('b',64)},e));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeScopeIsReviewed(p,e with{CaptureSha256=new string('b',64)}));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeScopeIsReviewed(p,e with{RawLabel="mathЕГЭ"}));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeScopeIsReviewed(p,e with{BankId="mathege"}));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeScopeIsReviewed(p,e with{RawLabel="МЦКО"}));
        var all=Enumerable.Range(25,16).Select(n=>e with{Attribution=p with{HistoricalOrdinal=n,SourcePdfOrdinal=n}}).ToArray();
        PracticeBankMetadataBackfill.RequireProfileNativeBatch(all,16);
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireProfileNativeBatch(all[..15],15));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireProfileNativeBatch(all[..15].Append(all[0]).ToArray(),16));
    }
    [Fact]
    public void ProfileNativeExactSelectedBindsImmutableCurrentCasAndActualSlug()
    {
        var (row,e,p,blocks)=ReviewedMotion();
        var s=new PracticeBankMetadataBackfill.ProfileNativeSelected(row.TaskId,row.SourceId,25,e.ObservedSourceId!,e.SourceRef,17,new string('d',64),e.RawLabel,blocks,p.StatementExactDigest,row.ExpectedRevision,row.ExpectedDigest,new string('e',64));
        Assert.True(PracticeBankMetadataBackfill.ProfileNativeSelectionMatches(row,e,s));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeSelectionMatches(row with{ExpectedRevision=2},e,s));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeSelectionMatches(row with{ExpectedDigest=new string('b',64)},e,s));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeSelectionMatches(row with{SourceId=row.SourceId+"1"},e,s));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeSelectionMatches(row,e with{SourceRef="https://bank-zadach.ru/task/"+e.ObservedSourceId},s));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeSelectionMatches(row,e with{ObservedSourceId=Guid.NewGuid().ToString("D")},s));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeSelectionMatches(row,e with{RawLabel="ФИПИ"},s));
        Assert.False(PracticeBankMetadataBackfill.ProfileNativeSelectionMatches(row,e with{Attribution=p with{ProfileNativeSelection=new(new string('b',64))}},s));
    }
}
public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaReviewedNativeMathReadingDuplicateAfterPlanRejectsAtomicApply()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var life=new CancellationTokenSource(TimeSpan.FromMinutes(3));var ct=life.Token;
        await ResetAsync(factory);var owner=await SeedAsync(factory,"qa-reviewed-native-reading","qa-reviewed-native-reading@example.invalid","owner");
        var w=owner.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-reviewed-native-reading-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();var json=PracticePdfSourceAttributionTests.Json;
            var provider=PracticePdfSourceAttributionTests.Provider;var page=PracticePdfSourceAttributionTests.Page;
            var statement=new PracticeImportBlock[]{new("text","Synthetic formula:",null,null,null,null),new("math",null,"F=kx",null,true,null),new("text","where values are given.",null,null,null,null)};
            var tasks=Enumerable.Range(1,2).Select(n=>new PracticeImportTask(PracticePdfSourceAttributionTests.Source(n),page,n==1?"ЕГЭ (базовый уровень)":"ОГЭ","Математика",n==1?4:10,"QA","",null,null,
                [new("bank-not-verified","Банк не установлен (PDF)",page,null)],n==1?statement:[new("text","Synthetic different condition.",null,null,null,null)],new("exact",["SYNTHETIC_ANSWER"],null),
                [new("Synthetic",[new("text","Synthetic solution",null,null,null,null)])],null,null,null,new(PracticePdfSourceAttributionTests.HistoricalSha,n,"human-reviewed"))).ToArray();
            var path=Path.Combine(root.FullName,"import.json");await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(new PracticeImportManifest(1,new(provider,"qa-reviewed-native-reading"),tasks,[],[],[],null,null),json),ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeBanks\"(workspace_id,bank_id,title) VALUES({w},'bank-zadach-fipi','ФИПИ')",ct);
            var id=PracticeImport.StableId(w,provider,"task",tasks[0].SourceId);var second=PracticeImport.StableId(w,provider,"task",tasks[1].SourceId);
            var current=await db.Database.SqlQuery<string>($"SELECT statement::text AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=1").SingleAsync(ct);
            using var cd=JsonDocument.Parse(current);var fp=PracticeAliasFingerprintV1.Statement(cd.RootElement);
            var digest=await db.Database.SqlQuery<string>($"SELECT content_digest AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=1").SingleAsync(ct);var sha=PracticePdfSourceAttributionTests.SourceSha;
            var p=new PracticeBankMetadataBackfill.PdfAttributionProof(sha,1,"pdfs/"+sha+".pdf",sha,1,1,"captures/"+sha+".json",sha,page,"2026-12-29T00:00:00Z","ЕГЭ (базовый уровень)","Математика",4,"QA","",fp.StatementExactDigest,"exact-reviewed-base04-formula-prose-v1","captures/"+sha+".json",sha,FormulaProseSelection:new("captures/"+sha+".json",sha,fp.ReadingCandidateDigest));
            var observed=PracticePdfSourceAttributionTests.UUID(1);
            var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",w,id,provider,tasks[0].SourceId,1,digest,observed,"reviewed-source-attribution-only-v1","ФИПИ","bank-zadach-fipi","https://bank-zadach.ru/task/"+observed,null,"A","B","captures/"+sha+".jsonl",sha,"source-attribution-only-reviewed",Attribution:p);
            // Synthetic already-loaded executor fixture: production HTTP first
            // requires the immutable whole source/PDF/receipt/witness selection.
            var row=new PracticeBankMetadataBackfill.Entry(id,provider,tasks[0].SourceId,1,digest,[new("bank-zadach-fipi","ФИПИ","evidence/"+sha+".json",sha)]);
            var input=new PracticeBankMetadataBackfill.Loaded(new(1,w,"qa-reviewed-native-reading",[row]),new string('a',64),new(){{id,[e]}});
            var plan=await PracticeBankMetadataBackfill.ExecuteAsync(db,input,false,ct);Assert.Single(plan.Changes);
            // Another taxonomy, distinct exact JSON and display mode, identical
            // public reading with text split: target immutable CAS stays intact.
            var duplicate=JsonSerializer.Serialize(new object[]{new{type="text",text="Synthetic"},new{type="text",text="formula:"},new{type="math",latex="F=kx",display=false},new{type="text",text="where values are given."}},json);
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskRevisions\" SET statement=CAST({duplicate} AS jsonb) WHERE workspace_id={w} AND task_id={second} AND revision=1",ct);
            var failure=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.ExecuteAsync(db,input,true,ct));Assert.Contains("ATTRIBUTION_FORMULA_PROSE_AMBIGUOUS_CURRENT",failure.Message);
            var profile=e with{Attribution=p with{CorpusMode="exact-reviewed-profile-mathege-native-v1",FormulaProseSelection=null,ProfileNativeSelection=new(fp.ReadingCandidateDigest)}};
            await using(var tx=await db.Database.BeginTransactionAsync(ct))
            {
                var key=$"tas-practice:catalog:{w:D}";await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key},0))",ct);
                var other=await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireReviewedNativeUniqueAsync(db,w,[profile],ct));Assert.Contains("ATTRIBUTION_PROFILE_NATIVE_AMBIGUOUS_CURRENT",other.Message);await tx.RollbackAsync(ct);
            }
            Assert.Equal(0,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND revision=2").SingleAsync(ct));
            Assert.Equal(1,await db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM platform.\"PracticeTaskBanks\" WHERE workspace_id={w} AND task_id={id} AND revision=1 AND bank_id='bank-not-verified'").SingleAsync(ct));
        }
        finally{root.Delete(true);}
    }
}
