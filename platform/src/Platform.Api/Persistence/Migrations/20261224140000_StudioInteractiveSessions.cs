using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261224140000_StudioInteractiveSessions")]
public sealed class StudioInteractiveSessions : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."StudioInteractiveSessionBindings" (
            workspace_id uuid NOT NULL,
            session_id uuid NOT NULL,
            studio_lesson_id uuid NOT NULL,
            published_version integer NOT NULL CHECK (published_version > 0),
            creator_membership_id uuid NOT NULL,
            scheduled_lesson_id uuid,
            PRIMARY KEY (workspace_id,session_id),
            UNIQUE (workspace_id,session_id,studio_lesson_id,published_version),
            FOREIGN KEY (workspace_id,session_id)
                REFERENCES platform."InteractiveSessions" (workspace_id,id) ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,studio_lesson_id,published_version)
                REFERENCES platform."StudioLessonVersions" (workspace_id,lesson_id,version) ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,creator_membership_id)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,scheduled_lesson_id)
                REFERENCES platform."Lessons" ("WorkspaceId","Id") ON DELETE RESTRICT
        );
        CREATE TABLE platform."StudioInteractiveSessionRecipients" (
            workspace_id uuid NOT NULL,
            session_id uuid NOT NULL,
            studio_lesson_id uuid NOT NULL,
            published_version integer NOT NULL,
            membership_id uuid NOT NULL,
            student_id uuid NOT NULL,
            assignment_id uuid NOT NULL,
            PRIMARY KEY (workspace_id,session_id,membership_id),
            UNIQUE (workspace_id,assignment_id),
            FOREIGN KEY (workspace_id,session_id,studio_lesson_id,published_version)
                REFERENCES platform."StudioInteractiveSessionBindings"
                    (workspace_id,session_id,studio_lesson_id,published_version) ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,session_id,membership_id)
                REFERENCES platform."InteractiveParticipants" (workspace_id,session_id,membership_id) ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,assignment_id,membership_id,student_id,studio_lesson_id,published_version)
                REFERENCES platform."StudioAssignments" (workspace_id,id,recipient_membership_id,
                    recipient_student_id,studio_lesson_id,published_version) ON DELETE RESTRICT
        );
        CREATE INDEX studio_live_member ON platform."StudioInteractiveSessionRecipients"
            (workspace_id,membership_id,session_id);
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $studio$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."StudioInteractiveSessionBindings") THEN
                RAISE EXCEPTION 'Cannot remove saved live Studio session history';
            END IF;
        END $studio$;
        DROP TABLE platform."StudioInteractiveSessionRecipients";
        DROP TABLE platform."StudioInteractiveSessionBindings";
        """);
}
