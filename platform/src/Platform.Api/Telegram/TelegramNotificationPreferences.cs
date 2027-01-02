using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.IdentityAccess;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Telegram;

// Preferences are channel-specific and explicitly opt-in. The existing TAS
// in-app reminder settings remain independent and never imply Telegram consent.
internal sealed record TelegramNotificationSettings(bool Enabled, bool Lessons, bool Homework, bool Finance,
    bool DailySummary, int LeadMinutes, string Timezone, int QuietStartMinute, int QuietEndMinute, int SummaryMinute)
{
    internal static TelegramNotificationSettings Default => new(false,false,false,false,false,30,"UTC",22*60,8*60,8*60);
    internal bool IsValid() => LeadMinutes is 15 or 30 or 60 or 120 &&
        TryZone(Timezone,out _) && QuietStartMinute is >=0 and <1440 && QuietEndMinute is >=0 and <1440 &&
        SummaryMinute is >=0 and <1440;
    internal static bool TryZone(string? value,out TimeZoneInfo zone)
    {
        zone=TimeZoneInfo.Utc;
        if(value is null || value.Length is <1 or >100 || value.Any(c=>char.IsWhiteSpace(c)||char.IsControl(c))) return false;
        if(value=="UTC")return true;
        // Unix deployments use IANA identifiers, not numeric offsets. Avoid
        // platform-dependent Windows names and ambiguous abbreviations.
        if(!value.Contains('/') || !TimeZoneInfo.TryFindSystemTimeZoneById(value,out var found))return false;
        zone=found;
        return true;
    }
    internal static int LocalMinute(DateTimeOffset utc, TimeZoneInfo zone)
    {
        var local=TimeZoneInfo.ConvertTime(utc,zone);return local.Hour*60+local.Minute;
    }
    internal bool InQuietHours(int minute) => QuietStartMinute!=QuietEndMinute &&
        (QuietStartMinute<QuietEndMinute?minute>=QuietStartMinute&&minute<QuietEndMinute:
            minute>=QuietStartMinute||minute<QuietEndMinute);
    internal bool IsSummaryWindow(int minute) => minute>=SummaryMinute && minute<Math.Min(1440,SummaryMinute+120);
}

internal sealed record TelegramNotificationLink(long TelegramUserId,string Role,Guid AccountId,Guid WorkspaceId,
    Guid MembershipId,DateTimeOffset LinkCreatedAt,Guid? BotSessionId);
internal sealed record TelegramNotificationRecipient(long TelegramUserId,string Role,Guid AccountId,Guid WorkspaceId,
    Guid MembershipId,DateTimeOffset LinkCreatedAt,Guid? BotSessionId,DateTimeOffset EnabledSince,
    bool Enabled,bool Lessons,bool Homework,bool Finance,bool DailySummary,int LeadMinutes,string Timezone,
    int QuietStartMinute,int QuietEndMinute,int SummaryMinute)
{
    internal TelegramNotificationSettings Settings => new(Enabled,Lessons,Homework,Finance,DailySummary,LeadMinutes,Timezone,QuietStartMinute,QuietEndMinute,SummaryMinute);
}

