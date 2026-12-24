using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261224180000_NativeHomeworkAiChecks")]
public sealed class NativeHomeworkAiChecks : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."NativeHomeworkAiChecks" (
            workspace_id uuid NOT NULL,
            assignment_id uuid NOT NULL,
            submission_id uuid NOT NULL,
            request_id uuid NOT NULL,
            rubric_version integer NOT NULL,
            requested_by_membership_id uuid NOT NULL,
            PRIMARY KEY (workspace_id,assignment_id,submission_id),
            UNIQUE (workspace_id,request_id),
            UNIQUE (workspace_id,assignment_id,submission_id,request_id),
            FOREIGN KEY (workspace_id,assignment_id,submission_id)
                REFERENCES platform."NativeHomeworkAssignments" ("WorkspaceId","Id","SubmissionId") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,assignment_id,rubric_version)
                REFERENCES platform."NativeHomeworkAssignmentRubrics" (workspace_id,assignment_id,rubric_version) ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,request_id,assignment_id,submission_id,rubric_version)
                REFERENCES tas_background_sa11.requests (workspace_id,id,assignment_id,submission_id,rubric_version) ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,requested_by_membership_id)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT
        );
        CREATE TABLE platform."NativeHomeworkReviewDecisions" (
            workspace_id uuid NOT NULL,
            assignment_id uuid NOT NULL,
            submission_id uuid NOT NULL,
            evaluation_id uuid NOT NULL,
            grade_request_id uuid NOT NULL,
            reviewer_membership_id uuid NOT NULL,
            decision varchar(12) NOT NULL CHECK (decision IN ('accepted','overridden')),
            score_percent integer NOT NULL CHECK (score_percent BETWEEN 0 AND 100),
            reviewed_at timestamptz NOT NULL,
            PRIMARY KEY (workspace_id,assignment_id),
            FOREIGN KEY (workspace_id,assignment_id,submission_id,evaluation_id)
                REFERENCES platform."NativeHomeworkAiChecks" (workspace_id,assignment_id,submission_id,request_id) ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,assignment_id,grade_request_id)
                REFERENCES platform."NativeHomeworkAssignments" ("WorkspaceId","Id","GradeRequestId") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,reviewer_membership_id)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT
        );
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $review$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."NativeHomeworkAiChecks") THEN
                RAISE EXCEPTION 'Cannot remove homework check or official review history';
            END IF;
        END $review$;
        DROP TABLE platform."NativeHomeworkReviewDecisions";
        DROP TABLE platform."NativeHomeworkAiChecks";
        """);
}
