using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.Studio;
using static TestingHosting.Platform.InteractiveLessons.InteractiveProtocol;

namespace TestingHosting.Platform.InteractiveLessons;

// No broadcast of private payloads. Bounded replay is pulled only after fresh
// authorization, also after reconnect/revocation. Bearer stays in the trusted
// cabinet, never in URL/query, HTML modules or logs.
internal sealed class InteractiveHub(JwtOptions jwt, PlatformDbContext db, IAuthorizationService authorization,
    TimeProvider clock, InteractiveJournal journal, InteractiveCanary canary) : Hub
{
    private const string BindingKey="interactive-binding";
    private const string BudgetKey="interactive-budget";
    private sealed record Binding(ClaimsPrincipal Principal, Guid Workspace, Guid Member, string Role, Guid SessionId, DateTime Expiry);
    private sealed class Budget { public long Window; public int Count; }
    public sealed record Joined(int ProtocolVersion, Session Session, string Role, Guid Workspace, Guid Member, long ExpiresAt);

    private void Limit(int cost=1)
    {
        var now=clock.GetUtcNow().ToUnixTimeSeconds();
        if (!Context.Items.TryGetValue(BudgetKey,out var item) || item is not Budget budget)
            Context.Items[BudgetKey]=budget=new Budget{Window=now};
        if (budget.Window!=now) {budget.Window=now;budget.Count=0;}
        if ((budget.Count+=cost)>30) throw new HubException("RATE_LIMIT");
    }

    private Binding Read(string? token,Guid sessionId)
    {
        if (string.IsNullOrEmpty(token) || token.Length>4096 || sessionId==Guid.Empty) throw new HubException("ACCESS_DENIED");
        try
        {
            var handler=new JwtSecurityTokenHandler{MapInboundClaims=false};
            var p=handler.ValidateToken(token,new TokenValidationParameters{
                ValidateIssuer=true,ValidIssuer=jwt.Issuer,ValidateAudience=true,ValidAudience=jwt.Audience,
                ValidateIssuerSigningKey=true,IssuerSigningKey=new SymmetricSecurityKey(Convert.FromBase64String(jwt.SigningKey)),
                RequireExpirationTime=true,ValidateLifetime=true,ClockSkew=TimeSpan.Zero,ValidAlgorithms=[SecurityAlgorithms.HmacSha256]
            },out var validated);
            var role=p.FindFirstValue("role");
            var workspace=InteractiveEndpoints.Workspace(p);
            if (role is not ("teacher" or "student") || workspace==Guid.Empty ||
                !Guid.TryParse(p.FindFirstValue("membership_id"),out var member) || member==Guid.Empty)
                throw new HubException("ACCESS_DENIED");
            return new(p,workspace,member,role,sessionId,validated.ValidTo);
        }
        catch (Exception e) when (e is SecurityTokenException or ArgumentException)
        { throw new HubException("ACCESS_DENIED"); }
    }

    private async Task<Session> Check(Binding b)
    {
        if (b.Expiry<=clock.GetUtcNow().UtcDateTime ||
            !(await authorization.AuthorizeAsync(b.Principal,null,b.Role)).Succeeded)
            throw new HubException("ACCESS_DENIED");
        var session=await journal.Get(b.Workspace,b.SessionId,Context.ConnectionAborted);
        if(session is null)throw new HubException("ACCESS_DENIED");
        if(StudioLiveSessionStore.IsNamespace(session.MaterialId))
        {
            var binding=await StudioSessionAccess.Read(b.Principal,b.Role,b.Workspace,b.Member,session,db,journal,Context.ConnectionAborted);
            if(binding is null)throw new HubException("ACCESS_DENIED");
            if(binding.EndedAt.HasValue)throw new HubException("ROOM_ENDED");
            // Live scheduled entitlement is separate from the assigned immutable material.
            // A removed pupil must not pull shared ink/replay/checkpoints through an old
            // socket (including after a rollout rollback). Assignment HTTP stays intact.
            // Check is called before and after every journal read, as well as Join.
            if(b.Role=="student" && binding.ScheduledLessonId is Guid scheduled &&
                (!Guid.TryParse(b.Principal.FindFirstValue("sub"),out var student) || student==Guid.Empty ||
                 !await db.Lessons.AsNoTracking().AnyAsync(l=>l.WorkspaceId==b.Workspace && l.Id==scheduled && l.CompletedAt==null &&
                    (session.ClassKind=="individual" ? l.IndividualClassId==session.ClassId && l.GroupClassId==null
                      : l.GroupClassId==session.ClassId && l.IndividualClassId==null) &&
                    l.Participants.Any(p=>p.WorkspaceId==b.Workspace && p.MembershipId==b.Member && p.StudentId==student && p.Membership.ProgramId==p.ProgramId),Context.ConnectionAborted)))
                throw new HubException("ACCESS_DENIED");
        }
        else if(!await canary.Allows(b.Workspace,db,Context.ConnectionAborted) ||
            !await ClassBoardAccess.CanAccessAsync(b.Principal,b.Role,session.ClassKind,session.ClassId,db,Context.ConnectionAborted) ||
            b.Role=="student" && !await journal.IsParticipant(b.Workspace,b.SessionId,b.Member,Context.ConnectionAborted))
            throw new HubException("ACCESS_DENIED");
        return session;
    }

    private Binding Bound() => Context.Items.TryGetValue(BindingKey,out var item) && item is Binding b
        ? b : throw new HubException("ACCESS_DENIED");

    public async Task<Joined> Join(string accessToken,Guid sessionId)
    {
        Limit(); Context.Items.Remove(BindingKey);
        var b=Read(accessToken,sessionId);
        var session=await Check(b);
        var roster=await journal.ParticipantRoster(b.Workspace,b.SessionId,Context.ConnectionAborted);
        var slot=b.Role=="student" ? Array.IndexOf(roster,b.Member)+1 : 0;
        if (roster.Length is < 1 or > 100 || b.Role=="student" && slot==0)
            throw new HubException("ACCESS_DENIED");
        await Check(b);
        session=session with { ParticipantCount=roster.Length, ParticipantSlot=slot };
        Context.Items[BindingKey]=b;
        return new(InteractiveProtocol.Version,session,b.Role,b.Workspace,b.Member,new DateTimeOffset(b.Expiry).ToUnixTimeSeconds());
    }
    public Task<Ack> Submit(Submission request)
    {
        Limit();return SubmitCore(request);
    }

    public sealed record BatchReply(Ack[] Acks,string? Error);

    // A bounded group of contiguous writes saves network round trips. Each
    // operation's existing PostgreSQL receipt remains independently durable.
    // A known rejection stops the batch; unattempted requests are never applied.
    public async Task<BatchReply> SubmitBatch(Submission[] requests)
    {
        Limit(Math.Clamp(requests?.Length??1,1,6));
        if(requests is not { Length: >=2 and <=6 } || requests.Any(x=>x is null) ||
            requests.Select(x=>x.OperationId).Distinct().Count()!=requests.Length ||
            requests.Where((x,i)=>x.Stream!=requests[0].Stream ||
                (long)x.BaseRevision!=(long)requests[0].BaseRevision+i).Any())
            throw new HubException("INVALID_EVENT");
        var acknowledgements=new List<Ack>();
        foreach(var request in requests)
        {
            try { acknowledgements.Add(await SubmitCore(request)); }
            catch(HubException ex) when(ex.Message is "OPERATION_CONFLICT" or "REVISION_CONFLICT" or "INVALID_EVENT" or "STREAM_QUOTA")
            { return new(acknowledgements.ToArray(),ex.Message); }
        }
        return new(acknowledgements.ToArray(),null);
    }

    private async Task<Ack> SubmitCore(Submission request)
    {
        var b=Bound();var session=await Check(b);
        Validate(request);
        var stream=ResolveStream(b.Role,b.Member,session.Mode,request.Stream,true,request.Kind);
        var policy = await InteractiveMaterialValidatorRegistry.ValidateAsync(
            session, b.Role, b.Member, stream, request, b.Workspace, journal, Context.ConnectionAborted);
        var studio=StudioLiveSessionStore.IsNamespace(session.MaterialId);
        var pilot=studio||await db.IsRestrictedWorkspaceAsync(b.Workspace,Context.ConnectionAborted);
        var writeScope=pilot&&b.Role=="teacher"
            ? RestrictedTeacherClassWrite.FromClaims(b.Principal,b.Workspace,session.ClassId,session.ClassKind) : null;
        var studentScope=pilot&&b.Role=="student"
            ? new RestrictedStudentClassWrite.Scope(RealtimeWriteIdentity.FromClaims(b.Principal,b.Workspace),session.ClassId,session.ClassKind,b.SessionId) : null;
        StudioSessionWriteScope? nativeScope=null;
        if(studio)
        {
            if(!Guid.TryParseExact(session.MaterialId.AsSpan(7),"N",out var lesson)||lesson==Guid.Empty)
                throw new HubException("ACCESS_DENIED");
            nativeScope=new(lesson,session.MaterialVersion,b.Role=="teacher",b.Principal.FindFirstValue("workspace_role")=="owner");
            request=StudioInteractiveEventPolicy.Normalize(request);
        }
        var ack=await journal.Append(b.Workspace,b.SessionId,stream,b.Member,request,Context.ConnectionAborted,policy.AttemptSlot,policy.FormulaState,writeScope,studentScope,nativeScope);
        await Check(b);
        return ack;
    }
    private async Task<string> ReadStream(Binding b,Session session,string stream)
    {
        var resolved=ResolveStream(b.Role,b.Member,session.Mode,stream,false);
        if(StudioLiveSessionStore.IsNamespace(session.MaterialId) &&
            !(resolved=="shared" || b.Role=="student" && stream=="personal" && resolved=="student/"+b.Member.ToString("N")))
            throw new HubException("ACCESS_DENIED");
        if (b.Role == "teacher" && resolved.StartsWith("student/", StringComparison.Ordinal) &&
            (!Guid.TryParseExact(resolved[8..],"N",out var student) ||
             !await journal.IsParticipant(b.Workspace,b.SessionId,student,Context.ConnectionAborted)))
            throw new HubException("ACCESS_DENIED");
        return resolved;
    }
    public async Task<Checkpoint?> GetCheckpoint(string stream)
    {
        Limit();var b=Bound();var session=await Check(b);
        var resolved=await ReadStream(b,session,stream);
        var checkpoint=await journal.GetCheckpoint(b.Workspace,b.SessionId,resolved,Context.ConnectionAborted);
        await ReadStream(b,await Check(b),stream);
        return checkpoint;
    }
    public async Task<Page> Replay(string stream,int after)
    {
        Limit();var b=Bound();var session=await Check(b);
        var resolved=await ReadStream(b,session,stream);
        var page=await journal.Replay(b.Workspace,b.SessionId,resolved,after,Context.ConnectionAborted);
        await ReadStream(b,await Check(b),stream);
        return page;
    }
    public void Leave() { Limit();Context.Items.Remove(BindingKey); }
}
