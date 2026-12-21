using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261221120000_PrimaryTeacherMaterialObjects")]
public sealed class PrimaryTeacherMaterialObjects : Migration
{
    protected override void Up(MigrationBuilder m) =>
        m.AddColumn<string>("PrimaryObjectKey", "TeacherFileAssets", schema:"platform",
            type:"character varying(96)", maxLength:96, nullable:true);

    protected override void Down(MigrationBuilder m)
    {
        m.Sql("""
            DO $native$ BEGIN
              IF EXISTS (SELECT 1 FROM platform."TeacherFileAssets" WHERE "PrimaryObjectKey" IS NOT NULL) THEN
                RAISE EXCEPTION 'Cannot remove references to primary material objects';
              END IF;
            END $native$;
            """);
        m.DropColumn("PrimaryObjectKey", "TeacherFileAssets", "platform");
    }
}
