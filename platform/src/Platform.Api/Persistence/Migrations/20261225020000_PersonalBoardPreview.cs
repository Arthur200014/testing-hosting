using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261225020000_PersonalBoardPreview")]
public sealed class PersonalBoardPreview : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        ALTER TABLE platform."IndependentBoards"
            ADD COLUMN "SceneUpdatedAt" timestamptz,
            ADD COLUMN "SceneRevision" integer NOT NULL DEFAULT 0,
            ADD COLUMN "PreviewRevision" integer,
            ADD COLUMN "PreviewImage" bytea,
            ADD CONSTRAINT "CK_IndependentBoards_Preview" CHECK (
                "SceneRevision" BETWEEN 0 AND 10000 AND
                (("PreviewRevision" IS NULL AND "PreviewImage" IS NULL)
                 OR ("PreviewRevision" IS NOT NULL AND "PreviewRevision" BETWEEN 1 AND 10000 AND "PreviewImage" IS NOT NULL
                     AND octet_length("PreviewImage") BETWEEN 40 AND 49180
                     AND "IndividualClassId" IS NULL AND "GroupClassId" IS NULL AND "LessonId" IS NULL))
            );
        """);

    protected override void Down(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        ALTER TABLE platform."IndependentBoards"
            DROP CONSTRAINT "CK_IndependentBoards_Preview",
            DROP COLUMN "PreviewImage",
            DROP COLUMN "PreviewRevision",
            DROP COLUMN "SceneRevision",
            DROP COLUMN "SceneUpdatedAt";
        """);
}
