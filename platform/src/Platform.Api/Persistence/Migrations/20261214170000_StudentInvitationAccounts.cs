using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
namespace TestingHosting.Platform.Persistence.Migrations;

// Expand-only credential tables. As with browser sessions the raw SQL store is
// independent of the EF model; pre-existing codes are never registration links.
[DbContext(typeof(PlatformDbContext))]
[Migration("20261214170000_StudentInvitationAccounts")]
public sealed class StudentInvitationAccounts : Migration
{
    protected override void Up(MigrationBuilder migration) => migration.Sql("""
        CREATE TABLE platform."StudentLogins" (
            "MembershipId" uuid PRIMARY KEY,
            "WorkspaceId" uuid NOT NULL,
            "StudentId" uuid NOT NULL,
            "Login" varchar(64) NOT NULL UNIQUE CHECK ("Login" ~ '^[a-z0-9][a-z0-9._-]{2,63}$'),
            "PasswordHash" text NOT NULL CHECK (length("PasswordHash") > 0),
            "CreatedAt" timestamptz NOT NULL,
            FOREIGN KEY ("WorkspaceId","MembershipId","StudentId")
                REFERENCES platform."WorkspaceStudentMemberships" ("WorkspaceId","Id","StudentId") ON DELETE CASCADE
        );
        CREATE TABLE platform."StudentInvitationLinks" (
            "CodeHash" bytea PRIMARY KEY CHECK (octet_length("CodeHash")=32),
            "WorkspaceId" uuid NOT NULL,
            "IssuerId" uuid NOT NULL,
            "IndividualId" uuid UNIQUE,
            "GroupId" uuid UNIQUE,
            "ProgramId" uuid,
            "EnrollmentId" uuid UNIQUE REFERENCES platform."TeacherGroupEnrollments" ("Id") ON DELETE CASCADE,
            "ExpiresAt" timestamptz,
            CHECK (("EnrollmentId" IS NULL) = ("ExpiresAt" IS NULL)),
            CHECK (("GroupId" IS NULL) = ("ProgramId" IS NULL)),
            CHECK (num_nonnulls("IndividualId","GroupId","EnrollmentId") = 1),
            FOREIGN KEY ("WorkspaceId","ProgramId")
                REFERENCES platform."Programs" ("WorkspaceId","Id") ON DELETE CASCADE,
            FOREIGN KEY ("WorkspaceId","IssuerId")
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE CASCADE,
            FOREIGN KEY ("WorkspaceId","IndividualId")
                REFERENCES platform."TeacherClasses" ("WorkspaceId","Id") ON DELETE CASCADE,
            FOREIGN KEY ("WorkspaceId","GroupId")
                REFERENCES platform."TeacherGroupClasses" ("WorkspaceId","Id") ON DELETE CASCADE
        );
        """);

    protected override void Down(MigrationBuilder migration) => migration.Sql("""
        DO $accounts$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."StudentLogins") THEN
                RAISE EXCEPTION 'Cannot discard registered student accounts';
            END IF;
        END $accounts$;
        DROP TABLE platform."StudentInvitationLinks";
        DROP TABLE platform."StudentLogins";
        """);
}
