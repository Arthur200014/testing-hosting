using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Practice;
using TestingHosting.Platform.Studio.Mechanics;

namespace TestingHosting.Platform.Studio.Knowledge;

/// <summary>Server-replayed first response, not an independent-learning observation.
/// The mechanic's bounded history proves the result and local prefix only. It
/// does not prove a bank mapping, learner assistance, or cross-block sequence.</summary>
internal sealed record FormativeHistoryCue(KnowledgeScope Scope, Guid AssignmentId, Guid LessonId,
    int PublishedVersion, string PublicationSha256, string BlockId, string Mechanic, string ChallengeId,
    Guid OperationId, int LocalPrefix, bool Correct, bool RecordedHint);

/// <summary>Future, separate server-owned attestation of the exact reviewed
/// challenge/immutable task and independence, with an authoritative committed
/// evidence sequence. Current Studio storage does NOT issue these receipts.
/// Never deserialize these from client inputs or infer one from a score.</summary>
internal sealed record FormativeKnowledgeReceipt(KnowledgeScope Scope, Guid AssignmentId, Guid LessonId,
    int PublishedVersion, string PublicationSha256, string BlockId, string Mechanic, string ChallengeId,
    Guid OperationId, long CommittedSequence, PracticeTaskPin Task, string TaskSha256,
    Guid SkillId, string SkillSha256, Guid ReviewedByMembershipId, bool IndependentAttested);

internal sealed record VerifiedFormativeCatalogPin(Guid WorkspaceId, PracticeTaskPin Task,
    string TaskSha256, Guid SkillId, string SkillSha256)
{
    // PracticeSkills is digest-pinned, not a numerically versioned table. Keep
    // the immutable digest in the BKT key; version 1 is the key codec version.
    internal KnowledgeSkillPin SkillPin => new(SkillId.ToString("D")+"@"+SkillSha256, 1);
    internal KnowledgeTaskPin TaskPin => new(Task.Id.ToString("D"), Task.Revision.ToString(CultureInfo.InvariantCulture));
}

/// <summary>Read-only actual Studio command history adapter. No new endpoint,
/// persistence, grade mutation, or fabricated source/sequence in this lane.</summary>
internal static class StudioFormativeHistoryEvidence
{
    internal static async Task<IReadOnlyList<FormativeHistoryCue>> ReadOwnAsync(PlatformDbContext db,
        ClaimsPrincipal principal, Guid assignmentId, string blockId, CancellationToken ct)
    {
        if (principal.Identity?.IsAuthenticated != true || principal.FindFirstValue("role")!="student" ||
            !Guid.TryParse(principal.FindFirstValue("workspace_id"),out var workspace) || workspace==Guid.Empty ||
            !Guid.TryParse(principal.FindFirstValue("membership_id"),out var member) || member==Guid.Empty ||
            !Guid.TryParse(principal.FindFirstValue("sub"),out var student) || student==Guid.Empty ||
            assignmentId==Guid.Empty || !Identifier(blockId)) return [];
        var row=await StudioPersonalStore.ReadStudent(db,workspace,member,student,assignmentId,ct);
        if(row is null || !await ClassBoardAccess.CanAccessAsync(principal,"student",row.ClassKind,row.ClassId,db,ct)) return [];
        var stored=await StudioFormativeGameStore.Read(db,workspace,row,blockId,ct);
        return InspectCommitted(new(workspace,member),row,blockId,stored);
    }

