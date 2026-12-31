using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261231024000_StudioReviewedKnowledge")]
public sealed class StudioReviewedKnowledge : Migration
{
    // Separate reviewed evidence ledger; neither bank assessment result nor
    // official Studio attempt is modified. Sequence is allocated under the
    // exact learner head lock inside the same receipt transaction.
    protected override void Up(MigrationBuilder m)=>m.Sql("""
      CREATE TABLE platform."StudioKnowledgeLearnerHeads" (
        workspace_id uuid NOT NULL, recipient_membership_id uuid NOT NULL, recipient_student_id uuid NOT NULL,
        last_sequence bigint NOT NULL CHECK(last_sequence BETWEEN 0 AND 10000),
        PRIMARY KEY(workspace_id,recipient_membership_id), UNIQUE(workspace_id,recipient_membership_id,recipient_student_id),
        FOREIGN KEY(workspace_id,recipient_membership_id,recipient_student_id)
          REFERENCES platform."WorkspaceStudentMemberships"("WorkspaceId","Id","StudentId") ON DELETE RESTRICT
      );
      CREATE TABLE platform."StudioReviewedKnowledgeEvidence" (
        workspace_id uuid NOT NULL, assignment_id uuid NOT NULL, item_id uuid NOT NULL,
        recipient_membership_id uuid NOT NULL, recipient_student_id uuid NOT NULL,
        studio_lesson_id uuid NOT NULL, published_version integer NOT NULL CHECK(published_version>0),
        submission_operation_id uuid NOT NULL CHECK(submission_operation_id<>'00000000-0000-0000-0000-000000000000'::uuid), submitted_at timestamptz NOT NULL,
        submission_digest text NOT NULL CHECK(submission_digest ~ '^[0-9a-f]{64}$'),
        task_id uuid NOT NULL, task_revision integer NOT NULL CHECK(task_revision>0),
        statement_sha256 text NOT NULL CHECK(statement_sha256 ~ '^[0-9a-f]{64}$'),
        task_digest text NOT NULL CHECK(task_digest ~ '^[0-9a-f]{64}$'),
        rubric_digest text NOT NULL CHECK(rubric_digest ~ '^[0-9a-f]{64}$'),
        answer_sha256 text NOT NULL CHECK(answer_sha256 ~ '^[0-9a-f]{64}$'),
        correct boolean NOT NULL,
        skill_id uuid NOT NULL, skill_digest text NOT NULL CHECK(skill_digest ~ '^[0-9a-f]{64}$'),
        skill_position integer NOT NULL CHECK(skill_position BETWEEN 1 AND 500),
        review_operation_id uuid NOT NULL CHECK(review_operation_id<>'00000000-0000-0000-0000-000000000000'::uuid), review_digest text NOT NULL CHECK(review_digest ~ '^[0-9a-f]{64}$'),
        reviewed_by_membership_id uuid NOT NULL, reviewed_at timestamptz NOT NULL CHECK(reviewed_at>=submitted_at),
        committed_sequence bigint NOT NULL CHECK(committed_sequence BETWEEN 1 AND 10000),
        confirmed_unaided boolean NOT NULL CHECK(confirmed_unaided),
        PRIMARY KEY(workspace_id,assignment_id,item_id),
        UNIQUE(workspace_id,review_operation_id),
        UNIQUE(workspace_id,recipient_membership_id,committed_sequence),
        UNIQUE(workspace_id,recipient_membership_id,task_id,task_revision),
        FOREIGN KEY(workspace_id,assignment_id,item_id) REFERENCES platform."StudioBankAssessmentAnswers"(workspace_id,assignment_id,item_id) ON DELETE RESTRICT,
        FOREIGN KEY(workspace_id,assignment_id,recipient_membership_id,recipient_student_id,studio_lesson_id,published_version)
          REFERENCES platform."StudioAssignments"(workspace_id,id,recipient_membership_id,recipient_student_id,studio_lesson_id,published_version) ON DELETE RESTRICT,
        FOREIGN KEY(workspace_id,recipient_membership_id,recipient_student_id)
          REFERENCES platform."StudioKnowledgeLearnerHeads"(workspace_id,recipient_membership_id,recipient_student_id) ON DELETE RESTRICT,
        FOREIGN KEY(workspace_id,task_id,task_revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT,
        FOREIGN KEY(workspace_id,skill_id) REFERENCES platform."PracticeSkills"(workspace_id,id) ON DELETE RESTRICT,
        FOREIGN KEY(workspace_id,reviewed_by_membership_id) REFERENCES platform."WorkspaceMemberships"("WorkspaceId","Id") ON DELETE RESTRICT
      );
      """);
    protected override void Down(MigrationBuilder m)=>m.Sql("""
      LOCK TABLE platform."StudioKnowledgeLearnerHeads", platform."StudioReviewedKnowledgeEvidence" IN ACCESS EXCLUSIVE MODE;
      DO $review$ BEGIN
        IF EXISTS(SELECT 1 FROM platform."StudioReviewedKnowledgeEvidence") OR EXISTS(SELECT 1 FROM platform."StudioKnowledgeLearnerHeads") THEN RAISE EXCEPTION 'Cannot remove reviewed knowledge evidence'; END IF;
      END $review$;
      DROP TABLE platform."StudioReviewedKnowledgeEvidence";
      DROP TABLE platform."StudioKnowledgeLearnerHeads";
      """);
}
