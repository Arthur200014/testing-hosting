using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261231011000_StudioLessonActivations")]
public sealed class StudioLessonActivations : Migration
{
    // Append only: bounded event revisions are also idempotency receipts.
    // No alteration of existing lessons, board journals or call sessions.
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."StudioLessonActivations" (
            workspace_id uuid NOT NULL,
            lesson_id uuid NOT NULL,
            revision integer NOT NULL CHECK (revision BETWEEN 1 AND 10000),
            operation_id uuid NOT NULL,
            session_id uuid,
            actor_membership_id uuid NOT NULL,
            activated_at timestamptz NOT NULL,
            PRIMARY KEY (workspace_id, lesson_id, revision),
            UNIQUE (workspace_id, lesson_id, operation_id),
            FOREIGN KEY (workspace_id, lesson_id)
                REFERENCES platform."Lessons" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id, session_id)
                REFERENCES platform."StudioInteractiveSessionBindings" (workspace_id,session_id) ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id, actor_membership_id)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT
        );
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        LOCK TABLE platform."StudioLessonActivations" IN ACCESS EXCLUSIVE MODE;
        DO $activation$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."StudioLessonActivations") THEN
                RAISE EXCEPTION 'Cannot remove lesson activation history';
            END IF;
        END $activation$;
        DROP TABLE platform."StudioLessonActivations";
        """);
}
