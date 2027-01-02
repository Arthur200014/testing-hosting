using System.Globalization;
using System.Security.Claims;
using System.Threading.Channels;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Billing;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Telegram;

internal readonly record struct CabinetSyncRecipient(string Role, Guid Workspace, Guid Membership);

// A revision hint contains no names, records, task IDs, grades or balances.
// Local SSE fanout after commit is an optimization; the indexed per-recipient
// durable revision is authoritative across process restarts and replicas.
internal sealed class TelegramCabinetSignals
{
    private readonly object gate=new();
    private readonly Dictionary<CabinetSyncRecipient,List<Channel<bool>>> subscribers=new();
    private int count;
    internal Channel<bool>? Subscribe(CabinetSyncRecipient key)
    {
        lock(gate)
        {
            if(count>=2000)return null;
            if(!subscribers.TryGetValue(key,out var list))subscribers.Add(key,list=new());
            if(list.Count>=6)return null;
            var channel=Channel.CreateBounded<bool>(new BoundedChannelOptions(1){FullMode=BoundedChannelFullMode.DropOldest,SingleReader=true});
            list.Add(channel);count++;return channel;
        }
    }
    internal void Unsubscribe(CabinetSyncRecipient key,Channel<bool> channel)
    {
        lock(gate)if(subscribers.TryGetValue(key,out var list)&&list.Remove(channel))
        {count--;if(list.Count==0)subscribers.Remove(key);channel.Writer.TryComplete();}
    }
    internal void Publish(IEnumerable<CabinetSyncRecipient> keys)
    {
        lock(gate)foreach(var key in keys)if(subscribers.TryGetValue(key,out var list))
            foreach(var channel in list)channel.Writer.TryWrite(true);
    }
}

// Scoped to the exact domain transaction. Discard local hint on rollback;
// publish only after the caller successfully commits the real TAS writes.
internal sealed class TelegramCabinetRevisionWriter(PlatformDbContext db,TelegramOptions options,TelegramCabinetSignals signals)
{
    private readonly HashSet<CabinetSyncRecipient> pending=[];
    internal void Discard()=>pending.Clear();
    internal void Committed(){signals.Publish(pending);pending.Clear();}
    private async Task Bump(string role,Guid workspace,Guid[] members,CancellationToken ct)
    {
        if(!options.IsOperational||members.Length==0)return;
        if(db.Database.CurrentTransaction is null)throw new InvalidOperationException("Cabinet revision requires the existing command transaction.");
        // Queries below join actual active workspace memberships. No foreign or
        // inactive recipients can acquire a revision simply by supplying IDs.
        var rows=role=="teacher"?await db.Database.SqlQuery<Guid>($"""
            INSERT INTO platform."TelegramCabinetRevision" (role,workspace_id,membership_id,teacher_membership_id,revision)
            SELECT 'teacher',m."WorkspaceId",m."Id",m."Id",1 FROM platform."WorkspaceMemberships" m
            JOIN platform."TeacherUsers" u ON u."Id"=m."TeacherUserId" JOIN platform."Workspaces" w ON w."Id"=m."WorkspaceId"
            WHERE m."WorkspaceId"={workspace} AND m."Id"=ANY({members}) AND m."IsActive" AND u."IsActive" AND w."IsActive" AND m."Role" IN('owner','teacher')
            ORDER BY m."Id" ON CONFLICT(role,workspace_id,membership_id) DO UPDATE SET revision=platform."TelegramCabinetRevision".revision+1
            RETURNING membership_id AS "Value"
            """).ToArrayAsync(ct):await db.Database.SqlQuery<Guid>($"""
            INSERT INTO platform."TelegramCabinetRevision" (role,workspace_id,membership_id,student_membership_id,revision)
            SELECT 'student',m."WorkspaceId",m."Id",m."Id",1 FROM platform."WorkspaceStudentMemberships" m
            JOIN platform."Students" u ON u."Id"=m."StudentId" JOIN platform."Workspaces" w ON w."Id"=m."WorkspaceId"
            JOIN platform."Programs" p ON p."Id"=m."ProgramId" AND p."WorkspaceId"=m."WorkspaceId"
            WHERE m."WorkspaceId"={workspace} AND m."Id"=ANY({members}) AND m."IsActive" AND u."IsActive" AND w."IsActive" AND p."IsActive"
            ORDER BY m."Id" ON CONFLICT(role,workspace_id,membership_id) DO UPDATE SET revision=platform."TelegramCabinetRevision".revision+1
            RETURNING membership_id AS "Value"
            """).ToArrayAsync(ct);
        foreach(var member in rows)pending.Add(new(role,workspace,member));
    }
    private static ClaimsPrincipal Teacher(Guid workspace,Guid member,Guid account,string role)=>new(new ClaimsIdentity(new[]{
        new Claim("role","teacher"),new Claim("workspace_role",role),new Claim("workspace_id",workspace.ToString()),
        new Claim("membership_id",member.ToString()),new Claim("sub",account.ToString())},"TelegramCabinetRevision"));

