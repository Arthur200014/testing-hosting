using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261227020000_PracticeOdsAttachments")]
public sealed class PracticeOdsAttachments : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        ALTER TABLE platform."PracticeAssets" DROP CONSTRAINT "PracticeAssets_media_type_check";
        ALTER TABLE platform."PracticeAssets" ADD CONSTRAINT "PracticeAssets_media_type_check"
            CHECK(media_type IN ('image/png','image/jpeg','text/plain','application/vnd.oasis.opendocument.spreadsheet'));
        """);
    protected override void Down(MigrationBuilder m) => m.Sql("""
        ALTER TABLE platform."PracticeAssets" DROP CONSTRAINT "PracticeAssets_media_type_check";
        ALTER TABLE platform."PracticeAssets" ADD CONSTRAINT "PracticeAssets_media_type_check"
            CHECK(media_type IN ('image/png','image/jpeg','text/plain'));
        """);
}
