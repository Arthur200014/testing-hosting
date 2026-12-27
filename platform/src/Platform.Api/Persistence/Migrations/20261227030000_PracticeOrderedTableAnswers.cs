using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261227030000_PracticeOrderedTableAnswers")]
public sealed class PracticeOrderedTableAnswers : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        ALTER TABLE platform."PracticeTaskRevisions" DROP CONSTRAINT "PracticeTaskRevisions_answer_kind_check";
        ALTER TABLE platform."PracticeTaskRevisions" ADD CONSTRAINT "PracticeTaskRevisions_answer_kind_check"
            CHECK(answer_kind IN ('exact','choice','manual','ordered-table'));
        ALTER TABLE platform."PracticeTaskRevisions" ADD COLUMN answer_spec jsonb;
        ALTER TABLE platform."PracticeTaskRevisions" ADD CONSTRAINT "PracticeTaskRevisions_answer_spec_check" CHECK(
            CASE WHEN answer_kind='ordered-table' THEN
                COALESCE(answer_spec IS NOT NULL AND choices IS NULL AND jsonb_typeof(answer_spec)='object'
                    AND answer_spec - 'columns' - 'maxRows' - 'requiredRows'='{}'::jsonb
                    AND jsonb_typeof(answer_spec->'columns')='number' AND (answer_spec->>'columns') ~ '^[1-8]$'
                    AND jsonb_typeof(answer_spec->'maxRows')='number' AND (answer_spec->>'maxRows') ~ '^([1-9]|[1-4][0-9]|50)$'
                    AND CASE WHEN answer_spec ? 'requiredRows' THEN
                        CASE WHEN jsonb_typeof(answer_spec->'requiredRows')='number'
                            AND (answer_spec->>'requiredRows') ~ '^([1-9]|[1-4][0-9]|50)$'
                            AND (answer_spec->>'maxRows') ~ '^([1-9]|[1-4][0-9]|50)$'
                        THEN (answer_spec->>'requiredRows')::int <= (answer_spec->>'maxRows')::int
                        ELSE false END
                    ELSE true END,false)
            ELSE answer_spec IS NULL END);
        """);
    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."PracticeTaskRevisions" WHERE answer_kind='ordered-table') THEN
                RAISE EXCEPTION 'Cannot remove ordered-table answers while revisions exist';
            END IF;
        END $$;
        ALTER TABLE platform."PracticeTaskRevisions" DROP CONSTRAINT "PracticeTaskRevisions_answer_spec_check";
        ALTER TABLE platform."PracticeTaskRevisions" DROP COLUMN answer_spec;
        ALTER TABLE platform."PracticeTaskRevisions" DROP CONSTRAINT "PracticeTaskRevisions_answer_kind_check";
        ALTER TABLE platform."PracticeTaskRevisions" ADD CONSTRAINT "PracticeTaskRevisions_answer_kind_check"
            CHECK(answer_kind IN ('exact','choice','manual'));
        """);
}
