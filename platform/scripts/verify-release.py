#!/usr/bin/env python3
"""Fail closed on stale/mixed/partial hosted deployment; no credentials or writes."""
import argparse
import json
import re
import sys
import time
import urllib.error
import urllib.request

SHA = re.compile(r"[0-9a-f]{40}\Z")
SOURCE = re.compile(r"[0-9a-f]{64}\Z")
ORIGIN = "https://arthur200014-testing-hosting-8c4e.twc1.net"
HEALTH_BODY_LIMIT = 4096
HEALTH_PATHS = ("/health/live", "/health/ready", "/health/migrations")
CHECKS = (
    *((path, 200, None) for path in HEALTH_PATHS),
    ("/api/v1/teacher/students", 401, None),
    ("/board-pilot/cabinet/teacher.html", 200, b"Teacher AI Student"),
    ("/board-pilot/cabinet/student.html", 200, b'name="tas-board-transport" content="signalr"'),
    ("/board-pilot/board/", 200, b'name="tas-board-transport" content="signalr"'),
)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def fetch(origin, path):
    opener = urllib.request.build_opener(NoRedirect())
    req = urllib.request.Request(origin.rstrip("/") + path,
                                 headers={"Cache-Control": "no-cache", "Pragma": "no-cache"})
    try:
        with opener.open(req, timeout=8) as response:
            body_limit = HEALTH_BODY_LIMIT + 1 if path in HEALTH_PATHS else 65536
            return (response.status, response.headers.get("X-TAS-Source"),
                    response.headers.get("X-TAS-Commit"), response.read(body_limit),
                    response.headers.get_all("Content-Type", []))
    except urllib.error.HTTPError as error:
        with error:
            return error.code, error.headers.get("X-TAS-Source"), error.headers.get("X-TAS-Commit"), b"", []
    except (OSError, ValueError):
        return 0, None, None, b"", []

def is_healthy(body, content_types):
    return (len(content_types) == 1
            and content_types[0].partition(";")[0].strip().lower() == "text/plain"
            and len(body) <= HEALTH_BODY_LIMIT and body.strip() == b"Healthy")

def verify(origin, expected_commit, expected_source, isolated=False):
    if isolated and origin != "http://127.0.0.1:18081":
        raise ValueError("Isolated marker is only allowed on the disposable loopback host")
    if not SHA.fullmatch(expected_commit) or not SOURCE.fullmatch(expected_source):
        raise ValueError("Expected full SHA and source fingerprint")
    rows = []
    versions = []
    for path in ("/health/version", *(x[0] for x in CHECKS), "/health/version"):
        status, source, response_commit, body, content_types = fetch(origin, path)
        ok = source == expected_source and (response_commit is None or response_commit == expected_commit)
        if path == "/health/version":
            try:
                payload = json.loads(body)
                commit = payload.get("commit")
                ok = (ok and status == 200 and payload.get("schema") == 1
                      and payload.get("sourceId") == expected_source
                      and (commit is None or commit == expected_commit) and response_commit == commit
                      and payload.get("status") == ("source-only" if commit is None else "commit-declared"))
                versions.append(commit if ok else "invalid")
            except (ValueError, AttributeError):
                ok = False
                versions.append("invalid")
        else:
            _, required, marker = next(x for x in CHECKS if x[0] == path)
            if isolated and marker is not None:
                marker = marker.replace(b'content="signalr"', b'content="signalr-test"')
            content_ok = (is_healthy(body, content_types) if path in HEALTH_PATHS else
                          marker is None or marker in body)
            ok = (ok and status == required and content_ok and bool(versions)
                  and response_commit == versions[0])
        rows.append({"path": path, "http": status, "sourceMatches": source == expected_source, "pass": ok})
    if not all(row["pass"] for row in rows) or len(versions) != 2 or versions[0] != versions[1]:
        result = "FAIL"
    elif versions[0] is None:
        result = "SOURCE_MATCH_COMMIT_UNVERIFIED"
    else:
        result = "PASS"
    return {"result": result, "expectedCommit": expected_commit,
            "expectedSource": expected_source, "observedCommit": versions[0] if versions and versions[0] != "invalid" else None,
            "checks": rows}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--commit", required=True)
    parser.add_argument("--source", required=True)
    parser.add_argument("--origin", default=ORIGIN)
    parser.add_argument("--isolated-hosted-contract", action="store_true")
    parser.add_argument("--attempts", type=int, default=1, choices=range(1, 13))
    args = parser.parse_args()
    for attempt in range(args.attempts):
        report = verify(args.origin, args.commit, args.source, args.isolated_hosted_contract)
        print(json.dumps(report, indent=2), flush=True)
        if report["result"] == "PASS":
            return 0
        # A complete source match without a build SHA is a real limitation,
        # not a reason to poll forever. Never mark it green.
        if report["result"] == "SOURCE_MATCH_COMMIT_UNVERIFIED":
            return 2
        if attempt + 1 < args.attempts:
            time.sleep(15)
    return 1

if __name__ == "__main__":
    sys.exit(main())