    // Restricted co-teachers receive a hint only if the existing canonical
    // domain read policy admits the exact changed assignment/lesson. Finance
    // uses its own grant. Unrestricted teachers and owners may read all rows.
    internal async Task ChangedAsync(Guid workspace,Guid[] students,CancellationToken ct,
        Guid? lesson=null,Guid? assignment=null,Guid? assignmentRequest=null,bool finance=false,Guid? actor=null)
    {
        if(!options.IsOperational)return;
        if(db.Database.CurrentTransaction is null)throw new InvalidOperationException("Cabinet revision requires the existing command transaction.");
        var restricted=await db.IsRestrictedWorkspaceAsync(workspace,ct);
        var teachers=await db.WorkspaceMemberships.AsNoTracking().Where(m=>m.WorkspaceId==workspace&&m.IsActive&&m.TeacherUser.IsActive&&m.Workspace.IsActive&&
            (m.Role=="owner"||m.Role=="teacher")).Select(m=>new{m.Id,m.TeacherUserId,m.Role}).ToArrayAsync(ct);
        var recipients=new List<Guid>();
        foreach(var m in teachers)
        {
            if(m.Role=="owner"||!restricted||m.Id==actor){recipients.Add(m.Id);continue;}
            var p=Teacher(workspace,m.Id,m.TeacherUserId,m.Role);
            var scope=new TeacherEducationalScope(p,db);
            var visible=finance?await TeacherFinanceShadowEndpoints.Allowed(p,db,false,ct):
                lesson.HasValue?await scope.Lessons().AnyAsync(row=>row.Id==lesson.Value,ct):
                assignment.HasValue?await scope.NativeHomework().AnyAsync(row=>row.Id==assignment.Value,ct):
                assignmentRequest.HasValue&&await scope.NativeHomework().AnyAsync(row=>row.RequestId==assignmentRequest.Value,ct);
            if(visible)recipients.Add(m.Id);
        }
        // Stable write order across concurrent media and inbox commands.
        await Bump("teacher",workspace,recipients.Distinct().Order().ToArray(),ct);
        await Bump("student",workspace,students.Distinct().Order().ToArray(),ct);
    }
    internal Task PrivatePracticeAsync(Guid workspace,Guid member,CancellationToken ct)=>Bump("student",workspace,[member],ct);
}

