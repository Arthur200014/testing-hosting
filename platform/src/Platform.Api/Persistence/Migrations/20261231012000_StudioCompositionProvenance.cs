using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261231012000_StudioCompositionProvenance")]
public sealed class StudioCompositionProvenance : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."StudioCompositionProvenance" (
            workspace_id uuid NOT NULL,
            lesson_id uuid NOT NULL,
            draft_revision integer NOT NULL CHECK(draft_revision > 0),
            definition jsonb NOT NULL CHECK(jsonb_typeof(definition)='object' AND octet_length(definition::text)<=65536),
            definition_sha256 text NOT NULL CHECK(definition_sha256 ~ '^[0-9a-f]{64}$'),
            document_sha256 text NOT NULL CHECK(document_sha256 ~ '^[0-9a-f]{64}$'),
            source_pins jsonb NOT NULL CHECK(jsonb_typeof(source_pins)='array' AND jsonb_array_length(source_pins)<=16 AND octet_length(source_pins::text)<=16384),
            reviewed_by_membership_id uuid NOT NULL,
            reviewed_at timestamptz NOT NULL,
            PRIMARY KEY(workspace_id,lesson_id,draft_revision),
            FOREIGN KEY(workspace_id,lesson_id) REFERENCES platform."StudioLessons"(workspace_id,id) ON DELETE RESTRICT,
            FOREIGN KEY(workspace_id,reviewed_by_membership_id) REFERENCES platform."WorkspaceMemberships"("WorkspaceId","Id") ON DELETE RESTRICT
        );
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        LOCK TABLE platform."StudioCompositionProvenance" IN ACCESS EXCLUSIVE MODE;
        DO $studio$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."StudioCompositionProvenance") THEN
                RAISE EXCEPTION 'Cannot remove saved Studio composition provenance';
            END IF;
        END $studio$;
        DROP TABLE platform."StudioCompositionProvenance";
        """);
}
