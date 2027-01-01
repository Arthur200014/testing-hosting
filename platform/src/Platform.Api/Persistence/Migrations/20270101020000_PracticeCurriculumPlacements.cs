using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
namespace TestingHosting.Platform.Persistence.Migrations;
[DbContext(typeof(PlatformDbContext))]
[Migration("20270101020000_PracticeCurriculumPlacements")]
public sealed class PracticeCurriculumPlacements:Migration
{
    protected override void Up(MigrationBuilder m)=>m.Sql("""
      CREATE TABLE platform."PracticeCurriculumPlacements"(
        workspace_id uuid NOT NULL,id uuid NOT NULL,source_id text NOT NULL CHECK(char_length(source_id) BETWEEN 1 AND 1000),
        source_pdf_sha256 text NOT NULL CHECK(source_pdf_sha256 ~ '^[0-9a-f]{64}$'),descriptor_sha256 text NOT NULL CHECK(descriptor_sha256 ~ '^[0-9a-f]{64}$'),bank_id text NOT NULL,
        variant_number integer,example_number integer,printed_page integer NOT NULL CHECK(printed_page>0),task_id uuid NOT NULL,revision integer NOT NULL,canonical_digest text NOT NULL CHECK(canonical_digest ~ '^[0-9a-f]{64}$'),
        exam text NOT NULL,subject text NOT NULL,number integer NOT NULL CHECK(number BETWEEN 1 AND 1000),topic text NOT NULL,subtopic text NOT NULL,difficulty text NOT NULL,
        statement jsonb NOT NULL CHECK(jsonb_typeof(statement)='array'),solutions jsonb CHECK(solutions IS NULL OR jsonb_typeof(solutions)='array'),answer_kind text NOT NULL CHECK(answer_kind IN ('exact','manual')),source_proof jsonb NOT NULL,
        content_digest text NOT NULL CHECK(content_digest ~ '^[0-9a-f]{64}$'),created_at timestamptz NOT NULL,
        PRIMARY KEY(workspace_id,id), UNIQUE(workspace_id,source_id), UNIQUE(workspace_id,id,task_id,revision),
        FOREIGN KEY(workspace_id,source_pdf_sha256) REFERENCES platform."PracticeSourceCorpora"(workspace_id,pdf_sha256) ON DELETE RESTRICT,
        FOREIGN KEY(workspace_id,bank_id) REFERENCES platform."PracticeBanks"(workspace_id,bank_id) ON DELETE RESTRICT,
        FOREIGN KEY(workspace_id,task_id,revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT,
        CHECK(((variant_number IS NOT NULL AND variant_number>0) AND example_number IS NULL) OR ((example_number IS NOT NULL AND example_number>0) AND variant_number IS NULL))
      );
      CREATE INDEX practice_placement_catalog ON platform."PracticeCurriculumPlacements"(workspace_id,exam,subject,number,topic,subtopic,bank_id,difficulty);
      CREATE INDEX practice_placement_canonical ON platform."PracticeCurriculumPlacements"(workspace_id,task_id,revision);
      CREATE TABLE platform."PracticePlacementAssets"(
        workspace_id uuid NOT NULL,placement_id uuid NOT NULL,asset_id text NOT NULL,
        PRIMARY KEY(workspace_id,placement_id,asset_id),
        FOREIGN KEY(workspace_id,placement_id) REFERENCES platform."PracticeCurriculumPlacements"(workspace_id,id) ON DELETE RESTRICT,
        FOREIGN KEY(workspace_id,asset_id) REFERENCES platform."PracticeAssets"(workspace_id,id) ON DELETE RESTRICT
      );
      CREATE INDEX practice_placement_asset_lookup ON platform."PracticePlacementAssets"(workspace_id,asset_id);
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
      ALTER TABLE platform."PracticeVariantTasks" ADD COLUMN placement_id uuid;
      ALTER TABLE platform."PracticeVariantTasks" ADD CONSTRAINT practice_variant_placement_pin FOREIGN KEY(workspace_id,placement_id,task_id,revision) REFERENCES platform."PracticeCurriculumPlacements"(workspace_id,id,task_id,revision) ON DELETE RESTRICT;
    """);
    protected override void Down(MigrationBuilder m)=>m.Sql("""
      DO $$ BEGIN IF EXISTS(SELECT 1 FROM platform."PracticeCurriculumPlacements") THEN RAISE EXCEPTION 'Cannot remove populated immutable curriculum placements'; END IF; END $$;
      ALTER TABLE platform."PracticeVariantTasks" DROP CONSTRAINT practice_variant_placement_pin;
      ALTER TABLE platform."PracticeVariantTasks" DROP COLUMN placement_id;
      DROP VIEW platform."Practice2027CatalogOccurrences";
      DROP TABLE platform."PracticePlacementAssets";
      DROP TABLE platform."PracticeCurriculumPlacements";
    """);
}
