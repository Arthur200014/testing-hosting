using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261203220000_InteractiveEventArchive")]
public sealed class InteractiveEventArchive : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        ALTER TABLE platform."InteractiveStreams" DROP CONSTRAINT "InteractiveStreams_revision_check";
        ALTER TABLE platform."InteractiveStreams" ADD CONSTRAINT "CK_InteractiveStreams_Revision" CHECK (revision BETWEEN 0 AND 65536);
        ALTER TABLE platform."InteractiveStreams" ADD COLUMN archived_through integer NOT NULL DEFAULT 0 CHECK (archived_through BETWEEN 0 AND revision);
        CREATE TABLE platform."InteractiveEventArchive" (LIKE platform."InteractiveEvents" INCLUDING ALL);
        ALTER TABLE platform."InteractiveEventArchive" ADD FOREIGN KEY (workspace_id,session_id,stream)
            REFERENCES platform."InteractiveStreams" (workspace_id,session_id,stream) ON DELETE CASCADE;
        CREATE VIEW platform."InteractiveEventHistory" AS
            SELECT * FROM platform."InteractiveEvents" UNION ALL SELECT * FROM platform."InteractiveEventArchive";
        """);

    // Never discard history on rollback. Old revision limits cannot represent
    // long sessions; refuse rollback if any such session exists.
    protected override void Down(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."InteractiveStreams" WHERE revision>4096) THEN
                RAISE EXCEPTION 'Cannot roll back long interactive history';
            END IF;
        END $$;
        DROP VIEW platform."InteractiveEventHistory";
        INSERT INTO platform."InteractiveEvents" SELECT * FROM platform."InteractiveEventArchive";
        DROP TABLE platform."InteractiveEventArchive";
        ALTER TABLE platform."InteractiveStreams" DROP COLUMN archived_through;
        ALTER TABLE platform."InteractiveStreams" DROP CONSTRAINT "CK_InteractiveStreams_Revision";
        ALTER TABLE platform."InteractiveStreams" ADD CONSTRAINT "InteractiveStreams_revision_check" CHECK (revision BETWEEN 0 AND 4096);
        """);
}
