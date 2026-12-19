#!/usr/bin/env python3
"""Actual worker process acceptance, only on the fresh, private PostgreSQL fixture."""
import argparse
import json
import os
from pathlib import Path
import queue
import re
import signal
import subprocess
import threading
import time

DB = "tas_sa09_worker_fixture"
SCHEMA = "tas_background_sa09"
GRACE = "01100000-0000-4000-8000-000000000001"
CRASH = "01100000-0000-4000-8000-000000000002"
FOREIGN = "01100000-0000-4000-8000-000000000003"
JOB_GRACE = "02200000-0000-4000-8000-000000000001"
JOB_CRASH = "02200000-0000-4000-8000-000000000002"
JOB_FOREIGN = "02200000-0000-4000-8000-000000000003"
JOB_OTHER = "02200000-0000-4000-8000-000000000004"


def require(condition, label):
    if not condition:
        raise AssertionError(label)


class Worker:
    def __init__(self, command, env):
        self.events = queue.Queue()
        self.process = subprocess.Popen(
            command, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True
        )
        self.reader = threading.Thread(target=self._receive, daemon=True)
        self.reader.start()

    def _receive(self):
        for line in self.process.stdout:
            try:
                value = json.loads(line)
            except ValueError:
                continue
            if isinstance(value, dict):
                self.events.put(value)
        self.events.put(None)

    def event(self, expected, **fields):
        deadline = time.monotonic() + 22
        while True:
            try:
                entry = self.events.get(timeout=max(0.1, deadline - time.monotonic()))
            except queue.Empty:
                raise AssertionError(f"worker timed out waiting for {expected}") from None
            require(entry is not None, f"worker exited before {expected}")
            if entry.get("event") == expected:
                require(all(entry.get(k) == v for k, v in fields.items()), f"wrong {expected} fields")
                return
            require(time.monotonic() < deadline, f"worker timed out waiting for {expected}")

    def stop(self):
        self.process.send_signal(signal.SIGTERM)
        self.event("worker_stopped")
        require(self.process.wait(timeout=8) == 0, "graceful exit code")

    def destroy(self):
        if self.process.poll() is None:
            self.process.kill()
            self.process.wait(timeout=8)
        self.reader.join(timeout=3)
        self.process.stdout.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--worker", type=Path, required=True)
    parser.add_argument("--schema", type=Path, required=True)
    parser.add_argument("--port", type=int, required=True)
    local = parser.add_mutually_exclusive_group(required=True)
    local.add_argument("--container")
    local.add_argument("--psql", type=Path)
    args = parser.parse_args()
    require(1024 <= args.port <= 65535, "invalid fixture port")
    password = os.environ.get("SA09_TEST_POSTGRES_PASSWORD", "")
    require(bool(re.fullmatch(r"[a-zA-Z0-9._-]{8,100}", password)), "invalid synthetic fixture password")
    require(args.worker.is_file() and args.schema.is_file(), "build the fixture and worker first")

    standard_psql = ["-X", "-qAt", "-h", "127.0.0.1", "-U", DB, "-d", DB, "-v", "ON_ERROR_STOP=1"]
    if args.container:
        require(bool(re.fullmatch(r"sa09-worker-[0-9]+-[0-9]+", args.container)), "invalid disposable container")
        psql = ["docker", "exec", "-i", "-e", "PGPASSWORD", args.container, "psql", *standard_psql]
    else:
        psql = [str(args.psql.resolve()), *standard_psql, "-p", str(args.port)]

    def sql(statement):
        result = subprocess.run(
            psql, input=statement, env={**os.environ, "PGPASSWORD": password},
            capture_output=True, text=True, timeout=8
        )
        require(result.returncode == 0, "isolated PostgreSQL fixture command failed")
        return result.stdout.strip()

    require(sql("SELECT current_database() || ':' || current_user") == f"{DB}:{DB}", "wrong fixture database")
    require(sql(f"SELECT count(*) FROM pg_namespace WHERE nspname = '{SCHEMA}'") == "0",
            "expected a fresh disposable fixture")
    sql(args.schema.read_text(encoding="utf-8"))
    sql(f"""INSERT INTO {SCHEMA}.jobs (workspace_id,job_id,kind,idempotency_key,payload,max_attempts) VALUES
        ('{GRACE}','{JOB_GRACE}','sa09.fixture.probe','grace','{{"delayMs":12000}}',3),
        ('{CRASH}','{JOB_CRASH}','sa09.fixture.probe','crash','{{"delayMs":6000}}',3),
        ('{FOREIGN}','{JOB_FOREIGN}','sa09.fixture.probe','foreign','{{"delayMs":0}}',3),
        ('{CRASH}','{JOB_OTHER}','sa09.fixture.other','other','{{"delayMs":0}}',3);""")

    inherited = ("PATH", "HOME", "LANG", "LC_ALL", "DOTNET_ROOT", "DOTNET_ROOT_X64", "TMPDIR")
    env = {k: os.environ[k] for k in inherited if k in os.environ}
    env["DOTNET_NOLOGO"] = "1"
    connection = (f"Host=127.0.0.1;Port={args.port};Database={DB};"
                  f"Username={DB};Password={password}")
    env["Sa09WorkerFixture__ConnectionString"] = connection
    env["Sa09WorkerFixture__LeaseMilliseconds"] = "3000"
    env["Sa09WorkerFixture__WorkspaceId"] = GRACE
    command = ["dotnet", str(args.worker.resolve())]

    def reject(suffix, probe_env):
        rejected = subprocess.run(command + suffix, env=probe_env, capture_output=True, text=True, timeout=8)
        require(rejected.returncode == 64, "unsafe invocation not rejected")
        expected = {"event": "config_rejected"}
        valid = False
        for line in (rejected.stdout + "\n" + rejected.stderr).splitlines():
            try:
                valid = valid or json.loads(line) == expected
            except ValueError:
                pass
        require(valid, "missing fixed rejection event")
        require(password not in rejected.stdout and password not in rejected.stderr, "fixture credential exposed")

    table = f"{SCHEMA}.jobs"

    def state(job):
        return sql(f"SELECT state || ':' || attempts FROM {table} WHERE job_id = '{job}'")

    reject([], env)
    reject(["--isolated-fixture"], {**env, "Sa09WorkerFixture__ConnectionString":
           connection.replace("Host=127.0.0.1;", "Host=localhost;")})
    reject(["--isolated-fixture"], {**env, "Sa09WorkerFixture__ConnectionString":
           connection + ";Pooling=false"})
    reject(["--isolated-fixture"], {**env, "Sa09WorkerFixture__ConnectionString":
           connection.replace(f"Port={args.port};", "")})
    require(state(JOB_GRACE) == "queued:0", "default-off process touched the fixture")
    print("PASS default-off and invalid isolated fixture configurations", flush=True)

    worker_command = command + ["--isolated-fixture"]
    workers = []

    def launch(workspace):
        child = Worker(worker_command, {**env, "Sa09WorkerFixture__WorkspaceId": workspace})
        workers.append(child)
        child.event("worker_started")
        return child

    try:
        graceful = launch(GRACE)
        graceful.event("job_started", generation=1)
        require(state(JOB_GRACE) == "running:1", "graceful fixture job was not truly running")
        graceful.stop()
        require(state(JOB_GRACE) == "running:1", "shutdown incorrectly completed or requeued a held job")
        print("PASS SIGTERM left held job recoverable without a stale terminal write", flush=True)

        doomed = launch(CRASH)
        doomed.event("job_started", generation=1)
        require(state(JOB_CRASH) == "running:1", "crash fixture job was not truly running")
        first_lease = sql(f"SELECT lease_expires_at FROM {table} WHERE job_id = '{JOB_CRASH}'")
        renewed = False
        deadline = time.monotonic() + 4
        while time.monotonic() < deadline:
            current_lease = sql(f"SELECT lease_expires_at FROM {table} WHERE job_id = '{JOB_CRASH}'")
            if current_lease and current_lease > first_lease:
                renewed = True
                break
            time.sleep(0.1)
        require(bool(first_lease) and renewed, "no real lease renewal observed")

        doomed.process.kill()
        require(doomed.process.wait(timeout=8) == -signal.SIGKILL, "hard-kill exit was not SIGKILL")
        require(state(JOB_CRASH) == "running:1", "crashed worker terminally changed the job")
        successor = launch(CRASH)
        successor.event("job_started", generation=2)
        successor.event("job_finished", outcome="Succeeded")
        require(state(JOB_CRASH) == "succeeded:2", "successor did not finish same job at generation two")
        require(state(JOB_FOREIGN) == "queued:0", "foreign workspace was touched")
        require(state(JOB_OTHER) == "queued:0", "unsupported kind was touched")
        successor.stop()
        print("PASS renewal, SIGKILL, natural lease expiry, second generation and workspace/kind isolation", flush=True)
    finally:
        for worker in workers:
            worker.destroy()


if __name__ == "__main__":
    main()
