-- Explicit SA-08 test provisioning only. Not a startup migration.
BEGIN;
CREATE SCHEMA tas_video_sa08;

CREATE TABLE tas_video_sa08.call_sessions (
    workspace_id uuid NOT NULL,
    session_id uuid NOT NULL,
    class_kind integer NOT NULL CHECK (class_kind IN (1, 2)),
    class_id uuid NOT NULL CHECK (class_id <> '00000000-0000-0000-0000-000000000000'),
    lesson_id uuid NOT NULL CHECK (lesson_id <> '00000000-0000-0000-0000-000000000000'),
    idempotency_key varchar(128) NOT NULL CHECK (length(btrim(idempotency_key)) > 0),
    provider_key text NOT NULL CHECK (length(btrim(provider_key)) > 0),
    room_id text NOT NULL,
    generation integer NOT NULL CHECK (generation >= 1),
    state integer NOT NULL CHECK (state BETWEEN 1 AND 6),
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    ended_at timestamptz,
    PRIMARY KEY (workspace_id, session_id),
    UNIQUE (workspace_id, idempotency_key),
    CHECK ((state = 4) = (ended_at IS NOT NULL)),
    CHECK (state IN (1, 5) OR length(btrim(room_id)) > 0)
);

CREATE TABLE tas_video_sa08.call_participants (
    workspace_id uuid NOT NULL,
    session_id uuid NOT NULL,
    member_id uuid NOT NULL,
    generation integer NOT NULL CHECK (generation >= 1),
    role integer NOT NULL CHECK (role IN (1, 2)),
    provider_identity text NOT NULL CHECK (length(btrim(provider_identity)) > 0),
    joined_at timestamptz NOT NULL,
    credential_expires_at timestamptz NOT NULL,
    removed_at timestamptz,
    PRIMARY KEY (workspace_id, session_id, member_id, generation),
    FOREIGN KEY (workspace_id, session_id) REFERENCES tas_video_sa08.call_sessions
);

-- A revoke applies to the whole call, even if a provider room is replaced,
-- and is recordable before a pending first join commits.
CREATE TABLE tas_video_sa08.call_revocations (
    workspace_id uuid NOT NULL,
    session_id uuid NOT NULL,
    member_id uuid NOT NULL,
    removed_at timestamptz NOT NULL,
    PRIMARY KEY (workspace_id, session_id, member_id),
    FOREIGN KEY (workspace_id, session_id) REFERENCES tas_video_sa08.call_sessions
);
COMMIT;
