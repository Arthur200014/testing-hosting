using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261204190000_IndependentBoardScopedShares")]
public sealed class IndependentBoardScopedShares : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."IndependentBoardScopedShares" (
            workspace_id uuid NOT NULL,
            board_id uuid NOT NULL,
            membership_id uuid NOT NULL,
            board_grant_id uuid NOT NULL,
            assignment_id uuid NOT NULL,
            PRIMARY KEY (board_id,membership_id),
            FOREIGN KEY (board_id,membership_id)
                REFERENCES platform."IndependentBoardGrants" ("BoardId","MembershipId") ON DELETE CASCADE,
            FOREIGN KEY (workspace_id,assignment_id)
                REFERENCES platform."TeacherClassAssignments" (workspace_id,id) ON DELETE RESTRICT
        );
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM platform."IndependentBoardScopedShares") THEN
            RAISE EXCEPTION 'Cannot discard scoped board sharing history';
          END IF;
        END $$;
        DROP TABLE platform."IndependentBoardScopedShares";
        """);
}
