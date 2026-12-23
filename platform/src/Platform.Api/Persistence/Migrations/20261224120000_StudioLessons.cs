using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261224120000_StudioLessons")]
public sealed class StudioLessons : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."StudioLessons" (
            workspace_id uuid NOT NULL,
            id uuid NOT NULL,
            creator_membership_id uuid NOT NULL,
            title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 140),
            draft_revision integer NOT NULL CHECK (draft_revision > 0),
            draft_document jsonb NOT NULL CHECK (jsonb_typeof(draft_document) = 'object'),
            latest_version integer CHECK (latest_version BETWEEN 1 AND 40),
            updated_at timestamptz NOT NULL,
            PRIMARY KEY (workspace_id, id),
            FOREIGN KEY (workspace_id, creator_membership_id)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId", "Id") ON DELETE RESTRICT
        );
        CREATE INDEX studio_lessons_member_updated
            ON platform."StudioLessons" (workspace_id, creator_membership_id, updated_at DESC);

        CREATE TABLE platform."StudioLessonVersions" (
            workspace_id uuid NOT NULL,
            lesson_id uuid NOT NULL,
            version integer NOT NULL CHECK (version BETWEEN 1 AND 40),
            source_draft_revision integer NOT NULL CHECK (source_draft_revision > 0),
            document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
            publisher_membership_id uuid NOT NULL,
            published_at timestamptz NOT NULL,
            PRIMARY KEY (workspace_id, lesson_id, version),
            UNIQUE (workspace_id, lesson_id, source_draft_revision),
            FOREIGN KEY (workspace_id, lesson_id)
                REFERENCES platform."StudioLessons" (workspace_id, id) ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id, publisher_membership_id)
                REFERENCES platform."WorkspaceMemberships" ("WorkspaceId", "Id") ON DELETE RESTRICT
        );
        ALTER TABLE platform."StudioLessons" ADD CONSTRAINT studio_lessons_latest_version_fk
            FOREIGN KEY (workspace_id, id, latest_version)
            REFERENCES platform."StudioLessonVersions" (workspace_id, lesson_id, version) ON DELETE RESTRICT;
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $studio$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."StudioLessons") THEN
                RAISE EXCEPTION 'Cannot remove saved Studio lessons';
            END IF;
        END $studio$;
        ALTER TABLE platform."StudioLessons" DROP CONSTRAINT studio_lessons_latest_version_fk;
        DROP TABLE platform."StudioLessonVersions";
        DROP TABLE platform."StudioLessons";
        """);
}
