using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Telegram;

internal sealed class TelegramConnectionHandler(TelegramOidcOptions options,PlatformDbContext db,ITelegramOutbox outbox):ITelegramUpdateHandler
{
    public async Task<bool> HandleAsync(TelegramUpdate update,CancellationToken ct)
    {
        var command=update.Text?.Trim().Split(' ',2)[0];
        if(command is not ("/start" or "/connect" or "/help"))return false;
        if(command=="/help"){await outbox.EnqueueAsync(update.ChatId,"TAS: /menu — главное меню, /connect — подключить аккаунт, /notifications — настройки уведомлений.",$"auth:{update.UpdateId}",ct:ct);return true;}
        if(!options.Enabled){await outbox.EnqueueAsync(update.ChatId,"Подключение TAS пока недоступно.",$"auth:{update.UpdateId}",ct:ct);return true;}
        // Routing hint only, no row/session locks before the teacher command acquires its domain locks.
        var linked=await db.Database.SqlQuery<bool>($"SELECT EXISTS(SELECT 1 FROM platform.\"TelegramAccountLinks\" WHERE telegram_user_id={update.UserId}) AS \"Value\"").SingleAsync(ct);
        if(linked && command=="/start")return false;
        var origin=options.PublicOrigin!;
        // Static local cabinet URLs only. No account IDs, TAS tokens or reusable magic links in Telegram.
        var keyboard=new TelegramInlineKeyboard(
            [new TelegramInlineButton("Кабинет преподавателя",Url:origin+TelegramAuthEndpoints.CabinetPath("teacher",profile:true))],
            [new TelegramInlineButton("Кабинет ученика",Url:origin+TelegramAuthEndpoints.CabinetPath("student",profile:true))]);
        await outbox.EnqueueAsync(update.ChatId,
            !linked?"Чтобы подключить Telegram, войдите в свой кабинет TAS обычным способом, откройте аккаунт и нажмите «Подключить Telegram». Ученик регистрируется по приглашению преподавателя.":"Управление привязкой Telegram находится в вашем кабинете TAS.",
            $"auth:{update.UpdateId}",keyboard,ct);return true;
    }
}

/// <summary>Recheck private command replies immediately before dispatch. Old sessions cannot send after rebind.</summary>
internal sealed class TelegramLinkedOutboundPolicy(PlatformDbContext db,TelegramOidcOptions options,TimeProvider clock):ITelegramIdentityOutboundPolicy
{
    public Task<bool> CanSendAsync(long chatId,string dedupeKey,CancellationToken ct)
    {
        var parts=dedupeKey.Split(':',3);
        if(parts[0] is not("teacher" or "student"))return Task.FromResult(dedupeKey.StartsWith("notification:v1:",StringComparison.Ordinal) || parts[0]=="auth" && parts.Length==2 && long.TryParse(parts[1],out _));
        if(!options.Enabled||parts.Length!=3||!Guid.TryParseExact(parts[1],"N",out var session)||session==Guid.Empty)return Task.FromResult(false);
        var now=clock.GetUtcNow();var role=parts[0];
        return role=="teacher"?db.Database.SqlQuery<bool>($"""
            SELECT EXISTS(
                SELECT 1 FROM platform."TelegramAccountLinks" l JOIN platform."TeacherSessions" s ON s."Id"=l.bot_session_id
                JOIN platform."WorkspaceMemberships" m ON m."Id"=l.membership_id AND m."Id"=s."MembershipId" AND m."WorkspaceId"=l.workspace_id AND m."TeacherUserId"=l.account_id
                JOIN platform."TeacherUsers" u ON u."Id"=m."TeacherUserId" JOIN platform."Workspaces" w ON w."Id"=m."WorkspaceId"
                WHERE l.telegram_user_id={chatId} AND l.role='teacher' AND l.bot_session_id={session}
                    AND s."RevokedAt" IS NULL AND s."ExpiresAt">{now} AND m."IsActive" AND u."IsActive" AND w."IsActive" AND m."Role" IN('teacher','owner') AND m."Role"=l.bot_workspace_role
            ) AS "Value"
            """).SingleAsync(ct):db.Database.SqlQuery<bool>($"""
            SELECT EXISTS(
                SELECT 1 FROM platform."TelegramAccountLinks" l JOIN platform."StudentBrowserSessions" s ON s."Id"=l.bot_session_id
                JOIN platform."WorkspaceStudentMemberships" m ON m."Id"=l.membership_id AND m."Id"=s."MembershipId" AND m."WorkspaceId"=l.workspace_id AND m."StudentId"=l.account_id
                JOIN platform."Students" u ON u."Id"=m."StudentId" JOIN platform."Workspaces" w ON w."Id"=m."WorkspaceId"
                JOIN platform."Programs" p ON p."Id"=m."ProgramId" AND p."WorkspaceId"=m."WorkspaceId"
                WHERE l.telegram_user_id={chatId} AND l.role='student' AND l.bot_session_id={session}
                    AND s."RevokedAt" IS NULL AND s."ExpiresAt">{now} AND m."IsActive" AND u."IsActive" AND w."IsActive" AND p."IsActive" AND upper(encode(sha256(m."CodeHash"),'hex'))=l.bot_credential_stamp
            ) AS "Value"
            """).SingleAsync(ct);
    }
}
