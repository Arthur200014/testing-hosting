using Microsoft.EntityFrameworkCore;
using TestingHosting.Platform.Lessons;
using TestingHosting.Platform.Persistence;

namespace TestingHosting.Platform.Telegram;

// Record only currently opted-in linked pupils; no network calls or PII in
// the shared lesson write transaction. Later corrections supersede earlier
// events, and the delivery policy checks the lesson's current authority.
internal sealed class TelegramLessonChangeRecorder(PlatformDbContext db,TelegramOptions options,TimeProvider clock):ITasLessonChangeSink
{
    public async Task RecordAsync(Lesson lesson,Guid[] canceledMemberships,Guid[] rescheduledMemberships,CancellationToken ct)
    {
        if(!options.IsOperational)return;
        if(db.Database.CurrentTransaction is null)throw new InvalidOperationException("Lesson change requires existing transaction.");
        var now=clock.GetUtcNow();
        foreach(var (members,kind) in new[]{(canceledMemberships,"lesson-canceled"),(rescheduledMemberships,"lesson-rescheduled")})
        {
            if(members.Length==0)continue;
            // Generate a separate event identifier for each opted-in pupil.
            // gen_random_uuid is built into supported PostgreSQL versions.
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO platform."TelegramLessonNoticeEvents"(telegram_user_id,lesson_id,event_id,workspace_id,membership_id,
                    link_created_at,kind,scheduled_at,changed_at)
                SELECT l.telegram_user_id,{lesson.Id},gen_random_uuid(),l.workspace_id,l.membership_id,l.created_at,
                    {kind},{lesson.LessonAt},{now}
                FROM platform."TelegramAccountLinks" l JOIN platform."TelegramNotificationPreferences" p ON
                    p.telegram_user_id=l.telegram_user_id AND p.role=l.role AND p.workspace_id=l.workspace_id
                    AND p.membership_id=l.membership_id AND p.link_created_at=l.created_at
                WHERE l.role='student' AND l.workspace_id={lesson.WorkspaceId} AND l.membership_id=ANY({members})
                    AND l.bot_session_id IS NOT NULL AND p.enabled AND p.lessons
                ON CONFLICT(telegram_user_id,lesson_id) DO UPDATE SET event_id=EXCLUDED.event_id,workspace_id=EXCLUDED.workspace_id,
                    membership_id=EXCLUDED.membership_id,link_created_at=EXCLUDED.link_created_at,kind=EXCLUDED.kind,
                    scheduled_at=EXCLUDED.scheduled_at,changed_at=EXCLUDED.changed_at
                """,ct);
        }
    }
}
