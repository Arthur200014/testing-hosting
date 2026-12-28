using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261228010000_NativeHomeworkTemplateVersions")]
public sealed class NativeHomeworkTemplateVersions : Migration
{
    // One new nullable column. Old task identities and existing assignment
    // references are unchanged; every edit inserts a new immutable task.
    protected override void Up(MigrationBuilder m) => m.Sql("""
        ALTER TABLE platform."NativeHomeworkTasks" ADD COLUMN "SupersedesTaskId" uuid;
        ALTER TABLE platform."NativeHomeworkTasks"
            ADD CONSTRAINT "FK_NativeHomeworkTasks_Supersedes"
            FOREIGN KEY("WorkspaceId","SupersedesTaskId","ProgramId")
            REFERENCES platform."NativeHomeworkTasks"("WorkspaceId","Id","ProgramId") ON DELETE RESTRICT;
        ALTER TABLE platform."NativeHomeworkTasks" ADD CONSTRAINT "CK_NativeHomeworkTasks_Supersedes"
            CHECK ("SupersedesTaskId" IS NULL OR ("SupersedesTaskId"<>"Id" AND "StructuredSpec" IS NOT NULL));
        CREATE UNIQUE INDEX "IX_NativeHomeworkTasks_Supersession"
            ON platform."NativeHomeworkTasks"("WorkspaceId","SupersedesTaskId","ProgramId")
            WHERE "SupersedesTaskId" IS NOT NULL;
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."NativeHomeworkTasks" WHERE "SupersedesTaskId" IS NOT NULL) THEN
                RAISE EXCEPTION 'Cannot remove populated template version history';
            END IF;
        END $$;
        DROP INDEX platform."IX_NativeHomeworkTasks_Supersession";
        ALTER TABLE platform."NativeHomeworkTasks" DROP CONSTRAINT "CK_NativeHomeworkTasks_Supersedes";
        ALTER TABLE platform."NativeHomeworkTasks" DROP CONSTRAINT "FK_NativeHomeworkTasks_Supersedes";
        ALTER TABLE platform."NativeHomeworkTasks" DROP COLUMN "SupersedesTaskId";
        """);
}
