using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261230230000_PracticeReviewedClassification")]
public sealed class PracticeReviewedClassification : Migration
{
    // Additive empty ledger, no automatic classification or content updates.
    // A deliberate task purge removes its ledger alongside the revision.
    protected override void Up(MigrationBuilder m)=>m.Sql("""
        CREATE TABLE platform."PracticeReviewedClassificationEvents" (
            workspace_id uuid NOT NULL,
            task_id uuid NOT NULL,
            revision integer NOT NULL CHECK(revision>1),
            previous_revision integer NOT NULL CHECK(previous_revision=revision-1),
            actor_member_id uuid NOT NULL,
            request_digest text NOT NULL CHECK(request_digest ~ '^[0-9a-f]{64}$'),
            previous_digest text NOT NULL CHECK(previous_digest ~ '^[0-9a-f]{64}$'),
            new_digest text NOT NULL CHECK(new_digest ~ '^[0-9a-f]{64}$'),
            evidence jsonb NOT NULL CHECK(jsonb_typeof(evidence)='object'),
            created_at timestamptz NOT NULL,
            PRIMARY KEY(workspace_id,task_id,revision),
            FOREIGN KEY(workspace_id,task_id,revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE CASCADE
        );
        """);
    protected override void Down(MigrationBuilder m)=>m.Sql("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."PracticeReviewedClassificationEvents") THEN
                RAISE EXCEPTION 'Cannot remove populated practice classification ledger';
            END IF;
        END $$;
        DROP TABLE platform."PracticeReviewedClassificationEvents";
        """);
}
