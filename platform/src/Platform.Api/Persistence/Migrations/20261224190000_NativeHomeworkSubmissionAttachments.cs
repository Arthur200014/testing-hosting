using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261224190000_NativeHomeworkSubmissionAttachments")]
public sealed class NativeHomeworkSubmissionAttachments : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        ALTER TABLE platform."NativeHomeworkAssignments"
            ADD COLUMN "SubmissionAttachmentId" uuid,
            ADD COLUMN "SubmissionAttachmentSha256" varchar(64),
            ADD CONSTRAINT native_attachment_assignment_identity UNIQUE ("WorkspaceId","Id","MembershipId","StudentId","ProgramId");
        CREATE TABLE platform."NativeHomeworkSubmissionAttachments" (
            workspace_id uuid NOT NULL,
            assignment_id uuid NOT NULL,
            id uuid NOT NULL CHECK (id <> '00000000-0000-0000-0000-000000000000'),
            membership_id uuid NOT NULL,
            student_id uuid NOT NULL,
            program_id uuid NOT NULL,
            file_name varchar(200) NOT NULL,
            content_type varchar(32) NOT NULL CHECK (content_type IN ('application/pdf','image/png','image/jpeg')),
            size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
            sha256 varchar(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
            state varchar(12) NOT NULL CHECK (state IN ('uploading','staged','sealed','removed')),
            created_at timestamptz NOT NULL,
            verified_at timestamptz,
            sealed_submission_id uuid,
            sealed_at timestamptz,
            removed_at timestamptz,
            PRIMARY KEY (workspace_id,assignment_id,id),
            UNIQUE (workspace_id,id),
            UNIQUE (workspace_id,assignment_id,id,sealed_submission_id,sha256),
            FOREIGN KEY (workspace_id,assignment_id,membership_id,student_id,program_id)
                REFERENCES platform."NativeHomeworkAssignments" ("WorkspaceId","Id","MembershipId","StudentId","ProgramId") ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,assignment_id,sealed_submission_id)
                REFERENCES platform."NativeHomeworkAssignments" ("WorkspaceId","Id","SubmissionId")
                ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
            CHECK ((state='sealed')=(sealed_submission_id IS NOT NULL)),
            CHECK ((state='sealed')=(sealed_at IS NOT NULL)),
            CHECK ((state='removed')=(removed_at IS NOT NULL)),
            CHECK (state NOT IN ('sealed','staged') OR verified_at IS NOT NULL),
            CHECK (state<>'uploading' OR verified_at IS NULL)
        );
        CREATE UNIQUE INDEX native_homework_one_active_attachment
            ON platform."NativeHomeworkSubmissionAttachments" (workspace_id,assignment_id) WHERE state <> 'removed';
        ALTER TABLE platform."NativeHomeworkAssignments"
            ADD CONSTRAINT native_attachment_sealed_identity FOREIGN KEY
                ("WorkspaceId","Id","SubmissionAttachmentId","SubmissionId","SubmissionAttachmentSha256")
                REFERENCES platform."NativeHomeworkSubmissionAttachments" (workspace_id,assignment_id,id,sealed_submission_id,sha256)
                ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
        ALTER TABLE platform."NativeHomeworkAssignments" DROP CONSTRAINT "CK_NativeHomeworkAssignments_DeadlineAnswer";
        ALTER TABLE platform."NativeHomeworkAssignments" ADD CONSTRAINT "CK_NativeHomeworkAssignments_DeadlineAnswer" CHECK (
            "DeadlineAt" > "AssignedAt" AND
            (("Answer" IS NULL AND "SubmittedAt" IS NULL AND "SubmissionId" IS NULL AND "SubmissionAttachmentId" IS NULL AND "SubmissionAttachmentSha256" IS NULL)
            OR ("SubmittedAt" IS NOT NULL AND "SubmissionId" IS NOT NULL AND
                (("Answer" IS NOT NULL AND length("Answer") > 0) OR "SubmissionAttachmentId" IS NOT NULL) AND
                (("SubmissionAttachmentId" IS NULL AND "SubmissionAttachmentSha256" IS NULL) OR
                 ("SubmissionAttachmentId" IS NOT NULL AND "SubmissionAttachmentSha256" IS NOT NULL AND
                  "SubmissionAttachmentSha256" ~ '^[0-9a-f]{64}$'))))
        );
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $attachment$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."NativeHomeworkSubmissionAttachments") THEN
                RAISE EXCEPTION 'Cannot remove stored homework attachment history';
            END IF;
        END $attachment$;
        ALTER TABLE platform."NativeHomeworkAssignments"
            DROP CONSTRAINT "CK_NativeHomeworkAssignments_DeadlineAnswer",
            DROP CONSTRAINT native_attachment_sealed_identity;
        DROP TABLE platform."NativeHomeworkSubmissionAttachments";
        ALTER TABLE platform."NativeHomeworkAssignments"
            DROP CONSTRAINT native_attachment_assignment_identity,
            DROP COLUMN "SubmissionAttachmentId", DROP COLUMN "SubmissionAttachmentSha256";
        ALTER TABLE platform."NativeHomeworkAssignments" ADD CONSTRAINT "CK_NativeHomeworkAssignments_DeadlineAnswer"
            CHECK ("DeadlineAt" > "AssignedAt" AND (("Answer" IS NULL AND "SubmittedAt" IS NULL AND "SubmissionId" IS NULL)
                OR (length("Answer") > 0 AND "SubmittedAt" IS NOT NULL AND "SubmissionId" IS NOT NULL)));
        """);
}
