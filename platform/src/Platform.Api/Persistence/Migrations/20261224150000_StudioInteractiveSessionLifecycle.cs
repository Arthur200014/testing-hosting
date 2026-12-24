using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261224150000_StudioInteractiveSessionLifecycle")]
public sealed class StudioInteractiveSessionLifecycle : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        ALTER TABLE platform."StudioInteractiveSessionBindings"
            ADD COLUMN ended_at timestamptz,
            ADD COLUMN ended_by_membership_id uuid,
            ADD CONSTRAINT studio_live_end_complete
                CHECK ((ended_at IS NULL) = (ended_by_membership_id IS NULL)),
            ADD CONSTRAINT studio_live_ended_by
                FOREIGN KEY (workspace_id,ended_by_membership_id)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT;
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $studio$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."StudioInteractiveSessionBindings" WHERE ended_at IS NOT NULL) THEN
                RAISE EXCEPTION 'Cannot reopen ended Studio sessions';
            END IF;
        END $studio$;
        ALTER TABLE platform."StudioInteractiveSessionBindings"
            DROP CONSTRAINT studio_live_ended_by,
            DROP CONSTRAINT studio_live_end_complete,
            DROP COLUMN ended_by_membership_id,
            DROP COLUMN ended_at;
        """);
}
