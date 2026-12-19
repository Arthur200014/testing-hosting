-- Private test stand operator transaction body, never applied at startup.
-- Run only inside its transaction after guarded, bound set_config(..., true)
-- of tas.sa08_board_database, tas.sa08_board_runtime, tas.sa08_board_workspace.
-- Use only through StagingBoardStoreOperator; do not execute manually.
SET LOCAL search_path = pg_catalog;
SET LOCAL row_security = off;
SET LOCAL lock_timeout = '2s';

DO $guard$
DECLARE
    expected_db text := current_setting('tas.sa08_board_database', true);
    runtime_name text := current_setting('tas.sa08_board_runtime', true);
    workspace_setting text := current_setting('tas.sa08_board_workspace', true);
    workspace_id uuid;
BEGIN
    IF expected_db IS NULL OR length(expected_db) = 0 OR current_database() <> expected_db
        OR current_database() IN ('postgres','template0','template1','tas_video_pilot')
        OR runtime_name IS NULL OR length(runtime_name) = 0 OR current_user = runtime_name
        OR runtime_name = 'tas_video_runtime' OR workspace_setting IS NULL OR length(workspace_setting) = 0
        OR current_user <> session_user
        OR NOT EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl)
        OR EXISTS (SELECT 1 FROM pg_namespace WHERE nspname IN ('tas_board_video_sa08','tas_board_pilot','tas_board_rt02_test','tas_video_sa08'))
    THEN
        RAISE EXCEPTION 'SA08_BOARD_WRONG_DATABASE_OR_OWNER' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_roles r
        JOIN pg_database d ON d.datname=current_database()
        WHERE r.rolname=runtime_name AND r.oid<>d.datdba AND NOT pg_has_role(r.oid,d.datdba,'MEMBER') AND r.rolcanlogin AND NOT (
            r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls
        ) AND NOT pg_has_role(r.oid,(SELECT oid FROM pg_roles WHERE rolname=current_user),'MEMBER')
        AND NOT EXISTS (SELECT 1 FROM pg_roles es WHERE es.rolname='pg_write_all_data' AND pg_has_role(r.oid,es.oid,'MEMBER'))
        AND NOT EXISTS (SELECT 1 FROM pg_roles es WHERE es.rolname='pg_read_all_data' AND pg_has_role(r.oid,es.oid,'MEMBER'))
    ) THEN
        RAISE EXCEPTION 'SA08_BOARD_SEPARATE_RUNTIME_REQUIRED' USING ERRCODE = '42501';
    END IF;
    IF NOT has_database_privilege(current_user,current_database(),'CREATE') THEN
        RAISE EXCEPTION 'SA08_BOARD_CREATOR_CANNOT_CREATE_SCHEMA' USING ERRCODE = '42501';
    END IF;
    -- The workspace check needs all these columns and cannot silently omit rows through RLS.
    IF NOT coalesce(has_schema_privilege(current_user,to_regnamespace('platform'),'USAGE'),false) OR EXISTS (
        SELECT 1 FROM (VALUES
            ('platform."Workspaces"','Id'), ('platform."Workspaces"','IsActive'),
            ('platform."WorkspaceMemberships"','WorkspaceId'), ('platform."WorkspaceMemberships"','TeacherUserId'),
            ('platform."WorkspaceMemberships"','Role'), ('platform."WorkspaceMemberships"','IsActive'),
            ('platform."TeacherUsers"','Id'), ('platform."TeacherUsers"','Email'), ('platform."TeacherUsers"','IsActive')
        ) AS needed(rel,col)
        CROSS JOIN LATERAL (SELECT to_regclass(needed.rel)::oid AS oid) obj
        WHERE obj.oid IS NULL
          OR NOT coalesce(has_column_privilege(current_user,obj.oid,needed.col,'SELECT'),false)
          OR coalesce(row_security_active(obj.oid),true)
    ) THEN
        RAISE EXCEPTION 'SA08_BOARD_CREATOR_CANNOT_VERIFY_WORKSPACE' USING ERRCODE = '42501';
    END IF;
    workspace_id := workspace_setting::uuid;
    IF workspace_id='00000000-0000-0000-0000-000000000000' OR
        NOT EXISTS (
            SELECT 1 FROM platform."Workspaces" w
            JOIN platform."WorkspaceMemberships" m ON m."WorkspaceId"=w."Id"
            JOIN platform."TeacherUsers" t ON t."Id"=m."TeacherUserId"
            WHERE w."Id"=workspace_id AND w."IsActive"
                AND m."IsActive" AND m."Role"='owner' AND t."IsActive"
                AND t."Email" ~ '^sa08-pilot-[0-9a-f]{32}@qa[.]invalid$'
        )
        OR EXISTS (
            SELECT 1 FROM platform."WorkspaceMemberships" m
            LEFT JOIN platform."TeacherUsers" t ON t."Id"=m."TeacherUserId"
            WHERE m."WorkspaceId"=workspace_id
                AND NOT coalesce(t."Email" ~ '^sa08-pilot-[0-9a-f]{32}@qa[.]invalid$',false)
        )
    THEN
        RAISE EXCEPTION 'SA08_BOARD_FRESH_SYNTHETIC_WORKSPACE_REQUIRED' USING ERRCODE = '42501';
    END IF;
END
$guard$;

