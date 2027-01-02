using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20270102144000_TelegramStudentMedia")]
public sealed class TelegramStudentMedia : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."TelegramStudentMedia" (
            update_id bigint PRIMARY KEY CHECK(update_id>0), telegram_user_id bigint NOT NULL CHECK(telegram_user_id>0),
            workspace_id uuid NOT NULL,membership_id uuid NOT NULL,student_id uuid NOT NULL,session_id uuid NOT NULL,
            assignment_id uuid NOT NULL,file_id text CHECK(file_id IS NULL OR char_length(file_id) BETWEEN 1 AND 256),
            file_name text CHECK(file_name IS NULL OR char_length(file_name) BETWEEN 1 AND 200),
            mime text CHECK(mime IS NULL OR mime IN ('application/pdf','image/jpeg','image/png')),
            size_bytes integer CHECK(size_bytes BETWEEN 1 AND 5242880),
            attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 6),
            state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','working','finished','failed')),
            lease_id uuid,lease_until timestamptz,available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            created_at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL,
            FOREIGN KEY(workspace_id,membership_id,student_id)
              REFERENCES platform."WorkspaceStudentMemberships"("WorkspaceId","Id","StudentId") ON DELETE CASCADE,
            CHECK((state='working')=(lease_id IS NOT NULL AND lease_until IS NOT NULL)),
            CHECK((state IN ('queued','working'))=(file_id IS NOT NULL AND file_name IS NOT NULL AND mime IS NOT NULL AND size_bytes IS NOT NULL))
        );
        CREATE INDEX telegram_student_media_available ON platform."TelegramStudentMedia"(available_at,update_id) WHERE state IN ('queued','working');
        CREATE UNIQUE INDEX telegram_student_media_active_assignment ON platform."TelegramStudentMedia"(workspace_id,membership_id,assignment_id) WHERE state IN ('queued','working');
        """);
    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $$ BEGIN IF EXISTS(SELECT 1 FROM platform."TelegramStudentMedia" WHERE state IN ('queued','working')) THEN RAISE EXCEPTION 'Cannot remove pending Telegram uploads'; END IF; END $$;
        DROP TABLE platform."TelegramStudentMedia";
        """);
}
