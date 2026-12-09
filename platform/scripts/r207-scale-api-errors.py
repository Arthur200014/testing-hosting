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

def matches(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None

def validate(data):
    if not isinstance(data, dict) or data.get("schema") != 1:
        return None
    status, trace, at = data.get("status"), data.get("traceId"), data.get("at")
    kind, aborted, route = data.get("kind"), data.get("aborted"), data.get("route")
    chain = data.get("exceptions")
    if (type(status) is not int or not 500 <= status <= 599 or
        not matches(TRACE, trace) or not matches(AT, at) or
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
    return {"schema": 1, "at": at, "traceId": trace, "status": status,
            "kind": kind, "aborted": aborted,
            "route": route if matches(ROUTE, route) else None, "exceptions": exceptions}

def collect(lines):
    events = []
    scanned = total = malformed = 0
    for line in lines:
        scanned += 1
        body = STAMP.sub("", line, count=1).lstrip()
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
            "samplesTruncated": total > len(events), "events": events}

def self_test():
    sample = {"schema": 1, "at": "2026-12-09T22:22:57.124+00:00",
              "traceId": "a" * 32, "status": 500, "kind": "exception",
              "aborted": False, "route": "/api/v1/student/lessons/{id:guid}/permit",
              "exceptions": [{"type": "Npgsql.PostgresException", "sqlState": "40001",
                              "frames": ["TestingHosting.Platform.Boards.Issue"],
                              "message": "sensitive-value"}], "secret": "sensitive-token"}
    event = "2026-12-09T22:22:57.124Z       " + MARKER + json.dumps(sample) + "\n"
    got = collect(["System.Exception: sensitive-message\n", event, MARKER + "invalid\n"])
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
