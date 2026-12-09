"""Sanitize disposable API exception logs before the split fixture is destroyed.

Only exception classes, SQLSTATE, static application stack symbols and time
are retained. Never persist messages, request URLs, headers, SQL or values.
"""
import json
import re
import sys
from collections import Counter

STAMP = re.compile(r"^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?Z\s+")
EXCEPTION = re.compile(
    r"^\s*(?:--->\s*)?((?:System|Npgsql|Microsoft|TestingHosting)\."
    r"[A-Za-z0-9_.]{1,160}(?:Exception|Error))(?::|\s*$)"
)
SQLSTATE = re.compile(r"^\s*SqlState:\s*([0-9A-Z]{5})\s*$", re.I)
PGSTATE = re.compile(r"^\s*(?:--->\s*)?Npgsql\.PostgresException:\s*([0-9A-Z]{5}):")
FRAME = re.compile(r"^\s*at\s+(TestingHosting\.Platform\.[A-Za-z0-9_.+<>|]{1,240})\(")
HANDLER = re.compile(r"^\s*fail:\s*Microsoft\.AspNetCore\.Diagnostics\.ExceptionHandlerMiddleware\b")
LIMIT = 256
TAIL = 50000

def collect(lines):
    rows, counts = [], Counter()
    current = None
    handler_count = 0
    scanned = 0
    for line in lines:
        scanned += 1
        match = STAMP.match(line)
        when = match.group(1) + "Z" if match else None
        body = line[match.end():] if match else line
        if HANDLER.match(body):
            handler_count += 1
            current = None
        if re.match(r"^\s*(?:info|warn|dbug|trce|crit|fail):", body):
            current = None
        exc = EXCEPTION.match(body)
        if exc:
            name = exc.group(1)
            counts[name] += 1
            current = None
            if len(rows) < LIMIT:
                current = {"at": when, "type": name, "sqlState": None, "frames": []}
                rows.append(current)
                pg = PGSTATE.match(body)
                if pg:
                    current["sqlState"] = pg.group(1)
            continue
        if current is not None:
            sql = SQLSTATE.match(body)
            if sql:
                current["sqlState"] = sql.group(1).upper()
            frame = FRAME.match(body)
            if frame and len(current["frames"]) < 8:
                current["frames"].append(frame.group(1))
    return {"source": "isolated-api-log-tail", "lines": scanned,
            "tailLimit": TAIL, "tailMayBeTruncated": scanned >= TAIL,
            "handlerErrors": handler_count, "exceptionCounts": dict(counts),
            "samplesTruncated": sum(counts.values()) > len(rows), "exceptions": rows}

def self_test():
    sample = [
        "2026-12-09T22:22:57.123Z fail: Microsoft.AspNetCore.Diagnostics.ExceptionHandlerMiddleware[1]\n",
        "2026-12-09T22:22:57.124Z System.InvalidOperationException: sensitive-token\n",
        "2026-12-09T22:22:57.124Z    at TestingHosting.Platform.Boards.BoardPrototypeEndpoints.Issue(secret-value)\n",
        "2026-12-09T22:22:57.124Z  ---> Npgsql.PostgresException: 40001: sensitive SQL text\n",
        "2026-12-09T22:22:57.124Z    SqlState: 40001\n",
        "2026-12-09T22:22:57.125Z info: Other\n",
        "2026-12-09T22:22:57.125Z    at TestingHosting.Platform.Other.Unrelated(secret-value)\n",
    ]
    got = collect(sample)
    assert got["handlerErrors"] == 1
    assert got["exceptionCounts"] == {"System.InvalidOperationException": 1, "Npgsql.PostgresException": 1}
    assert got["exceptions"][0]["frames"] == ["TestingHosting.Platform.Boards.BoardPrototypeEndpoints.Issue"]
    assert got["exceptions"][1]["sqlState"] == "40001"
    assert got["exceptions"][1]["frames"] == []
    assert "secret" not in json.dumps(got) and "sensitive" not in json.dumps(got)
    capped = collect(["System.TimeoutException: omitted\n"] * (LIMIT + 1))
    assert capped["samplesTruncated"] and len(capped["exceptions"]) == LIMIT
    assert collect([])["handlerErrors"] == 0
    print("PASS sanitized API error collector")

if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    elif not sys.argv[1:]:
        print(json.dumps(collect(sys.stdin), separators=(",", ":")))
    else:
        raise SystemExit(2)
