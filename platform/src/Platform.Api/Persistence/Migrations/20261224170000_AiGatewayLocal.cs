using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace TestingHosting.Platform.Persistence.Migrations;

[DbContext(typeof(PlatformDbContext))]
[Migration("20261224170000_AiGatewayLocal")]
public sealed class AiGatewayLocal : Migration
{
    // Same database, distinct least-data queue schema. The existing material
    // role/policies/table are deliberately not changed or reused. Only the API
    // coordinator accesses these tables; the evaluator child gets no DB secret.
    protected override void Up(MigrationBuilder m) => m.Sql("""
        CREATE SCHEMA tas_background_sa11;
        CREATE TABLE tas_background_sa11.jobs (
            workspace_id uuid NOT NULL REFERENCES platform."Workspaces" ("Id") ON DELETE RESTRICT,
            job_id uuid NOT NULL CHECK (job_id <> '00000000-0000-0000-0000-000000000000'),
            kind text NOT NULL CHECK (kind COLLATE "C" ~ '^[a-z][a-z0-9._-]{0,63}$'),
            idempotency_key text NOT NULL CHECK (idempotency_key COLLATE "C" ~ '^[A-Za-z0-9._:-]{1,128}$'),
            payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object' AND octet_length(payload::text)<=16384),
            state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','succeeded','dead','cancelled')),
            attempts integer NOT NULL DEFAULT 0,
            max_attempts integer NOT NULL CHECK (max_attempts BETWEEN 1 AND 10),
            available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            lease_expires_at timestamptz,
            finished_at timestamptz,
            PRIMARY KEY (workspace_id,job_id),
            UNIQUE (workspace_id,idempotency_key),
            CHECK (attempts BETWEEN 0 AND max_attempts),
            CHECK (state <> 'running' OR attempts > 0),
            CHECK (state <> 'queued' OR attempts < max_attempts),
            CHECK ((state='running') = (lease_expires_at IS NOT NULL)),
            CHECK ((state IN ('succeeded','dead','cancelled')) = (finished_at IS NOT NULL))
        );
        CREATE INDEX ai_jobs_ready ON tas_background_sa11.jobs (workspace_id,available_at,job_id) WHERE state='queued';
        CREATE INDEX ai_jobs_lease ON tas_background_sa11.jobs (workspace_id,lease_expires_at,job_id) WHERE state='running';
        CREATE TABLE tas_background_sa11.daily_budgets (
            workspace_id uuid NOT NULL REFERENCES platform."Workspaces" ("Id") ON DELETE RESTRICT,
            day_utc date NOT NULL,
            accepted_count integer NOT NULL DEFAULT 0 CHECK (accepted_count BETWEEN 0 AND 50),
            reserved_tokens bigint NOT NULL DEFAULT 0 CHECK (reserved_tokens=0),
            reserved_cost_micros bigint NOT NULL DEFAULT 0 CHECK (reserved_cost_micros=0),
            PRIMARY KEY (workspace_id,day_utc)
        );
        CREATE TABLE tas_background_sa11.requests (
            workspace_id uuid NOT NULL,
            id uuid NOT NULL CHECK (id <> '00000000-0000-0000-0000-000000000000'),
            job_id uuid NOT NULL,
            operation_id uuid NOT NULL CHECK (operation_id <> '00000000-0000-0000-0000-000000000000'),
            assignment_id uuid NOT NULL CHECK (assignment_id <> '00000000-0000-0000-0000-000000000000'),
            submission_id uuid NOT NULL CHECK (submission_id <> '00000000-0000-0000-0000-000000000000'),
            rubric_version integer NOT NULL CHECK (rubric_version>0),
            input_sha256 text NOT NULL CHECK (input_sha256 COLLATE "C" ~ '^[0-9a-f]{64}$'),
            rubric_sha256 text NOT NULL CHECK (rubric_sha256 COLLATE "C" ~ '^[0-9a-f]{64}$'),
            prompt_version text NOT NULL CHECK (prompt_version='homework-numeric-evidence-v1'),
            prompt_sha256 text NOT NULL CHECK (prompt_sha256 COLLATE "C" ~ '^[0-9a-f]{64}$'),
            evaluator_version text NOT NULL CHECK (evaluator_version='numeric-v1'),
            provider_alias text NOT NULL CHECK (provider_alias='local-deterministic'),
            model_alias text NOT NULL CHECK (model_alias='numeric-v1'),
            snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object' AND octet_length(snapshot::text)<=8192),
            budget_day date NOT NULL,
            reserved_tokens bigint NOT NULL DEFAULT 0 CHECK (reserved_tokens=0),
            reserved_cost_micros bigint NOT NULL DEFAULT 0 CHECK (reserved_cost_micros=0),
            created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            PRIMARY KEY (workspace_id,id),
            UNIQUE (workspace_id,job_id),
            UNIQUE (workspace_id,operation_id),
            UNIQUE (workspace_id,assignment_id,submission_id),
            UNIQUE (workspace_id,id,job_id),
            UNIQUE (workspace_id,id,assignment_id,submission_id,rubric_version),
            FOREIGN KEY (workspace_id,job_id) REFERENCES tas_background_sa11.jobs (workspace_id,job_id) ON DELETE RESTRICT,
            FOREIGN KEY (workspace_id,budget_day) REFERENCES tas_background_sa11.daily_budgets (workspace_id,day_utc) ON DELETE RESTRICT
        );
        CREATE TABLE tas_background_sa11.results (
            workspace_id uuid NOT NULL,
            request_id uuid NOT NULL,
            job_id uuid NOT NULL,
            attempt_generation integer NOT NULL CHECK (attempt_generation BETWEEN 1 AND 10),
            evidence jsonb NOT NULL CHECK (jsonb_typeof(evidence)='object' AND octet_length(evidence::text)<=8192),
            input_tokens bigint NOT NULL DEFAULT 0 CHECK (input_tokens=0),
            output_tokens bigint NOT NULL DEFAULT 0 CHECK (output_tokens=0),
            cost_micros bigint NOT NULL DEFAULT 0 CHECK (cost_micros=0),
            completed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            PRIMARY KEY (workspace_id,request_id),
            FOREIGN KEY (workspace_id,request_id,job_id) REFERENCES tas_background_sa11.requests (workspace_id,id,job_id) ON DELETE RESTRICT
        );
        """);

    protected override void Down(MigrationBuilder m) => m.Sql("""
        DO $ai$ BEGIN
            IF EXISTS (SELECT 1 FROM tas_background_sa11.jobs) OR EXISTS (SELECT 1 FROM tas_background_sa11.requests) THEN
                RAISE EXCEPTION 'Cannot remove durable local homework checks';
            END IF;
        END $ai$;
        DROP TABLE tas_background_sa11.results;
        DROP TABLE tas_background_sa11.requests;
        DROP TABLE tas_background_sa11.daily_budgets;
        DROP TABLE tas_background_sa11.jobs;
        DROP SCHEMA tas_background_sa11;
        """);
}
