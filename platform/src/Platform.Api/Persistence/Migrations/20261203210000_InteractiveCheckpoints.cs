using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261203210000_InteractiveCheckpoints")]
public sealed class InteractiveCheckpoints : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        CREATE TABLE platform."InteractiveCheckpoints" (
            workspace_id uuid NOT NULL,
            session_id uuid NOT NULL,
            stream varchar(48) NOT NULL,
            revision integer NOT NULL CHECK (revision BETWEEN 1 AND 512),
            frames jsonb NOT NULL CHECK (jsonb_typeof(frames)='array'),
            saturated boolean NOT NULL,
            PRIMARY KEY(workspace_id,session_id,stream),
            FOREIGN KEY(workspace_id,session_id,stream)
                REFERENCES platform."InteractiveStreams" (workspace_id,session_id,stream) ON DELETE CASCADE
        );
        """);
    protected override void Down(MigrationBuilder migrationBuilder) =>
        migrationBuilder.Sql("""DROP TABLE platform."InteractiveCheckpoints";""");
}
