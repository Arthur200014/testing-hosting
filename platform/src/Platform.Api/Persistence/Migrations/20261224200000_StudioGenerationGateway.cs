using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261224200000_StudioGenerationGateway")]
public sealed class StudioGenerationGateway : Migration
{
    // Same durable job/fence/budget as numeric homework; distinct, real Studio
    // input/output identities. No fabricated homework assignment or new role.
    protected override void Up(MigrationBuilder m) => m.Sql("""
        ALTER TABLE tas_background_sa11.daily_budgets ADD COLUMN generation_count integer NOT NULL DEFAULT 0
            CHECK (generation_count BETWEEN 0 AND 10 AND generation_count<=accepted_count);
        CREATE TABLE tas_background_sa11.studio_requests (
            workspace_id uuid NOT NULL,
            id uuid NOT NULL CHECK (id<>'00000000-0000-0000-0000-000000000000'),
            job_id uuid NOT NULL,
            operation_id uuid NOT NULL CHECK (operation_id<>'00000000-0000-0000-0000-000000000000'),
            author_membership_id uuid NOT NULL,
            author_teacher_user_id uuid NOT NULL,
            input_sha256 text NOT NULL CHECK (input_sha256 COLLATE "C" ~ '^[0-9a-f]{64}$'),
            prompt_version text NOT NULL CHECK (char_length(prompt_version) BETWEEN 1 AND 64),
            prompt_sha256 text NOT NULL CHECK (prompt_sha256 COLLATE "C" ~ '^[0-9a-f]{64}$'),
            generator_version text NOT NULL CHECK (char_length(generator_version) BETWEEN 1 AND 64),
            provider_alias text NOT NULL CHECK (provider_alias='local-deterministic'),
            model_alias text NOT NULL CHECK (char_length(model_alias) BETWEEN 1 AND 64),
            schema_version integer NOT NULL CHECK (schema_version=1),
            schema_sha256 text NOT NULL CHECK (schema_sha256 COLLATE "C" ~ '^[0-9a-f]{64}$'),
            snapshot text NOT NULL CHECK (octet_length(snapshot)<=4096 AND jsonb_typeof(snapshot::jsonb)='object'),
            budget_day date NOT NULL,
            reserved_tokens bigint NOT NULL DEFAULT 0 CHECK (reserved_tokens=0),
            reserved_cost_micros bigint NOT NULL DEFAULT 0 CHECK (reserved_cost_micros=0),
            created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            PRIMARY KEY (workspace_id,id),
            UNIQUE (workspace_id,job_id),
            UNIQUE (workspace_id,operation_id),
            UNIQUE (workspace_id,id,job_id),
            FOREIGN KEY (workspace_id,job_id) REFERENCES tas_background_sa11.jobs (workspace_id,job_id) ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,budget_day) REFERENCES tas_background_sa11.daily_budgets (workspace_id,day_utc) ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,author_membership_id) REFERENCES platform."WorkspaceMemberships" ("WorkspaceId","Id") ON DELETE RESTRICT,
            FOREIGN KEY (author_teacher_user_id) REFERENCES platform."TeacherUsers" ("Id") ON DELETE RESTRICT
        );
        CREATE INDEX studio_generation_author ON tas_background_sa11.studio_requests(workspace_id,author_membership_id,created_at DESC,id);
        CREATE INDEX studio_generation_workspace ON tas_background_sa11.studio_requests(workspace_id,created_at DESC,id);
        CREATE TABLE tas_background_sa11.studio_results (
            workspace_id uuid NOT NULL,
            request_id uuid NOT NULL,
            job_id uuid NOT NULL,
            attempt_generation integer NOT NULL CHECK (attempt_generation BETWEEN 1 AND 3),
            document text NOT NULL CHECK (octet_length(document)<=65536 AND jsonb_typeof(document::jsonb)='object'),
            output_sha256 text NOT NULL CHECK (output_sha256 COLLATE "C" ~ '^[0-9a-f]{64}$'),
            input_tokens bigint NOT NULL DEFAULT 0 CHECK (input_tokens=0),
            output_tokens bigint NOT NULL DEFAULT 0 CHECK (output_tokens=0),
            cost_micros bigint NOT NULL DEFAULT 0 CHECK (cost_micros=0),
            completed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            PRIMARY KEY (workspace_id,request_id),
            UNIQUE (workspace_id,request_id,output_sha256),
            FOREIGN KEY (workspace_id,request_id,job_id) REFERENCES tas_background_sa11.studio_requests (workspace_id,id,job_id) ON DELETE RESTRICT
        );
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $generation$ BEGIN
            IF EXISTS (SELECT 1 FROM tas_background_sa11.studio_requests) OR
               EXISTS (SELECT 1 FROM tas_background_sa11.jobs WHERE kind='sa12.studio.generate.v1') THEN
                RAISE EXCEPTION 'Cannot remove durable Studio generation history';
            END IF;
        END $generation$;
        DROP TABLE tas_background_sa11.studio_results;
        DROP TABLE tas_background_sa11.studio_requests;
        ALTER TABLE tas_background_sa11.daily_budgets DROP COLUMN generation_count;
        """);
}
