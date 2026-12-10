"""Fictional JSON artifacts, actual collectors and actual CI CLI; no network."""
import copy
import json
import runpy
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
CHECK = HERE / "r207-scale-report-check.py"
COLLECT = runpy.run_path(str(HERE / "r207-scale-api-errors.py"))["collect"]
ROUTE = "/api/v1/student/board-prototype/lessons/{lessonId:guid}/permit"

def ident(n):
    return f"{n:032x}"

class Contract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Build the actual client schema through the existing JS ledger.
        script = """
import {createFailureEvidence} from './board-prototype/scale06-failure-evidence.mjs';
const ledger=createFailureEvidence({now:()=>123});
for(const n of [1,2]){
  const id=x=>x.toString(16).padStart(32,'0');
  ledger.recordHttp({context:{phase:'mixed active and idle rooms with simultaneous real drawing',room:n,member:1,after:2},
    source:'protocol-http',route:'student-permit',stage:'response-status',status:n===1?500:503,
    headers:{'x-request-id':id(n),'x-tas-trace-id':id(n+100)},kind:'unexpected-status'});
}
console.log(JSON.stringify({status:'FAIL',scope:'SCALE-06 500 participants only; no SCALE-05 or release acceptance',failureEvidence:ledger.snapshot()}));
"""
        cls.client = json.loads(subprocess.check_output(
            ["node", "--input-type=module", "-e", script], cwd=HERE.parent, text=True))
        cls.server = {"profile": "scale06-500", "metrics": [], "metricFailures": [], "relay": {}}
        cls.lines = []
        for n, s in ((1, 500), (2, 503)):
            cls.lines += ["TAS_API_FAILURE " + json.dumps({
                "schema": 1, "at": "2026-12-10T00:00:00Z", "requestId": ident(n),
                "traceId": ident(n+100), "status": s, "route": ROUTE,
                "kind": "exception", "aborted": False,
                "exceptions": [{"type": "Npgsql.PostgresException", "sqlState": "40001",
                                "frames": ["TestingHosting.Platform.Boards.Issue"],
                                "message": "PRIVATE_SQL"}]}) + "\n",
                f"TAS HTTP {ident(n)} POST {ROUTE} {s} 12.3ms completed\n"]
        cls.export = COLLECT(cls.lines)

    def invoke(self, mutation=None, missing=None, participants=500):
        data = {"client": copy.deepcopy(self.client), "server": copy.deepcopy(self.server),
                "export": copy.deepcopy(self.export)}
        if mutation:
            mutation(data)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name, obj in data.items():
                if name != missing:
                    (root / f"{name}.json").write_text(json.dumps(obj))
            output = root / "report.json"
            args = [sys.executable, str(CHECK)]
            for name in data:
                args += ["--" + name, str(root / f"{name}.json")]
            run = subprocess.run(args + ["--participants", str(participants), "--output", str(output)], capture_output=True, text=True)
            self.assertTrue(output.exists())
            report = json.loads(output.read_text())
            self.assertNotIn("PRIVATE", output.read_text() + run.stdout + run.stderr)
            self.assertEqual(report["capacityAcceptance"], "NOT_EVALUATED")
            self.assertEqual(report["rootCause"], "NOT_EVALUATED")
            return run.returncode, report

    def incomplete(self, mutation=None, missing=None, reason=None):
        rc, report = self.invoke(mutation, missing)
        self.assertEqual(rc, 2)
        self.assertEqual(report["verdict"], "INCOMPLETE")
        self.assertFalse(report["failureCorrelationComplete"])
        if reason:
            self.assertIn(reason, report["reasons"])

    def test_two_matching_failed_requests_not_capacity_pass(self):
        rc, report = self.invoke()
        self.assertEqual(rc, 0)
        self.assertEqual(report["verdict"], "FAILURE_LINKS_COMPLETE")
        self.assertEqual(report["matched"], 2)
        self.assertEqual([r["requestId"] for r in report["links"]], [ident(1), ident(2)])

    def test_explicit_1000_profile_and_cross_profile_rejection(self):
        def mutate(d):
            d["client"]["scope"] = "SCALE-06 1000 participants only; no SCALE-05 or release acceptance"
            d["server"]["profile"] = "scale06-1000"
        rc, report = self.invoke(mutate, participants=1000)
        self.assertEqual(rc, 0)
        self.assertEqual(report["matched"], 2)
        rc, report = self.invoke(participants=1000)
        self.assertEqual(rc, 2)
        self.assertIn("wrong-client-profile", report["reasons"])
        self.assertIn("invalid-server-measurement-artifact", report["reasons"])

    def test_missing_request_id(self):
        def mutate(d):
            h=d["client"]["failureEvidence"]["http"]
            h["records"][1]["requestId"]=None
            h["missingRequestId"]=1
        self.incomplete(mutate, reason="client-missingRequestId")

    def test_missing_trace_id(self):
        def mutate(d):
            h=d["client"]["failureEvidence"]["http"]
            h["records"][1]["traceId"]=None
            h["missingTraceId"]=1
        self.incomplete(mutate, reason="client-missingTraceId")

    def test_conflicting_status(self):
        def mutate(d):
            d["client"]["failureEvidence"]["http"]["records"][1]["status"]=500
        self.incomplete(mutate, reason="conflicting-http-status")

    def test_conflicting_trace_or_route(self):
        for field, value in (("traceId", ident(999)), ("route", "/wrong")):
            with self.subTest(field=field):
                self.incomplete(lambda d: d["export"]["events"][1].update({field:value}),
                                reason="conflicting-server-failure-event")

    def test_client_truncated(self):
        def mutate(d):
            h=d["client"]["failureEvidence"]["http"]
            h.update(limit=1, retained=1, omitted=1, truncated=True, records=h["records"][:1])
        self.incomplete(mutate, reason="truncated-client-http")

    def test_server_truncated_relevant_streams(self):
        for count, trunc in (("eventCount","samplesTruncated"),("failedPermitHttpCount","failedPermitHttpTruncated")):
            with self.subTest(count=count):
                self.incomplete(lambda d:d["export"].update({count:257,trunc:True}),
                                reason="truncated-server-events" if count=="eventCount" else "truncated-server-failed-completions")

    def test_real_exporter_relevant_truncation(self):
        lines = list(self.lines)
        for n in range(1000, 1255):
            lines += ["TAS_API_FAILURE " + json.dumps({
                "schema": 1, "at": "2026-12-10T00:00:00Z", "requestId": ident(n),
                "traceId": ident(n+1000), "status": 500, "route": ROUTE,
                "kind": "status-only", "aborted": False, "exceptions": []}) + "\n",
                f"TAS HTTP {ident(n)} POST {ROUTE} 500 1.0ms completed\n"]
        e = COLLECT(lines)
        self.assertEqual(e["eventCount"], 257)
        self.assertEqual(len(e["events"]), 256)
        self.assertTrue(e["samplesTruncated"] and e["failedPermitHttpTruncated"])
        self.incomplete(lambda d:d.update(export=e), reason="truncated-server-events")

    def test_zero_failure_observations_do_not_imply_capacity_pass(self):
        def mutate(d):
            h=d["client"]["failureEvidence"]["http"]
            h.update(observed=0,retained=0,records=[])
            d["client"]["status"]="PASS_500_PROFILE"
            d["export"]=COLLECT([f"TAS HTTP {ident(1)} POST {ROUTE} 200 1.0ms completed\n"])
        rc, report=self.invoke(mutate)
        self.assertEqual(rc,0)
        self.assertEqual(report["verdict"],"NO_HTTP_FAILURE_OBSERVED")
        self.assertEqual(report["matched"],0)
        self.assertFalse(report["allHttpRequestsCorrelated"])

    def test_status_only_event_is_not_root_cause(self):
        def mutate(d):
            d["export"]["events"][0].update(kind="status-only",exceptions=[])
        rc, report=self.invoke(mutate)
        self.assertEqual(rc,0)
        self.assertEqual(report["links"][0]["eventKind"],"status-only")

    def test_success_sample_cap_is_explicit_not_full_correlation(self):
        lines=[f"TAS HTTP {ident(n)} POST {ROUTE} 200 1.0ms completed\n" for n in range(1000,1257)] + self.lines
        rc, report=self.invoke(lambda d:d.update(export=COLLECT(lines)))
        self.assertEqual(rc,0)
        self.assertEqual(report["verdict"],"FAILURE_LINKS_COMPLETE_SUCCESS_SAMPLED")
        self.assertFalse(report["allHttpRequestsCorrelated"])
        self.assertEqual(report["matched"],2)

    def test_partial_client_checkpoint_never_claims_complete_correlation(self):
        self.incomplete(lambda d:d["client"].update(partial=True), reason="partial-client-artifact")

    def test_missing_each_artifact(self):
        for name in ("client","server","export"):
            with self.subTest(name=name):
                self.incomplete(missing=name,reason="missing-or-invalid-"+name+"-artifact")

    def test_missing_event_and_unmatched_server_error(self):
        def missing_event(d):
            d["export"]["events"].pop()
            d["export"]["eventCount"]=1
        self.incomplete(missing_event,reason="missing-server-failure-event")
        def missing_client(d):
            h=d["client"]["failureEvidence"]["http"]
            h.update(observed=1,retained=1,records=h["records"][:1])
        self.incomplete(missing_client,reason="unmatched-server-failure-event")

    def test_duplicate_and_collection_failed(self):
        self.incomplete(lambda d:d["export"]["events"][1].update(requestId=ident(1)),
                        reason="duplicate-server-event-id")
        self.incomplete(lambda d:d["export"].update(collectionFailed=True),reason="server-collection-incomplete")

    def test_no_response_and_conflicting_pass(self):
        def mutate(d):
            h=d["client"]["failureEvidence"]["http"]
            h["records"][1].update(status=None,requestId=None,traceId=None,stage="fetch")
            h["noHttpStatus"]=1
        self.incomplete(mutate,reason="client-noHttpStatus")
        self.incomplete(lambda d:d["client"].update(status="PASS_500_PROFILE"),
                        reason="workload-pass-conflicts-with-failures")

if __name__ == "__main__":
    unittest.main(verbosity=2)
