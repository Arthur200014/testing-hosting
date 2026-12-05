using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261205210000_WorkspaceAccessModes")]
public sealed class WorkspaceAccessModes : Migration
{
    // An absent row means legacy; migration never activates restricted access.
    // Keep this separate from Workspaces so older binaries and importers do not
    // need a new column in their workspace projections.
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."WorkspaceAccessModes" (
            workspace_id uuid PRIMARY KEY
                REFERENCES platform."Workspaces" ("Id") ON DELETE RESTRICT,
            mode varchar(16) NOT NULL CHECK (mode IN ('legacy','restricted')),
            revision bigint NOT NULL CHECK (revision > 0),
            changed_by uuid NOT NULL,
            changed_at timestamptz NOT NULL,
            FOREIGN KEY (workspace_id,changed_by)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT
        );
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM platform."WorkspaceAccessModes") THEN
            RAISE EXCEPTION 'Cannot discard workspace access mode state';
          END IF;
        END $$;
        DROP TABLE platform."WorkspaceAccessModes";
        """);
}
