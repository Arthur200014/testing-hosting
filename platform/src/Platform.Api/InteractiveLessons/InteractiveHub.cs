using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.IdentityModel.Tokens;
using TestingHosting.Platform.Boards;
using TestingHosting.Platform.Configuration;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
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
        if(!await canary.Allows(b.Workspace,db,Context.ConnectionAborted))
            throw new HubException("ACCESS_DENIED");
        var session=await journal.Get(b.Workspace,b.SessionId,Context.ConnectionAborted);
        if (session is null || !await ClassBoardAccess.CanAccessAsync(b.Principal,b.Role,session.ClassKind,session.ClassId,db,Context.ConnectionAborted) ||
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
        // Typed pilot work/quiz objects contain private learner progress even
        // though their transport kind is object. Never accept them as shared.
        if (b.Role == "student" && stream == "shared" && request.Kind == "object" &&
            (request.Target.StartsWith("stereo:work:", StringComparison.Ordinal) ||
             request.Target == "stereo:method" ||
             request.Target.StartsWith("planimetry:quiz:", StringComparison.Ordinal) ||
             request.Target.StartsWith("planimetry:selfcheck:", StringComparison.Ordinal) ||
             request.Target == "planimetry:game" || request.Target == "planimetry:game-public" ||
             request.Target.StartsWith("planimetry:attempt:", StringComparison.Ordinal)))
            throw new HubException("ACCESS_DENIED");
        if(stream=="shared" && request.Target=="planimetry:game-public" &&
            (b.Role!="teacher" || request.Kind!="object" ||
             !request.Value.TryGetProperty("selected",out var selected) || selected.ValueKind!=System.Text.Json.JsonValueKind.Null ||
             new[]{"attempted","first","mistakes"}.Any(k=>!request.Value.TryGetProperty(k,out var a) ||
                a.ValueKind!=System.Text.Json.JsonValueKind.Array || a.GetArrayLength()!=0)))
            throw new HubException("INVALID_EVENT");
        int attemptSlot=0;
        if(request.Target.StartsWith("planimetry:attempt:",StringComparison.Ordinal))
        {
            if(b.Role!="student" || session.MaterialId is not ("ege-task17-geometry-freehand-v2" or "ege-task17-planimetry-kitchen-v1") || session.Mode=="personal" ||
                stream!="student/"+b.Member.ToString("N") || request.Kind!="object")
                throw new HubException("INVALID_EVENT");
            var roster=await journal.ParticipantRoster(b.Workspace,b.SessionId,Context.ConnectionAborted);
            attemptSlot=Array.IndexOf(roster,b.Member)+1;
            if(attemptSlot is <1 or >2)throw new HubException("ACCESS_DENIED");
        }
        var formulaState=session.MaterialId=="ege-task17-planimetry-kitchen-v1" &&
            request.Target is ("planimetry:game" or "planimetry:game-public");
        if(formulaState && (request.Kind!="object" ||
            (request.Target=="planimetry:game" ? b.Role!="student"||session.Mode!="personal"||stream!="student/"+b.Member.ToString("N") :
                b.Role!="teacher"||session.Mode=="personal"||stream!="shared")))
            throw new HubException("INVALID_EVENT");
        var pilot=await db.IsRestrictedWorkspaceAsync(b.Workspace,Context.ConnectionAborted);
        var writeScope=pilot&&b.Role=="teacher"
            ? RestrictedTeacherClassWrite.FromClaims(b.Principal,b.Workspace,session.ClassId,session.ClassKind) : null;
        var studentScope=pilot&&b.Role=="student"
            ? new RestrictedStudentClassWrite.Scope(RealtimeWriteIdentity.FromClaims(b.Principal,b.Workspace),session.ClassId,session.ClassKind,b.SessionId) : null;
        var ack=await journal.Append(b.Workspace,b.SessionId,stream,b.Member,request,Context.ConnectionAborted,attemptSlot,formulaState,writeScope,studentScope);
        await Check(b);
        return ack;
    }
    private async Task<string> ReadStream(Binding b,Session session,string stream)
    {
        var resolved=ResolveStream(b.Role,b.Member,session.Mode,stream,false);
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
