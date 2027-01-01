using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Practice;

// Reads the latest immutable public revision of one provider-qualified OGE
// stimulus. It neither creates a random variant nor reads private answers.
internal sealed record PracticeLinkedCandidate(string Provider,string StimulusId,int Number,int? Position,Guid Id,int Revision,bool InBank);
internal static class PracticeLinkedFamily
{
    private static bool Text(string? value,int limit)=>!string.IsNullOrWhiteSpace(value)&&value.Length<=limit&&!value.Any(char.IsControl);
    internal static bool ValidRequest(string? provider,string? stimulusId,string? exam,string? subject,int? number,
        string? topic,string? subtopic,string? difficulty,string? search,int? offset,int? limit)=>
        Text(provider,100)&&Text(stimulusId,300)&&(exam is null or "ОГЭ")&&(subject is null or "Математика")&&
        number is null&&topic is null&&subtopic is null&&difficulty is null&&search is null&&
        (offset is null or 0)&&(limit is null or 5);

    internal static bool ValidGroup(IReadOnlyList<PracticeLinkedCandidate> rows,string provider,string stimulusId)=>
        rows.Count==5&&rows.Select(x=>x.Id).Distinct().Count()==5&&
        rows.Select((x,i)=>x.Provider==provider&&x.StimulusId==stimulusId&&x.Number==i+1&&x.Position==i+1&&
            x.Id!=Guid.Empty&&x.Revision>0&&x.InBank).All(x=>x);

    internal static async Task<IResult> ReadAsync(PlatformDbContext db,PracticeActor actor,string provider,string stimulusId,string[] banks,CancellationToken ct)
    {
        if(actor.Role!="teacher")return Results.Forbid();
        if(provider==PracticeUserPdfProof.Provider&&stimulusId==PracticeOgeProjectProof.Group){
            // Physical #4 and four source placements have one original source
            // group. Do not mix same-number members of any old canonical group.
            var pins=await db.Database.SqlQuery<PracticeStimulusPin>($"""
              SELECT DISTINCT provider AS "Provider",stimulus_id AS "StimulusId",number AS "Number",stimulus_position AS "Position",task_id AS "Id",revision AS "Revision",placement_id AS "PlacementId"
              FROM platform."Practice2027CatalogOccurrences" WHERE workspace_id={actor.Workspace} AND exam='ОГЭ' AND subject='Математика' AND provider={provider} AND stimulus_id={stimulusId} AND ({banks.Length}=0 OR bank_id=ANY({banks})) ORDER BY "Position" LIMIT 6
              """).ToArrayAsync(ct);
            if(pins.Length!=5||pins.Select(x=>x.Number).SequenceEqual(Enumerable.Range(1,5))==false||pins.Select(x=>x.Position).SequenceEqual(Enumerable.Range(1,5))==false||pins.Select(x=>x.Id).Distinct().Count()!=5||pins.Count(x=>x.PlacementId is null)!=1||pins.Single(x=>x.PlacementId is null).Number!=4)return Unavailable();
            var sourceItems=new List<object>(5);foreach(var pin in pins){if(pin.PlacementId is Guid pid){var row=await PracticePlacementCatalog.Detail(db,actor.Workspace,pin.Id,pin.Revision,pid,ct);if(row is null)return Unavailable();sourceItems.Add(row.View());}else{var row=await PracticeEndpoints.ReadTask(db,actor,pin.Id,pin.Revision,ct);if(row is null||row.StimulusId!=stimulusId||row.StimulusPosition!=4)return Unavailable();sourceItems.Add(row.View());}}
            return Results.Ok(new{items=sourceItems,total=5,offset=0,limit=5});
        }
        var rows=await db.Database.SqlQuery<PracticeLinkedCandidate>($"""
            SELECT t.provider AS "Provider",r.stimulus_id AS "StimulusId",r.number AS "Number",
              r.stimulus_position AS "Position",t.id AS "Id",r.revision AS "Revision",
              ({banks.Length}=0 OR EXISTS(SELECT 1 FROM platform."PracticeTaskBanks" m
                WHERE (m.workspace_id,m.task_id,m.revision)=(r.workspace_id,r.task_id,r.revision) AND m.bank_id=ANY({banks}))) AS "InBank"
            FROM platform."PracticeTasks" t JOIN platform."PracticeTaskRevisions" r
              ON (r.workspace_id,r.task_id,r.revision)=(t.workspace_id,t.id,t.latest_revision)
            WHERE t.workspace_id={actor.Workspace} AND t.provider={provider} AND r.stimulus_id={stimulusId}
              AND r.exam='ОГЭ' AND r.subject='Математика'
            ORDER BY r.stimulus_position,r.number,t.id LIMIT 6
            """).ToListAsync(ct);
        // Six rows are enough to detect an ambiguous family; no partial or
        // unrelated family is returned. Each member must belong to at least one
        // selected bank when a selection is present.
        if(!ValidGroup(rows,provider,stimulusId))return Unavailable();
        var items=new List<object>(5);
        foreach(var pin in rows)
        {
            var task=await PracticeEndpoints.ReadTask(db,actor,pin.Id,pin.Revision,ct);
            if(task is null||task.Id!=pin.Id||task.Revision!=pin.Revision||task.Exam!="ОГЭ"||task.Subject!="Математика"||
               task.StimulusId!=stimulusId||task.Number!=pin.Number||task.StimulusPosition!=pin.Position)return Unavailable();
            items.Add(task.View());
        }
        return Results.Ok(new {items,total=5,offset=0,limit=5});
    }
    private static IResult Unavailable()=>Results.Conflict(new {code="linked_group_unavailable"});
}
