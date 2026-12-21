import importlib.util
import pathlib
import unittest
from unittest.mock import patch
import json
p = pathlib.Path(__file__).with_name("verify-release.py")
spec = importlib.util.spec_from_file_location("release_verify", p)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class ReleaseVerificationTests(unittest.TestCase):
    def setUp(self):
        self.commit = "a"*40
        self.source = "b"*64
        self.calls = 0

    def run_probe(self, *, commit="default", changed_path=None, changed_response=None, second_commit=None):
        def fake(origin, path):
            if path == changed_path:
                return changed_response
            if path == "/health/version":
                self.calls += 1
                sha = self.commit if commit == "default" else commit
                if self.calls == 2 and second_commit is not None:
                    sha = second_commit
                return 200, self.source, sha, json.dumps({"schema":1,"commit":sha,"sourceId":self.source,
                    "status":"source-only" if sha is None else "commit-declared"}).encode(), ["application/json"]
            _, status, marker = next(x for x in m.CHECKS if x[0] == path)
            body = b"Healthy" if path in m.HEALTH_PATHS else marker or b""
            return status, self.source, (self.commit if commit == "default" else commit), body, ["text/plain"]
        with patch.object(m, "fetch", side_effect=fake):
            return m.verify("http://127.0.0.1", self.commit, self.source)

    def test_exact_release(self):
        report = self.run_probe()
        self.assertEqual("PASS", report["result"])
        self.assertEqual(9, len(report["checks"]))

    def test_source_only_never_passes(self):
        self.assertEqual("SOURCE_MATCH_COMMIT_UNVERIFIED", self.run_probe(commit=None)["result"])

    def test_stale_commit_even_with_identical_source(self):
        self.assertEqual("FAIL", self.run_probe(commit="c"*40)["result"])

    def test_partial_healthy(self):
        for path, response in [
            ("/health/migrations", (503,self.source,self.commit,b"Unhealthy", ["text/plain"])),
            ("/board-pilot/board/", (502,None,None,b"", ["text/plain"])),
            ("/board-pilot/cabinet/teacher.html", (200,self.source,self.commit,b"wrong page", ["text/plain"])),
            ("/api/v1/teacher/students", (200,self.source,self.commit,b"", ["text/plain"])),
            ("/health/live", (200,"c"*64,self.commit,b"Healthy", ["text/plain"])),
            ("/health/ready", (200,None,None,b"Healthy", ["text/plain"])),
            ("/health/live", (200,self.source,"c"*40,b"Healthy", ["text/plain"]))]:
            with self.subTest(path=path):
                self.calls = 0
                self.assertEqual("FAIL", self.run_probe(changed_path=path,changed_response=response)["result"])

    def test_health_paths_require_bounded_plain_text_healthy(self):
        for path in m.HEALTH_PATHS:
            for body, types, expected in (
                (b"Healthy", ["text/plain"], "PASS"),
                (b"Healthy\n", ["text/plain; charset=utf-8"], "PASS"),
                (b"Not Healthy", ["text/plain"], "FAIL"),
                (b"<html>Healthy</html>", ["text/plain"], "FAIL"),
                (b"Healthy", ["text/html"], "FAIL"),
                (b"Healthy", [], "FAIL"),
                (b"Healthy", ["text/plain", "text/html"], "FAIL"),
                (b'{"status":"Healthy"}', ["application/json"], "FAIL"),
                (b"Healthy" + b" " * m.HEALTH_BODY_LIMIT, ["text/plain"], "FAIL"),
            ):
                with self.subTest(path=path, header=types, prefix=body[:20]):
                    self.calls = 0
                    report = self.run_probe(changed_path=path, changed_response=(
                        200, self.source, self.commit, body, types))
                    self.assertEqual(expected, report["result"])

    def test_health_fetch_returns_all_types_and_read_limit(self):
        from unittest.mock import MagicMock
        response = MagicMock()
        response.status = 200
        response.headers.get.side_effect = lambda name: {
            "X-TAS-Source": self.source, "X-TAS-Commit": self.commit,
        }.get(name)
        response.headers.get_all.return_value = ["text/plain", "text/html"]
        response.read.return_value = b"Healthy"
        opener = MagicMock()
        opener.open.return_value.__enter__.return_value = response
        with patch.object(m.urllib.request, "build_opener", return_value=opener):
            result = m.fetch("https://example.invalid", "/health/ready")
        self.assertEqual((200, self.source, self.commit, b"Healthy", ["text/plain", "text/html"]), result)
        response.headers.get_all.assert_called_once_with("Content-Type", [])
        response.read.assert_called_once_with(m.HEALTH_BODY_LIMIT + 1)

    def test_version_changes_mid_probe(self):
        self.assertEqual("FAIL", self.run_probe(second_commit="c"*40)["result"])

    def test_unknown_version(self):
        self.assertEqual("FAIL", self.run_probe(changed_path="/health/version",changed_response=(503,None,None,b"{}", ["text/plain"]))["result"])

    def test_invalid_expected_revision(self):
        with self.assertRaises(ValueError):
            m.verify("http://127.0.0.1","main",self.source)


