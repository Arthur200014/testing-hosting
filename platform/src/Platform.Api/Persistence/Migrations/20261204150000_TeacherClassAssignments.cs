using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261204150000_TeacherClassAssignments")]
public sealed class TeacherClassAssignments : Migration
{
    // Additive only. Existing workspace policy and all existing rows are untouched.
    protected override void Up(MigrationBuilder m) => m.Sql("""
        ALTER TABLE platform."WorkspaceMemberships"
          ADD CONSTRAINT "AK_WorkspaceMemberships_WorkspaceId_Id" UNIQUE ("WorkspaceId","Id");

        CREATE TABLE platform."TeacherClassAssignments" (
            workspace_id uuid NOT NULL,
            id uuid NOT NULL,
            teacher_membership_id uuid NOT NULL,
            individual_class_id uuid,
            group_class_id uuid,
            created_by uuid NOT NULL,
            created_at timestamptz NOT NULL,
            revoked_by uuid,
            revoked_at timestamptz,
            revoked_reason varchar(24),
            PRIMARY KEY (workspace_id,id),
            FOREIGN KEY (workspace_id,teacher_membership_id)
              REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,created_by)
              REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,revoked_by)
              REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,individual_class_id)
              REFERENCES platform."TeacherClasses" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,group_class_id)
              REFERENCES platform."TeacherGroupClasses" ("WorkspaceId","Id") ON DELETE RESTRICT,
            CHECK (num_nonnulls(individual_class_id,group_class_id)=1),
            CHECK (teacher_membership_id<>created_by),
            CHECK ((revoked_at IS NULL AND revoked_by IS NULL AND revoked_reason IS NULL)
                 OR (revoked_at IS NOT NULL AND revoked_at>=created_at AND revoked_by IS NOT NULL
                      AND revoked_reason IS NOT NULL AND revoked_reason IN ('owner','membership')))
        );
        CREATE UNIQUE INDEX "UX_TeacherAssignments_ActiveIndividual"
          ON platform."TeacherClassAssignments" (workspace_id,teacher_membership_id,individual_class_id)
          WHERE revoked_at IS NULL AND individual_class_id IS NOT NULL;
        CREATE UNIQUE INDEX "UX_TeacherAssignments_ActiveGroup"
          ON platform."TeacherClassAssignments" (workspace_id,teacher_membership_id,group_class_id)
          WHERE revoked_at IS NULL AND group_class_id IS NOT NULL;
        CREATE INDEX "IX_TeacherAssignments_Teacher"
          ON platform."TeacherClassAssignments" (workspace_id,teacher_membership_id);
        """);

    // A compatible binary rollback leaves the additive table in place.
    // Refuse to erase assignment/audit history with a schema rollback.
    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM platform."TeacherClassAssignments") THEN
            RAISE EXCEPTION 'Cannot discard teacher assignment history';
          END IF;
        END $$;
        DROP TABLE platform."TeacherClassAssignments";
        ALTER TABLE platform."WorkspaceMemberships" DROP CONSTRAINT "AK_WorkspaceMemberships_WorkspaceId_Id";
        """);
}
