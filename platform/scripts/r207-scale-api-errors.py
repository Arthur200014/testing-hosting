"""Export source-level API failure events; never retain raw Docker log lines."""
import json
import re
import sys

STAMP = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z\s+")
AT = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|\+00:00)$")
TRACE = re.compile(r"^[0-9a-f]{32}$")
SYMBOL = re.compile(r"^[A-Za-z0-9_.+<>\x60|]{1,250}$")
ROUTE = re.compile(r"^/?[A-Za-z0-9_./{}:?-]{1,250}$")
SQLSTATE = re.compile(r"^[0-9A-Z]{5}$")
MARKER = "TAS_API_FAILURE "
LIMIT = 256
# Only a known static route from the server-generated completion event.
PERMIT_HTTP = re.compile(r"^TAS HTTP ([0-9a-f]{32}) POST /api/v1/student/board-prototype/lessons/\{lessonId:guid\}/permit ([1-5][0-9]{2}) ([0-9]+[.,][0-9])ms (completed|aborted)\s*$")

def matches(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None

def validate(data):
    if not isinstance(data, dict) or data.get("schema") != 1:
        return None
    status, trace, at = data.get("status"), data.get("traceId"), data.get("at")
    kind, aborted, route = data.get("kind"), data.get("aborted"), data.get("route")
    request_id = data.get("requestId")
    chain = data.get("exceptions")
    if (type(status) is not int or not 500 <= status <= 599 or
        not matches(TRACE, trace) or not matches(AT, at) or
        (request_id is not None and not matches(TRACE, request_id)) or
        kind not in ("exception", "status-only") or type(aborted) is not bool or
        not isinstance(chain, list) or len(chain) > 8 or
        (kind == "exception") != bool(chain)):
        return None
    exceptions = []
    for item in chain:
        if not isinstance(item, dict) or not matches(SYMBOL, item.get("type")):
            return None
        state = item.get("sqlState")
        if state is not None and not matches(SQLSTATE, state):
            return None
        frames = item.get("frames")
        if not isinstance(frames, list) or len(frames) > 8:
            return None
        exceptions.append({"type": item["type"], "sqlState": state,
            "frames": [frame for frame in frames
                       if matches(SYMBOL, frame) and frame.startswith("TestingHosting.Platform.")]})
    return {"schema": 1, "at": at, "traceId": trace, "requestId": request_id, "status": status,
            "kind": kind, "aborted": aborted,
            "route": route if matches(ROUTE, route) else None, "exceptions": exceptions}

def collect(lines):
    events, permit_http, failed_permit_http = [], [], []
    scanned = total = malformed = permit_count = failed_permit_count = 0
    for line in lines:
        scanned += 1
        body = STAMP.sub("", line, count=1).lstrip()
        match = PERMIT_HTTP.fullmatch(body)
        if match:
            request_id, status, elapsed, outcome = match.groups()
            row = {"requestId": request_id, "status": int(status),
                   "elapsedMs": float(elapsed.replace(",", ".")), "outcome": outcome}
            permit_count += 1
            if len(permit_http) < LIMIT:
                permit_http.append(row)
            if int(status) >= 500 or outcome == "aborted":
                failed_permit_count += 1
                if len(failed_permit_http) < LIMIT:
                    failed_permit_http.append(row)
        if not body.startswith(MARKER):
            continue
        if len(body) > 32768:
            malformed += 1
            continue
        try:
            event = validate(json.loads(body[len(MARKER):]))
        except (ValueError, RecursionError):
            event = None
        if event is None:
            malformed += 1
            continue
        total += 1
        if len(events) < LIMIT:
            events.append(event)
    return {"source": "structured-api-failures", "lines": scanned,
            "eventCount": total, "malformed": malformed,
            "samplesTruncated": total > len(events), "events": events,
            "permitHttpCount": permit_count,
            "permitHttpTruncated": permit_count > len(permit_http),
            "permitHttp": permit_http, "failedPermitHttpCount": failed_permit_count,
            "failedPermitHttpTruncated": failed_permit_count > len(failed_permit_http),
            "failedPermitHttp": failed_permit_http}

def self_test():
    sample = {"schema": 1, "at": "2026-12-09T22:22:57.124+00:00",
              "traceId": "a" * 32, "requestId": "b" * 32, "status": 500, "kind": "exception",
              "aborted": False, "route": "/api/v1/student/lessons/{id:guid}/permit",
              "exceptions": [{"type": "Npgsql.PostgresException", "sqlState": "40001",
                              "frames": ["TestingHosting.Platform.Boards.Issue"],
                              "message": "sensitive-value"}], "secret": "sensitive-token"}
    event = "2026-12-09T22:22:57.124Z       " + MARKER + json.dumps(sample) + "\n"
    http = "TAS HTTP " + "b" * 32 + " POST /api/v1/student/board-prototype/lessons/{lessonId:guid}/permit 500 2.3ms completed\n"
    got = collect(["System.Exception: sensitive-message\n", event, MARKER + "invalid\n", http])
    assert got["permitHttpCount"] == 1 and got["failedPermitHttpCount"] == 1
    assert got["failedPermitHttp"][0]["requestId"] == got["events"][0]["requestId"]
    assert got["failedPermitHttp"][0]["status"] == 500
    assert collect([http.replace("{lessonId:guid}", "private-id")])["permitHttpCount"] == 0
    assert got["eventCount"] == 1 and got["malformed"] == 1
    assert got["events"][0]["traceId"] == sample["traceId"]
    assert got["events"][0]["exceptions"][0]["sqlState"] == "40001"
    assert "sensitive" not in json.dumps(got)
    capped = collect([event] * (LIMIT + 1))
    assert capped["samplesTruncated"] and len(capped["events"]) == LIMIT
    assert collect([])["eventCount"] == 0
    print("PASS structured API failure export")

if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    elif not sys.argv[1:]:
        print(json.dumps(collect(sys.stdin), separators=(",", ":")))
    else:
        raise SystemExit(2)
