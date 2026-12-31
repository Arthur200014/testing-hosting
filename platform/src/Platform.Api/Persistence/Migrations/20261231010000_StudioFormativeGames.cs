using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261231010000_StudioFormativeGames")]
public sealed class StudioFormativeGames : Migration
{
    // Raw SQL storage follows StudioPersonalDelivery. No official attempt or
    // grade migration; assignments retain their immutable published version.
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."StudioFormativeGames" (
            workspace_id uuid NOT NULL,
            assignment_id uuid NOT NULL,
            recipient_membership_id uuid NOT NULL,
            recipient_student_id uuid NOT NULL,
            studio_lesson_id uuid NOT NULL,
            published_version integer NOT NULL CHECK (published_version > 0),
            block_id text NOT NULL CHECK (block_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$'),
            revision integer NOT NULL CHECK (revision BETWEEN 1 AND 80),
            commands jsonb NOT NULL CHECK (jsonb_typeof(commands) = 'array'
                AND jsonb_array_length(commands) = revision AND octet_length(commands::text) <= 32768),
            created_at timestamptz NOT NULL,
            updated_at timestamptz NOT NULL CHECK (updated_at >= created_at),
            PRIMARY KEY (workspace_id, assignment_id, block_id),
            FOREIGN KEY (workspace_id, assignment_id, recipient_membership_id, recipient_student_id, studio_lesson_id, published_version)
                REFERENCES platform."StudioAssignments" (workspace_id, id, recipient_membership_id, recipient_student_id, studio_lesson_id, published_version)
                ON DELETE RESTRICT
        );
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        LOCK TABLE platform."StudioFormativeGames" IN ACCESS EXCLUSIVE MODE;
        DO $studio$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."StudioFormativeGames") THEN
                RAISE EXCEPTION 'Cannot remove saved formative game progress';
            END IF;
        END $studio$;
        DROP TABLE platform."StudioFormativeGames";
        """);
}
