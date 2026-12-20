#!/usr/bin/env python3
"""Exercise ordinary TAS HTTP and SignalR while a real S3 copy is held on the same fixture DB."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
import uuid

from sa09_fixture_s3_response_gate import FixtureS3ResponseGate
from verify_sa09_worker_process import Worker, require

DB = "platform_tests"
SETUP_USER = "platform_tests"
WORKER_USER = "tas_sa09_material_fixture"
SCHEMA = "tas_background_sa09"
DEPLOYMENT = "01100000-0000-4000-8000-000000000003"
JOB = "03300000-0000-4000-8000-000000000001"
REGION = "us-east-1"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--worker", type=Path, required=True)
    parser.add_argument("--api-test-project", type=Path, required=True)
    parser.add_argument("--queue-schema", type=Path, required=True)
    parser.add_argument("--binding-schema", type=Path, required=True)
    parser.add_argument("--role-schema", type=Path, required=True)
    parser.add_argument("--pg-port", type=int, required=True)
    parser.add_argument("--container", required=True)
    args = parser.parse_args()
    require(1024 <= args.pg_port <= 65535, "invalid fixture port")
    require(bool(re.fullmatch(r"sa09-material-pg-[0-9]+-[0-9]+", args.container)), "invalid fixture container")
    require(all(p.is_file() for p in (args.worker, args.api_test_project, args.queue_schema, args.binding_schema, args.role_schema)),
            "build the fixture and worker first")

    password = os.environ.get("SA09_TEST_POSTGRES_PASSWORD", "")
    worker_password = os.environ.get("SA09_WORKER_RUNTIME_POSTGRES_PASSWORD", "")
    require(bool(re.fullmatch(r"[a-zA-Z0-9._-]{8,100}", worker_password)) and worker_password != password,
            "a distinct synthetic worker password is required")
    access_key = os.environ.get("SA09_S3_FIXTURE_ACCESS_KEY", "")
    secret_key = os.environ.get("SA09_S3_FIXTURE_SECRET_KEY", "")
    bucket = os.environ.get("SA09_S3_FIXTURE_BUCKET", "")
    s3 = re.fullmatch(r"http://127\.0\.0\.1:(\d{4,5})", os.environ.get("SA09_S3_FIXTURE_URL", ""))
    require(s3 is not None, "invalid loopback S3 fixture URL")
    require(bool(re.fullmatch(r"[a-zA-Z0-9._-]{8,100}", password)), "invalid synthetic fixture password")
    require(bool(re.fullmatch(r"tas-sa09-[a-zA-Z0-9._-]{3,48}", access_key)), "invalid synthetic S3 access key")
    require(bool(re.fullmatch(r"[a-zA-Z0-9._-]{8,96}", secret_key)), "invalid synthetic S3 secret key")
    require(bool(re.fullmatch(r"tas-sa09-[a-z0-9][a-z0-9-]{0,40}[a-z0-9]", bucket)), "invalid synthetic bucket name")

    sql_command = ["docker", "exec", "-i", "-e", "PGPASSWORD", "-e", "SA09_WORKER_RUNTIME_POSTGRES_PASSWORD",
                   args.container, "psql", "-X", "-qAt", "-h", "127.0.0.1", "-U", SETUP_USER,
                   "-d", DB, "-v", "ON_ERROR_STOP=1"]
    connection_string = (f"Host=127.0.0.1;Port={args.pg_port};Database={DB};"
                         f"Username={SETUP_USER};Password={password}")
    worker_connection_string = (f"Host=127.0.0.1;Port={args.pg_port};Database={DB};"
                                f"Username={WORKER_USER};Password={worker_password}")

    def sql(statement):
        result = subprocess.run(
            sql_command, input=statement, env={**os.environ, "PGPASSWORD": password},
            capture_output=True, text=True, timeout=9
        )
        require(result.returncode == 0, "isolated PostgreSQL fixture command failed")
        return result.stdout.strip()

    require(sql("SELECT current_database() || ':' || current_user") == f"{DB}:{SETUP_USER}", "wrong fixture database")
    require(sql(f"SELECT count(*) FROM pg_namespace WHERE nspname IN ('{SCHEMA}','platform')") == "0",
            "expected a fresh disposable fixture")
    sql(args.queue_schema.read_text(encoding="utf-8"))
    sql(args.binding_schema.read_text(encoding="utf-8"))

    def job_state():
        return sql(f"SELECT state || ':' || attempts FROM {SCHEMA}.jobs WHERE job_id = '{JOB}'")

    def first_lease_is_current():
        return sql(f"""SELECT (state = 'running' AND attempts = 1 AND
            lease_expires_at > clock_timestamp()) FROM {SCHEMA}.jobs WHERE job_id = '{JOB}'""") == "t"

    inherited = ("PATH", "HOME", "LANG", "LC_ALL", "DOTNET_ROOT", "DOTNET_ROOT_X64", "TMPDIR")
    worker_env = {key: os.environ[key] for key in inherited if key in os.environ}
    worker_env["DOTNET_NOLOGO"] = "1"

    with tempfile.TemporaryDirectory(prefix="sa09-api-", dir=os.environ.get("RUNNER_TEMP")) as root:
        control = Path(root)
        fixture = subprocess.Popen(
            ["dotnet", "test", str(args.api_test_project.resolve()), "--no-build", "-c", "Release",
             "--filter", "FullyQualifiedName~Sa09SharedMaterialCopyLeavesOrdinaryFileAndSignalRBoardUsable",
             "--logger", "console;verbosity=normal"],
            env={**os.environ, "TEST_DATABASE_CONNECTION_STRING": connection_string,
                 "SA09_MATERIAL_API_CONTROL": str(control)}
        )

        def wait_marker(name, seconds):
            deadline = time.monotonic() + seconds
            marker = control / name
            while not marker.is_file():
                require(fixture.poll() is None, f"ordinary TAS fixture exited before {name}")
                require(time.monotonic() < deadline, f"ordinary TAS fixture timed out before {name}")
                time.sleep(0.05)
            return marker

        try:
            manifest = json.loads(wait_marker("ready.json", 55).read_text(encoding="utf-8"))
            require(set(manifest) == {"workspace", "fileId", "sizeBytes", "sha256"}, "invalid fixture manifest")
            workspace = str(uuid.UUID(manifest["workspace"]))
            file = str(uuid.UUID(manifest["fileId"]))
            size = manifest["sizeBytes"]
            digest = manifest["sha256"]
            require(type(size) is int and 1 <= size <= 5 * 1024 * 1024, "invalid synthetic file size")
            require(bool(re.fullmatch(r"[0-9a-f]{64}", digest)), "invalid synthetic file digest")
            require(sql(f"""SELECT count(*) FROM platform."TeacherFileAssets"
                WHERE "WorkspaceId" = '{workspace}' AND "Id" = '{file}' AND "DeletedAt" IS NULL
                    AND "SizeBytes" = {size} AND upper("Sha256") = '{digest.upper()}'""") == "1",
                    "ordinary API did not upload the expected file to the worker's PostgreSQL DB")
            sql(args.role_schema.read_text(encoding="utf-8"))
            key = f"candidates/v1/{workspace.replace('-', '')}/{file.replace('-', '')}/{digest}"
            idempotency = f"file:{file}:{digest}"
            payload = json.dumps({"fileId": file, "sizeBytes": size, "sha256": digest})
            with FixtureS3ResponseGate(int(s3[1]), bucket, key) as gate:
                origin = f"http://127.0.0.1:{gate.port}"
                sql(f"""INSERT INTO {SCHEMA}.material_worker_bindings
                    (deployment_id,workspace_id,object_origin,object_bucket,object_region,enabled) VALUES
                    ('{DEPLOYMENT}','{workspace}','{origin}','{bucket}','{REGION}',true);
                    INSERT INTO {SCHEMA}.jobs (workspace_id,job_id,kind,idempotency_key,payload,max_attempts)
                    VALUES ('{workspace}','{JOB}','sa09.material.copy.v1','{idempotency}','{payload}',3);""")
                worker_command = ["dotnet", str(args.worker.resolve()), "--isolated-material-copy"]
                material_env = {
                    **worker_env,
                    "Sa09MaterialFixture__ConnectionString": worker_connection_string,
                    "Sa09MaterialFixture__WorkspaceId": workspace,
                    "Sa09MaterialFixture__DeploymentId": DEPLOYMENT,
                    "Sa09MaterialFixture__ObjectEndpoint": origin,
                    "Sa09MaterialFixture__Bucket": bucket,
                    "Sa09MaterialFixture__Region": REGION,
                    "Sa09MaterialFixture__AccessKey": access_key,
                    "Sa09MaterialFixture__SecretKey": secret_key,
                    "Sa09MaterialFixture__LeaseMilliseconds": "3000",
                }
                not_opted_in = subprocess.run(worker_command, env=material_env, capture_output=True,
                                                text=True, timeout=8)
                require(not_opted_in.returncode == 64 and '{"event":"config_rejected"}' in not_opted_in.stdout
                        and job_state() == "queued:0", "ordinary DB accepted without exact fixture opt-in")
                worker = Worker(worker_command, {**material_env, "Sa09MaterialFixture__SharedApi": "true"})
                try:
                    worker.event("worker_started")
                    worker.event("job_started", generation=1)
                    require(gate.committed_without_reply.wait(timeout=12), "S3 did not commit the first put")
                    require(worker.process.poll() is None and first_lease_is_current() and worker.events.empty(),
                            "expected real worker waiting on the S3 response")
                    (control / "s3-held").touch(exist_ok=False)
                    require(wait_marker("probe-passed", 7).read_text(encoding="utf-8") == "PASS",
                            "ordinary API / SignalR probe had no successful result")
                    require(worker.process.poll() is None and first_lease_is_current() and worker.events.empty(),
                            "worker stopped waiting before ordinary API / SignalR finished")
                    require(gate.put_statuses == [200] and gate.unexpected_puts == 0 and gate.failure is None,
                            "unexpected S3 traffic during the shared probe")
                    worker.stop()
                    require(job_state() == "running:1", "fixture shutdown terminally wrote the held job")
                    print("PASS ordinary authenticated download and SignalR submit/replay while same-DB worker awaited S3",
                          flush=True)
                    successor = Worker(worker_command, {**material_env, "Sa09MaterialFixture__SharedApi": "true"})
                    try:
                        successor.event("worker_started")
                        successor.event("job_started", generation=2)
                        require(gate.recovery_saw_existing.wait(timeout=12), "same S3 candidate was not reverified")
                        successor.event("candidate_reverified")
                        successor.event("job_finished", outcome="Succeeded")
                        require(job_state() == "succeeded:2", "worker did not finish the exact candidate receipt")
                        tmp_marker = control / "copy-verified.tmp"
                        tmp_marker.write_text(json.dumps({"origin": origin, "deployment": DEPLOYMENT}), encoding="utf-8")
                        tmp_marker.rename(control / "copy-verified.json")
                        require(fixture.wait(timeout=22) == 0, "ordinary protected S3 read or fallback failed")
                        require(gate.put_statuses == [200, 412] and gate.unexpected_puts == 0 and gate.failure is None,
                                "private read used an unexpected object-store write")
                        print("PASS ordinary teacher/pupil verified private S3 download, unlinked denial and PostgreSQL fallback",
                              flush=True)
                    finally:
                        successor.destroy()
                finally:
                    worker.destroy()
        finally:
            if fixture.poll() is None:
                fixture.terminate()
                try:
                    fixture.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    fixture.kill()
                    fixture.wait(timeout=4)


if __name__ == "__main__":
    main()
