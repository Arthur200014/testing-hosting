using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20270102143000_TelegramStudentDialogs")]
public sealed class TelegramStudentDialogs : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."TelegramStudentDialogs" (
            telegram_user_id bigint PRIMARY KEY CHECK(telegram_user_id>0),
            workspace_id uuid NOT NULL, membership_id uuid NOT NULL, student_id uuid NOT NULL,
            session_id uuid NOT NULL, selected_update_id bigint NOT NULL CHECK(selected_update_id>0),
            action text NOT NULL CHECK(action IN ('homework','practice')),
            target_id uuid NOT NULL, version integer NOT NULL CHECK(version>0),
            expires_at timestamptz NOT NULL,
            FOREIGN KEY(workspace_id,membership_id,student_id)
              REFERENCES platform."WorkspaceStudentMemberships"("WorkspaceId","Id","StudentId") ON DELETE CASCADE
        );
        """);
    protected override void Down(MigrationBuilder m) => m.Sql("DROP TABLE platform.\"TelegramStudentDialogs\";");
}
