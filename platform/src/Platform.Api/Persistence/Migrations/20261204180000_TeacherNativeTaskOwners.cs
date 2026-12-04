using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261204180000_TeacherNativeTaskOwners")]
public sealed class TeacherNativeTaskOwners : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."TeacherNativeTaskOwners" (
            workspace_id uuid NOT NULL,
            task_id uuid NOT NULL,
            program_id uuid NOT NULL,
            teacher_membership_id uuid NOT NULL,
            created_at timestamptz NOT NULL,
            revoked_at timestamptz,
            revoked_by uuid,
            PRIMARY KEY (workspace_id,task_id,program_id),
            FOREIGN KEY (workspace_id,task_id,program_id)
                REFERENCES platform."NativeHomeworkTasks" ("WorkspaceId","Id","ProgramId") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,teacher_membership_id)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,revoked_by)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT,
            CHECK ((revoked_at IS NULL AND revoked_by IS NULL)
                OR (revoked_at IS NOT NULL AND revoked_at>=created_at AND revoked_by IS NOT NULL))
        );
        CREATE INDEX "IX_TeacherNativeTaskOwners_ActiveMember"
          ON platform."TeacherNativeTaskOwners" (workspace_id,teacher_membership_id)
          WHERE revoked_at IS NULL;
        """);
    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM platform."TeacherNativeTaskOwners") THEN
            RAISE EXCEPTION 'Cannot discard native task ownership history';
          END IF;
        END $$;
        DROP TABLE platform."TeacherNativeTaskOwners";
        """);
}
