using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;
using TestingHosting.Platform.StudentSessions;

namespace TestingHosting.Platform.Telegram;

internal sealed record TelegramAccountLink(long TelegramUserId,string OidcSubject,string Role,Guid AccountId,
    Guid MembershipId,Guid WorkspaceId,DateTimeOffset CreatedAt,Guid? BotSessionId,string? BotWorkspaceRole,string? BotCredentialStamp);

internal sealed record TelegramAuthenticationActor(string Role, Guid AccountId, Guid MembershipId, Guid WorkspaceId,
    Guid SessionId,string? WorkspaceRole,string? Stamp,long Expiration)
{
    internal static TelegramAuthenticationActor? From(ClaimsPrincipal p,string role)
    {
        if(p.Identity?.IsAuthenticated!=true || p.FindFirstValue("role")!=role ||
            !Guid.TryParse(p.FindFirstValue("sub"),out var account) || account==Guid.Empty ||
            !Guid.TryParse(p.FindFirstValue("membership_id"),out var member) || member==Guid.Empty ||
            !Guid.TryParse(p.FindFirstValue("workspace_id"),out var workspace) || workspace==Guid.Empty ||
            !Guid.TryParse(p.FindFirstValue("jti"),out var session) || session==Guid.Empty ||
            !long.TryParse(p.FindFirstValue("exp"),out var expiration)) return null;
        var workspaceRole=p.FindFirstValue("workspace_role");var stamp=p.FindFirstValue("credential_stamp");
        if(role=="student" && (stamp is not {Length:64} || !stamp.All(Uri.IsHexDigit)) ||
           role=="teacher" && workspaceRole is not ("owner" or "teacher"))return null;
        return new(role,account,member,workspace,session,workspaceRole,stamp,expiration);
    }
    internal ClaimsPrincipal Principal()=>new(new ClaimsIdentity(new[] {
        new Claim("sub",AccountId.ToString()),new Claim("membership_id",MembershipId.ToString()),
        new Claim("workspace_id",WorkspaceId.ToString()),new Claim("jti",SessionId.ToString()),
        new Claim("role",Role),new Claim("exp",Expiration.ToString(System.Globalization.CultureInfo.InvariantCulture)),
        new Claim("workspace_role",WorkspaceRole??""),new Claim("credential_stamp",Stamp??"")
    }.Where(c=>c.Value.Length>0),"Telegram",ClaimTypes.Name,"role"));
}

