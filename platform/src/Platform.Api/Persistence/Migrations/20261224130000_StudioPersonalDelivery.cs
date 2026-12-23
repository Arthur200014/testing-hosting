using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261224130000_StudioPersonalDelivery")]
public sealed class StudioPersonalDelivery : Migration
{
    // New storage only. Assignment identity, target and version are never updated
    // by the API, and results do not enter the legacy homework or grades tables.
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."StudioAssignments" (
            workspace_id uuid NOT NULL,
            id uuid NOT NULL,
            studio_lesson_id uuid NOT NULL,
            published_version integer NOT NULL CHECK (published_version > 0),
            individual_class_id uuid,
            group_class_id uuid,
            recipient_membership_id uuid NOT NULL,
            recipient_student_id uuid NOT NULL,
            created_by_membership_id uuid NOT NULL,
            lesson_id uuid,
            created_at timestamptz NOT NULL,
            PRIMARY KEY (workspace_id, id),
            UNIQUE (workspace_id, id, recipient_membership_id, recipient_student_id, studio_lesson_id, published_version),
            CHECK (num_nonnulls(individual_class_id, group_class_id) = 1),
            FOREIGN KEY (workspace_id, studio_lesson_id, published_version)
                REFERENCES platform."StudioLessonVersions" (workspace_id, lesson_id, version) ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id, individual_class_id)
                REFERENCES platform."TeacherClasses" ("WorkspaceId", "Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id, group_class_id)
                REFERENCES platform."TeacherGroupClasses" ("WorkspaceId", "Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id, recipient_membership_id, recipient_student_id)
                REFERENCES platform."WorkspaceStudentMemberships" ("WorkspaceId", "Id", "StudentId") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id, created_by_membership_id)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId", "Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id, lesson_id)
                REFERENCES platform."Lessons" ("WorkspaceId", "Id") ON DELETE RESTRICT
        );
        CREATE INDEX studio_assignments_student ON platform."StudioAssignments"
            (workspace_id, recipient_membership_id, recipient_student_id, created_at DESC, id);
        CREATE INDEX studio_assignments_individual ON platform."StudioAssignments"
            (workspace_id, individual_class_id, created_at DESC, id) WHERE individual_class_id IS NOT NULL;
        CREATE INDEX studio_assignments_group ON platform."StudioAssignments"
            (workspace_id, group_class_id, created_at DESC, id) WHERE group_class_id IS NOT NULL;

        CREATE TABLE platform."StudioAttempts" (
            workspace_id uuid NOT NULL,
            assignment_id uuid NOT NULL,
            recipient_membership_id uuid NOT NULL,
            recipient_student_id uuid NOT NULL,
            studio_lesson_id uuid NOT NULL,
            published_version integer NOT NULL,
            id uuid NOT NULL UNIQUE,
            revision integer NOT NULL CHECK (revision BETWEEN 1 AND 10000),
            last_operation_id uuid NOT NULL,
            answers jsonb NOT NULL CHECK (jsonb_typeof(answers) = 'array'
                AND jsonb_array_length(answers) <= 128 AND octet_length(answers::text) <= 16384),
            updated_at timestamptz NOT NULL,
            submitted_at timestamptz,
            points integer,
            max_points integer,
            PRIMARY KEY (workspace_id, assignment_id),
            FOREIGN KEY (workspace_id, assignment_id, recipient_membership_id, recipient_student_id, studio_lesson_id, published_version)
                REFERENCES platform."StudioAssignments" (workspace_id, id, recipient_membership_id, recipient_student_id, studio_lesson_id, published_version)
                ON DELETE RESTRICT,
            CHECK ((submitted_at IS NULL AND points IS NULL AND max_points IS NULL) OR
                (submitted_at IS NOT NULL AND points IS NOT NULL AND max_points IS NOT NULL
                 AND points >= 0 AND points <= max_points AND max_points <= 128))
        );
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $studio$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."StudioAssignments") OR
               EXISTS (SELECT 1 FROM platform."StudioAttempts") THEN
                RAISE EXCEPTION 'Cannot remove saved Studio assignments or attempts';
            END IF;
        END $studio$;
        DROP TABLE platform."StudioAttempts";
        DROP TABLE platform."StudioAssignments";
        """);
}
