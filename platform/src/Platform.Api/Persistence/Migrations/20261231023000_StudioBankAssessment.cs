using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261231023000_StudioBankAssessment")]
public sealed class StudioBankAssessment : Migration
{
    protected override void Up(MigrationBuilder m)=>m.Sql("""
      CREATE TABLE platform."StudioBankAssessments" (
        workspace_id uuid NOT NULL, assignment_id uuid NOT NULL,
        recipient_membership_id uuid NOT NULL, recipient_student_id uuid NOT NULL,
        studio_lesson_id uuid NOT NULL, published_version integer NOT NULL CHECK(published_version>0),
        created_by_membership_id uuid NOT NULL, created_at timestamptz NOT NULL,
        request_digest text NOT NULL CHECK(request_digest ~ '^[0-9a-f]{64}$'),
        submitted_at timestamptz, submission_operation_id uuid, submission_digest text CHECK(submission_digest ~ '^[0-9a-f]{64}$'),
        PRIMARY KEY(workspace_id,assignment_id),
        CHECK(num_nonnulls(submitted_at,submission_operation_id,submission_digest) IN (0,3)),
        FOREIGN KEY(workspace_id,assignment_id,recipient_membership_id,recipient_student_id,studio_lesson_id,published_version)
          REFERENCES platform."StudioAssignments"(workspace_id,id,recipient_membership_id,recipient_student_id,studio_lesson_id,published_version) ON DELETE RESTRICT,
        FOREIGN KEY(workspace_id,created_by_membership_id) REFERENCES platform."WorkspaceMemberships"("WorkspaceId","Id") ON DELETE RESTRICT
      );
      CREATE INDEX studio_bank_assessment_active ON platform."StudioBankAssessments"(workspace_id,recipient_membership_id,assignment_id) WHERE submitted_at IS NULL;
      CREATE TABLE platform."StudioBankAssessmentItems" (
        workspace_id uuid NOT NULL, assignment_id uuid NOT NULL, item_id uuid NOT NULL, position integer NOT NULL CHECK(position BETWEEN 1 AND 10),
        task_id uuid NOT NULL, task_revision integer NOT NULL CHECK(task_revision>0),
        statement_sha256 text NOT NULL CHECK(statement_sha256 ~ '^[0-9a-f]{64}$'),
        task_digest text NOT NULL CHECK(task_digest ~ '^[0-9a-f]{64}$'),
        rubric_digest text NOT NULL CHECK(rubric_digest ~ '^[0-9a-f]{64}$'),
        answer_kind text NOT NULL CHECK(answer_kind IN ('exact','manual')),
        PRIMARY KEY(workspace_id,assignment_id,item_id), UNIQUE(workspace_id,assignment_id,position), UNIQUE(workspace_id,assignment_id,task_id),
        FOREIGN KEY(workspace_id,assignment_id) REFERENCES platform."StudioBankAssessments"(workspace_id,assignment_id) ON DELETE RESTRICT,
        FOREIGN KEY(workspace_id,task_id,task_revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT
      );
      CREATE INDEX studio_bank_assessment_task ON platform."StudioBankAssessmentItems"(workspace_id,task_id,assignment_id);
      CREATE TABLE platform."StudioBankAssessmentAnswers" (
        workspace_id uuid NOT NULL, assignment_id uuid NOT NULL, item_id uuid NOT NULL,
        answer text CHECK(char_length(answer)<=8000), correct boolean, kind text NOT NULL CHECK(kind IN ('exact','manual')),
        submitted_at timestamptz NOT NULL,
        PRIMARY KEY(workspace_id,assignment_id,item_id), CHECK(kind<>'manual' OR correct IS NULL),
        FOREIGN KEY(workspace_id,assignment_id,item_id) REFERENCES platform."StudioBankAssessmentItems"(workspace_id,assignment_id,item_id) ON DELETE RESTRICT
      );
      """);
    protected override void Down(MigrationBuilder m)=>m.Sql("""
      LOCK TABLE platform."StudioBankAssessments", platform."StudioBankAssessmentItems", platform."StudioBankAssessmentAnswers" IN ACCESS EXCLUSIVE MODE;
      DO $studio$ BEGIN
        IF EXISTS(SELECT 1 FROM platform."StudioBankAssessments")
          OR EXISTS(SELECT 1 FROM platform."StudioBankAssessmentItems")
          OR EXISTS(SELECT 1 FROM platform."StudioBankAssessmentAnswers")
        THEN RAISE EXCEPTION 'Cannot remove saved Studio bank assessments'; END IF;
      END $studio$;
      DROP TABLE platform."StudioBankAssessmentAnswers";
      DROP TABLE platform."StudioBankAssessmentItems";
      DROP TABLE platform."StudioBankAssessments";
      """);
}
