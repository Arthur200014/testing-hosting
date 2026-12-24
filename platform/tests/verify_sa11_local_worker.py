#!/usr/bin/env python3
"""Run the actual packaged/local worker DLL's explicit pure numeric CLI.

Usage: python platform/tests/verify_sa11_local_worker.py DOTNET WORKER_DLL
No database, real records or external service. Exact subprocess, bounds and
protocol exit codes; this does not assert production Timeweb deployment.
"""
import json
import os
import pathlib
import subprocess
import sys
import tempfile


def require(condition, label):
    if not condition:
        raise AssertionError(label)
    print("PASS", label)


def main():
    if len(sys.argv) != 3:
        raise SystemExit("expected dotnet and worker DLL paths")
    dotnet, dll = sys.argv[1:3]
    dll = str(pathlib.Path(dll).resolve(strict=True))
    env = {k: os.environ[k] for k in ("PATH", "LANG", "LC_ALL", "DOTNET_ROOT", "DOTNET_ROOT_X64") if k in os.environ}
    env.update(DOTNET_NOLOGO="1", DOTNET_CLI_TELEMETRY_OPTOUT="1")
    with tempfile.TemporaryDirectory(prefix="sa11-worker-") as temp:
        env.update(HOME=temp, TMPDIR=temp)
        def call(value):
            return subprocess.run([dotnet, dll, "--ai-evaluate-local"], input=value, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE, timeout=8, env=env, cwd=temp, check=False)
        rubric = {"schemaVersion": 1, "kind": "numeric", "expectedAnswer": "1/2", "tolerance": "0"}
        def valid(answer, outcome, score):
            raw = json.dumps({"numericAnswer": answer, "rubric": rubric}, ensure_ascii=False).encode()
            result = call(raw)
            require(result.returncode == 0 and not result.stderr and len(result.stdout) <= 8192, "pure worker exits with one typed value")
            out = json.loads(result.stdout)
            require(out["evidence"]["outcome"] == outcome and out["evidence"]["suggestedScorePercent"] == score,
                    f"{outcome} exact evidence")
            require(out["inputTokens"] == out["outputTokens"] == out["costMicros"] == 0, "zero external usage")
        valid("0,5", "match", 100)
        valid("0.6", "mismatch", 0)
        valid(None, "manual_review", None)
        for raw in (b'{"numericAnswer":"0,5","rubric":{}}', b"x" * 8193,
                    json.dumps({"numericAnswer": "<script>", "rubric": rubric}).encode(),
                    json.dumps({"numericAnswer": "1/2", "rubric": rubric, "providerUrl": "https://example.invalid"}).encode()):
            result = call(raw)
            require(result.returncode == 64 and not result.stdout and not result.stderr, "malformed/oversized or untrusted provider fields rejected")
    print("SA11_LOCAL_WORKER_PASS")


if __name__ == "__main__":
    main()
