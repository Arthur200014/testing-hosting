using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261226000000_ScheduleRuleDateBounds")]
public sealed class ScheduleRuleDateBounds : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        ALTER TABLE platform."TeacherScheduleRules"
            ADD COLUMN "StartsOn" date,
            ADD COLUMN "EndsOn" date,
            ADD CONSTRAINT "CK_ScheduleRules_DateBounds" CHECK (
                ("StartsOn" IS NULL AND "EndsOn" IS NULL) OR
                ("StartsOn" IS NOT NULL AND "EndsOn" IS NOT NULL AND "StartsOn" <= "EndsOn"));
        """);
    protected override void Down(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        ALTER TABLE platform."TeacherScheduleRules"
            DROP CONSTRAINT "CK_ScheduleRules_DateBounds",
            DROP COLUMN "StartsOn",
            DROP COLUMN "EndsOn";
        """);
}
