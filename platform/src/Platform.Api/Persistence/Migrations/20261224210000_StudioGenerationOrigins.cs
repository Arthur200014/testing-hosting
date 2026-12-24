using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261224210000_StudioGenerationOrigins")]
public sealed class StudioGenerationOrigins : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."StudioGenerationOrigins" (
            workspace_id uuid NOT NULL,
            lesson_id uuid NOT NULL,
            generation_request_id uuid NOT NULL,
            output_sha256 text NOT NULL CHECK (output_sha256 ~ '^[0-9a-f]{64}$'),
            materialized_by_membership_id uuid NOT NULL,
            materialized_at timestamptz NOT NULL,
            PRIMARY KEY (workspace_id,lesson_id),
            UNIQUE (workspace_id,generation_request_id),
            FOREIGN KEY (workspace_id,lesson_id)
                REFERENCES platform."StudioLessons" (workspace_id,id) ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,generation_request_id,output_sha256)
                REFERENCES tas_background_sa11.studio_results (workspace_id,request_id,output_sha256) ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,materialized_by_membership_id)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT
        );
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $studio$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."StudioGenerationOrigins") THEN
                RAISE EXCEPTION 'Cannot remove materialized Studio draft provenance';
            END IF;
        END $studio$;
        DROP TABLE platform."StudioGenerationOrigins";
        """);
}
