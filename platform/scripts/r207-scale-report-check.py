"""Offline consumer of the existing SCALE-06 artifacts, not a collector.

A successful exit means only that retained HTTP failure evidence is linked.
It never establishes workload acceptance or root cause.
"""
import argparse
import json
import re
import sys
from pathlib import Path

ID = re.compile(r"[0-9a-f]{32}")
STUDENT = "/api/v1/student/board-prototype/lessons/{lessonId:guid}/permit"
TEACHER = "/api/v1/teacher/board-prototype/lessons/{lessonId:guid}/permit"
ROUTES = {"student-permit": STUDENT, "teacher-permit": TEACHER}
CAP = 256

def valid_id(v):
    return isinstance(v, str) and ID.fullmatch(v) is not None

def integer(v):
    return type(v) is int and v >= 0

def status(v):
    return type(v) is int and 100 <= v <= 599

def verify(client, server, export, participants=500):
    if participants not in (500, 1000):
        raise ValueError('unsupported explicit profile')
    pass_status = f'PASS_{participants}_PROFILE'
    reasons = set()
    links = []
    def need(ok, reason):
        if not ok:
            reasons.add(reason)
        return bool(ok)

    def bucket(data, name):
        b = data.get(name)
        if not isinstance(b, dict):
            reasons.add("missing-client-" + name)
            return []
        rows = b.get("records")
        nums = [b.get(k) for k in ("limit", "observed", "retained", "omitted", "unknownStage")]
        if not isinstance(rows, list) or not all(integer(v) for v in nums):
            reasons.add("invalid-client-" + name)
            return []
        limit, observed, retained, omitted, unknown = nums
        need(0 < limit <= 4096 and retained == len(rows) <= limit and
             observed == retained + omitted and retained == min(observed, limit) and
             b.get("truncated") is (omitted > 0) and unknown <= observed,
             "invalid-client-counts-" + name)
        need(not omitted, "truncated-client-" + name)
        need(not unknown, "unknown-client-stage-" + name)
        need(all(isinstance(r, dict) for r in rows), "invalid-client-rows-" + name)
        return [r for r in rows if isinstance(r, dict)]

    def stream(data, rows_key, count_key, trunc_key):
        rows, count, trunc = data.get(rows_key), data.get(count_key), data.get(trunc_key)
        if not isinstance(rows, list) or not integer(count) or type(trunc) is not bool:
            reasons.add("invalid-server-" + rows_key)
            return []
        need(len(rows) == min(count, CAP) and trunc is (count > len(rows)),
             "invalid-server-counts-" + rows_key)
        need(all(isinstance(r, dict) for r in rows), "invalid-server-rows-" + rows_key)
        return [r for r in rows if isinstance(r, dict)]

    def index(rows, name, event=False):
        result = {}
        traces = set()
        for row in rows:
            rid = row.get("requestId")
            if not need(valid_id(rid) and status(row.get("status")), "invalid-" + name + "-id-or-status"):
                continue
            if not need(rid not in result, "duplicate-" + name + "-id"):
                continue
            if event:
                trace = row.get("traceId")
                need(valid_id(trace) and trace not in traces, "invalid-or-duplicate-server-trace")
                if valid_id(trace):
                    traces.add(trace)
                need(row["status"] >= 500 and row.get("kind") in ("exception", "status-only") and
                     type(row.get("aborted")) is bool and isinstance(row.get("exceptions"), list) and
                     bool(row["exceptions"]) is (row.get("kind") == "exception"), "invalid-server-event")
            elif name != "client":
                need(row.get("outcome") in ("completed", "aborted"), "invalid-server-completion-outcome")
            result[rid] = row
        return result

    need(client.get("status") in ("FAIL", pass_status), "invalid-client-workload-status")
    need(client.get("partial") is not True, "partial-client-artifact")
    need(client.get("scope") == f"SCALE-06 {participants} participants only; no SCALE-05 or release acceptance",
         "wrong-client-profile")
    need(server.get("profile") == f"scale06-{participants}" and isinstance(server.get("metrics"), list) and
         isinstance(server.get("metricFailures"), list) and isinstance(server.get("relay"), dict),
         "invalid-server-measurement-artifact")
    evidence = client.get("failureEvidence")
    if not isinstance(evidence, dict) or type(evidence.get("schema")) is not int or evidence["schema"] != 1:
        reasons.add("invalid-client-evidence-schema")
        evidence = {}
    http = bucket(evidence, "http")
    bucket(evidence, "operations")
    bucket(evidence, "replay")
    h = evidence.get("http")
    if not isinstance(h, dict):
        h = {}
    missing_request = sum(status(r.get("status")) and not valid_id(r.get("requestId")) for r in http)
    missing_trace = sum(status(r.get("status")) and r["status"] >= 500 and not valid_id(r.get("traceId")) for r in http)
    no_response = sum(r.get("status") is None for r in http)
    for key, retained in (("missingRequestId", missing_request), ("missingTraceId", missing_trace), ("noHttpStatus", no_response)):
        n = h.get(key)
        need(integer(n) and n >= retained and n <= h.get("observed", -1)
             and (h.get("omitted") != 0 or n == retained), "invalid-client-counter-" + key)
        need(n == 0, "client-" + key)
    need(export.get("source") == "structured-api-failures" and not export.get("collectionFailed") and
         integer(export.get("lines")) and export["lines"] > 0 and
         type(export.get("malformed")) is int and export["malformed"] == 0, "server-collection-incomplete")
    events = stream(export, "events", "eventCount", "samplesTruncated")
    completions = stream(export, "permitHttp", "permitHttpCount", "permitHttpTruncated")
    failed = stream(export, "failedPermitHttp", "failedPermitHttpCount", "failedPermitHttpTruncated")
    need(export.get("samplesTruncated") is False, "truncated-server-events")
    need(export.get("failedPermitHttpTruncated") is False, "truncated-server-failed-completions")
    if integer(export.get("failedPermitHttpCount")) and integer(export.get("permitHttpCount")):
        need(export["failedPermitHttpCount"] <= export["permitHttpCount"], "invalid-server-failure-count")
    by_event = index(events, "server-event", event=True)
    by_completion = index(completions, "server-completion")
    by_failed = index(failed, "server-failed-completion")
    sampled = export.get("permitHttpTruncated") is True
    def is_failed(row):
        return row["status"] >= 500 or row.get("outcome") == "aborted"
    for rid, row in by_failed.items():
        need(is_failed(row), "invalid-failed-completion")
        if rid in by_completion:
            need(row == by_completion[rid], "conflicting-server-completion")
        elif not sampled:
            reasons.add("failed-completion-absent-from-full-sample")
    for rid, row in by_completion.items():
        if is_failed(row):
            need(rid in by_failed and row == by_failed[rid], "missing-or-conflicting-failed-completion")
    # The independent failed bucket retains relevant 5xx even after success sample cap.
    all_completions = {**by_completion, **by_failed}
    by_client = index(http, "client")
    seen_traces = set()
    for rid, row in by_client.items():
        valid = True
        route = row.get("route")
        trace = row.get("traceId")
        if row.get("stage") not in ("response-status", "response-body"):
            reasons.add("unsupported-client-http-stage")
            valid = False
        # The existing server completion exporter covers only student lesson permits.
        if route != "student-permit":
            reasons.add("client-route-not-covered-by-completion-export")
            valid = False
        completion = all_completions.get(rid)
        if completion is None:
            reasons.add("missing-server-completion")
            valid = False
        elif row["status"] != completion["status"]:
            reasons.add("conflicting-http-status")
            valid = False
        event = by_event.get(rid)
        if row["status"] >= 500:
            if not valid_id(trace) or trace in seen_traces:
                reasons.add("missing-or-duplicate-client-trace")
                valid = False
            if valid_id(trace):
                seen_traces.add(trace)
            if event is None:
                reasons.add("missing-server-failure-event")
                valid = False
            elif (event.get("traceId") != trace or event["status"] != row["status"] or
                  event.get("route") != ROUTES.get(route)):
                reasons.add("conflicting-server-failure-event")
                valid = False
            elif completion is not None and event.get("aborted") is not (completion.get("outcome") == "aborted"):
                reasons.add("conflicting-abort-outcome")
                valid = False
        elif event is not None:
            reasons.add("unexpected-server-failure-event")
            valid = False
        if valid:
            links.append({"requestId": rid, "traceId": trace if valid_id(trace) else None,
                          "status": row["status"], "eventKind": event["kind"] if event else None,
                          "outcome": completion["outcome"]})
    need(set(by_event) <= set(by_client), "unmatched-server-failure-event")
    need(set(by_failed) <= set(by_client), "unmatched-server-failed-completion")
    if client.get("status") == pass_status:
        need(not http and not events and not failed and evidence.get("operations", {}).get("observed") == 0,
             "workload-pass-conflicts-with-failures")
    complete = not reasons
    return {"schema": 1, "verdict": ("INCOMPLETE" if not complete else
             "FAILURE_LINKS_COMPLETE_SUCCESS_SAMPLED" if sampled else
             "FAILURE_LINKS_COMPLETE" if links else "NO_HTTP_FAILURE_OBSERVED"),
            "failureCorrelationComplete": complete, "successSampleTruncated": sampled,
            "allHttpRequestsCorrelated": False, "capacityAcceptance": "NOT_EVALUATED",
            "rootCause": "NOT_EVALUATED", "matched": len(links), "links": links,
            "reasons": sorted(reasons)}

