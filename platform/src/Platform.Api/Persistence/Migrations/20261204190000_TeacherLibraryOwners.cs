using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261204190000_TeacherLibraryOwners")]
public sealed class TeacherLibraryOwners : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."TeacherMaterialOwners" (
            workspace_id uuid NOT NULL,
            material_id uuid NOT NULL,
            teacher_membership_id uuid NOT NULL,
            created_at timestamptz NOT NULL,
            revoked_at timestamptz,
            revoked_by uuid,
            PRIMARY KEY (workspace_id,material_id),
            FOREIGN KEY (workspace_id,material_id)
                REFERENCES platform."TeacherMaterials" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,teacher_membership_id)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,revoked_by)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT,
            CHECK ((revoked_at IS NULL AND revoked_by IS NULL)
                OR (revoked_at IS NOT NULL AND revoked_at>=created_at AND revoked_by IS NOT NULL))
        );
        CREATE INDEX "IX_TeacherMaterialOwners_ActiveMember"
          ON platform."TeacherMaterialOwners" (workspace_id,teacher_membership_id) WHERE revoked_at IS NULL;
        CREATE TABLE platform."TeacherLibraryFolderOwners" (
            workspace_id uuid NOT NULL,
            folder_id uuid NOT NULL,
            teacher_membership_id uuid NOT NULL,
            created_at timestamptz NOT NULL,
            revoked_at timestamptz,
            revoked_by uuid,
            PRIMARY KEY (workspace_id,folder_id),
            FOREIGN KEY (workspace_id,folder_id)
                REFERENCES platform."TeacherLibraryFolders" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,teacher_membership_id)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,revoked_by)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT,
            CHECK ((revoked_at IS NULL AND revoked_by IS NULL)
                OR (revoked_at IS NOT NULL AND revoked_at>=created_at AND revoked_by IS NOT NULL))
        );
        CREATE INDEX "IX_TeacherLibraryFolderOwners_ActiveMember"
          ON platform."TeacherLibraryFolderOwners" (workspace_id,teacher_membership_id) WHERE revoked_at IS NULL;
        """);
    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM platform."TeacherMaterialOwners") OR
             EXISTS (SELECT 1 FROM platform."TeacherLibraryFolderOwners") THEN
            RAISE EXCEPTION 'Cannot discard library ownership history';
          END IF;
        END $$;
        DROP TABLE platform."TeacherLibraryFolderOwners";
        DROP TABLE platform."TeacherMaterialOwners";
        """);
}
