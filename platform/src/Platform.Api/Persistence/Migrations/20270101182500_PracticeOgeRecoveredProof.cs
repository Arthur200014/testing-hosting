using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
namespace TestingHosting.Platform.Persistence.Migrations;
[DbContext(typeof(PlatformDbContext))]
[Migration("20270101182500_PracticeOgeRecoveredProof")]
public sealed class PracticeOgeRecoveredProof:Migration
{
    protected override void Up(MigrationBuilder m)=>m.Sql("""
      LOCK TABLE platform."PracticeSourceCorpora",platform."PracticeTasks",platform."PracticeImportReceipts",platform."PracticeCurriculumPlacements" IN ACCESS EXCLUSIVE MODE;
      DO $$ BEGIN
        IF EXISTS(SELECT 1 FROM platform."PracticeSourceCorpora" WHERE pdf_sha256='4fb94e18640856608a733d2c8a8f028fc2e4964e9b98606cc5a5c5ca00869a44' AND descriptor_sha256<>'a4acb96467d783a18dd29bdf64470357b1f9f47e81d34be07267181d28ff17f5')
        OR EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" WHERE provider='tas-reviewed-curriculum-placement-v1' AND snapshot_id='oge-project-2027-placement24-variant1-reviewed-v1' AND manifest_digest<>'69d75a21e5dcdf3028027ed85c8f5a177a24bdda253f974aa6607100202a0da2')
        THEN RAISE EXCEPTION 'Cannot replace populated immutable OGE source proof'; END IF;
      END $$;
      CREATE OR REPLACE VIEW platform."PracticeCatalogTasks" AS SELECT t.* FROM platform."PracticeTasks" t
        WHERE NOT EXISTS (SELECT 1 FROM platform."PracticeCatalogSuppressions" s WHERE s.workspace_id=t.workspace_id AND s.duplicate_id=t.id AND s.restored_at IS NULL)
        AND NOT (t.provider='user-provided-pdf' AND t.source_id='user-pdf:4fb94e18640856608a733d2c8a8f028fc2e4964e9b98606cc5a5c5ca00869a44:position:4:example:1' AND NOT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" r WHERE r.workspace_id=t.workspace_id AND r.provider='tas-reviewed-curriculum-placement-v1' AND r.snapshot_id='oge-project-2027-placement24-variant1-reviewed-v1' AND r.manifest_digest='69d75a21e5dcdf3028027ed85c8f5a177a24bdda253f974aa6607100202a0da2'));
    """);
    protected override void Down(MigrationBuilder m)=>m.Sql("""
      LOCK TABLE platform."PracticeSourceCorpora",platform."PracticeTasks",platform."PracticeImportReceipts",platform."PracticeCurriculumPlacements" IN ACCESS EXCLUSIVE MODE;
      DO $$ BEGIN
        IF EXISTS(SELECT 1 FROM platform."PracticeSourceCorpora" WHERE pdf_sha256='4fb94e18640856608a733d2c8a8f028fc2e4964e9b98606cc5a5c5ca00869a44')
        OR EXISTS(SELECT 1 FROM platform."PracticeTasks" WHERE provider='user-provided-pdf' AND source_id LIKE 'user-pdf:4fb94e18640856608a733d2c8a8f028fc2e4964e9b98606cc5a5c5ca00869a44:%')
        OR EXISTS(SELECT 1 FROM platform."PracticeCurriculumPlacements" WHERE source_pdf_sha256='4fb94e18640856608a733d2c8a8f028fc2e4964e9b98606cc5a5c5ca00869a44')
        OR EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" WHERE provider='tas-reviewed-curriculum-placement-v1' AND snapshot_id='oge-project-2027-placement24-variant1-reviewed-v1')
        THEN RAISE EXCEPTION 'Cannot downgrade populated immutable recovered OGE source proof'; END IF;
      END $$;
      CREATE OR REPLACE VIEW platform."PracticeCatalogTasks" AS SELECT t.* FROM platform."PracticeTasks" t
        WHERE NOT EXISTS (SELECT 1 FROM platform."PracticeCatalogSuppressions" s WHERE s.workspace_id=t.workspace_id AND s.duplicate_id=t.id AND s.restored_at IS NULL)
        AND NOT (t.provider='user-provided-pdf' AND t.source_id='user-pdf:4fb94e18640856608a733d2c8a8f028fc2e4964e9b98606cc5a5c5ca00869a44:position:4:example:1' AND NOT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" r WHERE r.workspace_id=t.workspace_id AND r.provider='tas-reviewed-curriculum-placement-v1' AND r.snapshot_id='oge-project-2027-placement24-variant1-reviewed-v1' AND r.manifest_digest='d4145a70704956bbf07fe62bc165370b7a7544e2cf1b8dd0be941bbc163921ef'));
    """);
}
