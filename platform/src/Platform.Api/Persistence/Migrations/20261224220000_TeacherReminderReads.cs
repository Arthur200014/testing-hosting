using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261224220000_TeacherReminderReads")]
public sealed class TeacherReminderReads : Migration
{
    protected override void Up(MigrationBuilder m)=>m.Sql("""
        CREATE TABLE platform."TeacherReminderReads" (
            workspace_id uuid NOT NULL,
            membership_id uuid NOT NULL,
            reminder_id text NOT NULL CHECK (reminder_id COLLATE "C" ~ '^[0-9a-f]{64}$'),
            kind text NOT NULL CHECK (kind IN ('lesson','overdue_invoice')),
            source_id uuid NOT NULL CHECK (source_id<>'00000000-0000-0000-0000-000000000000'),
            read_at timestamptz NOT NULL,
            PRIMARY KEY (workspace_id,membership_id,reminder_id),
            FOREIGN KEY (workspace_id,membership_id)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE CASCADE
        );
        """);

    protected override void Down(MigrationBuilder m)=>m.Sql("""
        DO $reminders$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."TeacherReminderReads") THEN
                RAISE EXCEPTION 'Cannot remove durable teacher reminder acknowledgments';
            END IF;
        END $reminders$;
        DROP TABLE platform."TeacherReminderReads";
        """);
}
