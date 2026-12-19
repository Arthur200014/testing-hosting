-- Disposable worker integration fixture only. Use psql -X -v ON_ERROR_STOP=1 as the dedicated
-- fixture bootstrap user, after the auth/API migrations and queue/binding tables are present.
-- The synthetic runtime password is inherited from SA09_WORKER_RUNTIME_POSTGRES_PASSWORD.
BEGIN;
DO $$
BEGIN
    IF current_database() <> 'tas_sa09_material_fixture'
        OR current_user <> 'tas_sa09_material_setup'
        OR session_user <> 'tas_sa09_material_setup'
        OR EXISTS (SELECT FROM pg_roles WHERE rolname = 'tas_sa09_material_fixture') THEN
        RAISE EXCEPTION 'expected fresh isolated material worker database and setup role';
    END IF;
END $$;
\getenv worker_password SA09_WORKER_RUNTIME_POSTGRES_PASSWORD
CREATE ROLE tas_sa09_material_fixture LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
    PASSWORD :'worker_password';
\unset worker_password
REVOKE TEMPORARY ON DATABASE tas_sa09_material_fixture FROM PUBLIC;
GRANT CONNECT ON DATABASE tas_sa09_material_fixture TO tas_sa09_material_fixture;
GRANT USAGE ON SCHEMA platform, tas_background_sa09 TO tas_sa09_material_fixture;

GRANT SELECT (workspace_id, job_id, kind, payload, state, attempts, max_attempts, available_at, lease_expires_at)
    ON tas_background_sa09.jobs TO tas_sa09_material_fixture;
GRANT UPDATE (state, attempts, available_at, lease_expires_at, finished_at)
    ON tas_background_sa09.jobs TO tas_sa09_material_fixture;
GRANT SELECT (deployment_id, workspace_id, object_origin, object_bucket, object_region, enabled)
    ON tas_background_sa09.material_worker_bindings TO tas_sa09_material_fixture;
GRANT SELECT ("WorkspaceId", "Id", "ContentType", "SizeBytes", "Sha256", "DeletedAt")
    ON platform."TeacherFileAssets" TO tas_sa09_material_fixture;
GRANT SELECT ("WorkspaceId", "FileId", "Bytes")
    ON platform."TeacherFileContents" TO tas_sa09_material_fixture;

DO $$
DECLARE worker constant text := 'tas_sa09_material_fixture';
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = worker AND
        (rolsuper OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))
        OR EXISTS (SELECT FROM pg_auth_members WHERE member = to_regrole(worker))
        OR has_database_privilege(worker, current_database(), 'CREATE,TEMPORARY')
        OR has_schema_privilege(worker, 'platform', 'CREATE')
        OR has_schema_privilege(worker, 'tas_background_sa09', 'CREATE')
        OR has_schema_privilege(worker, 'public', 'CREATE')
        OR has_any_column_privilege(worker, 'platform."TeacherFileAssets"', 'INSERT,UPDATE,REFERENCES')
        OR has_any_column_privilege(worker, 'platform."TeacherFileContents"', 'INSERT,UPDATE,REFERENCES')
        OR has_table_privilege(worker, 'platform."TeacherFileAssets"', 'DELETE,TRUNCATE,TRIGGER')
        OR has_table_privilege(worker, 'platform."TeacherFileContents"', 'DELETE,TRUNCATE,TRIGGER')
        OR has_any_column_privilege(worker, 'tas_background_sa09.material_worker_bindings', 'INSERT,UPDATE,REFERENCES')
        OR has_table_privilege(worker, 'tas_background_sa09.material_worker_bindings', 'DELETE,TRUNCATE,TRIGGER')
        OR has_any_column_privilege(worker, 'tas_background_sa09.jobs', 'INSERT,REFERENCES')
        OR has_table_privilege(worker, 'tas_background_sa09.jobs', 'DELETE,TRUNCATE,TRIGGER')
        OR has_table_privilege(worker, 'tas_background_sa09.jobs', 'UPDATE')
        OR has_column_privilege(worker, 'tas_background_sa09.jobs', 'workspace_id', 'UPDATE')
        OR has_column_privilege(worker, 'tas_background_sa09.jobs', 'job_id', 'UPDATE')
        OR has_column_privilege(worker, 'tas_background_sa09.jobs', 'payload', 'UPDATE')
        OR has_column_privilege(worker, 'tas_background_sa09.jobs', 'kind', 'UPDATE')
        OR has_column_privilege(worker, 'tas_background_sa09.jobs', 'idempotency_key', 'UPDATE')
        OR has_column_privilege(worker, 'tas_background_sa09.jobs', 'max_attempts', 'UPDATE') THEN
        RAISE EXCEPTION 'fixture runtime has unexpected write, ownership, or membership privileges';
    END IF;
END $$;
COMMIT;
