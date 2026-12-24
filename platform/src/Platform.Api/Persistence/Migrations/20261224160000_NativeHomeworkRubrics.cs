using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261224160000_NativeHomeworkRubrics")]
public sealed class NativeHomeworkRubrics : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        ALTER TABLE platform."NativeHomeworkAssignments"
            ADD CONSTRAINT native_rubric_assignment_identity UNIQUE ("WorkspaceId","Id","TaskId","ProgramId"),
            ADD CONSTRAINT native_rubric_submission_identity UNIQUE ("WorkspaceId","Id","SubmissionId"),
            ADD CONSTRAINT native_rubric_grade_identity UNIQUE ("WorkspaceId","Id","GradeRequestId");
        CREATE TABLE platform."NativeHomeworkRubricVersions" (
            workspace_id uuid NOT NULL,
            task_id uuid NOT NULL,
            program_id uuid NOT NULL,
            version integer NOT NULL CHECK (version BETWEEN 1 AND 100),
            request_id uuid NOT NULL,
            expected_answer varchar(128) NOT NULL,
            tolerance varchar(128) NOT NULL,
            rubric_sha256 char(64) NOT NULL CHECK (rubric_sha256 ~ '^[0-9a-f]{64}$'),
            author_membership_id uuid NOT NULL,
            created_at timestamptz NOT NULL,
            PRIMARY KEY (workspace_id,task_id,program_id,version),
            UNIQUE (workspace_id,task_id,request_id),
            FOREIGN KEY (workspace_id,task_id,program_id)
                REFERENCES platform."NativeHomeworkTasks" ("WorkspaceId","Id","ProgramId") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,author_membership_id)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT
        );
        CREATE TABLE platform."NativeHomeworkAssignmentRubrics" (
            workspace_id uuid NOT NULL,
            assignment_id uuid NOT NULL,
            task_id uuid NOT NULL,
            program_id uuid NOT NULL,
            rubric_version integer NOT NULL,
            PRIMARY KEY (workspace_id,assignment_id),
            UNIQUE (workspace_id,assignment_id,rubric_version),
            FOREIGN KEY (workspace_id,assignment_id,task_id,program_id)
                REFERENCES platform."NativeHomeworkAssignments" ("WorkspaceId","Id","TaskId","ProgramId") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,task_id,program_id,rubric_version)
                REFERENCES platform."NativeHomeworkRubricVersions" (workspace_id,task_id,program_id,version) ON DELETE RESTRICT
        );
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $rubric$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."NativeHomeworkRubricVersions") THEN
                RAISE EXCEPTION 'Cannot remove published homework rubrics or pinned assignments';
            END IF;
        END $rubric$;
        DROP TABLE platform."NativeHomeworkAssignmentRubrics";
        DROP TABLE platform."NativeHomeworkRubricVersions";
        ALTER TABLE platform."NativeHomeworkAssignments"
            DROP CONSTRAINT native_rubric_grade_identity,
            DROP CONSTRAINT native_rubric_submission_identity,
            DROP CONSTRAINT native_rubric_assignment_identity;
        """);
}
