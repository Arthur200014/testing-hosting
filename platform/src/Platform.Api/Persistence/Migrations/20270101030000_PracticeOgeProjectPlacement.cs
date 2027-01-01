using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
namespace TestingHosting.Platform.Persistence.Migrations;
[DbContext(typeof(PlatformDbContext))]
[Migration("20270101030000_PracticeOgeProjectPlacement")]
public sealed class PracticeOgeProjectPlacement:Migration
{
    protected override void Up(MigrationBuilder m)=>m.Sql("""
      ALTER TABLE platform."PracticeCurriculumPlacements" ADD COLUMN stimulus_id text, ADD COLUMN stimulus_position integer;
      ALTER TABLE platform."PracticeCurriculumPlacements" ADD CONSTRAINT practice_placement_stimulus CHECK((stimulus_id IS NULL AND stimulus_position IS NULL) OR (exam='ОГЭ' AND subject='Математика' AND stimulus_id IS NOT NULL AND stimulus_position BETWEEN 1 AND 5 AND stimulus_position=number));
      CREATE UNIQUE INDEX practice_placement_stimulus_unique ON platform."PracticeCurriculumPlacements"(workspace_id,source_pdf_sha256,stimulus_id,stimulus_position) WHERE stimulus_id IS NOT NULL;
      -- The one new physical source task is staged by the ordinary source
      -- importer but is not discoverable until all four reviewed placements
      -- and the complete 25-pin source variant commit together.
      CREATE OR REPLACE VIEW platform."PracticeCatalogTasks" AS SELECT t.* FROM platform."PracticeTasks" t
        WHERE NOT EXISTS (SELECT 1 FROM platform."PracticeCatalogSuppressions" s WHERE s.workspace_id=t.workspace_id AND s.duplicate_id=t.id AND s.restored_at IS NULL)
        AND NOT (t.provider='user-provided-pdf' AND t.source_id='user-pdf:4fb94e18640856608a733d2c8a8f028fc2e4964e9b98606cc5a5c5ca00869a44:position:4:example:1' AND NOT EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" r WHERE r.workspace_id=t.workspace_id AND r.provider='tas-reviewed-curriculum-placement-v1' AND r.snapshot_id='oge-project-2027-placement24-variant1-reviewed-v1' AND r.manifest_digest='d4145a70704956bbf07fe62bc165370b7a7544e2cf1b8dd0be941bbc163921ef'));
      CREATE OR REPLACE VIEW platform."Practice2027CatalogOccurrences" AS
        SELECT t.workspace_id,t.id AS task_id,r.revision,NULL::uuid AS placement_id,t.provider,t.source_id,r.source_url,r.exam,r.subject,r.number,r.topic,r.subtopic,r.difficulty,r.statement,r.answer_kind,r.choices,r.answer_spec,r.family_id,r.stimulus_id,r.stimulus_position,b.bank_id,k.title AS bank_title,b.source_ref,b.year,scope.exam AS catalog_exam
        FROM platform."PracticeCatalogTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
        LEFT JOIN platform."PracticeTaskBanks" b ON (b.workspace_id,b.task_id,b.revision)=(r.workspace_id,r.task_id,r.revision)
        LEFT JOIN platform."PracticeBanks" k ON (k.workspace_id,k.bank_id)=(b.workspace_id,b.bank_id)
        JOIN LATERAL (SELECT r.exam WHERE r.exam IN ('ЕГЭ (профильный уровень, 2027)','ОГЭ') AND r.subject='Математика' UNION SELECT 'ОГЭ' WHERE EXISTS(SELECT 1 FROM platform."PracticeTaskClassifications" a WHERE (a.workspace_id,a.task_id,a.revision)=(r.workspace_id,r.task_id,r.revision) AND a.exam='ОГЭ' AND a.subject='Математика')) scope ON true
        UNION ALL
        SELECT p.workspace_id,p.task_id,p.revision,p.id AS placement_id,'user-provided-pdf'::text,p.source_id,NULL::text,p.exam,p.subject,p.number,p.topic,p.subtopic,p.difficulty,p.statement,p.answer_kind,NULL::jsonb,NULL::jsonb,NULL::text,p.stimulus_id,p.stimulus_position,p.bank_id,k.title,p.source_id,2027,p.exam AS catalog_exam
        FROM platform."PracticeCurriculumPlacements" p JOIN platform."PracticeCatalogTasks" t ON (t.workspace_id,t.id)=(p.workspace_id,p.task_id)
        JOIN platform."PracticeBanks" k ON (k.workspace_id,k.bank_id)=(p.workspace_id,p.bank_id)
        WHERE p.exam IN ('ЕГЭ (профильный уровень, 2027)','ОГЭ') AND p.subject='Математика';
    """);
    protected override void Down(MigrationBuilder m)=>m.Sql("""
      -- A downgrade must never remove or hide an admitted or reserved OGE project.
      LOCK TABLE platform."PracticeSourceCorpora",platform."PracticeTasks",platform."PracticeImportReceipts",platform."PracticeCurriculumPlacements",platform."PracticeVariants",platform."PracticeBanks" IN ACCESS EXCLUSIVE MODE;
      DO $$ BEGIN
        IF EXISTS(SELECT 1 FROM platform."PracticeSourceCorpora" WHERE pdf_sha256='4fb94e18640856608a733d2c8a8f028fc2e4964e9b98606cc5a5c5ca00869a44')
        OR EXISTS(SELECT 1 FROM platform."PracticeTasks" WHERE provider='user-provided-pdf' AND source_id LIKE 'user-pdf:4fb94e18640856608a733d2c8a8f028fc2e4964e9b98606cc5a5c5ca00869a44:%')
        OR EXISTS(SELECT 1 FROM platform."PracticeCurriculumPlacements" WHERE source_pdf_sha256='4fb94e18640856608a733d2c8a8f028fc2e4964e9b98606cc5a5c5ca00869a44' OR exam='ОГЭ' OR stimulus_id IS NOT NULL OR stimulus_position IS NOT NULL)
        OR EXISTS(SELECT 1 FROM platform."PracticeVariants" WHERE provider='tas-reviewed-curriculum-placement-v1' AND exam='ОГЭ')
        OR EXISTS(SELECT 1 FROM platform."PracticeImportReceipts" WHERE provider='tas-reviewed-curriculum-placement-v1' AND snapshot_id='oge-project-2027-placement24-variant1-reviewed-v1')
        OR EXISTS(SELECT 1 FROM platform."PracticeBanks" WHERE bank_id='user-pdf-sha256:4fb94e18640856608a733d2c8a8f028fc2e4964e9b98606cc5a5c5ca00869a44')
        THEN RAISE EXCEPTION 'Cannot remove populated immutable OGE source group history'; END IF;
      END $$;
      DROP VIEW platform."Practice2027CatalogOccurrences";
      CREATE OR REPLACE VIEW platform."PracticeCatalogTasks" AS SELECT t.* FROM platform."PracticeTasks" t
        WHERE NOT EXISTS (SELECT 1 FROM platform."PracticeCatalogSuppressions" s WHERE s.workspace_id=t.workspace_id AND s.duplicate_id=t.id AND s.restored_at IS NULL);
      CREATE VIEW platform."Practice2027CatalogOccurrences" AS
        SELECT t.workspace_id,t.id AS task_id,r.revision,NULL::uuid AS placement_id,t.provider,t.source_id,r.source_url,r.exam,r.subject,r.number,r.topic,r.subtopic,r.difficulty,r.statement,r.answer_kind,r.choices,r.answer_spec,r.family_id,r.stimulus_id,r.stimulus_position,b.bank_id,k.title AS bank_title,b.source_ref,b.year
        FROM platform."PracticeCatalogTasks" t JOIN platform."PracticeTaskRevisions" r ON (t.workspace_id,t.id,t.latest_revision)=(r.workspace_id,r.task_id,r.revision)
        LEFT JOIN platform."PracticeTaskBanks" b ON (b.workspace_id,b.task_id,b.revision)=(r.workspace_id,r.task_id,r.revision)
        LEFT JOIN platform."PracticeBanks" k ON (k.workspace_id,k.bank_id)=(b.workspace_id,b.bank_id)
        WHERE r.exam='ЕГЭ (профильный уровень, 2027)' AND r.subject='Математика'
        UNION ALL
        SELECT p.workspace_id,p.task_id,p.revision,p.id AS placement_id,'user-provided-pdf'::text,p.source_id,NULL::text,p.exam,p.subject,p.number,p.topic,p.subtopic,p.difficulty,p.statement,p.answer_kind,NULL::jsonb,NULL::jsonb,NULL::text,NULL::text,NULL::integer,p.bank_id,k.title,p.source_id,2027
        FROM platform."PracticeCurriculumPlacements" p JOIN platform."PracticeCatalogTasks" t ON (t.workspace_id,t.id)=(p.workspace_id,p.task_id)
        JOIN platform."PracticeBanks" k ON (k.workspace_id,k.bank_id)=(p.workspace_id,p.bank_id)
        WHERE p.exam='ЕГЭ (профильный уровень, 2027)' AND p.subject='Математика';
      DROP INDEX platform.practice_placement_stimulus_unique;
      ALTER TABLE platform."PracticeCurriculumPlacements" DROP CONSTRAINT practice_placement_stimulus;
      ALTER TABLE platform."PracticeCurriculumPlacements" DROP COLUMN stimulus_id, DROP COLUMN stimulus_position;
    """);
}