internal static class TelegramCabinetSyncEndpoints
{
    internal static void Register(IServiceCollection services)
    {services.AddSingleton<TelegramCabinetSignals>();services.AddScoped<TelegramCabinetRevisionWriter>();}
    private static CabinetSyncRecipient? Recipient(ClaimsPrincipal p,string role)
    {
        if(p.Identity?.IsAuthenticated!=true||p.FindFirstValue("role")!=role||
            !Guid.TryParse(p.FindFirstValue("workspace_id"),out var workspace)||workspace==Guid.Empty||
            !Guid.TryParse(p.FindFirstValue("membership_id"),out var member)||member==Guid.Empty)return null;
        // The sync endpoints are browser-only. Legacy non-persistent student JWTs
        // were admitted by prior domain routes, not by this new connection.
        if(role=="student"&&(p.FindFirstValue("credential_stamp") is not {Length:64} stamp||!stamp.All(Uri.IsHexDigit)||
            !Guid.TryParse(p.FindFirstValue("jti"),out var session)||session==Guid.Empty))return null;
        return new(role,workspace,member);
    }
    internal static void Map(WebApplication app)
    {
        foreach(var role in new[]{"teacher","student"})
        {
            var currentRole=role;
            var root=app.MapGroup("/api/v1/"+role+"/telegram/sync").RequireAuthorization(role).WithMetadata(RestrictedAccessPilot.Covered);
            root.MapGet("/revision",(HttpContext http,PlatformDbContext db,TelegramOptions options,CancellationToken ct)=>Revision(http,db,options,currentRole,ct));
            root.MapGet("/events",(HttpContext http,TelegramCabinetSignals signals,TelegramOptions options,TimeProvider clock,IAuthorizationService authorization,CancellationToken ct)=>Events(http,signals,options,clock,authorization,currentRole,ct));
        }
    }
    private static async Task<IResult> Revision(HttpContext http,PlatformDbContext db,TelegramOptions options,string role,CancellationToken ct)
    {
        http.Response.Headers.CacheControl="no-store";
        if(!options.IsOperational)return Results.NotFound();
        if(Recipient(http.User,role) is not {} key)return Results.Unauthorized();
        var revision=await db.Database.SqlQuery<long>($"""
            SELECT coalesce((SELECT revision FROM platform."TelegramCabinetRevision" WHERE role={key.Role} AND workspace_id={key.Workspace} AND membership_id={key.Membership}),0) AS "Value"
            """).SingleAsync(ct);
        return Results.Ok(new{revision=revision.ToString(CultureInfo.InvariantCulture)});
    }
    private static async Task Events(HttpContext http,TelegramCabinetSignals signals,TelegramOptions options,TimeProvider clock,IAuthorizationService authorization,string role,CancellationToken ct)
    {
        http.Response.Headers.CacheControl="no-store";
        if(!options.IsOperational){http.Response.StatusCode=404;return;}
        if(Recipient(http.User,role) is not {} key||!long.TryParse(http.User.FindFirstValue("exp"),out var expires))
        {http.Response.StatusCode=401;return;}
        var lifetime=Math.Min(60,expires-clock.GetUtcNow().ToUnixTimeSeconds());
        if(lifetime<=0){http.Response.StatusCode=401;return;}
        var subscription=signals.Subscribe(key);
        if(subscription is null){http.Response.StatusCode=429;return;}
        try
        {
            http.Features.Get<IHttpResponseBodyFeature>()?.DisableBuffering();
            http.Response.ContentType="text/event-stream; charset=utf-8";
            http.Response.Headers["X-Accel-Buffering"]="no";
            using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(lifetime));
            var stop=timeout.Token;
            await http.Response.WriteAsync(": ready\n\n",stop);await http.Response.Body.FlushAsync(stop);
            while(!stop.IsCancellationRequested)
            {
                using var heartbeat=CancellationTokenSource.CreateLinkedTokenSource(stop);heartbeat.CancelAfter(TimeSpan.FromSeconds(20));
                var changed=false;
                try{changed=await subscription.Reader.ReadAsync(heartbeat.Token);}
                catch(OperationCanceledException) when(!stop.IsCancellationRequested){}
                // Re-check current persisted session and membership, even when an
                // existing stream was established before logout or access revocation.
                if(clock.GetUtcNow().ToUnixTimeSeconds()>=expires||!
                    (await authorization.AuthorizeAsync(http.User,resource:null,policyName:role)).Succeeded)break;
                // No recipient identity, revision number or resource data in push; only
                // an authenticated fresh GET can obtain the recipient revision.
                await http.Response.WriteAsync(changed?"data: changed\n\n":": heartbeat\n\n",stop);
                await http.Response.Body.FlushAsync(stop);
            }
        }
        catch(OperationCanceledException){}
        catch(IOException){}
        finally{signals.Unsubscribe(key,subscription);}
    }
}
