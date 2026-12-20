#!/usr/bin/env python3
"""Real PostgreSQL + private S3 worker copy/recovery, only on fresh synthetic fixtures."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import subprocess

from sa09_fixture_s3_response_gate import FixtureS3ResponseGate
from verify_sa09_worker_process import Worker, require

DB = "tas_sa09_material_fixture"
SCHEMA = "tas_background_sa09"
REGION = "us-east-1"
KIND = "sa09.material.copy.v1"
WORKSPACE = "01100000-0000-4000-8000-000000000001"
FOREIGN = "01100000-0000-4000-8000-000000000002"
DEPLOYMENT = "01100000-0000-4000-8000-000000000003"
FILE = "02200000-0000-4000-8000-000000000001"
FOREIGN_FILE = "02200000-0000-4000-8000-000000000002"
DELETED_FILE = "02200000-0000-4000-8000-000000000003"
JOB = "03300000-0000-4000-8000-000000000001"
REVOKED_JOB = "03300000-0000-4000-8000-000000000005"
BAD_JOBS = (
    "03300000-0000-4000-8000-000000000002",
    "03300000-0000-4000-8000-000000000003",
    "03300000-0000-4000-8000-000000000004",
)
CONTENTS = b"Isolated TAS private-copy fixture bytes\n"
DIGEST = hashlib.sha256(CONTENTS).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--worker", type=Path, required=True)
    parser.add_argument("--queue-schema", type=Path, required=True)
    parser.add_argument("--binding-schema", type=Path, required=True)
    parser.add_argument("--pg-port", type=int, required=True)
    local = parser.add_mutually_exclusive_group(required=True)
    local.add_argument("--container")
    local.add_argument("--psql", type=Path)
    args = parser.parse_args()
    require(1024 <= args.pg_port <= 65535, "invalid PostgreSQL fixture port")
    s3_url = os.environ.get("SA09_S3_FIXTURE_URL", "")
    s3_binding = re.fullmatch(r"http://127\.0\.0\.1:(\d{4,5})", s3_url)
    require(s3_binding is not None, "invalid loopback S3 fixture URL")
    bucket = os.environ.get("SA09_S3_FIXTURE_BUCKET", "")
    require(bool(re.fullmatch(r"tas-sa09-[a-z0-9][a-z0-9-]{0,40}[a-z0-9]", bucket)), "invalid synthetic bucket name")
    password = os.environ.get("SA09_TEST_POSTGRES_PASSWORD", "")
    access_key = os.environ.get("SA09_S3_FIXTURE_ACCESS_KEY", "")
    secret_key = os.environ.get("SA09_S3_FIXTURE_SECRET_KEY", "")
    require(bool(re.fullmatch(r"[a-zA-Z0-9._-]{8,100}", password)), "invalid synthetic fixture password")
    require(bool(re.fullmatch(r"tas-sa09-[a-zA-Z0-9._-]{3,48}", access_key)), "invalid synthetic S3 access key")
    require(bool(re.fullmatch(r"[a-zA-Z0-9._-]{8,96}", secret_key)), "invalid synthetic S3 secret key")
    require(all(p.is_file() for p in (args.worker, args.queue_schema, args.binding_schema)),
            "build the fixture and worker first")

    standard_psql = ["-X", "-qAt", "-h", "127.0.0.1", "-U", DB, "-d", DB, "-v", "ON_ERROR_STOP=1"]
    if args.container:
        require(bool(re.fullmatch(r"sa09-material-pg-[0-9]+-[0-9]+", args.container)),
                "invalid disposable PostgreSQL container")
        psql = ["docker", "exec", "-i", "-e", "PGPASSWORD", args.container, "psql", *standard_psql]
    else:
        psql = [str(args.psql.resolve()), *standard_psql, "-p", str(args.pg_port)]

    def sql(statement):
        result = subprocess.run(
            psql, input=statement, env={**os.environ, "PGPASSWORD": password},
            capture_output=True, text=True, timeout=9
        )
        require(result.returncode == 0, "isolated PostgreSQL fixture command failed")
        return result.stdout.strip()

    require(sql("SELECT current_database() || ':' || current_user") == f"{DB}:{DB}", "wrong fixture database")
    require(sql(f"SELECT count(*) FROM pg_namespace WHERE nspname IN ('{SCHEMA}','platform')") == "0",
            "expected fresh disposable fixture")
    sql(args.queue_schema.read_text(encoding="utf-8"))
    sql(args.binding_schema.read_text(encoding="utf-8"))
    # No app migration or user data. Seed only columns the isolated file reader actually needs.
    sql("""CREATE SCHEMA platform;
        CREATE TABLE platform."TeacherFileAssets" (
            "WorkspaceId" uuid, "Id" uuid, "ContentType" text, "SizeBytes" bigint, "Sha256" text,
            "DeletedAt" timestamptz, PRIMARY KEY ("WorkspaceId","Id"));
        CREATE TABLE platform."TeacherFileContents" (
            "WorkspaceId" uuid, "FileId" uuid, "Bytes" bytea, PRIMARY KEY ("WorkspaceId","FileId"));""")

    def seed_source(workspace, file_id, deleted=False):
        deleted_at = "clock_timestamp()" if deleted else "NULL"
        sql(f"""INSERT INTO platform."TeacherFileAssets" VALUES
            ('{workspace}','{file_id}','text/plain',{len(CONTENTS)},'{DIGEST.upper()}',{deleted_at});
            INSERT INTO platform."TeacherFileContents" VALUES
            ('{workspace}','{file_id}',decode('{CONTENTS.hex()}','hex'));""")

    def enqueue(job, file_id, digest=DIGEST):
        payload = json.dumps({"fileId": file_id, "sizeBytes": len(CONTENTS), "sha256": digest})
        sql(f"""INSERT INTO {SCHEMA}.jobs (workspace_id,job_id,kind,idempotency_key,payload,max_attempts)
            VALUES ('{WORKSPACE}','{job}','{KIND}','{job}','{payload}',3);""")

    def state(job):
        return sql(f"SELECT state || ':' || attempts FROM {SCHEMA}.jobs WHERE job_id = '{job}'")

    seed_source(WORKSPACE, FILE)
    seed_source(FOREIGN, FOREIGN_FILE)
    seed_source(WORKSPACE, DELETED_FILE, deleted=True)
    enqueue(JOB, FILE)

    inherited = ("PATH", "HOME", "LANG", "LC_ALL", "DOTNET_ROOT", "DOTNET_ROOT_X64", "TMPDIR")
    env = {k: os.environ[k] for k in inherited if k in os.environ}
    env["DOTNET_NOLOGO"] = "1"
    connection = (f"Host=127.0.0.1;Port={args.pg_port};Database={DB};"
                  f"Username={DB};Password={password}")
    command = ["dotnet", str(args.worker.resolve()), "--isolated-material-copy"]
    candidate = f"candidates/v1/{WORKSPACE.replace('-', '')}/{FILE.replace('-', '')}/{DIGEST}"

    with FixtureS3ResponseGate(int(s3_binding[1]), bucket, candidate) as s3:
        origin = f"http://127.0.0.1:{s3.port}"
        sql(f"""INSERT INTO {SCHEMA}.material_worker_bindings
            (deployment_id,workspace_id,object_origin,object_bucket,object_region,enabled) VALUES
            ('{DEPLOYMENT}','{WORKSPACE}','{origin}','{bucket}','{REGION}',true);""")
        env.update({
            "Sa09MaterialFixture__ConnectionString": connection,
            "Sa09MaterialFixture__WorkspaceId": WORKSPACE,
            "Sa09MaterialFixture__DeploymentId": DEPLOYMENT,
            "Sa09MaterialFixture__ObjectEndpoint": origin,
            "Sa09MaterialFixture__Bucket": bucket,
            "Sa09MaterialFixture__Region": REGION,
            "Sa09MaterialFixture__AccessKey": access_key,
            "Sa09MaterialFixture__SecretKey": secret_key,
            "Sa09MaterialFixture__LeaseMilliseconds": "3000",
        })
        def rejected(command_to_run, process_env, expected_event):
            result = subprocess.run(command_to_run, env=process_env, capture_output=True, text=True, timeout=8)
            event = json.dumps({"event": expected_event}, separators=(",", ":"))
            require(result.returncode == 64 and event in result.stdout, "unsafe material worker mode accepted")
            require(password not in result.stdout + result.stderr and
                    secret_key not in result.stdout + result.stderr, "fixture credential exposed")

        wrong_binding = {**env, "Sa09MaterialFixture__DeploymentId": FOREIGN}
        rejected(command, wrong_binding, "material_binding_rejected")
        production_form = {key.replace("Sa09MaterialFixture__", "Sa09MaterialWorker__"): value
                           for key, value in env.items()}
        production_form["Sa09MaterialWorker__Enabled"] = "true"
        production_form["Sa09MaterialWorker__LeaseMilliseconds"] = "15000"
        rejected(command[:-1] + ["--copy-materials"], production_form, "config_rejected")
        require(state(JOB) == "queued:0", "rejected material configuration touched the job")
        workers = []

        def launch():
            child = Worker(command, env)
            workers.append(child)
            child.event("worker_started")
            return child

        try:
            first = launch()
            first.event("job_started", generation=1)
            require(s3.committed_without_reply.wait(timeout=12), "S3 did not commit the first conditional PUT")
            require(first.process.poll() is None and state(JOB) == "running:1",
                    "expected an active worker with no terminal write while PUT response is held")
            # Shared database work must not wait on the object-store I/O. This is a
            # scoped SQL contention check, not an API/SignalR latency measurement.
            require(sql(f"""BEGIN; SET LOCAL lock_timeout = '1500ms';
                SELECT 1 FROM platform."TeacherFileAssets"
                WHERE "WorkspaceId" = '{WORKSPACE}' AND "Id" = '{FILE}' FOR UPDATE;
                ROLLBACK;""") == "1", "material row locked while waiting for S3")
            first.process.kill()
            require(first.process.wait(timeout=8) == -signal.SIGKILL, "hard-kill exit was not SIGKILL")
            require(state(JOB) == "running:1", "crash wrote terminal state")

            successor = launch()
            successor.event("job_started", generation=2)
            require(s3.recovery_saw_existing.wait(timeout=12), "conditional recovery did not observe the same existing object")
            successor.event("candidate_reverified")
            successor.event("job_finished", outcome="Succeeded")
            require(state(JOB) == "succeeded:2", "same material job did not succeed after natural lease expiry")
            print("PASS fixture binding, private S3 committed PUT, no source lock during I/O, crash and immutable retry", flush=True)

            enqueue(BAD_JOBS[0], FILE, "0" * 64)
            enqueue(BAD_JOBS[1], FOREIGN_FILE)
            enqueue(BAD_JOBS[2], DELETED_FILE)
            for _ in BAD_JOBS:
                successor.event("material_copy_failure", phase="source", reason="source_missing_or_changed", http_status=None)
                successor.event("job_finished", outcome="DeadLettered")
            for job in BAD_JOBS:
                require(state(job) == "dead:1", "invalid source did not fail permanently")
            sql(f"UPDATE {SCHEMA}.material_worker_bindings SET enabled = false WHERE deployment_id = '{DEPLOYMENT}'")
            successor.event("material_binding_revoked")
            successor.event("worker_stopped")
            require(successor.process.wait(timeout=8) == 64, "inactive binding did not stop working process")
            enqueue(REVOKED_JOB, FILE)
            rejected(command, env, "material_binding_rejected")
            require(state(REVOKED_JOB) == "queued:0", "rejected restart claimed a new job")
            require(s3.put_statuses == [200, 412], "unexpected write request for invalid material")
            require(s3.unexpected_puts == 0, "worker tried to copy an unapproved object")
            require(s3.failure is None, "loopback response gate failed")
            print("PASS invalid source cannot PUT; disabling an idle worker stops it and blocks restart", flush=True)
        finally:
            for worker in workers:
                worker.destroy()


if __name__ == "__main__":
    main()