    internal static IReadOnlyList<FormativeHistoryCue> InspectCommitted(KnowledgeScope scope,
        StudioPersonalStore.AssignmentRow row, string blockId, StudioFormativeGameStore.Stored? stored)
    {
        if(scope.WorkspaceId==Guid.Empty || scope.LearnerMembershipId==Guid.Empty ||
            row.RecipientMembershipId!=scope.LearnerMembershipId || row.RecipientStudentId==Guid.Empty ||
            row.Id==Guid.Empty || row.StudioLessonId==Guid.Empty || row.Version is <1 or >StudioLessonStore.VersionLimit || !Identifier(blockId) ||
            stored is null || StudioDeliveryDocument.Read(row.Document) is not {} document) return [];
        var block=document.GetProperty("pages").EnumerateArray().SelectMany(p=>p.GetProperty("blocks").EnumerateArray())
            .SingleOrDefault(b=>b.GetProperty("id").ValueEquals(blockId));
        if(block.ValueKind==JsonValueKind.Undefined) return [];
        var mechanic=block.GetProperty("type").GetString();
        var sha=Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(StudioDocument.CanonicalJson(document)))).ToLowerInvariant();
        var result=new List<FormativeHistoryCue>();var first=new HashSet<string>(StringComparer.Ordinal);
        void Add(string id,Guid op,int i,bool correct,bool hint=false)
        {
            if(first.Add(id))result.Add(new(scope,row.Id,row.StudioLessonId,row.Version,sha,blockId,mechanic!,id,op,i,correct,hint));
        }
        if(mechanic=="maze")
        {
            if(!Prefixes(StudioFormativeGameAdapters.Maze,block,stored,out var history,out var states))return [];
            for(var i=0;i<history.Length;i++)
                if(history[i].Kind=="answer" && history[i].NodeId is {} node && states[i+1].LastResult is "correct" or "wrong")
                    Add(node,history[i].OperationId,i+1,states[i+1].LastResult=="correct");
        }
        else if(mechanic=="safe-quest")
        {
            if(!Prefixes(StudioFormativeGameAdapters.SafeQuest,block,stored,out var history,out var states))return [];
            for(var i=0;i<history.Length;i++)
                if(history[i].Kind=="answer" && history[i].LockId is {} pocket &&
                    states[i].Pockets.SingleOrDefault(p=>p.Id==pocket)?.Phase=="primary" &&
                    states[i+1].LastResult is "clue_earned" or "remedial_required")
                    Add(pocket,history[i].OperationId,i+1,states[i+1].LastResult=="clue_earned");
        }
        else if(mechanic=="error-detective")
        {
            if(!Prefixes(StudioFormativeGameAdapters.Detective,block,stored,out var history,out var states))return [];
            var hinted=new HashSet<string>(StringComparer.Ordinal);
            for(var i=0;i<history.Length;i++)
            {
                var command=history[i];if(command.CaseId is not {} id)continue;
                if(command.Kind=="hint")hinted.Add(id);
                // Classify and repair are scaffolded by preceding steps. A
                // successful correction/retry cannot replace initial failure.
                if(command.Kind=="find" && states[i].Phase=="find" && states[i+1].LastOutcome is "correct" or "wrong")
                    Add(id,command.OperationId,i+1,states[i+1].LastOutcome=="correct",hinted.Contains(id));
            }
        }
        else if(mechanic=="paper-factory")
        {
            if(!Prefixes(StudioFormativeGameAdapters.PaperFactory,block,stored,out var history,out var states))return [];
            for(var i=0;i<history.Length;i++)
            {
                var command=history[i];var before=states[i];var after=states[i+1];
                // The shared stimulus and cumulative resource ledger connect
                // stages. Corrective material from an earlier order may help
                // later orders: conservatively mark such cues assisted.
                if(command.Kind=="answer" && before.Stage==command.Stage && before.Phase=="primary" &&
                    after.LastResult is "order_completed" or "factory_completed" or "remedial_required")
                    Add(command.Stage,command.OperationId,i+1,after.LastResult is "order_completed" or "factory_completed",before.Errors>0);
            }
        }
        else if(mechanic=="proof-bridge")
        {
            if(!Prefixes(StudioFormativeGameAdapters.ProofBridge,block,stored,out var history,out var states))return [];
            for(var i=0;i<history.Length;i++)
            {
                var command=history[i];var before=states[i];var after=states[i+1];
                // Hints and wrong-step/early-finish feedback guide the shared
                // proof graph globally, including later claims. No hint or
                // finish action itself is a knowledge response. A repaired
                // claim never replaces its first erroneous attempt.
                if(command.Kind=="prove" && command.ClaimId is {} claim && after.LastOutcome is "correct" or "wrong")
                    Add(claim,command.OperationId,i+1,after.LastOutcome=="correct",before.HintsUsed>0||before.Mistakes>0);
            }
        }
        return result;
    }

    private static bool Prefixes<TCommand,TState>(StudioGameAdapter<TCommand,TState> adapter, JsonElement block,
        StudioFormativeGameStore.Stored stored,out TCommand[] history,out TState[] states) where TCommand:class where TState:class
    {
        history=stored.Read<TCommand>()??[];states=[];
        if(history.Length==0 || history.Select(adapter.OperationId).Any(op=>op==Guid.Empty) ||
            history.Select(adapter.OperationId).Distinct().Count()!=history.Length) return false;
        if(adapter.Replay(block,history) is not {} final || adapter.Moves(final)!=history.Length) return false;
        var prefixes=new TState[history.Length+1];
        for(var i=0;i<=history.Length;i++)
        {
            if(adapter.Replay(block,history[..i]) is not {} state || adapter.Moves(state)!=i)return false;
            prefixes[i]=state;
        }
        states=prefixes;return true;
    }

    /// <summary>Validate the explicit source pin against the actual task
    /// revision and the current exact skill digest/membership, never inferred
    /// from title, topic or an author-supplied string. A stale digest fails.</summary>
    internal static async Task<VerifiedFormativeCatalogPin?> VerifyCatalogAsync(PlatformDbContext db,
        FormativeKnowledgeReceipt? receipt,CancellationToken ct)
    {
        if(receipt is null || receipt.Scope.WorkspaceId==Guid.Empty || receipt.Task is null || receipt.Task.Id==Guid.Empty ||
            receipt.Task.Revision<=0 || receipt.SkillId==Guid.Empty || !Digest(receipt.SkillSha256) ||
            !Digest(receipt.TaskSha256))return null;
        var admitted=await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS (SELECT 1 FROM platform."PracticeSkillTasks" st
                JOIN platform."PracticeSkills" s ON (s.workspace_id,s.id)=(st.workspace_id,st.skill_id)
                JOIN platform."PracticeTaskRevisions" r ON (r.workspace_id,r.task_id,r.revision)=(st.workspace_id,st.task_id,st.revision)
                WHERE st.workspace_id={receipt.Scope.WorkspaceId} AND st.skill_id={receipt.SkillId}
                  AND st.task_id={receipt.Task.Id} AND st.revision={receipt.Task.Revision}
                  AND s.content_digest={receipt.SkillSha256} AND r.content_digest={receipt.TaskSha256}) AS "Value"
            """).SingleAsync(ct);
        return admitted?new(receipt.Scope.WorkspaceId,receipt.Task,receipt.TaskSha256,receipt.SkillId,receipt.SkillSha256):null;
    }

    // Deliberately no caller in the shipped runtime: the committed sequence,
    // exact reviewed challenge-to-bank proof and independent-mode receipt are
    // not in StudioFormativeGames. In particular local prefix is not sequence.
    internal static KnowledgeEvidence? Promote(FormativeHistoryCue cue,FormativeKnowledgeReceipt? receipt,VerifiedFormativeCatalogPin? catalog)
    {
        if(receipt is null || catalog is null || receipt.Task is null || catalog.Task is null || cue.RecordedHint || !receipt.IndependentAttested ||
            receipt.ReviewedByMembershipId==Guid.Empty || receipt.CommittedSequence<=0 ||
            cue.Scope!=receipt.Scope || cue.AssignmentId!=receipt.AssignmentId || cue.LessonId!=receipt.LessonId ||
            cue.PublishedVersion!=receipt.PublishedVersion || cue.PublicationSha256!=receipt.PublicationSha256 ||
            cue.BlockId!=receipt.BlockId || cue.Mechanic!=receipt.Mechanic || cue.ChallengeId!=receipt.ChallengeId ||
            cue.OperationId==Guid.Empty || cue.OperationId!=receipt.OperationId || cue.LocalPrefix<=0 ||
            catalog.WorkspaceId!=cue.Scope.WorkspaceId || catalog.Task!=receipt.Task || catalog.TaskSha256!=receipt.TaskSha256 ||
            catalog.SkillId!=receipt.SkillId || catalog.SkillSha256!=receipt.SkillSha256 ||
            !Digest(cue.PublicationSha256) || !Digest(catalog.TaskSha256) || !Digest(catalog.SkillSha256))return null;
        return new(cue.Scope,cue.OperationId,receipt.CommittedSequence,catalog.SkillPin,catalog.TaskPin,
            cue.Correct?KnowledgeObservation.IndependentCorrect:KnowledgeObservation.IndependentIncorrect);
    }

    // No new task synthesis. The caller supplies only already-authorized,
    // exact current catalog rows; exclude observed task revisions explicitly.
    internal static KnowledgeRecommendation? Next(KnowledgeScope scope,BayesianKnowledgeModel model,
        KnowledgeProjection projection,IEnumerable<VerifiedFormativeCatalogPin> catalog,
        IEnumerable<KnowledgeTaskPin> admitted,IEnumerable<KnowledgeEvidence> evidence)
    {
        var eligible=admitted.ToHashSet();var observations=evidence.Where(e=>e.Scope==scope&&e.Observation is KnowledgeObservation.IndependentCorrect or KnowledgeObservation.IndependentIncorrect).ToArray();
        if(observations.Length==0)return null;
        var used=observations.Select(e=>e.Task).ToHashSet();
        var exact=catalog.Where(c=>c.WorkspaceId==scope.WorkspaceId && Digest(c.SkillSha256) && Digest(c.TaskSha256) &&
            c.Task is not null && c.Task.Id!=Guid.Empty && c.Task.Revision>0 && c.SkillId!=Guid.Empty && eligible.Contains(c.TaskPin) && !used.Contains(c.TaskPin)).ToArray();
        return model.Rank(scope,projection,exact.Select(c=>c.TaskPin)).FirstOrDefault(candidate=>
            exact.Any(c=>c.TaskPin==candidate.Task && c.SkillPin==candidate.Skill));
    }
    private static bool Identifier(string? id)=>id is {Length:>0 and <=64} && char.IsAsciiLetterOrDigit(id[0]) && id.All(c=>char.IsAsciiLetterOrDigit(c)||c is '-' or '_');
    private static bool Digest(string? value)=>value is {Length:64} && value.All(c=>c is >= '0' and <= '9' or >= 'a' and <= 'f');
}