def main():
    parser = argparse.ArgumentParser()
    for name in ("client", "server", "export", "output"):
        parser.add_argument("--" + name, required=True, type=Path)
    parser.add_argument('--participants', type=int, choices=(500, 1000), default=500)
    args = parser.parse_args()
    docs, missing = [], []
    for name in ("client", "server", "export"):
        try:
            obj = json.loads(getattr(args, name).read_text(encoding="utf-8"))
            if not isinstance(obj, dict):
                raise ValueError()
            docs.append(obj)
        except (OSError, ValueError, UnicodeError, RecursionError):
            missing.append("missing-or-invalid-" + name + "-artifact")
    if missing:
        result = {"schema": 1, "verdict": "INCOMPLETE", "failureCorrelationComplete": False,
                  "capacityAcceptance": "NOT_EVALUATED", "rootCause": "NOT_EVALUATED",
                  "matched": 0, "links": [], "reasons": missing}
    else:
        try:
            result = verify(*docs, participants=args.participants)
        except (TypeError, KeyError, AttributeError, ValueError, OverflowError):
            # Malformed schema must not expose arbitrary input or turn green.
            result = {"schema": 1, "verdict": "INCOMPLETE", "failureCorrelationComplete": False,
                      "capacityAcceptance": "NOT_EVALUATED", "rootCause": "NOT_EVALUATED",
                      "matched": 0, "links": [], "reasons": ["invalid-artifact-schema"]}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print("SCALE06 report correlation: " + json.dumps({k: v for k, v in result.items() if k != "links"}))
    return 0 if result["failureCorrelationComplete"] else 2

if __name__ == "__main__":
    sys.exit(main())
