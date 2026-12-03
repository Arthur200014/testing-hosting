#!/usr/bin/env python3
"""RT-03 public preflight: anonymous GET only. No auth, backup, deploy or write."""
import os
import urllib.error
import urllib.request
from urllib.parse import urlsplit
from dataclasses import dataclass

ORIGIN = "https://arthur200014-testing-hosting-8c4e.twc1.net"
MARKER = b'<meta name="tas-board-transport" content="signalr">'
HOSTED = b'<meta name="tas-board-hosted"'
HEALTH = ("/health/live", "/health/ready", "/health/migrations")
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

@dataclass(frozen=True)
class Response:
    status: int
    body: bytes

def get(path):
    if not path.startswith("/") or path.startswith("//") or urlsplit(path).netloc:
        raise ValueError("Invalid probe path")
    opener = urllib.request.build_opener(NoRedirect())
    try:
        req = urllib.request.Request(ORIGIN + path, method="GET",
            headers={"Cache-Control": "no-cache", "User-Agent": "TAS-RT03-readonly"})
        with opener.open(req, timeout=15) as result:
            return Response(result.status, result.read(131072))
    except urllib.error.HTTPError as error:
        status = error.code
        error.close()
        return Response(status, b"")
    except (urllib.error.URLError, OSError, TimeoutError):
        return Response(0, b"")

def assess(request=get):
    result = []
    for path in HEALTH:
        r = request(path)
        result.append((path, r.status, r.status == 200 and r.body.strip() == b"Healthy"))
    for path in ("/board-pilot/cabinet/teacher.html", "/board-pilot/cabinet/student.html", "/board-pilot/board/"):
        r = request(path)
        result.append((path, r.status, r.status == 200 and HOSTED in r.body and MARKER not in r.body))
    # No SignalR transport may already be enabled before the agreed cutover.
    path = "/board-pilot/hubs/board"
    r = request(path)
    result.append((path, r.status, r.status == 404))
    return result

def main():
    rows = assess()
    lines = ["| Anonymous read-only check | HTTP | Result |", "|---|---:|---|"]
    lines.extend(f"| {path} | {status or 'unreachable'} | {'PASS' if ok else 'FAIL'} |" for path,status,ok in rows)
    lines += ["", "PASS only confirms the old live site is reachable and the new SignalR route is not yet enabled.",
        "Actual production backup, schema/roles, active lessons, operator permission, and SignalR WSS acceptance: NOT_VERIFIED.",
        "No database access, user logins, changes, deployment or cutover."]
    report = "\n".join(lines)
    print(report)
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as file:
            file.write(report + "\n")
    return 0 if all(row[2] for row in rows) else 1

if __name__ == "__main__":
    raise SystemExit(main())
