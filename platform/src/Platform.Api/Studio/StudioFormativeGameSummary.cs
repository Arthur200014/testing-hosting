using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Studio;

internal sealed record StudioGameSummary(string BlockId,string Type,string Title,string Status,int? Commands,
    int? FirstCorrect,int? FirstWrong,int? CorrectMoves,int? WrongMoves,int? Remediations,int? Hints,
    DateTimeOffset? FirstActivityAt,DateTimeOffset? LastActivityAt);

internal static class StudioFormativeGameSummary
{
    internal sealed record StoredRow(string BlockId,int Revision,string Commands,DateTimeOffset CreatedAt,DateTimeOffset UpdatedAt);
    private sealed record Move(string? FirstKey,bool? Correct,bool Remediation=false,bool Hint=false);
    internal static bool GateEnabled(string environment,bool enabled)=>enabled&&!string.Equals(environment,Environments.Production,StringComparison.OrdinalIgnoreCase);
    internal static bool IsNative(string? type)=>type is "maze" or "error-detective" or "safe-quest" or "paper-factory" or "proof-bridge" or "math-sort";

    // Read only immutable assignment-scoped rows, using the same current class,
    // recipient and teacher admission locks as the protected assessment lane.
    // The feature is absent by default and does not query an older schema.
    internal static async Task<StudioGameSummary[]?> Read(PlatformDbContext db,ClaimsPrincipal p,StudioTeacher teacher,
        StudioPersonalStore.AssignmentRow assignment,IAuthorizationService authorization,TimeProvider clock,CancellationToken ct)
    {
        if(StudioDeliveryDocument.Read(assignment.Document) is not {} document)return null;
        var blocks=document.GetProperty("pages").EnumerateArray().SelectMany(page=>page.GetProperty("blocks").EnumerateArray())
            .Where(block=>IsNative(block.GetProperty("type").GetString())).ToArray();
        if(blocks.Length==0)return [];
        await using var tx=await db.Database.BeginTransactionAsync(ct);
        var connection=(NpgsqlConnection)db.Database.GetDbConnection();var pg=(NpgsqlTransaction)tx.GetDbTransaction();
        try
        {
            if(!teacher.Owner)await RestrictedTeacherClassWrite.RequireAsync(connection,pg,
                RestrictedTeacherClassWrite.FromClaims(p,teacher.Workspace,assignment.ClassId,assignment.ClassKind),clock,ct);
            else
            {
                if(!await HttpWriteAuthorization.TeacherAsync(p,db,authorization,ct,clock))return null;
                await RestrictedTeacherClassWrite.LockClassAsync(connection,pg,teacher.Workspace,assignment.ClassId,assignment.ClassKind,ct);
            }
            await RestrictedTeacherClassWrite.RequireParticipantsAsync(connection,pg,teacher.Workspace,assignment.ClassId,assignment.ClassKind,[assignment.RecipientMembershipId],ct);
            if(!await StudioPersonalStore.LockAssignment(db,teacher.Workspace,assignment,ct))return null;
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return null;}
        // A genuine old schema is absent, not a row with zero progress.
        // Partial/damaged migration or unavailable ledger is explicitly
        // unavailable without querying the possibly damaged relation.
        var readiness=await StudioSchemaReadiness.Games(db,ct);
        if(readiness==StudioSchemaReadiness.State.Absent)return null;
        if(readiness!=StudioSchemaReadiness.State.Ready)return blocks.Select(Unavailable).ToArray();
        var rows=await db.Database.SqlQuery<StoredRow>($"""
            SELECT block_id AS "BlockId", revision AS "Revision", commands::text AS "Commands",
                   created_at AS "CreatedAt", updated_at AS "UpdatedAt"
            FROM platform."StudioFormativeGames" WHERE workspace_id={teacher.Workspace}
              AND assignment_id={assignment.Id} AND recipient_membership_id={assignment.RecipientMembershipId}
              AND recipient_student_id={assignment.RecipientStudentId} AND studio_lesson_id={assignment.StudioLessonId}
              AND published_version={assignment.Version}
            """).ToListAsync(ct);
        var byBlock=rows.ToDictionary(x=>x.BlockId,StringComparer.Ordinal);
        var summaries=blocks.Select(b=>Summarize(b,byBlock.GetValueOrDefault(b.GetProperty("id").GetString()!))).ToArray();
        await tx.CommitAsync(ct);return summaries;
    }