internal sealed class TelegramNotificationPreferences(PlatformDbContext db,TimeProvider clock)
{
    internal const string Prefix="notification:v1:";
    private IQueryable<TelegramNotificationRecipient> Recipients() => db.Database.SqlQueryRaw<TelegramNotificationRecipient>("""
        SELECT l.telegram_user_id AS "TelegramUserId", l.role AS "Role", l.account_id AS "AccountId",
            l.workspace_id AS "WorkspaceId", l.membership_id AS "MembershipId", l.created_at AS "LinkCreatedAt",
            l.bot_session_id AS "BotSessionId",p.enabled_since AS "EnabledSince",p.enabled AS "Enabled",
            p.lessons AS "Lessons",p.homework AS "Homework",p.finance AS "Finance",p.daily_summary AS "DailySummary",
            p.lead_minutes AS "LeadMinutes",p.timezone AS "Timezone",p.quiet_start_minute AS "QuietStartMinute",
            p.quiet_end_minute AS "QuietEndMinute",p.summary_minute AS "SummaryMinute"
        FROM platform."TelegramAccountLinks" l JOIN platform."TelegramNotificationPreferences" p
          ON p.telegram_user_id=l.telegram_user_id AND p.workspace_id=l.workspace_id AND p.membership_id=l.membership_id
          AND p.role=l.role AND p.link_created_at=l.created_at
        """);
    internal async Task<TelegramNotificationSettings?> ReadAsync(long telegramUserId,CancellationToken ct) =>
        (await Recipients().SingleOrDefaultAsync(p=>p.TelegramUserId==telegramUserId,ct))?.Settings;
    internal Task<TelegramNotificationRecipient?> FindEnabledAsync(long id,CancellationToken ct)=>
        Recipients().SingleOrDefaultAsync(p=>p.TelegramUserId==id&&p.Enabled&&p.BotSessionId!=null,ct);
    internal Task<List<TelegramNotificationRecipient>> ScanAsync(long after,int take,CancellationToken ct)=>
        Recipients().Where(p=>p.TelegramUserId>after&&p.Enabled&&p.BotSessionId!=null)
            .OrderBy(p=>p.TelegramUserId).Take(take).ToListAsync(ct);
    private IQueryable<TelegramNotificationLink> Links()=>db.Database.SqlQueryRaw<TelegramNotificationLink>("""
        SELECT telegram_user_id AS "TelegramUserId", role AS "Role",account_id AS "AccountId",workspace_id AS "WorkspaceId",
            membership_id AS "MembershipId",created_at AS "LinkCreatedAt",bot_session_id AS "BotSessionId"
        FROM platform."TelegramAccountLinks"
        """);
    internal Task<TelegramNotificationLink?> LinkAsync(long id,CancellationToken ct)=>Links().SingleOrDefaultAsync(x=>x.TelegramUserId==id,ct);
    internal Task<TelegramNotificationLink?> LinkAsync(ClaimsPrincipal p,CancellationToken ct)
    {
        var role=p.FindFirstValue("role");
        if(role is not ("teacher" or "student")||!Guid.TryParse(p.FindFirstValue("sub"),out var account)||
            !Guid.TryParse(p.FindFirstValue("workspace_id"),out var workspace)||!Guid.TryParse(p.FindFirstValue("membership_id"),out var member))
            return Task.FromResult<TelegramNotificationLink?>(null);
        return Links().SingleOrDefaultAsync(x=>x.Role==role&&x.AccountId==account&&x.WorkspaceId==workspace&&x.MembershipId==member,ct);
    }
    internal async Task<ClaimsPrincipal?> ActivePrincipalAsync(TelegramNotificationLink link,CancellationToken ct)
    {
        // Notifications need durable consent, not the lifetime of a particular
        // browser session. Re-evaluate the authoritative current memberships on
        // every enqueue and every delivery, including role/permission changes.
        var claims=new List<Claim>{new("role",link.Role),new("sub",link.AccountId.ToString()),
            new("workspace_id",link.WorkspaceId.ToString()),new("membership_id",link.MembershipId.ToString())};
        if(link.Role=="teacher")
        {
            var workspaceRole=await db.WorkspaceMemberships.AsNoTracking().Where(m=>m.Id==link.MembershipId&&
                m.WorkspaceId==link.WorkspaceId&&m.TeacherUserId==link.AccountId&&m.IsActive&&m.TeacherUser.IsActive&&m.Workspace.IsActive&&
                (m.Role=="owner"||m.Role=="teacher")).Select(m=>m.Role).SingleOrDefaultAsync(ct);
            if(workspaceRole is null)return null;
            claims.Add(new("workspace_role",workspaceRole));
        }
        else if(link.Role=="student")
        {
            if(!await db.WorkspaceStudentMemberships.AsNoTracking().AnyAsync(m=>m.Id==link.MembershipId&&
                m.WorkspaceId==link.WorkspaceId&&m.StudentId==link.AccountId&&m.IsActive&&m.Workspace.IsActive&&m.Student.IsActive&&m.Program.IsActive,ct))
                return null;
        }
        else return null;
        return new ClaimsPrincipal(new ClaimsIdentity(claims,"telegram-notification-read-only"));
    }
    internal Task<ClaimsPrincipal?> ActivePrincipalAsync(TelegramNotificationRecipient p,CancellationToken ct)=>ActivePrincipalAsync(
        new TelegramNotificationLink(p.TelegramUserId,p.Role,p.AccountId,p.WorkspaceId,p.MembershipId,p.LinkCreatedAt,p.BotSessionId),ct);
    internal async Task<bool> SaveAsync(TelegramNotificationLink link,TelegramNotificationSettings settings,CancellationToken ct)
    {
        if(!settings.IsValid()||settings.Enabled&&!link.BotSessionId.HasValue||await ActivePrincipalAsync(link,ct) is null)return false;
        var now=clock.GetUtcNow();
        // Match every identity dimension in the source row. An unlink/rebind
        // between a read and save cannot transfer preferences to a new account.
        var n=await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."TelegramNotificationPreferences"(telegram_user_id,role,workspace_id,membership_id,link_created_at,
                enabled,lessons,homework,finance,daily_summary,lead_minutes,timezone,quiet_start_minute,quiet_end_minute,summary_minute,
                enabled_since,updated_at)
            SELECT telegram_user_id,role,workspace_id,membership_id,created_at,{settings.Enabled},{settings.Lessons},{settings.Homework},
                {settings.Finance},{settings.DailySummary},{settings.LeadMinutes},{settings.Timezone},{settings.QuietStartMinute},
                {settings.QuietEndMinute},{settings.SummaryMinute},{now},{now}
            FROM platform."TelegramAccountLinks" WHERE telegram_user_id={link.TelegramUserId} AND role={link.Role}
              AND account_id={link.AccountId} AND workspace_id={link.WorkspaceId} AND membership_id={link.MembershipId}
              AND created_at={link.LinkCreatedAt} AND (NOT {settings.Enabled} OR bot_session_id IS NOT NULL)
            ON CONFLICT(telegram_user_id) DO UPDATE SET role=EXCLUDED.role,workspace_id=EXCLUDED.workspace_id,
                membership_id=EXCLUDED.membership_id,link_created_at=EXCLUDED.link_created_at,enabled=EXCLUDED.enabled,
                lessons=EXCLUDED.lessons,homework=EXCLUDED.homework,finance=EXCLUDED.finance,daily_summary=EXCLUDED.daily_summary,
                lead_minutes=EXCLUDED.lead_minutes,timezone=EXCLUDED.timezone,quiet_start_minute=EXCLUDED.quiet_start_minute,
                quiet_end_minute=EXCLUDED.quiet_end_minute,summary_minute=EXCLUDED.summary_minute,updated_at=EXCLUDED.updated_at,
                enabled_since=CASE WHEN platform."TelegramNotificationPreferences".enabled AND EXCLUDED.enabled AND
                    platform."TelegramNotificationPreferences".link_created_at=EXCLUDED.link_created_at
                    THEN platform."TelegramNotificationPreferences".enabled_since ELSE EXCLUDED.enabled_since END
            """,ct);
        return n==1;
    }
}
