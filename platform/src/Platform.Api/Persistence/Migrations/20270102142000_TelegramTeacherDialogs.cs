using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20270102142000_TelegramTeacherDialogs")]
public sealed class TelegramTeacherDialogs : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."TelegramTeacherDialogs" (
            telegram_user_id bigint PRIMARY KEY REFERENCES platform."TelegramAccountLinks"(telegram_user_id) ON DELETE CASCADE CHECK(telegram_user_id > 0),
            workspace_id uuid NOT NULL,
            membership_id uuid NOT NULL,
            teacher_id uuid NOT NULL,
            session_id uuid NOT NULL,
            flow text NOT NULL CHECK(char_length(flow) BETWEEN 1 AND 32),
            nonce uuid NOT NULL,
            resource_id uuid,
            kind text CHECK(kind IS NULL OR kind IN ('individual','group')),
            revision text CHECK(revision IS NULL OR char_length(revision) <= 128),
            option_id uuid,
            value_int integer,
            value_text text CHECK(value_text IS NULL OR char_length(value_text) <= 2000),
            expires_at timestamptz NOT NULL
        );
        CREATE INDEX ix_telegram_teacher_dialogs_expires ON platform."TelegramTeacherDialogs"(expires_at);
        """);
    protected override void Down(MigrationBuilder m) => m.Sql("""DROP TABLE platform."TelegramTeacherDialogs";""");
}
