"""Export source-level API failure events; never retain raw Docker log lines."""
import json
import re
import sys
import hashlib
from collections import deque
from datetime import datetime

STAMP = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z\s+")
AT = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|\+00:00)$")
TRACE = re.compile(r"^[0-9a-f]{32}$")
SYMBOL = re.compile(r"^[A-Za-z0-9_.+<>\x60|]{1,250}$")
ROUTE = re.compile(r"^/?[A-Za-z0-9_./{}:?-]{1,250}$")
SQLSTATE = re.compile(r"^[0-9A-Z]{5}$")
MARKER = "TAS_API_FAILURE "
LIMIT = 256
# Only sanitized SignalR framework events from the disposable fixture.
# Never export message text, arguments, close description, exception text,
# tokens, raw connection ids, or arbitrary logging scopes.
PREVIEW_LIMIT = 32768
DISPATCH = "Microsoft.AspNetCore.SignalR.Internal.DefaultHubDispatcher"
HUB_CONTEXT = "Microsoft.AspNetCore.SignalR.HubConnectionContext"
# ASP.NET Core 10 deliberately preserves the old logger category (not the class name).
WS_TRANSPORT = "Microsoft.AspNetCore.Http.Connections.Internal.Transports.WebSocketsTransport"
PUBLISH_REPLY = "TestingHosting.Platform.Boards.SignalRBoardPreviewStore+PublishReply"
INVOCATION_ID = re.compile(r"^\d{1,15}$")
CONNECTION = re.compile(r"^[A-Za-z0-9_-]{1,128}$")
STROKE = re.compile(r"^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$")
PUBLISH_CALL = re.compile(r'^InvocationMessage\s*\{\s*InvocationId:\s*"(\d{1,15})",\s*Target:\s*"PublishPreview",\s*Arguments:\s*\[\s*Update\s*\{\s*StrokeId\s*=\s*([0-9a-fA-F-]{36}),\s*Sequence\s*=\s*(\d{1,10})\b')
PUBLISH_TARGET = re.compile(r'^InvocationMessage\s*\{\s*InvocationId:.*?,\s*Target:\s*"PublishPreview",')
WS_EVENTS = {2: "socket-closed", 3: "client-close-frame", 5: "application-send-failed",
             6: "application-finished-sending", 8: "close-timed-out", 12: "frame-write-error",
             14: "socket-closed-prematurely", 15: "websocket-close-failed", 16: "send-loop-error"}
HUB_EVENTS = {6: "hub-write-failed", 9: "hub-client-timeout"}
CLOSE_STATUS = {"NormalClosure": 1000, "EndpointUnavailable": 1001, "ProtocolError": 1002,
                "InvalidMessageType": 1003, "Empty": 1005, "InvalidPayloadData": 1007,
                "PolicyViolation": 1008, "MessageTooBig": 1009, "MandatoryExtension": 1010,
                "InternalServerError": 1011}

