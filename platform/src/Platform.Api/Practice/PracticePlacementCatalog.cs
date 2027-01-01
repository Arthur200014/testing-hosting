using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
namespace TestingHosting.Platform.Practice;
internal sealed record PracticePlacedPinRow(Guid Id,int Revision,Guid? PlacementId)
{internal PracticeTaskPin Pin()=>new(Id,Revision,PlacementId);}
internal sealed record PracticePlacementCatalogRow(Guid Id,int Revision,Guid? PlacementId,string SourceId,string? SourceUrl,string Exam,string Subject,int Number,string Topic,string Subtopic,string? Difficulty,string Provider,string BanksJson,string StatementJson,string AnswerKind,string? ChoicesJson,string? AnswerSpecJson,string? FamilyId,string? StimulusId,int? StimulusPosition,int Total)
{
    internal object View()=>new{Id,Revision,PlacementId,SourceId,SourceUrl,Exam,Subject,Number,Topic,Subtopic,Difficulty,Provider,banks=PracticeEndpoints.Json(BanksJson),statement=PracticeEndpoints.Json(StatementJson),AnswerKind,choices=ChoicesJson is null?(JsonElement?)null:PracticeEndpoints.Json(ChoicesJson),answerSpec=AnswerSpecJson is null?(JsonElement?)null:PracticeEndpoints.Json(AnswerSpecJson),FamilyId,StimulusId,StimulusPosition,classifications=Array.Empty<object>()};
}
internal static class PracticePlacementCatalog
{
    internal static bool IsTrack(string exam,string subject)=>exam==PracticeMathBlueprint.Profile2027Exam&&subject==PracticeMathBlueprint.Subject;
    private const int MaxCandidates=50;
    internal static async Task<(PracticePlacementCatalogRow[] Rows,int Total)> Tasks(PlatformDbContext db,Guid w,int n,string topic,string subtopic,string difficulty,string search,string[] banks,int o,int l,CancellationToken ct)
    {
        var rows=await db.Database.SqlQuery<PracticePlacementCatalogRow>($"""
          WITH scope AS (SELECT * FROM platform."Practice2027CatalogOccurrences" c WHERE c.workspace_id={w} AND ({n}=0 OR c.number={n}) AND ({topic}='' OR c.topic={topic}) AND ({subtopic}='' OR c.subtopic={subtopic}) AND ({difficulty}='' OR c.difficulty={difficulty}) AND ({search}='' OR strpos(lower(c.source_id),lower({search}))>0 OR strpos(lower(c.statement::text),lower({search}))>0)),
          distinct_rows AS (SELECT DISTINCT ON (task_id,number) * FROM scope WHERE ({banks.Length}=0 OR bank_id=ANY({banks})) ORDER BY task_id,number,placement_id NULLS FIRST,source_id,bank_id)
          SELECT r.task_id AS "Id",r.revision AS "Revision",r.placement_id AS "PlacementId",r.source_id AS "SourceId",r.source_url AS "SourceUrl",r.exam AS "Exam",r.subject AS "Subject",r.number AS "Number",r.topic AS "Topic",r.subtopic AS "Subtopic",r.difficulty AS "Difficulty",r.provider AS "Provider",
          COALESCE((SELECT jsonb_agg(j ORDER BY j->>'bankId',j->>'sourceRef') FROM (SELECT DISTINCT jsonb_build_object('bankId',s.bank_id,'title',s.bank_title,'sourceRef',s.source_ref,'year',s.year) j FROM scope s WHERE s.task_id=r.task_id AND s.number=r.number AND s.bank_id IS NOT NULL) q),'[]'::jsonb)::text AS "BanksJson",
          r.statement::text AS "StatementJson",r.answer_kind AS "AnswerKind",r.choices::text AS "ChoicesJson",r.answer_spec::text AS "AnswerSpecJson",r.family_id AS "FamilyId",r.stimulus_id AS "StimulusId",r.stimulus_position AS "StimulusPosition",(count(*) OVER())::int AS "Total"
          FROM distinct_rows r ORDER BY r.number,r.topic,r.subtopic,r.task_id LIMIT {l} OFFSET {o}
          """).ToArrayAsync(ct);
        var total=rows.FirstOrDefault()?.Total??(o==0?0:await db.Database.SqlQuery<int>($"""SELECT count(DISTINCT (task_id,number))::int AS "Value" FROM platform."Practice2027CatalogOccurrences" c WHERE c.workspace_id={w} AND ({n}=0 OR c.number={n}) AND ({topic}='' OR c.topic={topic}) AND ({subtopic}='' OR c.subtopic={subtopic}) AND ({difficulty}='' OR c.difficulty={difficulty}) AND ({search}='' OR strpos(lower(c.source_id),lower({search}))>0 OR strpos(lower(c.statement::text),lower({search}))>0) AND ({banks.Length}=0 OR bank_id=ANY({banks}))""").SingleAsync(ct));return(rows,total);
    }
    internal static async Task<IResult> BankAvailability(PlatformDbContext db,Guid w,int n,string topic,string subtopic,string difficulty,string search,string[] banks,CancellationToken ct)
    {
        var rows=await db.Database.SqlQuery<PracticeBankAvailabilityRow>($"""
          WITH scope AS (SELECT task_id,number,bank_id,bank_title FROM platform."Practice2027CatalogOccurrences" c WHERE c.workspace_id={w} AND ({n}=0 OR c.number={n}) AND ({topic}='' OR c.topic={topic}) AND ({subtopic}='' OR c.subtopic={subtopic}) AND ({difficulty}='' OR c.difficulty={difficulty}) AND ({search}='' OR strpos(lower(c.source_id),lower({search}))>0 OR strpos(lower(c.statement::text),lower({search}))>0))
          SELECT 'total' AS "Kind",NULL::text AS "GroupId",NULL::text AS "Id",NULL::text AS "Title",count(DISTINCT(task_id,number))::int AS "Count",count(DISTINCT(task_id,number)) FILTER(WHERE {banks.Length}=0 OR bank_id=ANY({banks}))::int AS "SelectedCount" FROM scope
          UNION ALL SELECT 'bank','other',bank_id,bank_title,count(DISTINCT(task_id,number))::int,0 FROM scope WHERE bank_id IS NOT NULL GROUP BY bank_id,bank_title
          UNION ALL SELECT 'group','other',NULL,NULL,count(DISTINCT(task_id,number))::int,0 FROM scope WHERE bank_id IS NOT NULL
          """).ToArrayAsync(ct);var total=rows.Single(x=>x.Kind=="total");var bs=rows.Where(x=>x.Kind=="bank").OrderBy(x=>x.Title,StringComparer.Ordinal).ThenBy(x=>x.Id,StringComparer.Ordinal).Select(x=>new{id=x.Id,title=x.Title,groupId="other",count=x.Count}).ToArray();var group=rows.Single(x=>x.Kind=="group");return Results.Ok(new{exam=PracticeMathBlueprint.Profile2027Exam,subject=PracticeMathBlueprint.Subject,total=total.Count,selectedTotal=total.SelectedCount,banks=bs,groups=bs.Length==0?Array.Empty<object>():[new{id="other",title="Другие источники",count=group.Count,bankIds=bs.Select(x=>x.id).ToArray()}],relatedSource=(object?)null});
    }
    internal static async Task<List<PracticeTaskPin>> Candidates(PlatformDbContext db,Guid w,int number,string topic,string subtopic,string difficulty,string[] banks,string seed,CancellationToken ct)
    {
        var rows=await db.Database.SqlQuery<PracticePlacedPinRow>($"""
          SELECT task_id AS "Id",revision AS "Revision",placement_id AS "PlacementId" FROM (
            SELECT DISTINCT ON(task_id) task_id,revision,placement_id FROM platform."Practice2027CatalogOccurrences" c WHERE c.workspace_id={w} AND number={number} AND ({topic}='' OR topic={topic}) AND ({subtopic}='' OR subtopic={subtopic}) AND ({difficulty}='' OR difficulty={difficulty}) AND ({banks.Length}=0 OR bank_id=ANY({banks})) ORDER BY task_id,placement_id NULLS FIRST,source_id,bank_id
          ) p ORDER BY md5(task_id::text||{seed}),task_id LIMIT {MaxCandidates}
          """).ToListAsync(ct);return rows.Select(r=>r.Pin()).ToList();
    }
    internal static Task<bool> Matches(PlatformDbContext db,Guid w,Guid id,int? rev,Guid placement,CancellationToken ct)=>rev is not >0?Task.FromResult(false):db.Database.SqlQuery<bool>($"""SELECT EXISTS(SELECT 1 FROM platform."PracticeCurriculumPlacements" WHERE workspace_id={w} AND id={placement} AND task_id={id} AND revision={rev}) AS "Value" """).SingleAsync(ct);
    internal static Task<PracticePlacementCatalogRow?> Detail(PlatformDbContext db,Guid w,Guid id,int? rev,Guid placement,CancellationToken ct)=>rev is not >0?Task.FromResult<PracticePlacementCatalogRow?>(null):db.Database.SqlQuery<PracticePlacementCatalogRow>($"""
        SELECT p.task_id AS "Id",p.revision AS "Revision",p.id AS "PlacementId",p.source_id AS "SourceId",NULL::text AS "SourceUrl",p.exam AS "Exam",p.subject AS "Subject",p.number AS "Number",p.topic AS "Topic",p.subtopic AS "Subtopic",p.difficulty AS "Difficulty",'user-provided-pdf'::text AS "Provider",jsonb_build_array(jsonb_build_object('bankId',p.bank_id,'title',b.title,'sourceRef',p.source_id,'year',2027))::text AS "BanksJson",p.statement::text AS "StatementJson",p.answer_kind AS "AnswerKind",NULL::text AS "ChoicesJson",NULL::text AS "AnswerSpecJson",NULL::text AS "FamilyId",NULL::text AS "StimulusId",NULL::integer AS "StimulusPosition",1 AS "Total" FROM platform."PracticeCurriculumPlacements" p JOIN platform."PracticeBanks" b ON (p.workspace_id,p.bank_id)=(b.workspace_id,b.bank_id) WHERE p.workspace_id={w} AND p.id={placement} AND p.task_id={id} AND p.revision={rev}
        """).SingleOrDefaultAsync(ct);
    internal static Task<string?> Solutions(PlatformDbContext db,Guid w,Guid id,int? rev,Guid placement,CancellationToken ct)=>db.Database.SqlQuery<string?>($"""SELECT solutions::text AS "Value" FROM platform."PracticeCurriculumPlacements" WHERE workspace_id={w} AND id={placement} AND task_id={id} AND revision={rev}""").SingleOrDefaultAsync(ct);
}