/// <summary>Verified link is an alternative credential; every operation rechecks the exact TAS membership.
/// Bot principals never leave the server and use normal revocable TAS session rows.</summary>
internal sealed class TelegramAccountLinks(PlatformDbContext db,TimeProvider clock,TeacherTokenIssuer teachers,
    StudentTokenIssuer students,BrowserSessions browser,TelegramOidcOptions options)
{
    internal async Task<TelegramAccountLink?> ForTelegramAsync(long userId,CancellationToken ct)
    {
        if(userId<=0)return null;
        return await db.Database.SqlQuery<TelegramAccountLink>($"""
            SELECT telegram_user_id AS "TelegramUserId",oidc_subject AS "OidcSubject",role AS "Role",
                account_id AS "AccountId",membership_id AS "MembershipId",workspace_id AS "WorkspaceId",
                created_at AS "CreatedAt",bot_session_id AS "BotSessionId",bot_workspace_role AS "BotWorkspaceRole",bot_credential_stamp AS "BotCredentialStamp"
            FROM platform."TelegramAccountLinks" WHERE telegram_user_id={userId} FOR UPDATE
            """).SingleOrDefaultAsync(ct);
    }
    internal Task<TelegramAccountLink?> ForAccountAsync(TelegramAuthenticationActor actor,CancellationToken ct) =>
        db.Database.SqlQuery<TelegramAccountLink>($"""
            SELECT telegram_user_id AS "TelegramUserId",oidc_subject AS "OidcSubject",role AS "Role",
                account_id AS "AccountId",membership_id AS "MembershipId",workspace_id AS "WorkspaceId",
                created_at AS "CreatedAt",bot_session_id AS "BotSessionId",bot_workspace_role AS "BotWorkspaceRole",bot_credential_stamp AS "BotCredentialStamp"
            FROM platform."TelegramAccountLinks" WHERE role={actor.Role} AND account_id={actor.AccountId} FOR UPDATE
            """).SingleOrDefaultAsync(ct);

    internal async Task<bool> IsCurrentActorAsync(TelegramAuthenticationActor actor,CancellationToken ct)
    {
        var (connection,transaction)=Current();
        try
        {
            var scope=RealtimeWriteIdentity.FromClaims(actor.Principal(),actor.WorkspaceId);
            if(actor.Role=="teacher")
            {
                await RealtimeWriteIdentity.RequireTeacherRowsAsync(connection,transaction,scope,ct);
                await RealtimeWriteIdentity.RequireTeacherSessionAsync(connection,transaction,scope,clock,ct);
            }
            else if(actor.Role=="student")await RealtimeWriteIdentity.RequireStudentAsync(connection,transaction,scope,clock,ct);
            else return false;
            return true;
        }
        catch(HubException e) when(e.Message=="ACCESS_DENIED"){return false;}
    }

    internal async Task<bool> BindAsync(TelegramAuthenticationActor actor,long telegramUserId,string subject,CancellationToken ct)
    {
        // Lock in the same order as bot actions and unlink, including on an already linked account.
        var prior=await ForTelegramAsync(telegramUserId,ct);
        if(prior is not null)
            return prior.Role==actor.Role && prior.AccountId==actor.AccountId && prior.WorkspaceId==actor.WorkspaceId &&
                prior.MembershipId==actor.MembershipId && prior.OidcSubject==subject && await IsCurrentActorAsync(actor,ct);
        var accountLink=await ForAccountAsync(actor,ct);
        if(accountLink is not null)return false;
        if(!await IsCurrentActorAsync(actor,ct))return false;
        var changed=await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."TelegramAccountLinks"(telegram_user_id,oidc_subject,role,account_id,membership_id,workspace_id,teacher_membership_id,student_membership_id,created_at)
            VALUES({telegramUserId},{subject},{actor.Role},{actor.AccountId},{actor.MembershipId},{actor.WorkspaceId},{(actor.Role=="teacher"?(Guid?)actor.MembershipId:null)},{(actor.Role=="student"?(Guid?)actor.MembershipId:null)},{clock.GetUtcNow()})
            ON CONFLICT DO NOTHING
            """,ct);
        return changed==1;
    }

    internal async Task<bool> UnlinkAsync(TelegramAuthenticationActor actor,CancellationToken ct)
    {
        var link=await ForAccountAsync(actor,ct);
        if(!await IsCurrentActorAsync(actor,ct))return false;
        if(link is null)return true;
        // Teacher link belongs to the globally authenticated teacher account; permit removing it
        // even when that account has lost its previously selected workspace. Student membership stays pinned.
        if(actor.Role=="student" && (link.WorkspaceId!=actor.WorkspaceId || link.MembershipId!=actor.MembershipId))return false;
        var now=clock.GetUtcNow();var user=link.TelegramUserId;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE platform."TeacherSessions" s SET "RevokedAt"={now}
            FROM platform."TelegramLoginSessions" t
            WHERE t.telegram_user_id={user} AND t.role='teacher' AND t.session_id=s."Id" AND s."RevokedAt" IS NULL;
            UPDATE platform."StudentBrowserSessions" s SET "RevokedAt"={now}
            FROM platform."TelegramLoginSessions" t
            WHERE t.telegram_user_id={user} AND t.role='student' AND t.session_id=s."Id" AND s."RevokedAt" IS NULL;
            UPDATE platform."TelegramOutbox" SET state='canceled',body=NULL,finished_at={now},reason='link_removed' WHERE chat_id={user} AND state='pending';
            DELETE FROM platform."TelegramAccountLinks" WHERE telegram_user_id={user};
            """,ct);
        return true;
    }

    private (NpgsqlConnection,NpgsqlTransaction) Current()=>((NpgsqlConnection)db.Database.GetDbConnection(),
        (NpgsqlTransaction)(db.Database.CurrentTransaction?.GetDbTransaction()??throw new InvalidOperationException("Telegram identity requires an active TAS transaction.")));

    private async Task<WorkspaceMembership?> ActiveTeacherAsync(TelegramAccountLink link,CancellationToken ct)
    {
        if(link.Role!="teacher")return null;
        // Consistent account-before-membership order with password changes.
        var users=await db.Database.SqlQuery<Guid>($"""
            SELECT "Id" AS "Value" FROM platform."TeacherUsers" WHERE "Id"={link.AccountId} AND "IsActive" FOR SHARE
            """).ToListAsync(ct);
        if(users.Count!=1)return null;
        var members=await db.Database.SqlQuery<Guid>($"""
            SELECT m."Id" AS "Value" FROM platform."WorkspaceMemberships" m JOIN platform."Workspaces" w ON w."Id"=m."WorkspaceId"
            WHERE m."Id"={link.MembershipId} AND m."TeacherUserId"={link.AccountId} AND m."WorkspaceId"={link.WorkspaceId}
                AND m."IsActive" AND w."IsActive" AND m."Role" IN ('owner','teacher') FOR SHARE OF m,w
            """).ToListAsync(ct);
        if(members.Count!=1)return null;
        return await db.WorkspaceMemberships.AsNoTracking().Include(x=>x.Workspace).SingleAsync(x=>x.Id==link.MembershipId,ct);
    }
    private async Task<StudentSessionIdentity?> ActivePupilAsync(TelegramAccountLink link,CancellationToken ct)
    {
        if(link.Role!="student")return null;
        var pupil=await StudentAccounts.ActiveAsync(db,link.WorkspaceId,link.MembershipId,ct);
        return pupil?.StudentId==link.AccountId?pupil:null;
    }
    private async Task TrackAsync(TelegramAccountLink link,Guid session,DateTimeOffset expires,CancellationToken ct)
    {
        // Keep only unexpired provenance required for unlink revocation.
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            DELETE FROM platform."TelegramLoginSessions" WHERE telegram_user_id={link.TelegramUserId} AND expires_at<={clock.GetUtcNow()};
            INSERT INTO platform."TelegramLoginSessions"(telegram_user_id,role,session_id,expires_at)
            VALUES({link.TelegramUserId},{link.Role},{session},{expires})
            """,ct);
    }
    private async Task<TeacherLoginResponse> CreateTeacherAsync(TelegramAccountLink link,WorkspaceMembership membership,
        Guid? reusable,CancellationToken ct)
    {
        var now=clock.GetUtcNow();TeacherSession? row=null;
        if(reusable is Guid id)
        {
            // Reuse only a session belonging to this exact active link.
            var found=await db.Database.SqlQuery<Guid>($"""
                SELECT s."Id" AS "Value" FROM platform."TeacherSessions" s JOIN platform."TelegramLoginSessions" t ON t.session_id=s."Id"
                WHERE s."Id"={id} AND s."MembershipId"={membership.Id} AND s."ExpiresAt">{now.AddMinutes(1)} AND s."RevokedAt" IS NULL
                    AND t.telegram_user_id={link.TelegramUserId} AND t.role='teacher' FOR SHARE OF s,t
                """).ToListAsync(ct);
            if(found.Count==1)row=await db.TeacherSessions.AsNoTracking().SingleAsync(s=>s.Id==id,ct);
        }
        if(row is null)
        {
            row=new TeacherSession{Id=Guid.NewGuid(), MembershipId=membership.Id,CreatedAt=now,ExpiresAt=now.AddDays(BrowserSessions.LifetimeDays)};
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."TeacherSessions"("Id","MembershipId","CreatedAt","ExpiresAt")
                VALUES({row.Id},{row.MembershipId},{row.CreatedAt},{row.ExpiresAt})
                """,ct);
            await TrackAsync(link,row.Id,row.ExpiresAt,ct);
        }
        var restricted=membership.Role=="teacher"&&await db.IsRestrictedWorkspaceAsync(membership.WorkspaceId,ct);
        return teachers.Issue(row,membership,restricted);
    }
    private async Task<Guid> CreatePupilAsync(TelegramAccountLink link,StudentSessionIdentity pupil,Guid? reusable,HttpContext? http,CancellationToken ct)
    {
        var now=clock.GetUtcNow();
        if(reusable is Guid id)
        {
            var found=await db.Database.SqlQuery<Guid>($"""
                SELECT s."Id" AS "Value" FROM platform."StudentBrowserSessions" s JOIN platform."TelegramLoginSessions" t ON t.session_id=s."Id"
                WHERE s."Id"={id} AND s."MembershipId"={pupil.MembershipId} AND s."ExpiresAt">{now.AddMinutes(1)} AND s."RevokedAt" IS NULL
                    AND t.telegram_user_id={link.TelegramUserId} AND t.role='student' FOR SHARE OF s,t
                """).ToListAsync(ct);
            if(found.Count==1)return id;
        }
        Guid session;var expires=now.AddDays(BrowserSessions.LifetimeDays);
        if(http is not null)session=await browser.WriteStudentAsync(http,pupil,ct)??throw new InvalidOperationException("Missing student credential");
        else
        {
            session=Guid.NewGuid();
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."StudentBrowserSessions"("Id","MembershipId","ExpiresAt") VALUES({session},{pupil.MembershipId},{expires})
                """,ct);
        }
        await TrackAsync(link,session,expires,ct);return session;
    }
    internal async Task<bool> LoginAsync(long userId,string subject,string role,HttpContext http,CancellationToken ct)
    {
        var link=await ForTelegramAsync(userId,ct);
        if(link is null || link.Role!=role || link.OidcSubject!=subject)return false;
        if(role=="teacher")
        {
            var member=await ActiveTeacherAsync(link,ct);if(member is null)return false;
            var response=await CreateTeacherAsync(link,member,null,ct);browser.WriteTeacher(http,response);
        }
        else if(role=="student")
        {
            var pupil=await ActivePupilAsync(link,ct);if(pupil is null)return false;
            await CreatePupilAsync(link,pupil,null,http,ct);
        }
        else return false;
        return true;
    }

    /// <summary>Only a validated private Telegram update may call this, inside the existing command transaction.</summary>
    internal async Task<ClaimsPrincipal?> ResolvePrincipalAsync(long userId,CancellationToken ct,DateTimeOffset? receivedAt=null)
    {
        if(!options.Enabled)return null;
        _=Current();var link=await ForTelegramAsync(userId,ct);if(link is null || receivedAt.HasValue && receivedAt.Value<link.CreatedAt)return null;
        string token;Guid session;string? workspaceRole=null,stamp=null;
        if(link.Role=="teacher")
        {
            var membership=await ActiveTeacherAsync(link,ct);if(membership is null)return null;
            workspaceRole=membership.Role;
            token=(await CreateTeacherAsync(link,membership,link.BotWorkspaceRole==workspaceRole?link.BotSessionId:null,ct)).AccessToken;
            session=Guid.Parse(new JwtSecurityTokenHandler().ReadJwtToken(token).Id);
        }
        else if(link.Role=="student")
        {
            var pupil=await ActivePupilAsync(link,ct);if(pupil is null)return null;
            stamp=StudentTokenIssuer.CredentialStamp(pupil.CodeHashSnapshot!);
            session=await CreatePupilAsync(link,pupil,link.BotCredentialStamp==stamp?link.BotSessionId:null,null,ct);
            token=students.Issue(pupil,session).AccessToken;
        }
        else return null;
        if(session!=link.BotSessionId)
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                UPDATE platform."TelegramAccountLinks" SET bot_session_id={session},bot_workspace_role={workspaceRole},bot_credential_stamp={stamp} WHERE telegram_user_id={userId}
                """,ct);
        // The token is minted locally from the freshly locked account and never sent to Telegram or persisted.
        var claims=new JwtSecurityTokenHandler().ReadJwtToken(token).Claims;
        return new ClaimsPrincipal(new ClaimsIdentity(claims,"Telegram",ClaimTypes.Name,"role"));
    }
}
