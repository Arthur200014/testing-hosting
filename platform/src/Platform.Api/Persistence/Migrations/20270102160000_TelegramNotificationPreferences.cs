using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20270102160000_TelegramNotificationPreferences")]
public sealed class TelegramNotificationPreferencesMigration : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."TelegramNotificationPreferences" (
            telegram_user_id bigint PRIMARY KEY REFERENCES platform."TelegramAccountLinks"(telegram_user_id) ON DELETE CASCADE,
            role text NOT NULL CHECK (role IN ('teacher','student')),
            workspace_id uuid NOT NULL,
            membership_id uuid NOT NULL,
            link_created_at timestamptz NOT NULL,
            enabled boolean NOT NULL DEFAULT false,
            lessons boolean NOT NULL DEFAULT false,
            homework boolean NOT NULL DEFAULT false,
            finance boolean NOT NULL DEFAULT false,
            daily_summary boolean NOT NULL DEFAULT false,
            lead_minutes integer NOT NULL CHECK (lead_minutes IN (15,30,60,120)),
            timezone varchar(100) NOT NULL CHECK (char_length(timezone)>0),
            quiet_start_minute integer NOT NULL CHECK (quiet_start_minute BETWEEN 0 AND 1439),
            quiet_end_minute integer NOT NULL CHECK (quiet_end_minute BETWEEN 0 AND 1439),
            summary_minute integer NOT NULL CHECK (summary_minute BETWEEN 0 AND 1439),
            enabled_since timestamptz NOT NULL,
            updated_at timestamptz NOT NULL
        );
        CREATE INDEX telegram_notification_opt_in ON platform."TelegramNotificationPreferences" (telegram_user_id) WHERE enabled;
        CREATE TABLE platform."TelegramLessonNoticeEvents" (
            telegram_user_id bigint NOT NULL REFERENCES platform."TelegramNotificationPreferences"(telegram_user_id) ON DELETE CASCADE,
            lesson_id uuid NOT NULL, event_id uuid NOT NULL UNIQUE,
            workspace_id uuid NOT NULL, membership_id uuid NOT NULL,
            link_created_at timestamptz NOT NULL,
            kind text NOT NULL CHECK(kind IN ('lesson-canceled','lesson-rescheduled')),
            scheduled_at timestamptz NOT NULL, changed_at timestamptz NOT NULL,
            PRIMARY KEY (telegram_user_id,lesson_id)
        );
        CREATE INDEX telegram_lesson_notice_recent ON platform."TelegramLessonNoticeEvents"(telegram_user_id,changed_at);
        """);
    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $telegram$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."TelegramNotificationPreferences") THEN
                RAISE EXCEPTION 'Cannot remove durable Telegram preferences';
            END IF;
        END $telegram$;
        DROP TABLE platform."TelegramLessonNoticeEvents";
        DROP TABLE platform."TelegramNotificationPreferences";
        """);
}
