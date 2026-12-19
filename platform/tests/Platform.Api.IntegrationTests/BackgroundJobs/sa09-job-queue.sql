-- Isolated SA-09 fixture. Not an EF migration or an operator command.
CREATE SCHEMA tas_background_sa09;

CREATE TABLE tas_background_sa09.jobs (
    workspace_id uuid NOT NULL CHECK (workspace_id <> '00000000-0000-0000-0000-000000000000'),
    job_id uuid NOT NULL CHECK (job_id <> '00000000-0000-0000-0000-000000000000'),
    kind text NOT NULL CHECK (kind COLLATE "C" ~ '^[a-z][a-z0-9._-]{0,63}$'),
    idempotency_key text NOT NULL CHECK (idempotency_key COLLATE "C" ~ '^[A-Za-z0-9._:-]{1,128}$'),
    payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
    state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'running', 'succeeded', 'dead', 'cancelled')),
    attempts integer NOT NULL DEFAULT 0,
    max_attempts integer NOT NULL CHECK (max_attempts BETWEEN 1 AND 10),
    available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    lease_expires_at timestamptz,
    finished_at timestamptz,
    PRIMARY KEY (workspace_id, job_id),
    UNIQUE (workspace_id, idempotency_key),
    CHECK (attempts BETWEEN 0 AND max_attempts),
    CHECK (state <> 'running' OR attempts > 0),
    CHECK (state <> 'queued' OR attempts < max_attempts),
    CHECK ((state = 'running') = (lease_expires_at IS NOT NULL)),
    CHECK ((state IN ('succeeded', 'dead', 'cancelled')) = (finished_at IS NOT NULL))
);
CREATE INDEX background_jobs_ready ON tas_background_sa09.jobs (workspace_id, available_at, job_id)
    WHERE state = 'queued';
CREATE INDEX background_jobs_lease ON tas_background_sa09.jobs (workspace_id, lease_expires_at, job_id)
    WHERE state = 'running';