def preview_event(log, stamp):
    """Project exact framework event semantics; missing scope is NOT a failed RPC."""
    if not isinstance(log, dict):
        return None, None
    category, event_id = log.get("Category"), log.get("EventId")
    state = log.get("State")
    state = state if isinstance(state, dict) else {}
    row = None
    if isinstance(category, str) and (category == DISPATCH or category.startswith(DISPATCH + "<")):
        if event_id == 1:
            raw = state.get("InvocationMessage")
            if not isinstance(raw, str):
                message = log.get("Message")
                prefix = "Received hub invocation: "
                raw = message[len(prefix):] if isinstance(message, str) and message.startswith(prefix) else ""
            if not PUBLISH_TARGET.match(raw):
                return None, None
            match = PUBLISH_CALL.match(raw)
            # A null update closes the stroke and has no stroke/seq identity.
            if not match:
                if re.search(r'Arguments:\s*\[\s*(?:null|\(null\)|)\s*\]', raw, re.I):
                    return None, None
                return None, "invalid"
            invocation, stroke, seq = match.groups()
            if not matches(STROKE, stroke) or not 1 <= int(seq) <= 1_000_000_000:
                return None, "invalid"
            row = {"kind": "publish-dispatched", "invocation": invocation, "stroke": stroke.lower(), "seq": int(seq)}
        elif event_id == 7 and state.get("ResultType") == PUBLISH_REPLY:
            invocation = state.get("InvocationId")
            if not matches(INVOCATION_ID, invocation):
                return None, "invalid"
            # SendingResult is logged AFTER the method returns, BEFORE WriteAsync.
            # It proves a returned result, not ok/limited or successful delivery.
            row = {"kind": "publish-method-returned", "invocation": invocation}
        elif event_id in (5, 8, 22) and state.get("HubMethod") == "PublishPreview":
            # Framework failure events lack invocationId. Do not guess its owner.
            row = {"kind": "publish-failed-unassigned", "eventId": event_id}
    elif category == HUB_CONTEXT and event_id in HUB_EVENTS:
        row = {"kind": HUB_EVENTS[event_id]}
    elif category == WS_TRANSPORT and event_id in WS_EVENTS:
        row = {"kind": WS_EVENTS[event_id]}
        if event_id == 3:
            status = state.get("Status")
            row["closeCode"] = CLOSE_STATUS.get(status) if isinstance(status, str) else status if type(status) is int and 1000 <= status <= 4999 else None
    if row is None:
        return None, None
    scopes = log.get("Scopes")
    ids = {x.get("TransportConnectionId") for x in scopes
           if isinstance(x, dict) and matches(CONNECTION, x.get("TransportConnectionId"))} if isinstance(scopes, list) else set()
    if len(ids) != 1:
        return None, "missingScope"
    if not isinstance(stamp, str):
        return None, "invalid"
    try:
        at = int(datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp() * 1000)
    except (ValueError, OverflowError):
        return None, "invalid"
    return {"at": at, "connection": hashlib.sha256(next(iter(ids)).encode()).hexdigest(), **row}, None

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
    preview = deque(maxlen=PREVIEW_LIMIT)
    preview_observed = preview_invalid = preview_missing_scope = preview_json_errors = 0
    json_lines = preview_candidates = 0
    category_counts = {"dispatcher": 0, "hubContext": 0, "websocket": 0}
    dispatcher_counts = {"dispatch": 0, "return": 0, "failure": 0}
    for line in lines:
        scanned += 1
        stamp_match = STAMP.match(line)
        stamp = stamp_match.group(0).strip() if stamp_match else None
        body = STAMP.sub("", line, count=1).lstrip()
        # JSON console is enabled ONLY in the isolated test fixture. Keep the
        # original plain-text API/permit collector compatible with both formats.
        if body.startswith("{"):
            json_lines += 1
        if body.startswith("{") and ("Microsoft.AspNetCore.SignalR" in body or WS_TRANSPORT in body or MARKER in body or "TAS HTTP " in body):
            preview_candidates += 1
            try:
                log = json.loads(body)
            except (ValueError, RecursionError):
                log = None
                preview_json_errors += 1
            if isinstance(log, dict):
                category, event_id = log.get("Category"), log.get("EventId")
                if isinstance(category, str) and (category == DISPATCH or category.startswith(DISPATCH + "<")):
                    category_counts["dispatcher"] += 1
                    if event_id == 1:
                        dispatcher_counts["dispatch"] += 1
                    elif event_id == 7:
                        dispatcher_counts["return"] += 1
                    elif event_id in (5, 8, 22):
                        dispatcher_counts["failure"] += 1
                elif category == HUB_CONTEXT:
                    category_counts["hubContext"] += 1
                elif category == WS_TRANSPORT:
                    category_counts["websocket"] += 1
                event, problem = preview_event(log, stamp)
                if event is not None:
                    preview_observed += 1
                    preview.append(event)
                elif problem == "missingScope":
                    preview_missing_scope += 1
                elif problem == "invalid":
                    preview_invalid += 1
                message = log.get("Message")
                if isinstance(message, str) and (message.startswith(MARKER) or message.startswith("TAS HTTP ")):
                    body = message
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
            "failedPermitHttp": failed_permit_http,
            "previewTransport": {"schema": 1, "scope": "disposable SignalR framework events; dispatch and method return are not wire delivery",
                                 "limit": PREVIEW_LIMIT, "observed": preview_observed,
                                 "dropped": preview_observed - len(preview), "invalid": preview_invalid,
                                 "missingScope": preview_missing_scope, "jsonErrors": preview_json_errors,
                                 "sourceLines": scanned, "jsonLines": json_lines, "candidateLines": preview_candidates,
                                 "categoryCounts": category_counts, "dispatcherEventCounts": dispatcher_counts,
                                 "oldestAt": preview[0]["at"] if preview else None,
                                 "newestAt": preview[-1]["at"] if preview else None,
                                 "records": list(preview)}}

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
    # Match the .NET 10 DefaultHubDispatcherLog and WebSocketsServerTransport
    # event IDs, with the JSON console's TransportConnectionId scope.
    stamp = "2026-12-10T15:47:32.200Z "
    scope = [{"TransportConnectionId": "PRIVATE_CONNECTION", "secret": "PRIVATE_SCOPE"}]
    stroke = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    def log(category, event_id, state, scopes=scope):
        return stamp + json.dumps({"Category": category, "EventId": event_id, "State": state,
                                   "Scopes": scopes, "Message": "PRIVATE_MESSAGE", "Exception": "PRIVATE_ERROR"}) + "\n"
    preview_lines = [log(DISPATCH, 1, {"InvocationMessage":
        f'InvocationMessage {{ InvocationId: "28", Target: "PublishPreview", Arguments: [ Update {{ StrokeId = {stroke}, Sequence = 2, Ciphertext = PRIVATE_BODY }} ], StreamIds: [ ] }}'}),
        log(DISPATCH, 7, {"InvocationId": "28", "ResultType": PUBLISH_REPLY}),
        log(DISPATCH, 8, {"HubMethod": "PublishPreview"}),
        log(WS_TRANSPORT, 3, {"Status": "NormalClosure", "Description": "PRIVATE_REASON"}),
        log(WS_TRANSPORT, 2, {}),
        log(HUB_CONTEXT, 9, {}, [])]
    ledger = collect(preview_lines)["previewTransport"]
    assert [r["kind"] for r in ledger["records"]] == ["publish-dispatched", "publish-method-returned",
        "publish-failed-unassigned", "client-close-frame", "socket-closed"]
    assert ledger["records"][0]["invocation"] == ledger["records"][1]["invocation"] == "28"
    assert ledger["records"][0]["seq"] == 2 and ledger["records"][0]["stroke"] == stroke
    assert ledger["records"][0]["connection"] == ledger["records"][4]["connection"]
    assert ledger["records"][3]["closeCode"] == 1000
    assert "invocation" not in ledger["records"][2]
    assert ledger["missingScope"] == 1 and ledger["invalid"] == 0
    assert ledger["sourceLines"] == ledger["jsonLines"] == ledger["candidateLines"] == 6
    assert ledger["categoryCounts"] == {"dispatcher": 3, "hubContext": 1, "websocket": 2}
    assert ledger["dispatcherEventCounts"] == {"dispatch": 1, "return": 1, "failure": 1}
    assert "PRIVATE" not in json.dumps(ledger)
    # Independent regression: literal category and JSON console shape from
    # WebSocketsServerTransport.cs:34, .Log.cs:14-18, ConnectionLogScope.cs,
    # JsonConsoleFormatter.cs. Do not construct the category from WS_TRANSPORT.
    literal_category = "Microsoft.AspNetCore.Http.Connections.Internal.Transports.WebSocketsTransport"
    lines = []
    expected = []
    for number in (1, 2):
        cid = f"PRIVATE_OLD_CONNECTION_{number}"
        scopes = [{"Message": "PRIVATE_HTTP_SCOPE"},
                  {"Message": f"TransportConnectionId:{cid}", "TransportConnectionId": cid}]
        # Same scope key used by the already verified dispatcher events.
        lines.append(log(DISPATCH, 7, {"InvocationId": "28", "ResultType": PUBLISH_REPLY}, scopes))
        for event_id, message, fields, kind in (
            (3, "Client closed connection with status code 'NormalClosure' (PRIVATE_REASON). Signaling end-of-input to application.",
             {"Status": "NormalClosure", "Description": "PRIVATE_REASON", "{OriginalFormat}": "Client closed connection with status code '{Status}' ({Description}). Signaling end-of-input to application."}, "client-close-frame"),
            (2, "Socket closed.", {"{OriginalFormat}": "Socket closed."}, "socket-closed"),
        ):
            lines.append(stamp + json.dumps({"EventId": event_id, "LogLevel": "Debug",
                "Category": literal_category, "Message": message, "State": {"Message": message, **fields},
                "Scopes": scopes}) + "\n")
        connection = hashlib.sha256(cid.encode()).hexdigest()
        expected.extend([{"kind": "publish-method-returned", "connection": connection, "invocation": "28"},
                         {"kind": "client-close-frame", "connection": connection, "closeCode": 1000},
                         {"kind": "socket-closed", "connection": connection}])
    # Wrong class-name category and absent scope must not manufacture a closure.
    wrong = lines[-1].replace(literal_category, literal_category.replace("WebSocketsTransport", "WebSocketsServerTransport"))
    missing = log(literal_category, 2, {"{OriginalFormat}": "Socket closed."}, [])
    actual = collect(lines + [wrong, missing])["previewTransport"]
    assert [{k: v for k, v in r.items() if k != "at"} for r in actual["records"]] == expected
    assert actual["categoryCounts"]["websocket"] == 5
    assert actual["missingScope"] == 1 and actual["invalid"] == actual["dropped"] == actual["jsonErrors"] == 0
    assert "PRIVATE" not in json.dumps(actual)
    print("PASS literal WebSocketsTransport category: two exact scoped closes, wrong category and absent scope rejected")
    print("PASS structured API failure export and bounded SignalR metadata")

if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    elif not sys.argv[1:]:
        print(json.dumps(collect(sys.stdin), separators=(",", ":")))
    else:
        raise SystemExit(2)
