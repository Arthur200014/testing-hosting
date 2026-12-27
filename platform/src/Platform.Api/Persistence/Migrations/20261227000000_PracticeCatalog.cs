using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261227000000_PracticeCatalog")]
public sealed class PracticeCatalog : Migration
{
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE TABLE platform."PracticeBanks" (
            workspace_id uuid NOT NULL REFERENCES platform."Workspaces" ("Id") ON DELETE RESTRICT,
            bank_id text NOT NULL CHECK (char_length(bank_id) BETWEEN 1 AND 120),
            title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 256),
            PRIMARY KEY (workspace_id, bank_id)
        );
        CREATE TABLE platform."PracticeTasks" (
            workspace_id uuid NOT NULL REFERENCES platform."Workspaces" ("Id") ON DELETE RESTRICT,
            id uuid NOT NULL,
            provider text NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 100),
            source_id text NOT NULL CHECK (char_length(source_id) BETWEEN 1 AND 300),
            latest_revision integer NOT NULL CHECK (latest_revision > 0),
            PRIMARY KEY (workspace_id,id),
            UNIQUE(workspace_id,provider,source_id)
        );
        CREATE TABLE platform."PracticeTaskRevisions" (
            workspace_id uuid NOT NULL,
            task_id uuid NOT NULL,
            revision integer NOT NULL CHECK (revision > 0),
            source_url text CHECK (char_length(source_url) <= 2000),
            exam text NOT NULL CHECK (char_length(exam) BETWEEN 1 AND 128),
            subject text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 200),
            number integer NOT NULL CHECK (number BETWEEN 1 AND 1000),
            topic text NOT NULL CHECK (char_length(topic) BETWEEN 1 AND 300),
            subtopic text NOT NULL CHECK (char_length(subtopic) <= 300),
            family_id text CHECK (char_length(family_id) <= 300),
            difficulty text CHECK (char_length(difficulty) <= 100),
            stimulus_id text CHECK (char_length(stimulus_id) <= 300),
            stimulus_position integer CHECK (stimulus_position BETWEEN 1 AND 1000),
            CHECK ((stimulus_id IS NULL) = (stimulus_position IS NULL)),
            statement jsonb NOT NULL CHECK (jsonb_typeof(statement)='array'),
            answer_kind text NOT NULL CHECK (answer_kind IN ('exact','choice','manual')),
            choices jsonb CHECK (choices IS NULL OR jsonb_typeof(choices)='array'),
            content_digest text NOT NULL CHECK (content_digest ~ '^[0-9a-f]{64}$'),
            PRIMARY KEY (workspace_id,task_id,revision),
            FOREIGN KEY(workspace_id,task_id) REFERENCES platform."PracticeTasks"(workspace_id,id) ON DELETE RESTRICT
        );
        ALTER TABLE platform."PracticeTasks" ADD CONSTRAINT practice_task_latest_fk 
            FOREIGN KEY(workspace_id,id,latest_revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision)
            ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;
        CREATE INDEX practice_tasks_filter ON platform."PracticeTaskRevisions"(workspace_id,exam,subject,number,topic,subtopic,task_id,revision);
        CREATE TABLE platform."PracticeTaskClassifications" (
            workspace_id uuid NOT NULL,
            task_id uuid NOT NULL,
            revision integer NOT NULL,
            exam text NOT NULL CHECK(char_length(exam) BETWEEN 1 AND 128),
            subject text NOT NULL CHECK(char_length(subject) BETWEEN 1 AND 200),
            number integer NOT NULL CHECK(number BETWEEN 1 AND 1000),
            topic text NOT NULL CHECK(char_length(topic) BETWEEN 1 AND 300),
            subtopic text NOT NULL CHECK(char_length(subtopic)<=300),
            PRIMARY KEY(workspace_id,task_id,revision,exam,subject,number,topic,subtopic),
            FOREIGN KEY(workspace_id,task_id,revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT
        );
        CREATE INDEX practice_classifications_filter ON platform."PracticeTaskClassifications"(workspace_id,exam,subject,number,topic,subtopic,task_id,revision);
        CREATE TABLE platform."PracticeTaskAnswers" (
            workspace_id uuid NOT NULL,
            task_id uuid NOT NULL,
            revision integer NOT NULL,
            answer jsonb NOT NULL CHECK(jsonb_typeof(answer)='object'),
            solutions jsonb NOT NULL CHECK(jsonb_typeof(solutions)='array'),
            PRIMARY KEY(workspace_id,task_id,revision),
            FOREIGN KEY(workspace_id,task_id,revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT
        );
        CREATE TABLE platform."PracticeTaskBanks" (
            workspace_id uuid NOT NULL,
            task_id uuid NOT NULL,
            revision integer NOT NULL,
            bank_id text NOT NULL,
            source_ref text NOT NULL CHECK(char_length(source_ref)<=2048),
            year integer CHECK(year BETWEEN 1900 AND 2200),
            source_year integer GENERATED ALWAYS AS (coalesce(year,0)) STORED,
            PRIMARY KEY(workspace_id,task_id,revision,bank_id,source_ref,source_year),
            FOREIGN KEY(workspace_id,task_id,revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT,
            FOREIGN KEY(workspace_id,bank_id) REFERENCES platform."PracticeBanks"(workspace_id,bank_id) ON DELETE RESTRICT
        );
        CREATE INDEX practice_banks_filter ON platform."PracticeTaskBanks"(workspace_id, bank_id,task_id,revision);
        CREATE TABLE platform."PracticeAssets" (
            workspace_id uuid NOT NULL REFERENCES platform."Workspaces" ("Id") ON DELETE RESTRICT,
            id text NOT NULL CHECK(id ~ '^[0-9a-f]{64}$'),
            sha256 text NOT NULL CHECK(sha256=id),
            media_type text NOT NULL CHECK(media_type IN ('image/png','image/jpeg')),
            size_bytes integer NOT NULL CHECK(size_bytes BETWEEN 1 AND 5242880),
            PRIMARY KEY(workspace_id,id)
        );
        CREATE TABLE platform."PracticeTaskAssets" (
            workspace_id uuid NOT NULL,
            task_id uuid NOT NULL,
            revision integer NOT NULL,
            asset_id text NOT NULL,
            PRIMARY KEY(workspace_id,task_id,revision,asset_id),
            FOREIGN KEY(workspace_id,task_id,revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT,
            FOREIGN KEY(workspace_id,asset_id) REFERENCES platform."PracticeAssets"(workspace_id,id) ON DELETE RESTRICT
        );
        CREATE TABLE platform."PracticeVariants" (
            workspace_id uuid NOT NULL REFERENCES platform."Workspaces" ("Id") ON DELETE RESTRICT,
            id uuid NOT NULL,
            provider text,
            source_id text,
            source_url text CHECK(char_length(source_url)<=2000),
            collection_id text CHECK(char_length(collection_id)<=300),
            collection_title text CHECK(char_length(collection_title)<=256),
            owner_role text CHECK(owner_role IN ('teacher','student')),
            owner_membership_id uuid,
            title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 256),
            exam text NOT NULL CHECK(char_length(exam) BETWEEN 1 AND 128),
            subject text NOT NULL CHECK(char_length(subject) BETWEEN 1 AND 200),
            bank_id text,
            year integer CHECK(year BETWEEN 1900 AND 2200),
            difficulty text CHECK(char_length(difficulty)<=100),
            minutes integer CHECK(minutes BETWEEN 1 AND 1440),
            request_digest text NOT NULL CHECK(request_digest ~ '^[0-9a-f]{64}$'),
            created_at timestamptz NOT NULL,
            CHECK ((owner_role IS NULL AND owner_membership_id IS NULL AND provider IS NOT NULL AND source_id IS NOT NULL) OR
                (owner_role IS NOT NULL AND owner_membership_id IS NOT NULL AND provider IS NULL AND source_id IS NULL)),
            PRIMARY KEY(workspace_id,id),
            UNIQUE(workspace_id,provider,source_id),
            FOREIGN KEY(workspace_id,bank_id) REFERENCES platform."PracticeBanks"(workspace_id,bank_id) ON DELETE RESTRICT
        );
        CREATE INDEX practice_variants_owner_filter ON platform."PracticeVariants"(workspace_id, owner_role, owner_membership_id, exam, subject, created_at DESC);
        CREATE TABLE platform."PracticeVariantTasks" (
            workspace_id uuid NOT NULL,
            variant_id uuid NOT NULL,
            position integer NOT NULL CHECK(position BETWEEN 1 AND 500),
            task_id uuid NOT NULL,
            revision integer NOT NULL,
            PRIMARY KEY(workspace_id,variant_id,position),
            FOREIGN KEY(workspace_id,variant_id) REFERENCES platform."PracticeVariants"(workspace_id,id) ON DELETE RESTRICT,
            FOREIGN KEY(workspace_id,task_id,revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT
        );
        CREATE TABLE platform."PracticeSkills" (
            workspace_id uuid NOT NULL REFERENCES platform."Workspaces" ("Id") ON DELETE RESTRICT,
            id uuid NOT NULL,
            provider text NOT NULL,
            source_id text NOT NULL,
            title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 256),
            exam text NOT NULL CHECK(char_length(exam) BETWEEN 1 AND 128),
            subject text NOT NULL CHECK(char_length(subject) BETWEEN 1 AND 200),
            source_url text CHECK(char_length(source_url)<=2000),
            trainer_ref text CHECK(char_length(trainer_ref)<=1024),
            category text NOT NULL CHECK(char_length(category) BETWEEN 1 AND 200),
            theory jsonb NOT NULL CHECK(jsonb_typeof(theory)='array'),
            content_digest text NOT NULL CHECK(content_digest ~ '^[0-9a-f]{64}$'),
            PRIMARY KEY(workspace_id,id),
            UNIQUE(workspace_id,provider,source_id)
        );
        CREATE INDEX practice_skills_filter ON platform."PracticeSkills"(workspace_id,exam,subject,category);
        CREATE TABLE platform."PracticeSkillTasks" (
            workspace_id uuid NOT NULL,
            skill_id uuid NOT NULL,
            position integer NOT NULL CHECK(position BETWEEN 1 AND 500),
            task_id uuid NOT NULL,
            revision integer NOT NULL,
            PRIMARY KEY(workspace_id,skill_id,position),
            FOREIGN KEY(workspace_id,skill_id) REFERENCES platform."PracticeSkills"(workspace_id,id) ON DELETE RESTRICT,
            FOREIGN KEY(workspace_id,task_id,revision) REFERENCES platform."PracticeTaskRevisions"(workspace_id,task_id,revision) ON DELETE RESTRICT
        );
        CREATE TABLE platform."PracticeSkillAssets" (
            workspace_id uuid NOT NULL,
            skill_id uuid NOT NULL,
            asset_id text NOT NULL,
            PRIMARY KEY(workspace_id,skill_id,asset_id),
            FOREIGN KEY(workspace_id,skill_id) REFERENCES platform."PracticeSkills"(workspace_id,id) ON DELETE RESTRICT,
            FOREIGN KEY(workspace_id,asset_id) REFERENCES platform."PracticeAssets"(workspace_id,id) ON DELETE RESTRICT
        );
        CREATE TABLE platform."PracticeImportReceipts" (
            workspace_id uuid NOT NULL REFERENCES platform."Workspaces" ("Id") ON DELETE RESTRICT,
            provider text NOT NULL,
            snapshot_id text NOT NULL,
            manifest_digest text NOT NULL CHECK(manifest_digest ~ '^[0-9a-f]{64}$'),
            committed_at timestamptz NOT NULL,
            PRIMARY KEY(workspace_id,provider,snapshot_id)
        );
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM platform."PracticeTasks") OR EXISTS (SELECT 1 FROM platform."PracticeVariants") OR
               EXISTS (SELECT 1 FROM platform."PracticeSkills") OR EXISTS (SELECT 1 FROM platform."PracticeAssets") THEN
                RAISE EXCEPTION 'Cannot remove populated practice catalog';
            END IF;
        END $$;
        DROP TABLE platform."PracticeImportReceipts";
        DROP TABLE platform."PracticeSkillAssets";
        DROP TABLE platform."PracticeSkillTasks";
        DROP TABLE platform."PracticeSkills";
        DROP TABLE platform."PracticeVariantTasks";
        DROP TABLE platform."PracticeVariants";
        DROP TABLE platform."PracticeTaskAssets";
        DROP TABLE platform."PracticeAssets";
        DROP TABLE platform."PracticeTaskBanks";
        DROP TABLE platform."PracticeTaskAnswers";
        DROP TABLE platform."PracticeTaskClassifications";
        ALTER TABLE platform."PracticeTasks" DROP CONSTRAINT practice_task_latest_fk;
        DROP TABLE platform."PracticeTaskRevisions";
        DROP TABLE platform."PracticeTasks";
        DROP TABLE platform."PracticeBanks";
        """);
}
