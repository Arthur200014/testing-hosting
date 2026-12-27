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
            var rows=await db.Database.SqlQuery<EquivalentCandidate>($"""
                SELECT t.id AS "Id",r.revision AS "Revision",t.provider AS "Provider",r.stimulus_id AS "StimulusId",r.stimulus_position AS "Position"
                FROM platform."PracticeTasks" t
                JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
                JOIN platform."PracticeTaskAnswers" ans ON (ans.workspace_id,ans.task_id,ans.revision)=(r.workspace_id,r.task_id,r.revision)
                WHERE t.workspace_id={workspace} AND r.exam={task.Exam} AND r.subject={task.Subject}
                    AND r.number={task.Number} AND r.topic={task.Topic} AND r.subtopic={task.Subtopic}
                    AND r.difficulty={task.Difficulty} AND r.answer_kind={task.AnswerKind}
                    AND ({familyKey}='' OR r.family_id={familyKey})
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
        var result=members.ToDictionary(x=>x,x=>new StructuredHomeworkPin?[baseline.Items.Length]);
        var used=new HashSet<Guid>();
        var grouped=new HashSet<int>();
        // For each selected ОГЭ 1–5 family, choose an entire candidate family
        // matching the five corresponding taxonomy rows and never mix stimuli.
        foreach(var start in Enumerable.Range(0,tasks.Count).Where(i=>tasks[i].Exam=="ОГЭ"&&tasks[i].Number==1))
        {
            var ix=Enumerable.Range(start,5).ToArray();
            if(ix[^1]>=tasks.Count||!ix.Select(i=>tasks[i].Number).SequenceEqual(Enumerable.Range(1,5)))return(null,"equivalent_metadata_missing");
            foreach(var k in ix)grouped.Add(k);
            var families=candidates[ix[0]].Where(c=>c.StimulusId is not null&&c.Position==1)
                .Select(c=>(c.Provider,Id:c.StimulusId!)).Distinct().ToArray();
            foreach(var member in members)
            {
                EquivalentCandidate[]? chosen=null;
                foreach(var family in families)
                {
                    List<EquivalentCandidate> pins=[];
                    for(int j=0;j<ix.Length;j++)
                    {
                        var pin=candidates[ix[j]].FirstOrDefault(c=>c.Provider==family.Provider&&c.StimulusId==family.Id&&
                            c.Position==j+1&&!used.Contains(c.Id));
                        if(pin is null)break;
                        pins.Add(pin);
                    }
                    if(pins.Count==5&&pins.Select(x=>x.Id).Distinct().Count()==5){chosen=pins.ToArray();break;}
                }
                if(chosen is null)return(null,"insufficient_equivalent_tasks");
                for(int j=0;j<ix.Length;j++){used.Add(chosen[j].Id);result[member][ix[j]]=new(chosen[j].Id,chosen[j].Revision,baseline.Items[ix[j]].MaxPoints);}
            }
        }
        // Narrowest pools first, unique exact task id across the entire batch.
        // Fail closed on insufficient compatible candidates instead of relabelling a task.
        foreach(var i in Enumerable.Range(0,tasks.Count).Where(i=>!grouped.Contains(i)).OrderBy(i=>candidates[i].Length))
        {
            foreach(var member in members)
            {
                var choice=candidates[i].FirstOrDefault(c=>!used.Contains(c.Id));
                if(choice is null)return(null,"insufficient_equivalent_tasks");
                used.Add(choice.Id);
                result[member][i]=new(choice.Id,choice.Revision,baseline.Items[i].MaxPoints);
            }
        }
        Dictionary<Guid,StructuredHomeworkSpec> specs=[];
        foreach(var member in members)
        {
            var pins=result[member].Select(x=>x??throw new InvalidOperationException("Equivalent slot not filled.")).ToArray();
            var spec=new StructuredHomeworkSpec(pins,baseline.Policy);
            specs.Add(member,spec);
        }
        return(specs,null);
    }
}
