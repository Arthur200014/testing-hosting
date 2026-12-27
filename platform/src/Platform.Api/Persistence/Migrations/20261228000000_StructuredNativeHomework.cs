using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261228000000_StructuredNativeHomework")]
public sealed class StructuredNativeHomework : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        ALTER TABLE platform."NativeHomeworkTasks" ADD COLUMN "StructuredSpec" text
            CHECK ("StructuredSpec" IS NULL OR octet_length("StructuredSpec") <= 65536);
        ALTER TABLE platform."NativeHomeworkAssignments" ADD COLUMN "StructuredState" text
            CHECK ("StructuredState" IS NULL OR octet_length("StructuredState") <= 4194304);
        ALTER TABLE platform."NativeHomeworkAssignments" ADD COLUMN "StructuredVariant" text
            CHECK ("StructuredVariant" IS NULL OR octet_length("StructuredVariant") <= 65536);
        ALTER TABLE platform."NativeHomeworkAssignments" ADD CONSTRAINT structured_native_assignment_identity UNIQUE("WorkspaceId","Id");
        CREATE TABLE platform."NativeHomeworkTaskPracticePins" (
            workspace_id uuid NOT NULL, native_task_id uuid NOT NULL, program_id uuid NOT NULL,
            position integer NOT NULL CHECK(position BETWEEN 1 AND 50), practice_task_id uuid NOT NULL, revision integer NOT NULL,
            PRIMARY KEY(workspace_id,native_task_id,position),
            FOREIGN KEY(workspace_id,native_task_id,program_id) REFERENCES platform."NativeHomeworkTasks"("WorkspaceId","Id","ProgramId") ON DELETE RESTRICT,
            FOREIGN KEY(workspace_id,practice_task_id,revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT,
            UNIQUE(workspace_id,native_task_id,practice_task_id,revision)
        );
        CREATE TABLE platform."NativeHomeworkAssignmentPracticePins" (
            workspace_id uuid NOT NULL, assignment_id uuid NOT NULL, position integer NOT NULL CHECK(position BETWEEN 1 AND 50),
            practice_task_id uuid NOT NULL, revision integer NOT NULL,
            PRIMARY KEY(workspace_id,assignment_id,position),
            FOREIGN KEY(workspace_id,assignment_id) REFERENCES platform."NativeHomeworkAssignments"("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY(workspace_id,practice_task_id,revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT,
            UNIQUE(workspace_id,assignment_id,practice_task_id,revision)
        );
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."NativeHomeworkTasks" WHERE "StructuredSpec" IS NOT NULL)
                OR EXISTS (SELECT 1 FROM platform."NativeHomeworkAssignments" WHERE "StructuredState" IS NOT NULL) THEN
                RAISE EXCEPTION 'Cannot remove populated structured homework';
            END IF;
        END $$;
        DROP TABLE platform."NativeHomeworkAssignmentPracticePins";
        DROP TABLE platform."NativeHomeworkTaskPracticePins";
        ALTER TABLE platform."NativeHomeworkAssignments" DROP CONSTRAINT structured_native_assignment_identity;
        ALTER TABLE platform."NativeHomeworkAssignments" DROP COLUMN "StructuredVariant";
        ALTER TABLE platform."NativeHomeworkAssignments" DROP COLUMN "StructuredState";
        ALTER TABLE platform."NativeHomeworkTasks" DROP COLUMN "StructuredSpec";
        """);
}
