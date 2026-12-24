using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261225000000_WorkspaceAiFeatureControls")]
public sealed class WorkspaceAiFeatureControls : Migration
{
    // The absence of revisions means the existing feature behavior is retained.
    // No commercial plans, entitlements to paid providers or support identities.
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."WorkspaceAiFeatureRevisions" (
            workspace_id uuid NOT NULL REFERENCES platform."Workspaces" ("Id") ON DELETE RESTRICT,
            revision integer NOT NULL CHECK (revision BETWEEN 1 AND 1000000000),
            operation_id uuid NOT NULL CHECK (operation_id<>'00000000-0000-0000-0000-000000000000'),
            homework_enabled boolean NOT NULL,
            studio_enabled boolean NOT NULL,
            changed_by uuid NOT NULL,
            changed_at timestamptz NOT NULL,
            cancelled_homework integer NOT NULL CHECK (cancelled_homework>=0),
            cancelled_studio integer NOT NULL CHECK (cancelled_studio>=0),
            PRIMARY KEY (workspace_id,revision),
            UNIQUE (workspace_id,operation_id),
            FOREIGN KEY (workspace_id,changed_by) REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT,
            CHECK (NOT homework_enabled OR cancelled_homework=0),
            CHECK (NOT studio_enabled OR cancelled_studio=0)
        );
        CREATE FUNCTION platform.reject_workspace_ai_feature_revision_mutation() RETURNS trigger
        LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Workspace feature decision history is immutable'; END $$;
        CREATE TRIGGER workspace_ai_feature_revision_immutable BEFORE UPDATE OR DELETE
            ON platform."WorkspaceAiFeatureRevisions" FOR EACH ROW
            EXECUTE FUNCTION platform.reject_workspace_ai_feature_revision_mutation();
        """);
    // Never discard an established owner decision or its audit history on rollback.
    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."WorkspaceAiFeatureRevisions") THEN
                RAISE EXCEPTION 'Cannot remove workspace feature decisions';
            END IF;
        END $$;
        DROP TABLE platform."WorkspaceAiFeatureRevisions";
        DROP FUNCTION platform.reject_workspace_ai_feature_revision_mutation();
        """);
}
