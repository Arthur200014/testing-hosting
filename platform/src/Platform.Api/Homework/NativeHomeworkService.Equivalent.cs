using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Practice;

namespace TestingHosting.Platform.Homework;

public sealed partial class NativeHomeworkService
{
    internal sealed record EquivalentCandidate(Guid Id,int Revision,string Provider,string? StimulusId,int? Position);
    private async Task<(Dictionary<Guid,StructuredHomeworkSpec>? Specs,string? Error)> EquivalentVariants(
        Guid workspace,Guid request,Guid[] members,StructuredHomeworkSpec baseline,CancellationToken ct)
    {
        // Hold one shared catalog lease so latest revision selection stays coherent.
        var catalogKey=$"tas-practice:catalog:{workspace:D}";
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock_shared(hashtextextended({catalogKey},0))",ct);
        var tasks=new List<PracticeTaskRow>();
        var candidates=new List<EquivalentCandidate[]>();
        for(int i=0;i<baseline.Items.Length;i++)
        {
            var pin=baseline.Items[i];
            var task=await PracticeEndpoints.ReadTask(db,Actor(workspace),pin.TaskId,pin.Revision,ct);
            if(task is null||string.IsNullOrWhiteSpace(task.Difficulty)||
                string.IsNullOrWhiteSpace(task.Subtopic)&&string.IsNullOrWhiteSpace(task.FamilyId))
                return(null,"equivalent_metadata_missing");
            tasks.Add(task);
            var seed=$"{request:D}/{i}";var familyKey=task.FamilyId??"";
            var linked=task.Exam=="ОГЭ"&&task.Number is >=1 and <=5;
            var rows=await db.Database.SqlQuery<EquivalentCandidate>($"""
                SELECT t.id AS "Id",r.revision AS "Revision",t.provider AS "Provider",r.stimulus_id AS "StimulusId",r.stimulus_position AS "Position"
                FROM platform."PracticeCatalogTasks" t
                JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
                JOIN platform."PracticeTaskAnswers" ans ON (ans.workspace_id,ans.task_id,ans.revision)=(r.workspace_id,r.task_id,r.revision)
                WHERE t.workspace_id={workspace} AND r.exam={task.Exam} AND r.subject={task.Subject}
                    AND r.number={task.Number} AND r.topic={task.Topic} AND r.subtopic={task.Subtopic}
                    AND r.difficulty={task.Difficulty} AND r.answer_kind={task.AnswerKind}
                    AND ({familyKey}='' OR r.family_id={familyKey})
                    AND (NOT {linked} OR (r.stimulus_id IS NOT NULL AND r.stimulus_position=r.number AND EXISTS (
                        SELECT 1 FROM platform."PracticeCatalogTasks" ft
                        JOIN platform."PracticeTaskRevisions" fr ON (ft.workspace_id,ft.id,ft.latest_revision)=(fr.workspace_id,fr.task_id,fr.revision)
                        WHERE ft.workspace_id=t.workspace_id AND ft.provider=t.provider AND fr.stimulus_id=r.stimulus_id
                            AND fr.exam=r.exam AND fr.subject=r.subject
                        GROUP BY ft.provider,fr.stimulus_id
                        HAVING count(*)=5 AND count(DISTINCT fr.stimulus_position)=5
                            AND bool_and(fr.number BETWEEN 1 AND 5 AND fr.number=fr.stimulus_position)
                    )))
                    AND (NOT EXISTS (SELECT 1 FROM platform."PracticeTaskBanks" original WHERE
                        (original.workspace_id,original.task_id,original.revision)=({workspace},{pin.TaskId},{pin.Revision}))
                        OR EXISTS (SELECT 1 FROM platform."PracticeTaskBanks" nb
                            JOIN platform."PracticeTaskBanks" ob ON (nb.workspace_id,nb.bank_id)=(ob.workspace_id,ob.bank_id)
                            WHERE (nb.workspace_id,nb.task_id,nb.revision)=(r.workspace_id,r.task_id,r.revision)
                                AND (ob.workspace_id,ob.task_id,ob.revision)=({workspace},{pin.TaskId},{pin.Revision})))
                ORDER BY md5(t.id::text || {seed}),t.id
                LIMIT {Math.Min(5000,Math.Max(100,members.Length*baseline.Items.Length))}
                """).ToListAsync(ct);
            if(rows.Count<members.Length)return(null,"insufficient_equivalent_tasks");
            candidates.Add(rows.ToArray());
        }
        var result=members.ToDictionary(x=>x,x=>new EquivalentCandidate?[baseline.Items.Length]);
        var used=new HashSet<Guid>();
        var grouped=new HashSet<int>();
        var groupSlots=new List<(int Start,Guid Member)>();
        var groupPools=new List<IReadOnlyList<EquivalentCandidate[]>>();
        // Each candidate family has exact cardinality five in the current
        // bank snapshot. Match provider-qualified complete families across all
        // group slots; selecting greedily can miss a feasible assignment.
        foreach(var start in Enumerable.Range(0,tasks.Count).Where(i=>tasks[i].Exam=="ОГЭ"&&tasks[i].Number==1))
        {
            var ix=Enumerable.Range(start,5).ToArray();
            if(ix[^1]>=tasks.Count||!ix.Select(i=>tasks[i].Number).SequenceEqual(Enumerable.Range(1,5)))return(null,"equivalent_metadata_missing");
            foreach(var k in ix)grouped.Add(k);
            var lookup=ix.Select(slot=>candidates[slot].Where(c=>c.StimulusId is not null&&c.Position==tasks[slot].Number)
                .ToDictionary(c=>(c.Provider,Id:c.StimulusId!))).ToArray();
            List<EquivalentCandidate[]> familyPool=[];
            foreach(var family in lookup[0].Keys)
            {
                if(!lookup.All(bySlot=>bySlot.ContainsKey(family)))continue;
                var pins=lookup.Select(bySlot=>bySlot[family]).ToArray();
                if(pins.Select(x=>x.Id).Distinct().Count()==5)familyPool.Add(pins);
            }
            if(familyPool.Count<members.Length)return(null,"insufficient_equivalent_tasks");
            foreach(var member in members){groupSlots.Add((start,member));groupPools.Add(familyPool);}
        }
        if(!StructuredHomeworkMatching.TryAssign(groupPools,family=>(family[0].Provider,family[0].StimulusId!),out EquivalentCandidate[][] matchedGroups,out var groupLimit))
            return(null,groupLimit?"equivalent_selection_limit":"insufficient_equivalent_tasks");
        for(int i=0;i<matchedGroups.Length;i++)
        {
            var slot=groupSlots[i];var family=matchedGroups[i];
            for(int j=0;j<family.Length;j++)
            {
                if(!used.Add(family[j].Id))return(null,"insufficient_equivalent_tasks");
                result[slot.Member][slot.Start+j]=family[j];
            }
        }
        var normalSlots=new List<(int Index,Guid Member)>();
        var normalPools=new List<IReadOnlyList<EquivalentCandidate>>();
        foreach(var i in Enumerable.Range(0,tasks.Count).Where(i=>!grouped.Contains(i)))
        {
            var pool=candidates[i].Where(c=>!used.Contains(c.Id)).ToArray();
            if(pool.Length<members.Length)return(null,"insufficient_equivalent_tasks");
            foreach(var member in members){normalSlots.Add((i,member));normalPools.Add(pool);}
        }
        if(!StructuredHomeworkMatching.TryAssign(normalPools,candidate=>candidate.Id,out EquivalentCandidate[] matched,out var limit))
            return(null,limit?"equivalent_selection_limit":"insufficient_equivalent_tasks");
        for(int i=0;i<matched.Length;i++)
        {
            var slot=normalSlots[i];result[slot.Member][slot.Index]=matched[i];
        }
        Dictionary<Guid,StructuredHomeworkSpec> specs=[];
        foreach(var member in members)
        {
            var selected=result[member].Select(x=>x??throw new InvalidOperationException("Equivalent slot not filled.")).ToArray();
            var validation=selected.Select((candidate,index)=>new StructuredHomeworkSelectionPin(candidate.Id,candidate.Revision,
                tasks[index].Exam,tasks[index].Subject,candidate.Provider,tasks[index].Number,candidate.StimulusId,candidate.Position)).ToArray();
            try{StructuredHomeworkSelection.Validate(validation);}catch(ArgumentException){return(null,"insufficient_equivalent_tasks");}
            var pins=selected.Select((candidate,index)=>new StructuredHomeworkPin(candidate.Id,candidate.Revision,baseline.Items[index].MaxPoints)).ToArray();
            specs.Add(member,new StructuredHomeworkSpec(pins,baseline.Policy));
        }
        return(specs,null);
    }
}
