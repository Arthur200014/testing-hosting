using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
namespace TestingHosting.Platform.Persistence.Migrations;
[DbContext(typeof(PlatformDbContext))]
[Migration("20270101220000_PracticeOfficialDocumentOccurrences")]
public sealed class PracticeOfficialDocumentOccurrences:Migration
{
    protected override void Up(MigrationBuilder m)=>m.Sql("""
      CREATE TABLE platform."PracticeOfficialDocumentBatches"(
        workspace_id uuid NOT NULL,manifest_sha256 text NOT NULL CHECK(manifest_sha256 ~ '^[0-9a-f]{64}$'),
        provider text NOT NULL CHECK(provider='official-public-pdf'),snapshot_id text NOT NULL,
        manifest_bytes bytea NOT NULL CHECK(octet_length(manifest_bytes) BETWEEN 1 AND 16777216),created_at timestamptz NOT NULL,
        PRIMARY KEY(workspace_id,manifest_sha256),
        FOREIGN KEY(workspace_id,provider,snapshot_id) REFERENCES platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id) ON DELETE RESTRICT
      );
      CREATE TABLE platform."PracticeOfficialDocumentOccurrences"(
        workspace_id uuid NOT NULL,source_id text NOT NULL CHECK(source_id ~ '^official-public-pdf:[0-9a-f]{64}:position:[0-9]+:example:[0-9]+$'),
        source_pdf_sha256 text NOT NULL CHECK(source_pdf_sha256 ~ '^[0-9a-f]{64}$'),descriptor_sha256 text NOT NULL CHECK(descriptor_sha256 ~ '^[0-9a-f]{64}$'),manifest_sha256 text NOT NULL CHECK(manifest_sha256 ~ '^[0-9a-f]{64}$'),
        canonical_task_id uuid NOT NULL,canonical_revision integer NOT NULL CHECK(canonical_revision=1),canonical_digest text NOT NULL CHECK(canonical_digest ~ '^[0-9a-f]{64}$'),
        mode text NOT NULL CHECK(mode IN ('physical','same-key','permuted-options-provenance-only')),
        source_proof text NOT NULL CHECK(octet_length(source_proof) BETWEEN 1 AND 524288 AND jsonb_typeof(source_proof::jsonb)='object'),source_proof_sha256 text NOT NULL CHECK(source_proof_sha256 ~ '^[0-9a-f]{64}$'),
        canonical_review_sha256 text CHECK(canonical_review_sha256 ~ '^[0-9a-f]{64}$'),created_at timestamptz NOT NULL,
        PRIMARY KEY(workspace_id,source_id),
        CHECK((mode='physical')=(canonical_review_sha256 IS NULL)),
        CHECK(starts_with(source_id,'official-public-pdf:'||source_pdf_sha256||':position:')),
        FOREIGN KEY(workspace_id,manifest_sha256) REFERENCES platform."PracticeOfficialDocumentBatches"(workspace_id,manifest_sha256) ON DELETE RESTRICT,
        FOREIGN KEY(workspace_id,source_pdf_sha256) REFERENCES platform."PracticeSourceCorpora"(workspace_id,pdf_sha256) ON DELETE RESTRICT,
        FOREIGN KEY(workspace_id,canonical_task_id,canonical_revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT
      );
      CREATE INDEX "IX_PracticeOfficialDocumentOccurrences_Canonical" ON platform."PracticeOfficialDocumentOccurrences"(workspace_id,canonical_task_id,canonical_revision);
      CREATE TABLE platform."PracticeOfficialDocumentOccurrenceAssets"(
        workspace_id uuid NOT NULL,source_id text NOT NULL,asset_id text NOT NULL,
        PRIMARY KEY(workspace_id,source_id,asset_id),
        FOREIGN KEY(workspace_id,source_id) REFERENCES platform."PracticeOfficialDocumentOccurrences"(workspace_id,source_id) ON DELETE RESTRICT,
        FOREIGN KEY(workspace_id,asset_id) REFERENCES platform."PracticeAssets"(workspace_id,id) ON DELETE RESTRICT
      );
      CREATE INDEX "IX_PracticeOfficialDocumentOccurrenceAssets_Asset" ON platform."PracticeOfficialDocumentOccurrenceAssets"(workspace_id,asset_id);
    """);
    protected override void Down(MigrationBuilder m)=>m.Sql("""
      LOCK TABLE platform."PracticeOfficialDocumentOccurrenceAssets",platform."PracticeOfficialDocumentOccurrences",platform."PracticeOfficialDocumentBatches" IN ACCESS EXCLUSIVE MODE;
      DO $$ BEGIN IF EXISTS(SELECT 1 FROM platform."PracticeOfficialDocumentBatches") OR EXISTS(SELECT 1 FROM platform."PracticeOfficialDocumentOccurrences") THEN RAISE EXCEPTION 'Cannot remove populated immutable official document occurrence ledger'; END IF; END $$;
      DROP TABLE platform."PracticeOfficialDocumentOccurrenceAssets";
      DROP TABLE platform."PracticeOfficialDocumentOccurrences";
      DROP TABLE platform."PracticeOfficialDocumentBatches";
    """);
}
