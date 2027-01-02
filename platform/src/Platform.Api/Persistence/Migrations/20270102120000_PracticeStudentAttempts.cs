using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20270102120000_PracticeStudentAttempts")]
public sealed class PracticeStudentAttempts:Migration
{
    protected override void Up(MigrationBuilder m)=>m.Sql("""
        CREATE TABLE platform."PracticeStudentAttempts" (
            workspace_id uuid NOT NULL,membership_id uuid NOT NULL,student_id uuid NOT NULL,id uuid NOT NULL,
            title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 256),
            minutes integer CHECK(minutes BETWEEN 1 AND 1440),
            variant_id uuid, request_digest text NOT NULL CHECK(request_digest ~ '^[0-9a-f]{64}$'),
            last_save_digest text CHECK(last_save_digest ~ '^[0-9a-f]{64}$'),
            task_count integer NOT NULL CHECK(task_count BETWEEN 1 AND 500),
            current_index integer NOT NULL DEFAULT 0 CHECK(current_index>=0 AND current_index<task_count),
            version integer NOT NULL DEFAULT 1 CHECK(version>0),
            created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, completed_at timestamptz,
            CHECK(updated_at>=created_at AND (completed_at IS NULL OR completed_at=updated_at)),
            PRIMARY KEY(workspace_id,membership_id,id),
            FOREIGN KEY(workspace_id,membership_id,student_id) REFERENCES platform."WorkspaceStudentMemberships"("WorkspaceId","Id","StudentId") ON DELETE RESTRICT,
            FOREIGN KEY(workspace_id,variant_id) REFERENCES platform."PracticeVariants"(workspace_id,id) ON DELETE RESTRICT
        );
        CREATE INDEX practice_attempt_history ON platform."PracticeStudentAttempts"(workspace_id,membership_id,updated_at DESC,id);
        CREATE TABLE platform."PracticeStudentAttemptItems" (
            workspace_id uuid NOT NULL,membership_id uuid NOT NULL,attempt_id uuid NOT NULL,
            position integer NOT NULL CHECK(position BETWEEN 0 AND 499),
            task_id uuid NOT NULL,revision integer NOT NULL,placement_id uuid,
            response jsonb CHECK(response IS NULL OR
                (jsonb_typeof(response)='object' AND
                 ((jsonb_typeof(response->'answer')='string' AND NOT (response ? 'rows')) OR
                  (jsonb_typeof(response->'rows')='array' AND NOT (response ? 'answer'))))),
            answered boolean NOT NULL DEFAULT false,checked boolean NOT NULL DEFAULT false,correct boolean,
            checked_kind text CHECK(checked_kind IN ('exact','choice','manual','ordered-table')),
            CHECK(response IS NOT NULL OR NOT answered),
            CHECK((NOT checked AND correct IS NULL AND checked_kind IS NULL) OR
                (checked AND answered AND checked_kind IS NOT NULL AND ((checked_kind='manual')=(correct IS NULL)))),
            PRIMARY KEY(workspace_id,membership_id,attempt_id,position),
            FOREIGN KEY(workspace_id,membership_id,attempt_id) REFERENCES platform."PracticeStudentAttempts"(workspace_id,membership_id,id) ON DELETE CASCADE,
            FOREIGN KEY(workspace_id,task_id,revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT,
            FOREIGN KEY(workspace_id,placement_id,task_id,revision) REFERENCES platform."PracticeCurriculumPlacements"(workspace_id,id,task_id,revision) ON DELETE RESTRICT
        );
        CREATE INDEX practice_attempt_pins ON platform."PracticeStudentAttemptItems"(workspace_id,task_id,revision);
        """);
    protected override void Down(MigrationBuilder m)=>m.Sql("""
        DO $$ BEGIN IF EXISTS(SELECT 1 FROM platform."PracticeStudentAttempts") THEN RAISE EXCEPTION 'Cannot remove populated practice history'; END IF; END $$;
        DROP TABLE platform."PracticeStudentAttemptItems";
        DROP TABLE platform."PracticeStudentAttempts";
        """);
}
