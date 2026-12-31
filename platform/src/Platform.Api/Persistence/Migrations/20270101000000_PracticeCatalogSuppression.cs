using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
namespace TestingHosting.Platform.Persistence.Migrations;
[DbContext(typeof(PlatformDbContext))]
[Migration("20270101000000_PracticeCatalogSuppression")]
public sealed class PracticeCatalogSuppression : Migration
{
 protected override void Up(MigrationBuilder m)=>m.Sql("""
 CREATE TABLE platform."PracticeCatalogSuppressions" (
  workspace_id uuid NOT NULL, duplicate_id uuid NOT NULL, canonical_id uuid NOT NULL,
  duplicate_revision integer NOT NULL, canonical_previous_revision integer NOT NULL, canonical_revision integer NOT NULL,
  proof_sha256 text NOT NULL CHECK(proof_sha256 ~ '^[0-9a-f]{64}$'),
  archive_request text NOT NULL CHECK(archive_request ~ '^[0-9a-f]{64}$'), archive_snapshot text NOT NULL CHECK(archive_snapshot ~ '^[0-9a-f]{64}$'),
  archived_by uuid NOT NULL, archived_at timestamptz NOT NULL,
  restored_by uuid, restored_at timestamptz, restore_request text, restore_snapshot text,
  PRIMARY KEY(workspace_id,duplicate_id), CHECK(duplicate_id<>canonical_id),
  CHECK(num_nonnulls(restored_by,restored_at,restore_request,restore_snapshot) IN (0,4)),
  FOREIGN KEY(workspace_id,duplicate_id,duplicate_revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT,
  FOREIGN KEY(workspace_id,canonical_id,canonical_previous_revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT,
  FOREIGN KEY(workspace_id,canonical_id,canonical_revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT
 );
 CREATE VIEW platform."PracticeCatalogTasks" AS SELECT t.* FROM platform."PracticeTasks" t
 WHERE NOT EXISTS (SELECT 1 FROM platform."PracticeCatalogSuppressions" s WHERE s.workspace_id=t.workspace_id AND s.duplicate_id=t.id AND s.restored_at IS NULL);
 """);
 protected override void Down(MigrationBuilder m)=>m.Sql("""
 DO $$ BEGIN IF EXISTS(SELECT 1 FROM platform."PracticeCatalogSuppressions") THEN RAISE EXCEPTION 'Cannot remove populated duplicate review ledger'; END IF; END $$;
 DROP VIEW platform."PracticeCatalogTasks"; DROP TABLE platform."PracticeCatalogSuppressions";
 """);
}