-- BEGIN BOARD SCHEMA DDL
CREATE SCHEMA tas_board_video_sa08;
CREATE TABLE tas_board_video_sa08.writer_fence (
    singleton boolean PRIMARY KEY CHECK(singleton),
    mode text NOT NULL CHECK(mode IN ('signalr','paused'))
);
-- No previous writer ever pointed to this new staging schema.
INSERT INTO tas_board_video_sa08.writer_fence(singleton,mode) VALUES(true,'signalr');

CREATE FUNCTION tas_board_video_sa08.owner_controls_fence() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $fn$
BEGIN
    IF TG_OP <> 'UPDATE' OR current_user <> pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid=TG_RELID)) THEN
        RAISE EXCEPTION 'SA08_BOARD_FENCE_OPERATOR_ONLY' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END
$fn$;
CREATE TRIGGER owner_controls_fence BEFORE UPDATE OR DELETE
    ON tas_board_video_sa08.writer_fence FOR EACH ROW EXECUTE FUNCTION tas_board_video_sa08.owner_controls_fence();
REVOKE ALL ON FUNCTION tas_board_video_sa08.owner_controls_fence() FROM PUBLIC;

-- Same durable row shapes as the hosted legacy-compatible SignalR reader/writer.
CREATE TABLE tas_board_video_sa08.board_heads (
    workspace text NOT NULL, board text NOT NULL CHECK(board ~ '^lesson-[0-9a-f]{32}$'),
    revision integer NOT NULL DEFAULT 0, bytes bigint NOT NULL DEFAULT 0,
    PRIMARY KEY (workspace,board)
);
CREATE TABLE tas_board_video_sa08.board_frames (
    workspace text NOT NULL, board text NOT NULL, seq integer NOT NULL,
    actor text NOT NULL, message_id text NOT NULL, ciphertext bytea NOT NULL, iv bytea NOT NULL,
    file_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
    PRIMARY KEY (workspace,board,seq), UNIQUE(workspace,board,actor,message_id),
    FOREIGN KEY (workspace,board) REFERENCES tas_board_video_sa08.board_heads(workspace,board)
);
CREATE TABLE tas_board_video_sa08.board_checkpoints (
    workspace text NOT NULL, board text NOT NULL, base integer NOT NULL, actor text NOT NULL,
    message_id text NOT NULL, ciphertext bytea NOT NULL, iv bytea NOT NULL, file_ids jsonb NOT NULL,
    PRIMARY KEY (workspace,board), FOREIGN KEY (workspace,board) REFERENCES tas_board_video_sa08.board_heads(workspace,board)
);
CREATE TABLE tas_board_video_sa08.board_receipts (
    workspace text NOT NULL, board text NOT NULL, kind text NOT NULL, actor text NOT NULL,
    message_id text NOT NULL, seq integer NOT NULL, digest text NOT NULL,
    PRIMARY KEY (workspace,board,kind,actor,message_id),
    FOREIGN KEY (workspace,board) REFERENCES tas_board_video_sa08.board_heads(workspace,board)
);
CREATE TABLE tas_board_video_sa08.board_files (
    workspace text NOT NULL, board text NOT NULL, id text NOT NULL, actor text NOT NULL,
    name text NOT NULL, mime_type text NOT NULL, data bytea NOT NULL, sha256 text NOT NULL,
    size integer NOT NULL, width integer NOT NULL, height integer NOT NULL, pixels bigint NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace,board,id), FOREIGN KEY (workspace,board) REFERENCES tas_board_video_sa08.board_heads(workspace,board)
);
REVOKE ALL ON SCHEMA tas_board_video_sa08 FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA tas_board_video_sa08 FROM PUBLIC;

DO $permissions$
DECLARE
    app_role text := current_setting('tas.sa08_board_runtime');
    workspace_key text := replace((current_setting('tas.sa08_board_workspace')::uuid)::text, '-', '');
BEGIN
    EXECUTE format('ALTER TABLE tas_board_video_sa08.board_heads ADD CHECK(workspace=%L)', workspace_key);
    EXECUTE format('REVOKE ALL ON SCHEMA tas_board_video_sa08 FROM %I', app_role);
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA tas_board_video_sa08 FROM %I', app_role);
    EXECUTE format('GRANT USAGE ON SCHEMA tas_board_video_sa08 TO %I', app_role);
    EXECUTE format('GRANT SELECT, INSERT ON tas_board_video_sa08.board_heads TO %I', app_role);
    EXECUTE format('GRANT UPDATE (revision, bytes) ON tas_board_video_sa08.board_heads TO %I', app_role);
    EXECUTE format('GRANT SELECT, INSERT, DELETE ON tas_board_video_sa08.board_frames TO %I', app_role);
    EXECUTE format('GRANT SELECT, INSERT ON tas_board_video_sa08.board_checkpoints TO %I', app_role);
    EXECUTE format('GRANT UPDATE (base, actor, message_id, ciphertext, iv, file_ids) ON tas_board_video_sa08.board_checkpoints TO %I', app_role);
    EXECUTE format('GRANT SELECT, INSERT ON tas_board_video_sa08.board_receipts, tas_board_video_sa08.board_files TO %I', app_role);
    EXECUTE format('GRANT SELECT ON tas_board_video_sa08.writer_fence TO %I', app_role);
    -- PostgreSQL requires UPDATE on at least one column for FOR SHARE.
    -- The singleton-only grant plus the trigger cannot switch the writer.
    EXECUTE format('GRANT UPDATE (singleton) ON tas_board_video_sa08.writer_fence TO %I', app_role);
END
$permissions$;
