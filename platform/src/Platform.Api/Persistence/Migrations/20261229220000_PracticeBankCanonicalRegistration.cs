using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261229220000_PracticeBankCanonicalRegistration")]
public sealed class PracticeBankCanonicalRegistration : Migration
{
    // Empty additive registry only. No automatic bank row creation, alias,
    // task membership, content, asset or source identity changes.
    protected override void Up(MigrationBuilder m)=>m.Sql("""
        CREATE TABLE platform."PracticeBankCanonicalRegistrationEvents" (
            workspace_id uuid NOT NULL,
            bank_id text NOT NULL,
            revision integer NOT NULL CHECK(revision>0),
            raw_label text NOT NULL CHECK(char_length(raw_label) BETWEEN 1 AND 256),
            source_provider text NOT NULL CHECK(char_length(source_provider) BETWEEN 1 AND 100),
            source_evidence_sha256 text NOT NULL CHECK(source_evidence_sha256 ~ '^[0-9a-f]{64}$'),
            candidate_digest text NOT NULL CHECK(candidate_digest ~ '^[0-9a-f]{64}$'),
            reviewer text NOT NULL CHECK(char_length(reviewer) BETWEEN 1 AND 120),
            independent_reviewer text NOT NULL CHECK(char_length(independent_reviewer) BETWEEN 1 AND 120),
            actor_member_id uuid NOT NULL,
            active boolean NOT NULL,
            created_at timestamptz NOT NULL,
            PRIMARY KEY(workspace_id,bank_id,revision),
            FOREIGN KEY(workspace_id,bank_id) REFERENCES platform."PracticeBanks"(workspace_id,bank_id) ON DELETE RESTRICT
        );
        """);
    protected override void Down(MigrationBuilder m)=>m.Sql("""
        DROP TABLE platform."PracticeBankCanonicalRegistrationEvents";
        """);
}
