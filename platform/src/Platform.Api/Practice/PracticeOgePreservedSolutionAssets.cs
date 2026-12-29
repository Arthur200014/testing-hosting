using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

internal static partial class PracticeBankMetadataBackfill
{
    // Dedicated reviewed complete probability corpus. An existing image in a
    // private solution is preserved as an opaque link, not inspected or judged.
    // The original strict no-media attribution modes remain unchanged.
    private const string AttributionOgePreservedSolution="exact-oge-slug-native-prose-preserve-private-solution-media-v2";
    private const string OgeReviewedShapeSha="b241df0b23a636da1e11f50c13c12ba7e4e702d15a974ff7bb5b059e224d5696";
    private const string OgeReviewedAssetSetSha="4c071bef7b2dcbe41aef954d60f89fd001a57eb591f910988f62859b6f49b6b9";
    private const string EmptyAssetSetSha="4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945";
    private static readonly Guid OgeReviewedImageTask=new("f4151b56-b0c7-bd25-1a88-347ad48c2564");
    private const string OgeReviewedImageDigest="ae91c9e8360b5f8b76ab36b9de8f02c91f03403c5c2d0dc54b50b6c4241ca970";
    internal sealed record OgePreservedSolutionProof(string ShapeFile,string ShapeSha256,int AssetCount,string AssetRefSetSha256,
        [property:JsonRequired] bool PrivateContentReviewed,[property:JsonRequired] bool PrivateSolutionAssetRefsPreserved);
    private static bool IsOgePreservedSolution(Evidence e)=>IsAttribution(e)&&e.Attribution!.CorpusMode==AttributionOgePreservedSolution;
    internal static bool ValidOgePreservedSolution(Entry row,PdfAttributionProof p)
    {
        if(p.CorpusMode!=AttributionOgePreservedSolution)return p.PreservedSolutionAssets is null;
        var image=row.TaskId==OgeReviewedImageTask;
        return p.PreservedSolutionAssets is {} a&&p.Exam=="ОГЭ"&&p.Subject==PracticeMathBlueprint.Subject&&p.Number==10&&p.SourceCount==13&&
            p.SourcePdfSha256=="add694d96d7eab1a892ca8e0144f2a1aebdfea076ab3e2c69f4bf713cc00b03d"&&a.ShapeSha256==OgeReviewedShapeSha&&a.ShapeFile=="captures/"+OgeReviewedShapeSha+".json"&&
            !a.PrivateContentReviewed&&a.PrivateSolutionAssetRefsPreserved&&a.AssetCount==(image?1:0)&&a.AssetRefSetSha256==(image?OgeReviewedAssetSetSha:EmptyAssetSetSha)&&
            (!image||row.ExpectedRevision==1&&row.ExpectedDigest==OgeReviewedImageDigest);
    }
    internal static void RequireOgePreservedSolutionBatch(Evidence[] all,int entries)
    {
        var special=all.Where(IsOgePreservedSolution).ToArray();if(special.Length==0)return;
        Need(entries==13&&all.Length==13&&special.Length==13&&special.Select(x=>x.Attribution!.HistoricalOrdinal).Order().SequenceEqual(Enumerable.Range(1,13))&&
            special.Count(x=>x.TaskId==OgeReviewedImageTask)==1&&special.Count(x=>x.Attribution!.PreservedSolutionAssets!.AssetCount==1)==1,"ATTRIBUTION_OGE_PRESERVED_FULL_BATCH");
    }
    private static async Task ValidateOgePreservedShapeAsync(string root,Entry row,PdfAttributionProof p,CancellationToken ct)
    {
        Need(ValidOgePreservedSolution(row,p),"ATTRIBUTION_OGE_PRESERVED_PROOF");var asset=p.PreservedSolutionAssets!;
        var bytes=await Bytes(SafeFile(root,asset.ShapeFile),64*1024,ct);Need(bytes.Length==8495&&Hash(bytes)==OgeReviewedShapeSha,"ATTRIBUTION_OGE_PRESERVED_SHAPE");
        using var doc=JsonDocument.Parse(bytes);var array=doc.RootElement;
        Need(UniqueKeys(array)&&array.ValueKind==JsonValueKind.Array&&array.GetArrayLength()==13,"ATTRIBUTION_OGE_PRESERVED_SHAPE");
        string[] fields=["acceptedAllNonemptyStrings","acceptedCount","acceptedIsList","acceptedItemTypes","acceptedTablesType","answerKeys","answerKind","assetCount","choicesType","classificationCount","classificationShapeKeys","contentDigest","revision","solutionAllNoAltAssets","solutionBlockKeys","solutionBlockTypes","solutionCount","specType","taskId"];
        var ids=new HashSet<Guid>();var found=false;int images=0;
        foreach(var s in array.EnumerateArray())
        {
            Need(ExactHomogeneousFields(s,fields),"ATTRIBUTION_OGE_PRESERVED_SHAPE");
            Need(s.GetProperty("taskId").TryGetGuid(out var id)&&ids.Add(id),"ATTRIBUTION_OGE_PRESERVED_SHAPE");
            var image=id==OgeReviewedImageTask;var count=s.GetProperty("assetCount").GetInt32();if(image)images++;
            Need(count==(image?1:0)&&s.GetProperty("answerKind").GetString()=="exact"&&s.GetProperty("acceptedCount").GetInt32()==2&&s.GetProperty("acceptedAllNonemptyStrings").ValueKind==JsonValueKind.True&&s.GetProperty("acceptedIsList").ValueKind==JsonValueKind.True&&
                s.GetProperty("classificationCount").GetInt32()==1&&s.GetProperty("choicesType").GetString()=="NoneType"&&s.GetProperty("specType").GetString()=="NoneType"&&s.GetProperty("acceptedTablesType").GetString()=="NoneType"&&
                s.GetProperty("solutionAllNoAltAssets").GetBoolean()!=image,"ATTRIBUTION_OGE_PRESERVED_SHAPE");
            if(id==row.TaskId){found=true;Need(s.GetProperty("revision").GetInt32()==row.ExpectedRevision&&s.GetProperty("contentDigest").GetString()==row.ExpectedDigest&&count==asset.AssetCount,"ATTRIBUTION_OGE_PRESERVED_STALE");}
        }
        Need(found&&images==1,"ATTRIBUTION_OGE_PRESERVED_SHAPE");
    }
    private static async Task RequireCurrentOgePreservedSolutionAsync(PlatformDbContext db,Guid w,Guid id,int rev,Evidence evidence,CancellationToken ct)
    {
        var p=evidence.Attribution!;var a=p.PreservedSolutionAssets!;
        if(a.AssetCount==0){await RequireCurrentAttributionAsync(db,w,id,rev,evidence,ct);return;}
        Need(id==OgeReviewedImageTask&&a.AssetCount==1&&a.AssetRefSetSha256==OgeReviewedAssetSetSha&&rev==1,"ATTRIBUTION_OGE_PRESERVED_PROOF");
        var content=await ReadCurrentOgePreservedStatementAsync(db,w,id,rev,p,evidence.SourceRef,evidence.ObservedSourceId,a.AssetRefSetSha256,91,ct);
        Need(content is not null,"ATTRIBUTION_OGE_PRESERVED_CURRENT_SCOPE");
        using var doc=JsonDocument.Parse(content);Need(ValidAttributionBlocks(doc.RootElement,p.CorpusMode)&&PracticeAliasFingerprintV1.Statement(doc.RootElement).StatementExactDigest==p.StatementExactDigest,"ATTRIBUTION_CURRENT_STATEMENT");
    }
    // Internal query is exposed only to the disposable existing PostgreSQL test
    // assembly. Request admission pins one exact real target and proof above.
    // No answer/solution payload or asset reference is returned; only public stmt.
    internal static async Task<string?> ReadCurrentOgePreservedStatementAsync(PlatformDbContext db,Guid w,Guid id,int rev,PdfAttributionProof p,string href,string? observed,string expectedRefSet,int altLength,CancellationToken ct)
    {
        return await db.Database.SqlQuery<string>($"""
            SELECT r.statement::text AS "Value" FROM platform."PracticeTaskRevisions" r
             JOIN platform."PracticeTaskAnswers" a USING(workspace_id,task_id,revision)
             WHERE r.workspace_id={w} AND r.task_id={id} AND r.revision={rev}
              AND r.source_url={p.ThematicUrl} AND r.exam={p.Exam} AND r.subject={p.Subject} AND r.number={p.Number} AND r.topic={p.Topic} AND r.subtopic={p.Subtopic}
              AND jsonb_typeof(r.statement)='array' AND jsonb_array_length(CASE WHEN jsonb_typeof(r.statement)='array' THEN r.statement ELSE '[]'::jsonb END)=1
              AND r.statement->0->>'type'='text' AND jsonb_typeof(r.statement->0->'text')='string'
              AND (SELECT count(*) FROM jsonb_object_keys(CASE WHEN jsonb_typeof(r.statement->0)='object' THEN r.statement->0 ELSE jsonb_build_object() END))=2
              AND r.stimulus_id IS NULL AND r.stimulus_position IS NULL AND r.family_id IS NULL
              AND r.answer_kind='exact' AND r.choices IS NULL AND r.answer_spec IS NULL AND a.answer->>'kind'='exact'
              AND jsonb_typeof(a.answer->'accepted')='array' AND jsonb_array_length(CASE WHEN jsonb_typeof(a.answer->'accepted')='array' THEN a.answer->'accepted' ELSE '[]'::jsonb END)=2
              AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(a.answer->'accepted')='array' THEN a.answer->'accepted' ELSE '[]'::jsonb END) v WHERE jsonb_typeof(v)<>'string' OR v='""'::jsonb)
              AND NOT EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(a.answer)='object' THEN a.answer ELSE jsonb_build_object() END) k WHERE k NOT IN ('kind','accepted','choices','spec','acceptedTables'))
              AND NULLIF(a.answer->'choices','null'::jsonb) IS NULL AND NULLIF(a.answer->'spec','null'::jsonb) IS NULL AND NULLIF(a.answer->'acceptedTables','null'::jsonb) IS NULL
              AND jsonb_typeof(a.solutions)='array' AND jsonb_array_length(CASE WHEN jsonb_typeof(a.solutions)='array' THEN a.solutions ELSE '[]'::jsonb END)=1
              AND jsonb_typeof(a.solutions->0)='object' AND jsonb_typeof(a.solutions->0->'blocks')='array'
              AND jsonb_array_length(CASE WHEN jsonb_typeof(a.solutions->0->'blocks')='array' THEN a.solutions->0->'blocks' ELSE '[]'::jsonb END)=4
              AND (NULLIF(a.solutions->0->'title','null'::jsonb) IS NULL OR jsonb_typeof(a.solutions->0->'title')='string')
              AND NOT EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(a.solutions->0)='object' THEN a.solutions->0 ELSE jsonb_build_object() END) k WHERE k NOT IN ('title','blocks'))
              AND a.solutions->0->'blocks'->0->>'type'='text' AND a.solutions->0->'blocks'->1->>'type'='image' AND a.solutions->0->'blocks'->2->>'type'='text' AND a.solutions->0->'blocks'->3->>'type'='math'
              AND NOT EXISTS(SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(a.solutions->0->'blocks')='array' THEN a.solutions->0->'blocks' ELSE '[]'::jsonb END) b WHERE
                 jsonb_typeof(b)<>'object' OR coalesce(b->>'type','') NOT IN ('text','math','image')
                 OR (b->>'type'='text' AND (jsonb_typeof(b->'text') IS DISTINCT FROM 'string' OR NULLIF(b->'assetId','null'::jsonb) IS NOT NULL OR NULLIF(b->'alt','null'::jsonb) IS NOT NULL))
                 OR (b->>'type'='math' AND (jsonb_typeof(b->'latex') IS DISTINCT FROM 'string' OR NULLIF(b->'assetId','null'::jsonb) IS NOT NULL OR NULLIF(b->'alt','null'::jsonb) IS NOT NULL))
                 OR (b->>'type'='image' AND (jsonb_typeof(b->'assetId') IS DISTINCT FROM 'string' OR (length(b->>'assetId')<>64 OR (b->>'assetId')~'[^0-9a-f]') OR jsonb_typeof(b->'alt') IS DISTINCT FROM 'string' OR length(b->>'alt')<>{altLength}
                    OR (SELECT count(*) FROM jsonb_object_keys(CASE WHEN jsonb_typeof(b)='object' THEN b ELSE jsonb_build_object() END))<>3
                    OR EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(b)='object' THEN b ELSE jsonb_build_object() END) k WHERE k NOT IN ('type','assetId','alt'))))
                 OR EXISTS(SELECT FROM jsonb_object_keys(CASE WHEN jsonb_typeof(b)='object' THEN b ELSE jsonb_build_object() END) k WHERE k NOT IN ('type','text','latex','assetId','display','alt')))
              AND (SELECT count(*) FROM platform."PracticeTaskAssets" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision))=1
              AND EXISTS(SELECT FROM platform."PracticeTaskAssets" x JOIN platform."PracticeAssets" pa ON (pa.workspace_id,pa.id)=(x.workspace_id,x.asset_id)
                 WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision) AND x.asset_id=a.solutions->0->'blocks'->1->>'assetId' AND pa.sha256=x.asset_id AND pa.media_type LIKE 'image/%'
                   AND encode(sha256(convert_to('["'||x.asset_id||'"]','UTF8')),'hex')={expectedRefSet})
              AND (SELECT count(*) FROM platform."PracticeTaskClassifications" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision))=1
              AND EXISTS(SELECT FROM platform."PracticeTaskClassifications" x WHERE (x.workspace_id,x.task_id,x.revision)=(r.workspace_id,r.task_id,r.revision)
                 AND (x.exam,x.subject,x.number,x.topic,x.subtopic)=(r.exam,r.subject,r.number,r.topic,r.subtopic))
              AND NOT EXISTS(SELECT FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" s ON (t.workspace_id,t.id,t.latest_revision)=(s.workspace_id,s.task_id,s.revision)
                 WHERE t.workspace_id={w} AND t.id<>{id} AND s.statement=r.statement)
              AND NOT EXISTS(SELECT FROM platform."PracticeTasks" t WHERE t.workspace_id={w} AND t.id<>{id} AND (t.source_id={href} OR t.source_id={observed}))
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskRevisions" s WHERE s.workspace_id={w} AND s.task_id<>{id} AND s.source_url={href})
              AND NOT EXISTS(SELECT FROM platform."PracticeTaskBanks" b WHERE b.workspace_id={w} AND b.task_id<>{id} AND b.source_ref={href})
            """).SingleOrDefaultAsync(ct);
    }
    internal static async Task RequirePreservedOgeCloneAsync(PlatformDbContext db,Guid w,Guid id,int old,int next,int count,CancellationToken ct)
    {
        Need(await db.Database.SqlQuery<bool>($"""
            SELECT (EXISTS(SELECT 1 FROM platform."PracticeTaskAnswers" a JOIN platform."PracticeTaskAnswers" b ON (b.workspace_id,b.task_id)=(a.workspace_id,a.task_id)
                       WHERE a.workspace_id={w} AND a.task_id={id} AND a.revision={old} AND b.revision={next} AND a.answer=b.answer AND a.solutions=b.solutions)
            AND (SELECT count(*) FROM platform."PracticeTaskAssets" WHERE workspace_id={w} AND task_id={id} AND revision={old})={count}
            AND (SELECT count(*) FROM platform."PracticeTaskAssets" WHERE workspace_id={w} AND task_id={id} AND revision={next})={count}
            AND NOT EXISTS(SELECT asset_id FROM platform."PracticeTaskAssets" WHERE workspace_id={w} AND task_id={id} AND revision={old} EXCEPT SELECT asset_id FROM platform."PracticeTaskAssets" WHERE workspace_id={w} AND task_id={id} AND revision={next})
            AND NOT EXISTS(SELECT asset_id FROM platform."PracticeTaskAssets" WHERE workspace_id={w} AND task_id={id} AND revision={next} EXCEPT SELECT asset_id FROM platform."PracticeTaskAssets" WHERE workspace_id={w} AND task_id={id} AND revision={old})) AS "Value"
            """).SingleAsync(ct),"ATTRIBUTION_OGE_PRESERVED_CLONE");
    }
}