class HostedBoardAdmissionTests(unittest.TestCase):
    def test_admission_uses_real_verifier_fetch_contract(self):
        from contextlib import nullcontext
        from email.message import Message
        from io import BytesIO
        from types import SimpleNamespace
        from urllib.error import HTTPError
        from urllib.parse import urlparse

        admission_path = p.with_name("hosted-board-admission.py")
        admission_spec = importlib.util.spec_from_file_location("board_admission", admission_path)
        admission = importlib.util.module_from_spec(admission_spec)
        admission_spec.loader.exec_module(admission)
        verifier = admission.load_verifier()
        expected_commit, source = "a"*40, "b"*64
        origin = "https://example.invalid"

        for deployed_commit, ready_mime, expected in (
            (expected_commit, "text/plain", "COMMIT_AND_SOURCE"),
            (None, "text/plain", "SOURCE_ONLY_COMMIT_UNVERIFIED"),
            (None, "text/html", None),
        ):
            with self.subTest(commit=deployed_commit, mime=ready_mime):
                calls = []

                def open_response(req, timeout):
                    url = urlparse(req.full_url)
                    self.assertEqual("example.invalid", url.netloc)
                    path = url.path
                    calls.append(path)
                    headers = Message()
                    headers["X-TAS-Source"] = source
                    if deployed_commit is not None:
                        headers["X-TAS-Commit"] = deployed_commit
                    if path == "/health/version":
                        status = 200
                        body = json.dumps({
                            "schema": 1, "commit": deployed_commit, "sourceId": source,
                            "status": "source-only" if deployed_commit is None else "commit-declared",
                        }).encode()
                        headers["Content-Type"] = "application/json"
                    else:
                        _, status, marker = next(row for row in verifier.CHECKS if row[0] == path)
                        body = b"Healthy" if path in verifier.HEALTH_PATHS else marker or b""
                        headers["Content-Type"] = ready_mime if path == "/health/ready" else "text/plain"
                    if status == 401:
                        raise HTTPError(req.full_url, status, "Unauthorized", headers, BytesIO(body))
                    return nullcontext(SimpleNamespace(status=status, headers=headers, read=BytesIO(body).read))

                with patch.object(verifier.urllib.request, "build_opener",
                                  return_value=SimpleNamespace(open=open_response)):
                    observed = admission.wait_for_stable(
                        lambda: verifier.verify(origin, expected_commit, source),
                        lambda report: admission.verified_snapshot(verifier, report, expected_commit, source),
                        interval=lambda _: None, attempts=2,
                    )
                self.assertEqual(expected, observed)
                self.assertEqual(
                    ["/health/version", *(x[0] for x in verifier.CHECKS), "/health/version"]*2, calls,
                )

if __name__ == "__main__":
    unittest.main()
