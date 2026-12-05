using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261205220000_WorkspaceAccessActivationReceipts")]
public sealed class WorkspaceAccessActivationReceipts : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."WorkspaceAccessActivationReceipts" (
            workspace_id uuid NOT NULL REFERENCES platform."Workspaces" ("Id") ON DELETE RESTRICT,
            revision bigint NOT NULL CHECK (revision>0),
            owner_membership_id uuid NOT NULL,
            activated_at timestamptz NOT NULL,
            manifest_sha256 bytea NOT NULL CHECK (octet_length(manifest_sha256)=32),
            teacher_count integer NOT NULL CHECK (teacher_count>=0),
            class_count integer NOT NULL CHECK (class_count>=0),
            finance_count integer NOT NULL CHECK (finance_count>=0),
            material_count integer NOT NULL CHECK (material_count>=0),
            PRIMARY KEY (workspace_id,revision),
            FOREIGN KEY (workspace_id,owner_membership_id)
              REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT
        );
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $activation$ BEGIN
          IF EXISTS (SELECT 1 FROM platform."WorkspaceAccessActivationReceipts") THEN
            RAISE EXCEPTION 'Cannot discard workspace activation receipts';
          END IF;
        END $activation$;
        DROP TABLE platform."WorkspaceAccessActivationReceipts";
        """);
}
