using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
namespace TestingHosting.Platform.Persistence.Migrations;
[DbContext(typeof(PlatformDbContext))]
[Migration("20270101010000_PracticeSourceCorpora")]
public sealed class PracticeSourceCorpora:Migration
{
    protected override void Up(MigrationBuilder m)=>m.Sql("""
      CREATE TABLE platform."PracticeSourceCorpora"(
        workspace_id uuid NOT NULL, pdf_sha256 text NOT NULL CHECK(pdf_sha256 ~ '^[0-9a-f]{64}$'),
        size_bytes bigint NOT NULL CHECK(size_bytes BETWEEN 1 AND 16777216),
        descriptor_sha256 text NOT NULL CHECK(descriptor_sha256 ~ '^[0-9a-f]{64}$'), descriptor jsonb NOT NULL,
        registered_by uuid NOT NULL, reserved_at timestamptz NOT NULL,
        verified_at timestamptz,
        PRIMARY KEY(workspace_id,pdf_sha256),
        CHECK(verified_at IS NULL OR verified_at>=reserved_at),
        FOREIGN KEY(workspace_id) REFERENCES platform."Workspaces"("Id") ON DELETE RESTRICT
      );
    """);
    protected override void Down(MigrationBuilder m)=>m.Sql("""
      DO $$ BEGIN IF EXISTS(SELECT 1 FROM platform."PracticeSourceCorpora") THEN RAISE EXCEPTION 'Cannot remove populated immutable original source ledger'; END IF; END $$;
      DROP TABLE platform."PracticeSourceCorpora";
    """);
}
