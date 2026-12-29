using System.Text.Json;
using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using Xunit;

namespace TestingHosting.Platform.IntegrationTests;
public sealed class PracticeOgePreservedSolutionAssetsTests
{
    [Fact]
    public void OgePreservedAssetProofIsExplicitAndBoundToReviewedShape()
    {
        const string pdf="add694d96d7eab1a892ca8e0144f2a1aebdfea076ab3e2c69f4bf713cc00b03d",shape="b241df0b23a636da1e11f50c13c12ba7e4e702d15a974ff7bb5b059e224d5696",empty="4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945";
        var digest=new string('a',64);var asset=new PracticeBankMetadataBackfill.OgePreservedSolutionProof("captures/"+shape+".json",shape,0,empty,false,true);
        var row=new PracticeBankMetadataBackfill.Entry(Guid.NewGuid(),"bank-zadach-pdf","pdf:"+pdf+":1",1,digest,[]);
        var p=new PracticeBankMetadataBackfill.PdfAttributionProof(pdf,1,"pdfs/"+pdf+".pdf",pdf,1,13,"captures/"+digest+".json",digest,"https://bank-zadach.ru/tasks/8811c2a6-b4af-4549-a0fb-59a6c848666b","2026-12-29T01:39:23.581Z","ОГЭ","Математика",10,"Теория вероятностей","Теория вероятностей",digest,"exact-oge-slug-native-prose-preserve-private-solution-media-v2",PreservedSolutionAssets:asset);
        Assert.True(PracticeBankMetadataBackfill.ValidOgePreservedSolution(row,p));
        Assert.False(PracticeBankMetadataBackfill.ValidOgePreservedSolution(row,p with{PreservedSolutionAssets=null}));
        Assert.False(PracticeBankMetadataBackfill.ValidOgePreservedSolution(row,p with{PreservedSolutionAssets=asset with{PrivateContentReviewed=true}}));
        Assert.False(PracticeBankMetadataBackfill.ValidOgePreservedSolution(row,p with{PreservedSolutionAssets=asset with{PrivateSolutionAssetRefsPreserved=false}}));
        Assert.False(PracticeBankMetadataBackfill.ValidOgePreservedSolution(row,p with{PreservedSolutionAssets=asset with{AssetCount=1,AssetRefSetSha256=digest}}));
        Assert.False(PracticeBankMetadataBackfill.ValidOgePreservedSolution(row,p with{PreservedSolutionAssets=asset with{ShapeSha256=digest}}));
        Assert.False(PracticeBankMetadataBackfill.ValidOgePreservedSolution(row,p with{Number=14}));
        Assert.False(PracticeBankMetadataBackfill.ValidOgePreservedSolution(row,p with{SourceCount=12}));
        Assert.False(PracticeBankMetadataBackfill.ValidOgePreservedSolution(row,p with{CorpusMode="exact-oge-slug-native-prose-v1"}));
        Assert.True(PracticeBankMetadataBackfill.ValidOgePreservedSolution(row,p with{CorpusMode="exact-oge-slug-native-prose-v1",PreservedSolutionAssets=null}));
        const string raw="996a963c8b67bd59817ba29e84359b4e67e7cbc1442b04411ed241ededf97268",witness="0d45855726da287d8dd8682382a9c64563fb18a4006b95512fe3fb885df32ad8";
        p=p with{WitnessSha256=witness};
        var e=new PracticeBankMetadataBackfill.Evidence("exact-pdf-source-attribution-v1",Guid.NewGuid(),row.TaskId,row.Provider,row.SourceId,1,digest,null,"reviewed-source-attribution-only-v1","Банк ОГЭ","bank-zadach-bank-oge","https://bank-zadach.ru/task/synthetic-card",null,"A","B","captures/"+raw+".jsonl",raw,"source-attribution-only-reviewed",Attribution:p);
        Assert.True(PracticeBankMetadataBackfill.OgeNativeScopeIsReviewed(p,e,raw,witness));
        Assert.True(PracticeBankMetadataBackfill.OgeNativeScopeIsReviewed(p with{CorpusMode="exact-oge-slug-native-prose-v1",PreservedSolutionAssets=null},e,raw,witness));
        Assert.False(PracticeBankMetadataBackfill.OgeNativeScopeIsReviewed(p with{Number=14},e,raw,witness));
        Assert.False(PracticeBankMetadataBackfill.OgeNativeScopeIsReviewed(p with{PreservedSolutionAssets=null},e,raw,witness));

        Assert.False(PracticeBankMetadataBackfill.OgeNativeScopeIsReviewed(p with{CorpusMode="exact-oge-slug-native-prose-v1"},e,raw,witness));
        var imageId=Guid.Parse("f4151b56-b0c7-bd25-1a88-347ad48c2564");
        var rows=Enumerable.Range(1,13).Select(n=>e with{TaskId=n==1?imageId:Guid.NewGuid(),Attribution=p with{HistoricalOrdinal=n,PreservedSolutionAssets=asset with{AssetCount=n==1?1:0}}}).ToArray();
        PracticeBankMetadataBackfill.RequireOgePreservedSolutionBatch(rows,13);
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireOgePreservedSolutionBatch(rows[..12],12));
        Assert.Throws<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequireOgePreservedSolutionBatch(rows[..12].Append(rows[0]).ToArray(),13));

    }
}

