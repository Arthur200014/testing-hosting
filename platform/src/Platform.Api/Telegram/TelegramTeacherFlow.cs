using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Persistence;
using System.Security.Claims;

namespace TestingHosting.Platform.Telegram;

// State is not authorization. Every operation derives scope from the verified
// Telegram account link and rechecks the domain resource and current revision.
internal sealed record TelegramTeacherDialog(string Flow, Guid Nonce, Guid? ResourceId,
    string? Kind, string? Revision, Guid? OptionId, int? ValueInt, string? ValueText)
{
    internal static TelegramTeacherDialog Start(string flow, Guid? resourceId = null, string? kind = null,
        string? revision = null, Guid? optionId = null) =>
        new(flow, Guid.NewGuid(), resourceId, kind, revision, optionId, null, null);
}

internal sealed class TelegramTeacherFlow(PlatformDbContext db, TimeProvider clock)
{
    private static Guid Required(ClaimsPrincipal p, string name) => Guid.Parse(p.FindFirstValue(name)!);

    internal async Task<TelegramTeacherDialog?> ReadAsync(long uid, ClaimsPrincipal p, CancellationToken ct)
    {
        // Remove expired private drafts on use, without waiting on other
        // conversations being handled concurrently. Unlink also cascades.
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            DELETE FROM platform."TelegramTeacherDialogs" d WHERE d.telegram_user_id IN (
                SELECT telegram_user_id FROM platform."TelegramTeacherDialogs"
                WHERE expires_at<={clock.GetUtcNow()} ORDER BY expires_at LIMIT 32
                FOR UPDATE SKIP LOCKED)
            """,ct);
        return await db.Database.SqlQuery<TelegramTeacherDialog>($"""
            SELECT flow AS "Flow", nonce AS "Nonce", resource_id AS "ResourceId",
                kind AS "Kind", revision AS "Revision", option_id AS "OptionId",
                value_int AS "ValueInt", value_text AS "ValueText"
            FROM platform."TelegramTeacherDialogs"
            WHERE telegram_user_id={uid} AND workspace_id={Required(p,"workspace_id")}
                AND membership_id={Required(p,"membership_id")} AND teacher_id={Required(p,"sub")}
                AND session_id={Required(p,"jti")} AND expires_at>{clock.GetUtcNow()}
            """).SingleOrDefaultAsync(ct);
    }

    internal Task<int> PutAsync(long uid, ClaimsPrincipal p, TelegramTeacherDialog dialog, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO platform."TelegramTeacherDialogs"
              (telegram_user_id,workspace_id,membership_id,teacher_id,session_id,flow,nonce,
               resource_id,kind,revision,option_id,value_int,value_text,expires_at)
            VALUES ({uid},{Required(p,"workspace_id")},{Required(p,"membership_id")},{Required(p,"sub")},{Required(p,"jti")},
              {dialog.Flow},{dialog.Nonce},{dialog.ResourceId},{dialog.Kind},{dialog.Revision},{dialog.OptionId},
              {dialog.ValueInt},{dialog.ValueText},{clock.GetUtcNow().AddMinutes(15)})
            ON CONFLICT (telegram_user_id) DO UPDATE SET workspace_id=EXCLUDED.workspace_id,
              membership_id=EXCLUDED.membership_id,teacher_id=EXCLUDED.teacher_id,session_id=EXCLUDED.session_id,
              flow=EXCLUDED.flow,nonce=EXCLUDED.nonce,resource_id=EXCLUDED.resource_id,kind=EXCLUDED.kind,
              revision=EXCLUDED.revision,option_id=EXCLUDED.option_id,value_int=EXCLUDED.value_int,
              value_text=EXCLUDED.value_text,expires_at=EXCLUDED.expires_at
            """,ct);

    internal Task<int> ClearAsync(long uid, CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"""DELETE FROM platform."TelegramTeacherDialogs" WHERE telegram_user_id={uid}""",ct);
}
