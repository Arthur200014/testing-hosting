using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261225010000_IndividualClassInviteFirst")]
public sealed class IndividualClassInviteFirst : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        ALTER TABLE platform."TeacherClasses"
            ALTER COLUMN "StudentMembershipId" DROP NOT NULL,
            ALTER COLUMN "StudentId" DROP NOT NULL,
            ADD CONSTRAINT "CK_TeacherClasses_StudentPair"
                CHECK (("StudentMembershipId" IS NULL) = ("StudentId" IS NULL));
        -- The original inline check was given a PostgreSQL-generated name.
        -- Identify that exact program-kind check without relying on ordinals.
        DO $migration$
        DECLARE prior_name name;
        BEGIN
            SELECT conname INTO STRICT prior_name FROM pg_constraint
            WHERE conrelid='platform."StudentInvitationLinks"'::regclass AND contype='c'
                AND pg_get_constraintdef(oid) LIKE '%"GroupId" IS NULL%"ProgramId" IS NULL%';
            EXECUTE format('ALTER TABLE platform."StudentInvitationLinks" DROP CONSTRAINT %I', prior_name);
        END $migration$;
        ALTER TABLE platform."StudentInvitationLinks"
            ADD CONSTRAINT "CK_StudentInvitationLinks_ProgramKind" CHECK (
                ("GroupId" IS NULL OR "ProgramId" IS NOT NULL) AND
                ("EnrollmentId" IS NULL OR "ProgramId" IS NULL));
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        -- Fail without loss if unclaimed classes still exist. Archived classes
        -- and their links are not deleted or assigned placeholder learners.
        DO $migration$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."TeacherClasses" WHERE "StudentMembershipId" IS NULL)
                OR EXISTS (SELECT 1 FROM platform."StudentInvitationLinks" WHERE "IndividualId" IS NOT NULL AND "ProgramId" IS NOT NULL) THEN
                RAISE EXCEPTION 'Cannot revert while invite-first individual classes or links exist';
            END IF;
        END $migration$;
        ALTER TABLE platform."StudentInvitationLinks"
            DROP CONSTRAINT "CK_StudentInvitationLinks_ProgramKind",
            ADD CONSTRAINT "CK_StudentInvitationLinks_ProgramKindLegacy" CHECK (("GroupId" IS NULL) = ("ProgramId" IS NULL));
        ALTER TABLE platform."TeacherClasses"
            DROP CONSTRAINT "CK_TeacherClasses_StudentPair",
            ALTER COLUMN "StudentMembershipId" SET NOT NULL,
            ALTER COLUMN "StudentId" SET NOT NULL;
        """);
}
