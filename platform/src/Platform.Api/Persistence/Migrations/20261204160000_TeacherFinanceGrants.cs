using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261204160000_TeacherFinanceGrants")]
public sealed class TeacherFinanceGrants : Migration
{
    // Additive only. Existing workspace policy and all existing rows are untouched.
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."TeacherFinanceGrants" (
            workspace_id uuid NOT NULL,
            id uuid NOT NULL,
            teacher_membership_id uuid NOT NULL,
            permission varchar(20) NOT NULL CHECK (permission IN ('finance.read','finance.write')),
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
            CHECK (teacher_membership_id<>created_by),
            CHECK ((revoked_at IS NULL AND revoked_by IS NULL AND revoked_reason IS NULL)
                 OR (revoked_at IS NOT NULL AND revoked_at>=created_at AND revoked_by IS NOT NULL
                      AND revoked_reason IS NOT NULL AND revoked_reason IN ('owner','membership')))
        );
        CREATE UNIQUE INDEX "UX_TeacherFinanceGrants_Active"
          ON platform."TeacherFinanceGrants" (workspace_id,teacher_membership_id,permission)
          WHERE revoked_at IS NULL;
        """);

    // A compatible binary rollback leaves the additive table in place.
    // Refuse to erase assignment/audit history with a schema rollback.
    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM platform."TeacherFinanceGrants") THEN
            RAISE EXCEPTION 'Cannot discard finance grant history';
          END IF;
        END $$;
        DROP TABLE platform."TeacherFinanceGrants";
        """);
}