    internal static StudioGameSummary Summarize(JsonElement block,StoredRow? row)
    {
        var id=block.GetProperty("id").GetString()!;var type=block.GetProperty("type").GetString()!;
        var config=block.GetProperty("config");
        var title=config.TryGetProperty("label",out var label)?label.GetString()!:config.GetProperty("title").GetString()!;
        var supportsRemediation=type is "maze" or "safe-quest" or "paper-factory" or "math-sort";
        var supportsHints=type is "error-detective" or "proof-bridge" or "math-sort";
        if(row is null)return new(id,type,title,"not-started",0,0,0,0,0,supportsRemediation?0:null,supportsHints?0:null,null,null);
        var unavailable=Unavailable(block);
        if(row.BlockId!=id||row.CreatedAt>row.UpdatedAt)return unavailable;
        var stored=new StudioFormativeGameStore.Stored(row.Revision,row.Commands);
        (bool Completed,Move[] Moves)? result=type switch
        {
            "maze"=>Replay(StudioFormativeGameAdapters.Maze,block,stored,s=>s.Completed,(c,b,a)=>
                new(c.Kind=="answer"?c.NodeId:null,a.LastResult switch{"correct"=>true,"wrong"=>false,_=>null},a.LastResult=="continued")),
            "safe-quest"=>Replay(StudioFormativeGameAdapters.SafeQuest,block,stored,s=>s.Opened,(c,b,a)=>
                new(c.Kind=="answer"&&b.Pockets.SingleOrDefault(p=>p.Id==c.LockId)?.Phase=="primary"?c.LockId:null,
                    a.LastResult switch{"clue_earned" or "remedial_solved" or "opened"=>true,"remedial_required" or "remedial_retry" or "wrong_code"=>false,_=>null},a.LastResult=="remedial_solved")),
            "paper-factory"=>Replay(StudioFormativeGameAdapters.PaperFactory,block,stored,s=>s.Completed,(c,b,a)=>
                new(b.Phase=="primary"?c.Stage:null,a.LastResult switch{"order_completed" or "factory_completed" or "remedial_solved"=>true,"remedial_required" or "remedial_retry"=>false,_=>null},a.LastResult=="remedial_solved")),
            "error-detective"=>Replay(StudioFormativeGameAdapters.Detective,block,stored,s=>s.Completed,(c,b,a)=>
                new(c.Kind=="find"&&b.Phase=="find"?c.CaseId:null,a.LastOutcome switch{"correct"=>true,"wrong"=>false,_=>null},Hint:c.Kind=="hint")),
            "proof-bridge"=>Replay(StudioFormativeGameAdapters.ProofBridge,block,stored,s=>s.Completed,(c,b,a)=>
                new(c.Kind=="prove"?c.ClaimId:null,c.Kind=="prove"?a.LastOutcome switch{"correct"=>true,"wrong"=>false,_=>null}:null,Hint:c.Kind=="hint")),
            "math-sort"=>Replay(StudioFormativeGameAdapters.MathSort,block,stored,s=>s.Completed,(c,b,a)=>
                new(c.Kind=="place"?c.CardId:null,c.Kind is "place" or "correct"?a.LastOutcome switch{"correct"=>true,"wrong"=>false,_=>null}:null,
                    c.Kind=="correct"&&a.LastOutcome=="correct",c.Kind=="hint")),
            _=>null
        };
        if(result is not {} verified)return unavailable;
        var moves=verified.Moves;var first=moves.Where(m=>m.FirstKey is not null&&m.Correct.HasValue).DistinctBy(m=>m.FirstKey).ToArray();
        return new(id,type,title,verified.Completed?"complete":"in-progress",moves.Length,
            first.Count(m=>m.Correct==true),first.Count(m=>m.Correct==false),moves.Count(m=>m.Correct==true),moves.Count(m=>m.Correct==false),
            supportsRemediation?moves.Count(m=>m.Remediation):null,supportsHints?moves.Count(m=>m.Hint):null,row.CreatedAt,row.UpdatedAt);
    }

    private static StudioGameSummary Unavailable(JsonElement block)
    {
        var config=block.GetProperty("config");
        return new(block.GetProperty("id").GetString()!,block.GetProperty("type").GetString()!,
            config.TryGetProperty("label",out var l)?l.GetString()!:config.GetProperty("title").GetString()!,
            "unavailable",null,null,null,null,null,null,null,null,null);
    }

    // Every prefix is recomputed by the admitted server reducer. An exact UUID
    // retry is inert in the student API, but a stored duplicate row is invalid.
    private static (bool Completed,Move[] Moves)? Replay<TCommand,TState>(StudioGameAdapter<TCommand,TState> adapter,
        JsonElement block,StudioFormativeGameStore.Stored stored,Func<TState,bool> complete,Func<TCommand,TState,TState,Move> inspect)
        where TCommand:class where TState:class
    {
        if(stored.Read<TCommand>() is not {} history||history.Any(c=>adapter.OperationId(c)==Guid.Empty)||
            history.Select(adapter.OperationId).Distinct().Count()!=history.Length||adapter.Replay(block,[]) is not {} previous)return null;
        List<Move> moves=[];
        for(var i=1;i<=history.Length;i++)
        {
            if(adapter.Replay(block,history[..i]) is not {} current||adapter.Moves(current)!=i)return null;
            moves.Add(inspect(history[i-1],previous,current));previous=current;
        }
        return (complete(previous),moves.ToArray());
    }
}
