using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20270102173000_TelegramCabinetRevision")]
public sealed class TelegramCabinetRevision:Migration
{
    protected override void Up(MigrationBuilder m)=>m.Sql("""
      CREATE TABLE platform."TelegramCabinetRevision" (
        role text NOT NULL CHECK(role IN('teacher','student')),
        workspace_id uuid NOT NULL REFERENCES platform."Workspaces"("Id") ON DELETE CASCADE,
        membership_id uuid NOT NULL,
        teacher_membership_id uuid REFERENCES platform."WorkspaceMemberships"("Id") ON DELETE CASCADE,
        student_membership_id uuid REFERENCES platform."WorkspaceStudentMemberships"("Id") ON DELETE CASCADE,
        revision bigint NOT NULL CHECK(revision>0),
        PRIMARY KEY(role,workspace_id,membership_id),
        CHECK((role='teacher' AND teacher_membership_id=membership_id AND teacher_membership_id IS NOT NULL AND student_membership_id IS NULL)
           OR (role='student' AND student_membership_id=membership_id AND student_membership_id IS NOT NULL AND teacher_membership_id IS NULL))
      );
      """);
    protected override void Down(MigrationBuilder m)=>m.Sql("DROP TABLE platform.\"TelegramCabinetRevision\";");
}