public sealed partial class TeacherSessionTests
{
    [PracticeQaLoopbackFact]
    public async Task PracticeQaOgePreservedPrivateAssetScopeRejectsWrongLinksAndCloneMutation()
    {
        if(!PracticeQaLoopbackFactAttribute.IsAllowed())throw new InvalidOperationException("Disposable database required.");
        using var life=new CancellationTokenSource(TimeSpan.FromMinutes(3));var ct=life.Token;
        await ResetAsync(factory);var owner=await SeedAsync(factory,"qa-oge-preserved-assets","qa-oge-preserved-owner@example.invalid","owner");
        var foreign=await SeedAsync(factory,"qa-oge-preserved-foreign","qa-oge-preserved-foreign@example.invalid","owner");
        var w=owner.WorkspaceId;var root=Directory.CreateTempSubdirectory("qa-oge-preserved-assets-");
        try
        {
            await using var scope=factory.Services.CreateAsyncScope();var db=scope.ServiceProvider.GetRequiredService<PlatformDbContext>();var store=scope.ServiceProvider.GetRequiredService<IPracticeAssetStore>();
            // Synthetic revision with no actual storage upload. Insert opaque test
            // metadata/link afterwards; verifier must never fetch image bytes.
            var provider=PracticePdfSourceAttributionTests.Provider;var source=PracticePdfSourceAttributionTests.Source(1);var page=PracticePdfSourceAttributionTests.Page;
            var t=new PracticeImportTask(source,page,"ОГЭ","Математика",10,"QA","",null,null,[new("bank-not-verified","Банк не установлен (PDF)",page,null)],
                [new("text","Synthetic public probability.",null,null,null,null)],new("exact",["0.5","0,5"],null),[new("Synthetic",[new("text","Synthetic private solution",null,null,null,null)])],null,null,null,new(PracticePdfSourceAttributionTests.HistoricalSha,1,"human-reviewed"));
            var path=Path.Combine(root.FullName,"import.json");var json=PracticePdfSourceAttributionTests.Json;
            await File.WriteAllBytesAsync(path,JsonSerializer.SerializeToUtf8Bytes(new PracticeImportManifest(1,new(provider,"qa-oge-preserved-assets"),[t],[],[],[],null,null),json),ct);
            await PracticeImport.ApplyAsync(db,store,w,await PracticeImport.LoadAsync(path,ct),0,ct);
            var id=PracticeImport.StableId(w,provider,"task",source);var asset=new string('b',64);var other=new string('c',64);var foreignAsset=new string('d',64);var alt=new string('x',91);
            var expected=Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new[]{asset})));
            foreach(var value in new[]{asset,other})await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeAssets\"(workspace_id,id,sha256,media_type,size_bytes) VALUES({w},{value},{value},'image/png',1)",ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeAssets\"(workspace_id,id,sha256,media_type,size_bytes) VALUES({foreign.WorkspaceId},{foreignAsset},{foreignAsset},'image/png',1)",ct);
            async Task Link(string key)=>_ = await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeTaskAssets\"(workspace_id,task_id,revision,asset_id) VALUES({w},{id},1,{key})",ct);
            async Task Unlink(string key)=>_ = await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM platform.\"PracticeTaskAssets\" WHERE workspace_id={w} AND task_id={id} AND revision=1 AND asset_id={key}",ct);
            async Task Solution(string key,string altText,bool extra=false)
            {
                object image=extra?new{type="image",assetId=key,alt=altText,text="extra"}:new{type="image",assetId=key,alt=altText};
                var solution=JsonSerializer.Serialize(new[]{new{title="synthetic",blocks=new object[]{new{type="text",text="Synthetic"},image,new{type="text",text="Synthetic"},new{type="math",latex="1+1",display=true}}}},json);
                await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskAnswers\" SET solutions=CAST({solution} AS jsonb) WHERE workspace_id={w} AND task_id={id} AND revision=1",ct);
            }
            var sha=PracticePdfSourceAttributionTests.SourceSha;var p=new PracticeBankMetadataBackfill.PdfAttributionProof(sha,1,"pdfs/"+sha+".pdf",sha,1,13,"",sha,page,"2026-12-29T00:00:00Z","ОГЭ","Математика",10,"QA","",sha);
            Task<string?> Read(string digest)=>PracticeBankMetadataBackfill.ReadCurrentOgePreservedStatementAsync(db,w,id,1,p,"https://bank-zadach.ru/task/synthetic-private-preservation","00000000-0000-4000-8000-000000000001",digest,91,ct);
            await Solution(asset,alt);await Link(asset);Assert.NotNull(await Read(expected));
            Assert.Null(await Read(new string('f',64)));
            await Unlink(asset);Assert.Null(await Read(expected));await Link(asset);
            await Link(other);Assert.Null(await Read(expected));await Unlink(other);
            await Solution(foreignAsset,alt);Assert.Null(await Read(expected));
            await Solution(asset,"wrong");Assert.Null(await Read(expected));
            await Solution(asset,alt,true);Assert.Null(await Read(expected));
            await Solution(asset,alt);Assert.NotNull(await Read(expected));
            var original=await db.Database.SqlQuery<string>($"SELECT statement::text AS \"Value\" FROM platform.\"PracticeTaskRevisions\" WHERE workspace_id={w} AND task_id={id} AND revision=1").SingleAsync(ct);
            var media=JsonSerializer.Serialize(new[]{new{type="image",assetId=asset,alt="synthetic"}});
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskRevisions\" SET statement=CAST({media} AS jsonb) WHERE workspace_id={w} AND task_id={id} AND revision=1",ct);Assert.Null(await Read(expected));
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskRevisions\" SET statement=CAST({original} AS jsonb) WHERE workspace_id={w} AND task_id={id} AND revision=1",ct);Assert.NotNull(await Read(expected));
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,content_digest)
                SELECT workspace_id,task_id,2,source_url,exam,subject,number,topic,subtopic,family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,{new string('f',64)} FROM platform."PracticeTaskRevisions" WHERE workspace_id={w} AND task_id={id} AND revision=1;
                INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions) SELECT workspace_id,task_id,2,answer,solutions FROM platform."PracticeTaskAnswers" WHERE workspace_id={w} AND task_id={id} AND revision=1;
                INSERT INTO platform."PracticeTaskAssets"(workspace_id,task_id,revision,asset_id) SELECT workspace_id,task_id,2,asset_id FROM platform."PracticeTaskAssets" WHERE workspace_id={w} AND task_id={id} AND revision=1;
                """,ct);
            await PracticeBankMetadataBackfill.RequirePreservedOgeCloneAsync(db,w,id,1,2,1,ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM platform.\"PracticeTaskAssets\" WHERE workspace_id={w} AND task_id={id} AND revision=2",ct);
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequirePreservedOgeCloneAsync(db,w,id,1,2,1,ct));
            await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO platform.\"PracticeTaskAssets\"(workspace_id,task_id,revision,asset_id) VALUES({w},{id},2,{asset})",ct);
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE platform.\"PracticeTaskAnswers\" SET solutions='[]'::jsonb WHERE workspace_id={w} AND task_id={id} AND revision=2",ct);
            await Assert.ThrowsAsync<PracticeImportRejected>(()=>PracticeBankMetadataBackfill.RequirePreservedOgeCloneAsync(db,w,id,1,2,1,ct));
            Assert.NotNull(await Read(expected));
        }
        finally{root.Delete(true);}
    }
}
