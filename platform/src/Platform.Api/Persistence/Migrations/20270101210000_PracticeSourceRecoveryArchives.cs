using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
namespace TestingHosting.Platform.Persistence.Migrations;
[DbContext(typeof(PlatformDbContext))]
[Migration("20270101210000_PracticeSourceRecoveryArchives")]
public sealed class PracticeSourceRecoveryArchives:Migration
{
    protected override void Up(MigrationBuilder m)=>m.Sql("""
      CREATE TABLE platform."PracticeSourceRecoveryArchives"(
        workspace_id uuid NOT NULL, provider text NOT NULL CHECK(provider='tas-reviewed-curriculum-placement-v1'),
        snapshot_id text NOT NULL, archive_sha256 text NOT NULL CHECK(archive_sha256 ~ '^[0-9a-f]{64}$'),
        archive_bytes bytea NOT NULL CHECK(octet_length(archive_bytes) BETWEEN 1 AND 8388608),
        manifest_sha256 text NOT NULL CHECK(manifest_sha256 ~ '^[0-9a-f]{64}$'),
        manifest_bytes bytea NOT NULL CHECK(octet_length(manifest_bytes) BETWEEN 1 AND 16777216),
        source_review_sha256 text NOT NULL CHECK(source_review_sha256 ~ '^[0-9a-f]{64}$'),
        alias_review_sha256 text NOT NULL CHECK(alias_review_sha256 ~ '^[0-9a-f]{64}$'),
        disposition_sha256 text NOT NULL CHECK(disposition_sha256 ~ '^[0-9a-f]{64}$'),
        created_at timestamptz NOT NULL,
        PRIMARY KEY(workspace_id,snapshot_id),
        FOREIGN KEY(workspace_id,provider,snapshot_id) REFERENCES platform."PracticeImportReceipts"(workspace_id,provider,snapshot_id) ON DELETE RESTRICT
      );
    """);
    protected override void Down(MigrationBuilder m)=>m.Sql("""
      LOCK TABLE platform."PracticeSourceRecoveryArchives" IN ACCESS EXCLUSIVE MODE;
      DO $$ BEGIN IF EXISTS(SELECT 1 FROM platform."PracticeSourceRecoveryArchives") THEN RAISE EXCEPTION 'Cannot remove populated immutable recovered source archive ledger'; END IF; END $$;
      DROP TABLE platform."PracticeSourceRecoveryArchives";
    """);
}
