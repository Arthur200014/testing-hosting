using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261231024500_StudioBankAssessmentCancellation")]
public sealed class StudioBankAssessmentCancellation : Migration
{
    // One auditable, terminal withdrawal; no deletion, reactivation or grade.
    protected override void Up(MigrationBuilder m)=>m.Sql("""
      ALTER TABLE platform."StudioBankAssessments"
        ADD COLUMN cancelled_at timestamptz,
        ADD COLUMN cancellation_operation_id uuid,
        ADD COLUMN cancelled_by_membership_id uuid,
        ADD COLUMN cancellation_reason text,
        ADD CONSTRAINT studio_bank_assessment_cancellation_state CHECK (
          num_nonnulls(cancelled_at,cancellation_operation_id,cancelled_by_membership_id,cancellation_reason) IN (0,4)
          AND (cancelled_at IS NULL OR (submitted_at IS NULL AND cancelled_at>=created_at
            AND cancellation_operation_id<>'00000000-0000-0000-0000-000000000000'::uuid
            AND cancellation_reason IN ('assignment_withdrawn','class_changed','duplicate','other')))),
        ADD CONSTRAINT studio_bank_assessment_cancellation_actor FOREIGN KEY(workspace_id,cancelled_by_membership_id)
          REFERENCES platform."WorkspaceMemberships"("WorkspaceId","Id") ON DELETE RESTRICT;
      DROP INDEX platform.studio_bank_assessment_active;
      CREATE INDEX studio_bank_assessment_active ON platform."StudioBankAssessments"(workspace_id,recipient_membership_id,assignment_id)
        WHERE submitted_at IS NULL AND cancelled_at IS NULL;
      """);

    protected override void Down(MigrationBuilder m)=>m.Sql("""
      LOCK TABLE platform."StudioBankAssessments" IN ACCESS EXCLUSIVE MODE;
      DO $studio$ BEGIN
        IF EXISTS(SELECT 1 FROM platform."StudioBankAssessments"
          WHERE num_nonnulls(cancelled_at,cancellation_operation_id,cancelled_by_membership_id,cancellation_reason)>0)
        THEN RAISE EXCEPTION 'Cannot remove saved Studio bank assessment cancellation history'; END IF;
      END $studio$;
      DROP INDEX platform.studio_bank_assessment_active;
      ALTER TABLE platform."StudioBankAssessments"
        DROP CONSTRAINT studio_bank_assessment_cancellation_actor,
        DROP CONSTRAINT studio_bank_assessment_cancellation_state,
        DROP COLUMN cancellation_reason,
        DROP COLUMN cancelled_by_membership_id,
        DROP COLUMN cancellation_operation_id,
        DROP COLUMN cancelled_at;
      CREATE INDEX studio_bank_assessment_active ON platform."StudioBankAssessments"(workspace_id,recipient_membership_id,assignment_id)
        WHERE submitted_at IS NULL;
      """);
}
